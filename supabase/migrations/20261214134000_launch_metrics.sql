CREATE TABLE public.launch_event_counts (
  day date NOT NULL DEFAULT current_date,
  event text NOT NULL CHECK(event IN ('squad_complete','share_link','png_download','submission','client_error')),
  count integer NOT NULL CHECK(count BETWEEN 0 AND 10000),
  PRIMARY KEY(day,event)
);
ALTER TABLE public.launch_event_counts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.launch_event_counts FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.record_launch_event(p_event text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_event NOT IN ('squad_complete','share_link','png_download','submission','client_error') OR p_event IS NULL THEN RETURN; END IF;
  INSERT INTO public.launch_event_counts(day,event,count) VALUES(current_date,p_event,1)
  ON CONFLICT(day,event) DO UPDATE SET count=launch_event_counts.count+1 WHERE launch_event_counts.count<10000;
END;
$$;
REVOKE ALL ON FUNCTION public.record_launch_event(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_launch_event(text) TO anon,authenticated;
CREATE FUNCTION public.admin_launch_metrics(p_admin_secret text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM public.assert_admin_or_secret(p_admin_secret);
  RETURN coalesce((SELECT jsonb_agg(row) FROM (
    SELECT day,event,count FROM public.launch_event_counts WHERE day>=current_date-6 ORDER BY day DESC,event
  ) row),'[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_launch_metrics(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_launch_metrics(text) TO anon,authenticated;
