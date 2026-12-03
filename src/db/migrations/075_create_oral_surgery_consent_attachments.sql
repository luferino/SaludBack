-- Optional binary copy, separate from the immutable paper-consent declaration.
CREATE TABLE oral_surgery_consent_attachments (
    consent_declaration_id BIGINT PRIMARY KEY REFERENCES oral_surgery_consent_declarations(id),
    pdf BYTEA NOT NULL CHECK (octet_length(pdf) BETWEEN 1 AND 5242880),
    uploaded_by UUID NOT NULL REFERENCES users(id),
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
