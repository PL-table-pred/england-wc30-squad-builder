-- Share the existing canonical representation between deduplication and scoring.
-- Parts are [formation, sorted roster, slot assignments, captain].
CREATE FUNCTION public.prediction_parts(encoded text)
RETURNS jsonb LANGUAGE plpgsql STABLE STRICT SET search_path = pg_catalog AS $$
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
  RETURN jsonb_build_array(
    payload->'f', roster, lineup, coalesce(aliases->>(payload->>'c'), payload->>'c')
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.prediction_key(encoded text)
RETURNS bytea LANGUAGE sql STABLE STRICT SET search_path = pg_catalog AS $$
  SELECT sha256(convert_to(public.prediction_parts(encoded)::text, 'UTF8'));
$$;

-- Cache player identities on write. A reference change takes effect immediately
-- without rewriting predictions or transferring the entire table to browsers.
CREATE FUNCTION public.scoring_picks(parts jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
  WITH starters AS (SELECT value FROM jsonb_each_text(parts->2))
  SELECT jsonb_build_object(
    'xi', (SELECT jsonb_agg(value) FROM starters),
    'bench', (SELECT jsonb_agg(value) FROM jsonb_array_elements_text(parts->1)
              WHERE value NOT IN (SELECT value FROM starters)),
    'captain', parts->3
  );
$$;

ALTER TABLE public.squad_predictions ADD COLUMN scoring_picks jsonb;
UPDATE public.squad_predictions
SET scoring_picks = public.scoring_picks(public.prediction_parts(squad_param))
WHERE prediction_key IS NOT NULL;

CREATE OR REPLACE FUNCTION public.assign_prediction_key()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  parts jsonb := public.prediction_parts(NEW.squad_param);
BEGIN
  NEW.prediction_key := sha256(convert_to(parts::text, 'UTF8'));
  NEW.scoring_picks := public.scoring_picks(parts);
  RETURN NEW;
END;
$$;

CREATE FUNCTION public.get_leaderboard(p_limit integer DEFAULT 20)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  WITH reference AS MATERIALIZED (
    SELECT to_jsonb(r) AS info, public.scoring_picks(public.prediction_parts(r.squad_param)) AS picks
    FROM public.reference_squad r WHERE r.id = 1
  ), ranked AS MATERIALIZED (
    SELECT p.id, p.created_at,
      10 * (SELECT count(*) FROM jsonb_array_elements_text(p.scoring_picks->'xi')
            WHERE (r.picks->'xi') ? value)
      + 5 * (SELECT count(*) FROM jsonb_array_elements_text(p.scoring_picks->'bench')
             WHERE (r.picks->'bench') ? value)
      + CASE WHEN p.scoring_picks->>'captain' = r.picks->>'captain' THEN 30 ELSE 0 END AS total
    FROM public.squad_predictions p CROSS JOIN reference r
    WHERE p.scoring_picks IS NOT NULL
    ORDER BY total DESC, p.created_at DESC, p.id
    LIMIT greatest(0, least(coalesce(p_limit, 20), 100))
  )
  SELECT jsonb_build_object(
    'reference', (SELECT info FROM reference),
    'entries', coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'created_at', p.created_at, 'squad_param', p.squad_param,
      'bot_name', p.bot_name, 'is_bot', p.is_bot, 'view_count', p.view_count
    ) ORDER BY ranked.total DESC, ranked.created_at DESC, ranked.id), '[]'::jsonb)
  )
  FROM ranked JOIN public.squad_predictions p ON p.id = ranked.id;
$$;
GRANT EXECUTE ON FUNCTION public.get_leaderboard(integer) TO anon, authenticated;
