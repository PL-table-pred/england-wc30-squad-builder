-- Keep public writes behind submit_squad_prediction (submission lock and deduplication).
DROP POLICY IF EXISTS "Anyone can submit squads" ON public.squad_predictions;
REVOKE INSERT, UPDATE ON public.squad_predictions FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.validate_prediction_write()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  -- Snapshots of PLAYERS and FORMATION_SLOTS. Update in a new migration when these change.
  catalog CONSTANT jsonb := $pool${
  "gk-trafford": "GK",
  "gk-beadle": "GK",
  "gk-ramsdale": "GK",
  "gk-henderson": "GK",
  "gk-pickford": "GK",
  "gk-woodman": "GK",
  "gk-sharman-lowe": "GK",
  "gk-simkin": "GK",
  "gk-setford": "GK",
  "gk-bernal": "GK",
  "gk-hooper": "GK",
  "gk-moody": "GK",
  "def-guehi": "DEF",
  "def-colwill": "DEF",
  "def-quansah": "DEF",
  "def-stones": "DEF",
  "def-konsa": "DEF",
  "def-chalobah": "DEF",
  "def-cresswell": "DEF",
  "def-anderson": "DEF",
  "def-livramento": "DEF",
  "def-james": "DEF",
  "def-alexander-arnold": "DEF",
  "def-white": "DEF",
  "def-lewis": "DEF",
  "def-shaw": "DEF",
  "def-hall": "DEF",
  "def-lewis-skelly": "DEF",
  "def-gilchrist": "DEF",
  "def-oreilly": "DEF",
  "def-trippier": "DEF",
  "def-wan-bissaka": "DEF",
  "def-harwood-bellis": "DEF",
  "def-spence": "DEF",
  "def-edwards": "DEF",
  "def-egan-riley": "DEF",
  "def-norton-cuffy": "DEF",
  "def-acheampong": "DEF",
  "def-alleyne": "DEF",
  "def-nelson": "DEF",
  "def-phillips": "DEF",
  "def-small": "DEF",
  "def-benamar": "DEF",
  "def-braithwaite": "DEF",
  "def-emenalo": "DEF",
  "def-hardy": "DEF",
  "def-headley": "DEF",
  "def-helafu": "DEF",
  "def-kukonki": "DEF",
  "def-mills": "DEF",
  "mid-bellingham": "MID",
  "mid-rice": "MID",
  "mid-foden": "MID",
  "mid-palmer": "MID",
  "mid-mainoo": "MID",
  "mid-wharton": "MID",
  "mid-gallagher": "MID",
  "mid-elliott": "MID",
  "mid-gibbs-white": "MID",
  "mid-eze": "MID",
  "mid-jones": "MID",
  "mid-anderson": "MID",
  "mid-maddison": "MID",
  "mid-bellingham-jobe": "MID",
  "mid-cook": "MID",
  "mid-henderson": "MID",
  "mid-gray": "MID",
  "mid-nwaneri": "MID",
  "mid-alex-scott": "MID",
  "mid-mount": "MID",
  "mid-phillips": "MID",
  "mid-hackney": "MID",
  "mid-hinshelwood": "MID",
  "mid-morton": "MID",
  "mid-fisher": "MID",
  "mid-peck": "MID",
  "mid-gorman": "MID",
  "mid-howell": "MID",
  "mid-ibrahim": "MID",
  "mid-miles": "MID",
  "mid-page": "MID",
  "mid-walsh": "MID",
  "fwd-saka": "FWD",
  "fwd-madueke": "FWD",
  "fwd-gordon": "FWD",
  "fwd-bowen": "FWD",
  "fwd-watkins": "FWD",
  "fwd-kane": "FWD",
  "fwd-toney": "FWD",
  "fwd-solanke": "FWD",
  "fwd-delap": "FWD",
  "fwd-gittens": "FWD",
  "fwd-scarlett": "FWD",
  "fwd-lankshear": "FWD",
  "fwd-wilson": "FWD",
  "fwd-barnes": "FWD",
  "fwd-amo-ameyaw": "FWD",
  "fwd-sterling": "FWD",
  "fwd-rashford": "FWD",
  "fwd-nketiah": "FWD",
  "fwd-broja": "FWD",
  "fwd-hutchinson": "FWD",
  "fwd-iling-jnr": "FWD",
  "fwd-mcatee": "FWD",
  "fwd-rowe": "FWD",
  "fwd-stansfield": "FWD",
  "fwd-dibling": "FWD",
  "fwd-esse": "FWD",
  "fwd-george": "FWD",
  "fwd-king": "FWD",
  "fwd-mubama": "FWD",
  "fwd-fellows": "FWD",
  "fwd-ezenwata": "FWD",
  "fwd-heskey": "FWD",
  "fwd-mcaidoo": "FWD",
  "fwd-monga": "FWD",
  "fwd-rodriguez": "FWD",
  "fwd-thompson": "FWD"
}$pool$;
  formations CONSTANT jsonb := $slots${
  "3-4-3": [
    "gk",
    "cb1",
    "cb2",
    "cb3",
    "lwb",
    "cm1",
    "cm2",
    "rwb",
    "lw",
    "st",
    "rw"
  ],
  "3-4-2-1": [
    "gk",
    "cb1",
    "cb2",
    "cb3",
    "lwb",
    "cm1",
    "cm2",
    "rwb",
    "lf",
    "rf",
    "st"
  ],
  "3-5-2": [
    "gk",
    "cb1",
    "cb2",
    "cb3",
    "lwb",
    "cm1",
    "cm2",
    "cm3",
    "rwb",
    "st1",
    "st2"
  ],
  "4-4-2": [
    "gk",
    "lb",
    "cb1",
    "cb2",
    "rb",
    "lm",
    "cm1",
    "cm2",
    "rm",
    "st1",
    "st2"
  ],
  "4-5-1": [
    "gk",
    "lb",
    "cb1",
    "cb2",
    "rb",
    "lm",
    "cm1",
    "cm2",
    "cm3",
    "rm",
    "st"
  ],
  "4-3-3": [
    "gk",
    "lb",
    "cb1",
    "cb2",
    "rb",
    "cm1",
    "cm2",
    "cm3",
    "lw",
    "st",
    "rw"
  ],
  "4-2-3-1": [
    "gk",
    "lb",
    "cb1",
    "cb2",
    "rb",
    "cdm1",
    "cdm2",
    "lam",
    "cam",
    "ram",
    "st"
  ],
  "4-1-4-1": [
    "gk",
    "lb",
    "cb1",
    "cb2",
    "rb",
    "cdm",
    "lm",
    "cm1",
    "cm2",
    "rm",
    "st"
  ],
  "4-3-1-2": [
    "gk",
    "lb",
    "cb1",
    "cb2",
    "rb",
    "cm1",
    "cm2",
    "cm3",
    "cam",
    "st1",
    "st2"
  ],
  "5-4-1": [
    "gk",
    "lwb",
    "cb1",
    "cb2",
    "cb3",
    "rwb",
    "lm",
    "cm1",
    "cm2",
    "rm",
    "st"
  ],
  "5-3-2": [
    "gk",
    "lwb",
    "cb1",
    "cb2",
    "cb3",
    "rwb",
    "cm1",
    "cm2",
    "cm3",
    "st1",
    "st2"
  ],
  "5-2-3": [
    "gk",
    "lwb",
    "cb1",
    "cb2",
    "cb3",
    "rwb",
    "cm1",
    "cm2",
    "lw",
    "st",
    "rw"
  ]
}$slots$;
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
    player_name := lower(trim(regexp_replace(item->>'n', '[[:space:]]+', ' ', 'g')));
    IF jsonb_typeof(item->'i') IS DISTINCT FROM 'string'
       OR item->>'i' !~ '^custom:[a-zA-Z0-9_-]+$'
       OR NOT (roster ? (item->>'i')) OR positions ? (item->>'i')
       OR jsonb_typeof(item->'n') IS DISTINCT FROM 'string'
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
  RETURN NEW;
END;
$$;

CREATE TRIGGER validate_prediction_write
BEFORE INSERT OR UPDATE OF squad_param ON public.squad_predictions
FOR EACH ROW EXECUTE FUNCTION public.validate_prediction_write();
