CREATE TABLE endodontics_draft_create_keys (
  actor_id uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  payload_hash char(64) NOT NULL,
  draft_id bigint NOT NULL REFERENCES endodontics_drafts(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (actor_id, idempotency_key)
);
