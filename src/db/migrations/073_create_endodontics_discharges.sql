-- One immutable discharge and optional planned return per closed treatment report.
CREATE TABLE endodontics_treatment_discharges (
  draft_id BIGINT PRIMARY KEY REFERENCES endodontics_treatment_reports(draft_id) ON DELETE RESTRICT,
  discharge_date DATE NOT NULL,
  return_date DATE,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  teacher_habilitation_id UUID NOT NULL REFERENCES teacher_academic_habilitations(id) ON DELETE RESTRICT,
  CONSTRAINT endodontics_treatment_discharge_return_date CHECK (return_date IS NULL OR return_date >= discharge_date)
);

CREATE FUNCTION guard_endodontics_treatment_discharge() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE report_status TEXT;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'endodontics treatment discharges are immutable' USING ERRCODE = '23514';
  END IF;
  SELECT status INTO report_status FROM endodontics_treatment_reports WHERE draft_id = NEW.draft_id FOR UPDATE;
  IF NOT FOUND OR report_status <> 'closed' THEN
    RAISE EXCEPTION 'endodontics treatment discharge requires a closed report' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER endodontics_treatment_discharge_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON endodontics_treatment_discharges
  FOR EACH ROW EXECUTE FUNCTION guard_endodontics_treatment_discharge();
