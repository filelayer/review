create table uploads (
  id uuid primary key,
  path text not null
);
alter table uploads add column tenant_id uuid not null;
