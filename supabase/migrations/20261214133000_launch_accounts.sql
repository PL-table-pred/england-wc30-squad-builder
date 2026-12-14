-- Private account drafts, public prediction ownership, and bounded posting.
CREATE TABLE public.saved_squads (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  squad_param text NOT NULL CHECK (char_length(squad_param) BETWEEN 1 AND 8192),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.user_predictions (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  prediction_id uuid NOT NULL REFERENCES public.squad_predictions(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, prediction_id)
);
CREATE INDEX user_predictions_quota_idx ON public.user_predictions(user_id, created_at);
ALTER TABLE public.saved_squads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_predictions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.saved_squads, public.user_predictions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.saved_squads, public.user_predictions TO authenticated;
CREATE POLICY "Read own saved squad" ON public.saved_squads FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Read own predictions" ON public.user_predictions FOR SELECT TO authenticated USING (auth.uid() = user_id);
ALTER TABLE public.squad_predictions ADD COLUMN submitter_name text;

CREATE FUNCTION public.assert_england_eligible(encoded text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM jsonb_array_elements_text(coalesce(nullif(public.prediction_parts(encoded)->1,'null'::jsonb),'[]'::jsonb)) player
    WHERE (public.prediction_catalog()->'ineligible') ? player) THEN
    RAISE EXCEPTION 'Remove players who represent another national team';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.assert_england_eligible(text) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.save_my_squad(p_squad_param text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE uid uuid := auth.uid(); payload jsonb;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in to save your squad'; END IF;
  IF char_length(p_squad_param) NOT BETWEEN 1 AND 8192 THEN RAISE EXCEPTION 'Invalid squad length'; END IF;
  payload := convert_from(decode(p_squad_param, 'base64'), 'UTF8')::jsonb;
  IF jsonb_typeof(payload) <> 'object' OR jsonb_typeof(payload->'s') IS DISTINCT FROM 'array'
     OR jsonb_array_length(payload->'s') > 26
     OR NOT (public.prediction_catalog()->'slots' ? (payload->>'f')) THEN
    RAISE EXCEPTION 'Invalid saved squad';
  END IF;
  PERFORM public.assert_england_eligible(p_squad_param);
  INSERT INTO public.saved_squads(user_id,squad_param) VALUES (uid,p_squad_param)
  ON CONFLICT (user_id) DO UPDATE SET squad_param=EXCLUDED.squad_param, updated_at=now();
END;
$$;
REVOKE ALL ON FUNCTION public.save_my_squad(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_my_squad(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_squad_prediction(p_squad_param text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE uid uuid := auth.uid(); result_id uuid; public_name text;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in to post to the leaderboard'; END IF;
  IF char_length(p_squad_param) NOT BETWEEN 1 AND 8192 THEN RAISE EXCEPTION 'Invalid squad_param length'; END IF;
  IF EXISTS (SELECT 1 FROM public.app_settings WHERE key='submissions_locked' AND value='true') THEN
    RAISE EXCEPTION 'Submissions are currently closed';
  END IF;
  PERFORM public.assert_england_eligible(p_squad_param);
  -- Serialize per account so concurrent requests cannot bypass the rolling quota.
  PERFORM pg_advisory_xact_lock(hashtextextended(uid::text,0));
  SELECT p.id INTO result_id FROM public.squad_predictions p
    JOIN public.user_predictions own ON own.prediction_id=p.id AND own.user_id=uid
    WHERE p.prediction_key=public.prediction_key(p_squad_param);
  IF result_id IS NOT NULL THEN RETURN result_id; END IF;
  IF (SELECT count(*) FROM public.user_predictions WHERE user_id=uid AND created_at>now()-interval '24 hours') >= 5 THEN
    RAISE EXCEPTION 'You can post up to 5 different squads in 24 hours. Please try again later.';
  END IF;
  SELECT coalesce(nullif(left(trim(display_name),60),''),'Fan prediction') INTO public_name
    FROM public.profiles WHERE id=uid;
  INSERT INTO public.squad_predictions(squad_param,submitter_name) VALUES (p_squad_param,coalesce(public_name,'Fan prediction'))
  ON CONFLICT (prediction_key) DO UPDATE SET
    is_bot=false, bot_name=NULL, submitter_name=coalesce(squad_predictions.submitter_name,EXCLUDED.submitter_name)
  RETURNING id INTO result_id;
  INSERT INTO public.user_predictions(user_id,prediction_id) VALUES(uid,result_id) ON CONFLICT DO NOTHING;
  RETURN result_id;
END;
$$;
REVOKE ALL ON FUNCTION public.submit_squad_prediction(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_squad_prediction(text) TO authenticated;

CREATE FUNCTION public.get_my_squads()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object(
    'draft',(SELECT jsonb_build_object('squad_param',squad_param,'updated_at',updated_at)
      FROM public.saved_squads WHERE user_id=auth.uid()),
    'predictions',coalesce((SELECT jsonb_agg(row ORDER BY row.created_at DESC) FROM (
      SELECT p.squad_param,own.created_at FROM public.user_predictions own
      JOIN public.squad_predictions p ON p.id=own.prediction_id WHERE own.user_id=auth.uid()
      ORDER BY own.created_at DESC LIMIT 100
    ) row),'[]'::jsonb));
$$;
REVOKE ALL ON FUNCTION public.get_my_squads() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_squads() TO authenticated;

CREATE FUNCTION public.get_leaderboard(p_limit integer,p_include_examples boolean)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  WITH reference AS MATERIALIZED (
    SELECT to_jsonb(r) AS info,public.scoring_picks(public.prediction_parts(r.squad_param)) AS picks
    FROM public.reference_squad r WHERE id=1
  ), ranked AS MATERIALIZED (
    SELECT p.*,10*(SELECT count(*) FROM jsonb_array_elements_text(p.scoring_picks->'xi') WHERE r.picks->'xi' ? value)
      +5*(SELECT count(*) FROM jsonb_array_elements_text(p.scoring_picks->'bench') WHERE r.picks->'bench' ? value)
      +CASE WHEN p.scoring_picks->>'captain'=r.picks->>'captain' THEN 30 ELSE 0 END AS total
    FROM public.squad_predictions p CROSS JOIN reference r
    WHERE p.scoring_picks IS NOT NULL AND p.is_bot=coalesce(p_include_examples,false)
      AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text((p.scoring_picks->'xi')||(p.scoring_picks->'bench')) player
        WHERE (public.prediction_catalog()->'ineligible') ? player)
    ORDER BY total DESC,p.created_at DESC,p.id LIMIT greatest(0,least(coalesce(p_limit,20),100))
  )
  SELECT jsonb_build_object('reference',(SELECT info FROM reference),'entries',coalesce(jsonb_agg(jsonb_build_object(
    'id',id,'created_at',created_at,'squad_param',squad_param,'bot_name',bot_name,'is_bot',is_bot,
    'submitter_name',submitter_name,'view_count',view_count) ORDER BY total DESC,created_at DESC,id),'[]'::jsonb)) FROM ranked;
$$;
REVOKE ALL ON FUNCTION public.get_leaderboard(integer,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_leaderboard(integer,boolean) TO anon,authenticated;
CREATE OR REPLACE FUNCTION public.get_leaderboard(p_limit integer DEFAULT 20)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT public.get_leaderboard(p_limit,false);
$$;

INSERT INTO public.app_settings(key,value) VALUES ('contact_email','contact@lionxi.co')
ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value;
UPDATE public.reference_squad SET label='LionXI starter benchmark — administrator example'
WHERE id=1 AND label='LionXI starter reference — Jul 2026';

-- Registration lookup is no longer needed: authentication errors stay generic.
REVOKE ALL ON FUNCTION public.account_exists_for_email(text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.get_pick_stats(p_include_bots boolean DEFAULT false)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  WITH eligible AS MATERIALIZED (
    SELECT id, created_at, is_bot, scoring_picks AS picks
    FROM public.squad_predictions WHERE scoring_picks IS NOT NULL AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text((scoring_picks->'xi')||(scoring_picks->'bench')) player WHERE (public.prediction_catalog()->'ineligible') ? player)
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
