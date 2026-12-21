-- Neutral visitor-facing DTOs; retain stored origin fields and admin APIs.
CREATE FUNCTION public.get_public_squads(
  p_style text DEFAULT NULL,p_formation text DEFAULT NULL,p_after jsonb DEFAULT NULL,
  p_snapshot bigint DEFAULT NULL,p_reference_version text DEFAULT NULL,p_limit integer DEFAULT 20
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE result jsonb;
BEGIN
  result:=public.get_recent_squads(p_style,p_formation,p_after,p_snapshot,p_reference_version,p_limit);
  IF result->>'reset'='true' THEN RETURN result; END IF;
  RETURN jsonb_set(result,'{entries}',coalesce((SELECT jsonb_agg(
    (entry-'bot_name'-'bot_style'-'bot_country_code'-'submitter_name') || jsonb_build_object(
      'display_name',coalesce(nullif(entry->'submitter_name','null'::jsonb),entry->'bot_name'),
      'selection_style',entry->'bot_style','country_code',entry->'bot_country_code') ORDER BY position)
    FROM jsonb_array_elements(result->'entries') WITH ORDINALITY AS rows(entry,position)),'[]'::jsonb));
END;
$$;
REVOKE ALL ON FUNCTION public.get_public_squads(text,text,jsonb,bigint,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_squads(text,text,jsonb,bigint,text,integer) TO anon,authenticated;

CREATE FUNCTION public.get_public_pick_stats()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('totalSubmissions',(data->>'humanSubmissions')::bigint+(data->>'botSubmissions')::bigint,
    'formations',data->'formations','players',data->'players') FROM (SELECT public.get_pick_stats(true) AS data) summary;
$$;
REVOKE ALL ON FUNCTION public.get_public_pick_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_pick_stats() TO anon,authenticated;
