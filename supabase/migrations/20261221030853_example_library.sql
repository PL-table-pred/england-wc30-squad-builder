-- Public example metadata and a separate, bounded browsing API.
ALTER TABLE public.squad_predictions
  ADD COLUMN bot_style text CHECK (bot_style IN ('balanced','youth','experienced')),
  ADD COLUMN bot_country_code text CHECK (bot_country_code IN ('GB','BG','IE','DE','FR','ES','NL','IT','PT','US','CA','AU')),
  ADD COLUMN bot_formation text,
  ADD COLUMN example_order bigint GENERATED ALWAYS AS IDENTITY;

CREATE FUNCTION public.assign_example_metadata()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.is_bot THEN
    NEW.bot_formation := (convert_from(decode(NEW.squad_param,'base64'),'UTF8')::jsonb)->>'f';
  ELSE
    NEW.bot_name := NULL;
    NEW.bot_style := NULL;
    NEW.bot_country_code := NULL;
    NEW.bot_formation := NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.assign_example_metadata() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER assign_example_metadata BEFORE INSERT OR UPDATE ON public.squad_predictions
FOR EACH ROW EXECUTE FUNCTION public.assign_example_metadata();

CREATE INDEX examples_browse_idx ON public.squad_predictions(example_order) WHERE is_bot;
CREATE INDEX examples_filter_idx ON public.squad_predictions(bot_style,bot_formation,example_order) WHERE is_bot;

CREATE FUNCTION public.get_example_squads(
  p_style text DEFAULT NULL,p_formation text DEFAULT NULL,p_after bigint DEFAULT 0,
  p_snapshot bigint DEFAULT NULL,p_limit integer DEFAULT 20
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE snapshot bigint;
BEGIN
  IF p_style IS NOT NULL AND p_style NOT IN ('balanced','youth','experienced') THEN RAISE EXCEPTION 'Invalid example style'; END IF;
  IF p_formation IS NOT NULL AND NOT (public.prediction_catalog()->'slots' ? p_formation) THEN RAISE EXCEPTION 'Invalid formation'; END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 OR p_after IS NULL OR p_after < 0 OR p_snapshot < 0 THEN
    RAISE EXCEPTION 'Invalid example page';
  END IF;
  SELECT coalesce(max(example_order),0) INTO snapshot FROM public.squad_predictions WHERE is_bot;
  snapshot := least(coalesce(p_snapshot,snapshot),snapshot);
  RETURN (
    WITH available AS MATERIALIZED (
      SELECT p.id,p.squad_param,p.bot_name,p.bot_style,p.bot_country_code,p.bot_formation,p.example_order
      FROM public.squad_predictions p
      WHERE p.is_bot AND p.bot_style IS NOT NULL AND p.bot_country_code IS NOT NULL
        AND p.scoring_picks IS NOT NULL AND p.example_order <= snapshot
        AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text((p.scoring_picks->'xi')||(p.scoring_picks->'bench')) player
          WHERE (public.prediction_catalog()->'ineligible') ? player)
    ), filtered AS MATERIALIZED (
      SELECT * FROM available WHERE (p_style IS NULL OR bot_style=p_style) AND (p_formation IS NULL OR bot_formation=p_formation)
    ), page AS MATERIALIZED (
      SELECT * FROM filtered WHERE example_order>p_after ORDER BY example_order LIMIT p_limit+1
    ), shown AS MATERIALIZED (
      SELECT * FROM page ORDER BY example_order LIMIT p_limit
    )
    SELECT jsonb_build_object(
      'entries',coalesce((SELECT jsonb_agg(to_jsonb(s) ORDER BY example_order) FROM shown s),'[]'::jsonb),
      'total',(SELECT count(*) FROM filtered),'libraryTotal',(SELECT count(*) FROM available),
      'snapshot',snapshot,'nextCursor',CASE WHEN (SELECT count(*) FROM page)>p_limit THEN (SELECT max(example_order) FROM shown) ELSE NULL END)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_example_squads(text,text,bigint,bigint,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_example_squads(text,text,bigint,bigint,integer) TO anon,authenticated;

CREATE OR REPLACE FUNCTION public.publish_qa_bot_batch(p_batch_id uuid,p_bots jsonb,p_admin_secret text DEFAULT NULL)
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
      INSERT INTO public.squad_predictions(squad_param,is_bot,bot_name,bot_style,bot_country_code)
      VALUES(bot->>'squad_param',true,bot_name,coalesce(bot->>'bot_style','balanced'),coalesce(bot->>'bot_country_code','GB'))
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
