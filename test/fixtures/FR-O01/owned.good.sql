create table attachments (
  id uuid primary key,
  workspace_id uuid not null references workspaces(id),
  uploaded_by uuid not null,
  object_key text not null,
  mime_type text
);
