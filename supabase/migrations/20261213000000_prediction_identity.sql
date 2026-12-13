-- Index a fixed-size identity instead of the full Base64 share link.
-- Preserve slot assignments, formation and captain. Selection order and
-- randomly generated custom IDs are not part of a prediction's identity.
CREATE FUNCTION public.prediction_key(encoded text)
RETURNS bytea LANGUAGE plpgsql STABLE STRICT SET search_path = pg_catalog AS $$
DECLARE
  payload jsonb := convert_from(decode(encoded, 'base64'), 'UTF8')::jsonb;
  aliases jsonb := '{}';
  names jsonb := public.prediction_catalog()->'names';
  item jsonb;
  player_name text;
  roster jsonb;
  lineup jsonb;
BEGIN
  FOR item IN SELECT value FROM jsonb_array_elements(payload->'cp') LOOP
    player_name := lower(trim(regexp_replace(
      translate(regexp_replace(normalize(item->>'n', NFD), U&'[\0300-\036f]', '', 'g'), '''`’', ''),
      '[[:space:]]+', ' ', 'g')));
    aliases := aliases || jsonb_build_object(item->>'i', coalesce(names->>player_name, 'name:' || player_name));
  END LOOP;
  SELECT jsonb_agg(identity ORDER BY identity COLLATE "C") INTO roster
  FROM (SELECT coalesce(aliases->>value, value) AS identity
        FROM jsonb_array_elements_text(payload->'s')) players;
  SELECT jsonb_object_agg(key, coalesce(aliases->>value, value)) INTO lineup
  FROM jsonb_each_text(payload->'xi');
  RETURN sha256(convert_to(jsonb_build_array(
    payload->'f', roster, lineup, coalesce(aliases->>(payload->>'c'), payload->>'c')
  )::text, 'UTF8'));
END;
$$;

ALTER TABLE public.squad_predictions
  DROP CONSTRAINT squad_predictions_squad_param_key,
  ADD COLUMN prediction_key bytea UNIQUE;

CREATE FUNCTION public.assign_prediction_key()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  NEW.prediction_key := public.prediction_key(NEW.squad_param);
  RETURN NEW;
END;
$$;

-- PostgreSQL runs same-kind triggers in name order, after validate_prediction_write.
CREATE TRIGGER write_prediction_key
BEFORE INSERT OR UPDATE OF squad_param ON public.squad_predictions
FOR EACH ROW EXECUTE FUNCTION public.assign_prediction_key();

-- Retain a recoverable copy of each historical duplicate. Keep the oldest
-- human submission in preference to a bot and combine their view counts.
CREATE TABLE public.prediction_duplicate_archive (
  original_id uuid PRIMARY KEY,
  retained_id uuid NOT NULL,
  original_row jsonb NOT NULL
);
ALTER TABLE public.prediction_duplicate_archive ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.prediction_duplicate_archive FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  entry public.squad_predictions%ROWTYPE;
  retained uuid;
BEGIN
  FOR entry IN SELECT * FROM public.squad_predictions ORDER BY is_bot, created_at, id LOOP
    BEGIN
      -- Reuse the validation trigger. Incomplete legacy drafts stay unkeyed.
      UPDATE public.squad_predictions SET squad_param = entry.squad_param WHERE id = entry.id;
    EXCEPTION
      WHEN raise_exception THEN
        RAISE NOTICE 'Skipping invalid legacy prediction %', entry.id;
      WHEN unique_violation THEN
        SELECT id INTO STRICT retained FROM public.squad_predictions
        WHERE prediction_key = public.prediction_key(entry.squad_param);
        INSERT INTO public.prediction_duplicate_archive VALUES (entry.id, retained, to_jsonb(entry));
        UPDATE public.squad_predictions SET view_count = view_count + entry.view_count WHERE id = retained;
        DELETE FROM public.squad_predictions WHERE id = entry.id;
    END;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_squad_prediction(p_squad_param text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result_id uuid;
  locked boolean;
BEGIN
  IF char_length(p_squad_param) < 1 OR char_length(p_squad_param) > 8192 THEN
    RAISE EXCEPTION 'Invalid squad_param length';
  END IF;

  SELECT COALESCE(
    (SELECT value = 'true' FROM public.app_settings WHERE key = 'submissions_locked'),
    false
  )
  INTO locked;

  IF locked THEN
    RAISE EXCEPTION 'Submissions are currently closed';
  END IF;

  INSERT INTO public.squad_predictions (squad_param)
  VALUES (p_squad_param)
  ON CONFLICT (prediction_key) DO UPDATE SET view_count = squad_predictions.view_count
  RETURNING id INTO result_id;

  RETURN result_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.seed_qa_bot_squads(
  p_admin_secret text,
  p_bots jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  bot jsonb;
  created_count int := 0;
  errors text[] := ARRAY[]::text[];
  new_id uuid;
  v_squad_param text;
  bot_name text;
BEGIN
  PERFORM public.assert_admin_or_secret(p_admin_secret);

  IF p_bots IS NULL OR jsonb_typeof(p_bots) <> 'array' THEN
    RAISE EXCEPTION 'p_bots must be a JSON array';
  END IF;

  IF jsonb_array_length(p_bots) > 50 THEN
    RAISE EXCEPTION 'Maximum 50 bots per request';
  END IF;

  FOR bot IN SELECT * FROM jsonb_array_elements(p_bots)
  LOOP
    v_squad_param := bot->>'squad_param';
    bot_name := bot->>'bot_name';

    IF v_squad_param IS NULL OR char_length(v_squad_param) < 1 OR char_length(v_squad_param) > 8192 THEN
      errors := array_append(errors, coalesce(bot_name, '?') || ': invalid squad_param');
      CONTINUE;
    END IF;

    IF bot_name IS NULL OR char_length(trim(bot_name)) < 1 THEN
      errors := array_append(errors, 'Missing bot_name');
      CONTINUE;
    END IF;

    BEGIN
      INSERT INTO public.squad_predictions (squad_param, is_bot, bot_name)
      VALUES (v_squad_param, true, trim(bot_name))
      ON CONFLICT (prediction_key) DO NOTHING
      RETURNING id INTO new_id;

      IF new_id IS NOT NULL THEN
        created_count := created_count + 1;
      ELSE
        errors := array_append(errors, bot_name || ': duplicate squad');
      END IF;
    EXCEPTION WHEN OTHERS THEN
      errors := array_append(errors, bot_name || ': ' || SQLERRM);
    END;
  END LOOP;

  RETURN jsonb_build_object('created', created_count, 'errors', to_jsonb(errors));
END;
$$;

CREATE OR REPLACE FUNCTION public.increment_squad_views(p_squad_param text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF char_length(p_squad_param) BETWEEN 1 AND 8192 THEN
    UPDATE public.squad_predictions SET view_count = view_count + 1
    WHERE prediction_key = public.prediction_key(p_squad_param);
  END IF;
END;
$$;
