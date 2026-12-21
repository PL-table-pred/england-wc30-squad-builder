-- Public squad browsing is chronological and independent of the scoring benchmark.
CREATE FUNCTION public.get_recent_squads(
  p_style text DEFAULT NULL,p_formation text DEFAULT NULL,p_after jsonb DEFAULT NULL,
  p_snapshot bigint DEFAULT NULL,p_reference_version text DEFAULT NULL,p_limit integer DEFAULT 20
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE snapshot bigint; after_id uuid; after_created timestamptz;
BEGIN
  IF p_style IS NOT NULL AND p_style NOT IN ('balanced','youth','experienced') THEN RAISE EXCEPTION 'Invalid selection style'; END IF;
  IF p_formation IS NOT NULL AND NOT (public.prediction_catalog()->'slots' ? p_formation) THEN RAISE EXCEPTION 'Invalid formation'; END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 OR p_snapshot<0 THEN RAISE EXCEPTION 'Invalid squad page'; END IF;
  IF p_after IS NOT NULL THEN
    IF p_reference_version IS DISTINCT FROM 'newest-v1' THEN RETURN jsonb_build_object('reset',true); END IF;
    IF p_snapshot IS NULL OR jsonb_typeof(p_after) IS DISTINCT FROM 'object'
       OR p_after->>'id' IS NULL OR p_after->>'createdAt' IS NULL THEN RAISE EXCEPTION 'Invalid squad cursor'; END IF;
    after_id := (p_after->>'id')::uuid;
    after_created := (p_after->>'createdAt')::timestamptz;
  END IF;
  SELECT coalesce(max(example_order),0) INTO snapshot FROM public.squad_predictions;
  snapshot := least(coalesce(p_snapshot,snapshot),snapshot);
  RETURN (
    WITH eligible AS MATERIALIZED (
      SELECT p.id,p.squad_param,p.created_at,p.submitter_name,p.bot_name,p.bot_style,p.bot_country_code,
        p.scoring_picks->>'formation' AS formation,NULL::bigint AS total,NULL::bigint AS rank
      FROM public.squad_predictions p
      WHERE p.scoring_picks IS NOT NULL AND p.example_order<=snapshot
        AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text((p.scoring_picks->'xi')||(p.scoring_picks->'bench')) player
          WHERE (public.prediction_catalog()->'ineligible') ? player)
    ), filtered AS MATERIALIZED (
      SELECT * FROM eligible WHERE (p_style IS NULL OR bot_style=p_style) AND (p_formation IS NULL OR formation=p_formation)
    ), page AS MATERIALIZED (
      SELECT * FROM filtered WHERE p_after IS NULL OR created_at<after_created OR (created_at=after_created AND id>after_id)
      ORDER BY created_at DESC,id LIMIT p_limit+1
    ), shown AS MATERIALIZED (
      SELECT * FROM page ORDER BY created_at DESC,id LIMIT p_limit
    )
    SELECT jsonb_build_object('reset',false,'reference',NULL,'referenceVersion','newest-v1','snapshot',snapshot,
      'total',(SELECT count(*) FROM filtered),
      'entries',coalesce((SELECT jsonb_agg(to_jsonb(s) ORDER BY created_at DESC,id) FROM shown s),'[]'::jsonb),
      'nextCursor',CASE WHEN (SELECT count(*) FROM page)>p_limit THEN
        (SELECT jsonb_build_object('id',id,'createdAt',created_at,'score',NULL) FROM shown ORDER BY created_at ASC,id DESC LIMIT 1) END)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_recent_squads(text,text,jsonb,bigint,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_recent_squads(text,text,jsonb,bigint,text,integer) TO anon,authenticated;
