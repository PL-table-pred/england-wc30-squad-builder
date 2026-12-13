-- Cache formation and custom display labels alongside the existing scoring identities.
CREATE FUNCTION public.pick_metadata(encoded text)
RETURNS jsonb LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
  WITH payload AS (SELECT convert_from(decode(encoded, 'base64'), 'UTF8')::jsonb AS doc)
  SELECT jsonb_build_object('formation', doc->'f', 'labels', (
    SELECT jsonb_object_agg(
      'name:' || lower(trim(regexp_replace(
        translate(regexp_replace(normalize(item->>'n', NFD), U&'[\0300-\036f]', '', 'g'), '''`’', ''),
        '[[:space:]]+', ' ', 'g'))),
      jsonb_build_array(item->>'n', item->>'p')
    ) FROM jsonb_array_elements(doc->'cp') AS item
  )) FROM payload;
$$;

UPDATE public.squad_predictions
SET scoring_picks = scoring_picks || public.pick_metadata(squad_param)
WHERE scoring_picks IS NOT NULL;

CREATE OR REPLACE FUNCTION public.assign_prediction_key()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  parts jsonb := public.prediction_parts(NEW.squad_param);
BEGIN
  NEW.prediction_key := sha256(convert_to(parts::text, 'UTF8'));
  NEW.scoring_picks := public.scoring_picks(parts) || public.pick_metadata(NEW.squad_param);
  RETURN NEW;
END;
$$;

-- Return the union of the displayed lists, even with many one-off custom names.
CREATE FUNCTION public.get_pick_stats(p_include_bots boolean DEFAULT false)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  WITH eligible AS MATERIALIZED (
    SELECT id, created_at, is_bot, scoring_picks AS picks
    FROM public.squad_predictions WHERE scoring_picks IS NOT NULL
  ), included AS (
    SELECT * FROM eligible WHERE p_include_bots OR NOT is_bot
  ), totals AS (
    SELECT player,
      count(*) AS squad_count,
      count(*) FILTER (WHERE picks->'xi' ? player) AS xi_count,
      count(*) FILTER (WHERE picks->>'captain' = player) AS captain_count,
      (array_agg(picks->'labels'->player ORDER BY created_at DESC, id)
        FILTER (WHERE player LIKE 'name:%'))[1] AS label
    FROM included CROSS JOIN LATERAL jsonb_array_elements_text(
      (picks->'xi') || (picks->'bench')
    ) AS player GROUP BY player
  ), ranked AS (
    SELECT *,
      row_number() OVER (ORDER BY squad_count DESC, captain_count DESC, player) AS squad_rank,
      row_number() OVER (ORDER BY xi_count DESC, squad_count DESC, captain_count DESC, player) AS xi_rank,
      row_number() OVER (ORDER BY captain_count DESC, squad_count DESC, player) AS captain_rank,
      row_number() OVER (
        PARTITION BY coalesce(public.prediction_catalog()->'positions'->>player, label->>1)
        ORDER BY squad_count DESC, captain_count DESC, player
      ) AS position_rank
    FROM totals
  )
  SELECT jsonb_build_object(
    'humanSubmissions', (SELECT count(*) FROM eligible WHERE NOT is_bot),
    'botSubmissions', (SELECT count(*) FROM eligible WHERE is_bot),
    'formations', coalesce((SELECT jsonb_object_agg(formation, n) FROM (
      SELECT picks->>'formation' AS formation, count(*) AS n FROM included GROUP BY 1
    ) f), '{}'::jsonb),
    'players', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'key', player, 'label', label, 'inSquad', squad_count, 'inXI', xi_count, 'asCaptain', captain_count
    ) ORDER BY squad_rank) FROM ranked
      WHERE squad_rank <= 25 OR xi_rank <= 25 OR captain_rank <= 15 OR position_rank <= 5
    ), '[]'::jsonb)
  );
$$;
GRANT EXECUTE ON FUNCTION public.get_pick_stats(boolean) TO anon, authenticated;
