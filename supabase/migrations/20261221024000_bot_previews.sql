-- Keep exact publishing receipts so a retry never creates a different batch.
CREATE TABLE public.qa_bot_batches (
  batch_id uuid PRIMARY KEY,
  payload jsonb NOT NULL,
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.qa_bot_batches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.qa_bot_batches FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.assert_bot_pool(encoded text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  payload jsonb := convert_from(decode(encoded, 'base64'), 'UTF8')::jsonb;
  rules jsonb := public.prediction_catalog();
  settings jsonb := public.get_contest_settings();
  player_id text;
  slot record;
BEGIN
  PERFORM public.assert_england_eligible(encoded);
  IF jsonb_typeof(payload->'s') IS DISTINCT FROM 'array' OR rules->'roleFits'->(payload->>'f') IS NULL THEN
    RAISE EXCEPTION 'Invalid generated squad';
  END IF;
  FOR player_id IN SELECT jsonb_array_elements_text(payload->'s') LOOP
    IF NOT (rules->'positions' ? player_id)
       OR coalesce(settings->'disabled_player_ids','[]'::jsonb) ? player_id
       OR (rules->'tiers'->>player_id = 'u21' AND NOT (settings->>'youth_u21_enabled')::boolean)
       OR (rules->'tiers'->>player_id = 'u18' AND NOT (settings->>'youth_u18_enabled')::boolean) THEN
      RAISE EXCEPTION 'Player pool changed or contains an unavailable player. Generate a new preview.';
    END IF;
  END LOOP;
  FOR slot IN SELECT * FROM jsonb_each_text(payload->'xi') LOOP
    IF NOT coalesce((rules->'roleFits'->(payload->>'f')->slot.key) ? (rules->'subPositions'->>slot.value),false) THEN
      RAISE EXCEPTION 'Generated lineup lacks sensible position coverage';
    END IF;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.assert_bot_pool(text) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.publish_qa_bot_batch(p_batch_id uuid,p_bots jsonb,p_admin_secret text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  saved public.qa_bot_batches%ROWTYPE;
  bot jsonb;
  row_id uuid;
  index_number integer := 0;
  created_count integer := 0;
  outcomes jsonb := '[]';
  errors jsonb := '[]';
  receipt jsonb;
  bot_name text;
BEGIN
  PERFORM public.assert_admin_or_secret(p_admin_secret);
  IF p_batch_id IS NULL OR jsonb_typeof(p_bots) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'A batch id and array of examples are required';
  END IF;
  IF jsonb_array_length(p_bots) NOT BETWEEN 1 AND 50 OR octet_length(p_bots::text) > 500000 THEN
    RAISE EXCEPTION 'Publish between 1 and 50 examples';
  END IF;
  INSERT INTO public.qa_bot_batches(batch_id,payload) VALUES(p_batch_id,p_bots) ON CONFLICT DO NOTHING;
  SELECT * INTO saved FROM public.qa_bot_batches WHERE batch_id=p_batch_id FOR UPDATE;
  IF saved.payload IS DISTINCT FROM p_bots THEN RAISE EXCEPTION 'Batch identity belongs to a different preview'; END IF;
  IF saved.result IS NOT NULL THEN RETURN saved.result; END IF;
  -- Validate the entire preview against current settings before inserting any entries.
  FOR bot IN SELECT * FROM jsonb_array_elements(p_bots) LOOP
    IF char_length(bot->>'squad_param') NOT BETWEEN 1 AND 8192 OR bot->>'squad_param' IS NULL THEN
      RAISE EXCEPTION 'Invalid generated squad';
    END IF;
    PERFORM public.assert_bot_pool(bot->>'squad_param');
  END LOOP;
  FOR bot IN SELECT * FROM jsonb_array_elements(p_bots) LOOP
    bot_name := trim(bot->>'bot_name');
    BEGIN
      IF bot_name IS NULL OR char_length(bot_name) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'Use a name from 1 to 60 characters'; END IF;
      row_id := NULL;
      INSERT INTO public.squad_predictions(squad_param,is_bot,bot_name)
      VALUES(bot->>'squad_param',true,bot_name)
      ON CONFLICT (prediction_key) DO NOTHING RETURNING id INTO row_id;
      IF row_id IS NULL THEN
        outcomes := outcomes || jsonb_build_array(jsonb_build_object('index',index_number,'status','duplicate','error','Duplicate squad'));
        errors := errors || jsonb_build_array(bot_name || ': duplicate squad');
      ELSE
        created_count := created_count+1;
        outcomes := outcomes || jsonb_build_array(jsonb_build_object('index',index_number,'status','created','id',row_id));
      END IF;
    EXCEPTION WHEN OTHERS THEN
      outcomes := outcomes || jsonb_build_array(jsonb_build_object('index',index_number,'status','invalid','error',SQLERRM));
      errors := errors || jsonb_build_array(coalesce(bot_name,'Example') || ': ' || SQLERRM);
    END;
    index_number := index_number+1;
  END LOOP;
  receipt := jsonb_build_object('created',created_count,'errors',errors,'outcomes',outcomes);
  UPDATE public.qa_bot_batches SET result=receipt WHERE batch_id=p_batch_id;
  RETURN receipt;
END;
$$;
REVOKE ALL ON FUNCTION public.publish_qa_bot_batch(uuid,jsonb,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.publish_qa_bot_batch(uuid,jsonb,text) TO anon,authenticated;

-- Protect any row referenced by a real account even if an old flag is inconsistent.
CREATE OR REPLACE FUNCTION public.delete_all_qa_bots(p_admin_secret text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE deleted_count integer;
BEGIN
  PERFORM public.assert_admin_or_secret(p_admin_secret);
  DELETE FROM public.squad_predictions p WHERE p.is_bot=true
    AND NOT EXISTS (SELECT 1 FROM public.user_predictions u WHERE u.prediction_id=p.id);
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_qa_bot(p_id uuid,p_admin_secret text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE deleted_count integer;
BEGIN
  PERFORM public.assert_admin_or_secret(p_admin_secret);
  DELETE FROM public.squad_predictions p WHERE p.id=p_id AND p.is_bot=true
    AND NOT EXISTS (SELECT 1 FROM public.user_predictions u WHERE u.prediction_id=p.id);
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count > 0;
END;
$$;
