-- Keep public writes behind submit_squad_prediction (submission lock and deduplication).
DROP POLICY IF EXISTS "Anyone can submit squads" ON public.squad_predictions;
REVOKE INSERT, UPDATE ON public.squad_predictions FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.validate_prediction_write()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  rules CONSTANT jsonb := public.prediction_catalog();
  catalog CONSTANT jsonb := rules->'positions';
  formations CONSTANT jsonb := rules->'slots';
  catalog_id text;
  payload jsonb;
  roster jsonb;
  lineup jsonb;
  slots jsonb;
  custom jsonb;
  item jsonb;
  positions jsonb := catalog;
  names text[] := '{}';
  player_name text;
BEGIN
  IF NEW.squad_param IS NULL OR length(NEW.squad_param) NOT BETWEEN 1 AND 8192 THEN
    RAISE EXCEPTION 'Invalid prediction length';
  END IF;
  BEGIN
    payload := convert_from(decode(NEW.squad_param, 'base64'), 'UTF8')::jsonb;
  EXCEPTION WHEN data_exception THEN
    RAISE EXCEPTION 'Invalid prediction encoding';
  END;

  roster := payload->'s';
  lineup := payload->'xi';
  slots := formations->(payload->>'f');
  custom := coalesce(payload->'cp', '[]'::jsonb);
  IF slots IS NULL OR jsonb_typeof(roster) IS DISTINCT FROM 'array'
     OR jsonb_typeof(lineup) IS DISTINCT FROM 'object'
     OR jsonb_typeof(custom) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid formation or squad format';
  END IF;

  IF jsonb_array_length(roster) <> 26 OR jsonb_array_length(custom) > 26
     OR (SELECT count(DISTINCT value) FROM jsonb_array_elements(roster)
         WHERE jsonb_typeof(value) = 'string') <> 26 THEN
    RAISE EXCEPTION 'Select 26 different players';
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(custom) LOOP
    -- Match the builder's case, accent, apostrophe and whitespace handling.
    player_name := lower(trim(regexp_replace(
      translate(regexp_replace(normalize(item->>'n', NFD), U&'[\0300-\036f]', '', 'g'), '''`’', ''),
      '[[:space:]]+', ' ', 'g')));
    catalog_id := rules->'names'->>player_name;
    IF jsonb_typeof(item->'i') IS DISTINCT FROM 'string'
       OR item->>'i' !~ '^custom:[a-zA-Z0-9_-]+$'
       OR NOT (roster ? (item->>'i')) OR positions ? (item->>'i')
       OR jsonb_typeof(item->'n') IS DISTINCT FROM 'string'
       OR (catalog_id IS NOT NULL AND (
         roster ? catalog_id OR (catalog->>catalog_id = 'GK') <> (item->>'p' = 'GK')
       ))
       OR player_name = '' OR player_name = ANY(names)
       OR (item->>'p') IS DISTINCT FROM (CASE
          WHEN item->>'sp' = 'GK' THEN 'GK'
          WHEN item->>'sp' IN ('CB','LB','RB','LWB','RWB') THEN 'DEF'
          WHEN item->>'sp' IN ('CDM','CM','CAM','LM','RM') THEN 'MID'
          WHEN item->>'sp' IN ('LW','RW','ST','CF') THEN 'FWD'
          ELSE NULL END)
       OR item->>'p' IS NULL THEN
      RAISE EXCEPTION 'Invalid or duplicate custom player';
    END IF;
    names := array_append(names, player_name);
    positions := positions || jsonb_build_object(item->>'i', item->>'p');
  END LOOP;

  IF EXISTS (SELECT FROM jsonb_array_elements_text(roster) WHERE NOT (positions ? value)) THEN
    RAISE EXCEPTION 'Unknown player in squad';
  END IF;
  IF (SELECT count(*) FROM jsonb_array_elements_text(roster) WHERE positions->>value = 'GK') <> 3 THEN
    RAISE EXCEPTION 'Select exactly three goalkeepers';
  END IF;
  IF jsonb_typeof(payload->'c') IS DISTINCT FROM 'string' OR NOT (roster ? (payload->>'c')) THEN
    RAISE EXCEPTION 'Choose a captain from the squad';
  END IF;
  IF (SELECT count(*) FROM jsonb_each(lineup)) <> 11
     OR (SELECT count(DISTINCT value) FROM jsonb_each(lineup)
         WHERE slots ? key AND roster @> jsonb_build_array(value)) <> 11 THEN
    RAISE EXCEPTION 'Fill all 11 positions with different squad players';
  END IF;
  IF EXISTS (
    SELECT FROM jsonb_each_text(lineup)
    WHERE (key = 'gk') <> (positions->>value = 'GK')
  ) THEN
    RAISE EXCEPTION 'Start one goalkeeper in goal and ten outfield players';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER validate_prediction_write
BEFORE INSERT OR UPDATE OF squad_param ON public.squad_predictions
FOR EACH ROW EXECUTE FUNCTION public.validate_prediction_write();
