-- One immutable teacher approval per existing visit; approvals remain separate from append-only attendance.
ALTER TABLE endodontics_treatment_attendance
  ADD CONSTRAINT endodontics_treatment_attendance_draft_id_id_unique UNIQUE (draft_id, id);

CREATE TABLE endodontics_treatment_attendance_approvals (
  attendance_id BIGINT PRIMARY KEY,
  draft_id BIGINT NOT NULL REFERENCES endodontics_treatment_reports(draft_id) ON DELETE RESTRICT,
  approved_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  approved_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  teacher_habilitation_id UUID NOT NULL REFERENCES teacher_academic_habilitations(id) ON DELETE RESTRICT,
  CONSTRAINT endodontics_treatment_attendance_approval_visit_fk
    FOREIGN KEY (draft_id, attendance_id)
    REFERENCES endodontics_treatment_attendance(draft_id, id) ON DELETE RESTRICT
);

CREATE FUNCTION guard_endodontics_treatment_attendance_approval() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  origin_subject UUID;
  origin_group UUID;
  report_status TEXT;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'endodontics treatment attendance approvals are immutable' USING ERRCODE = '23514';
  END IF;

  SELECT origin_subject_id, origin_group_id INTO origin_subject, origin_group
  FROM endodontics_drafts WHERE id = NEW.draft_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'attendance approval draft does not exist' USING ERRCODE = '23514';
  END IF;

  PERFORM 1 FROM teacher_academic_habilitations th
  JOIN teachers t ON t.id = th.teacher_id
  WHERE th.id = NEW.teacher_habilitation_id AND t.user_id = NEW.approved_by
    AND th.subject_id = origin_subject AND th.academic_group_id = origin_group AND th.revoked_at IS NULL
  FOR UPDATE OF th;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'attendance approval requires the active origin teacher context' USING ERRCODE = '23514';
  END IF;

  PERFORM 1 FROM endodontics_drafts WHERE id = NEW.draft_id FOR UPDATE;
  SELECT status INTO report_status FROM endodontics_treatment_reports WHERE draft_id = NEW.draft_id FOR UPDATE;
  IF NOT FOUND OR report_status <> 'draft' THEN
    RAISE EXCEPTION 'attendance approval requires an open treatment report' USING ERRCODE = '23514';
  END IF;

  NEW.approved_at := clock_timestamp();
  RETURN NEW;
END;
$$;

CREATE TRIGGER endodontics_treatment_attendance_approval_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON endodontics_treatment_attendance_approvals
  FOR EACH ROW EXECUTE FUNCTION guard_endodontics_treatment_attendance_approval();
