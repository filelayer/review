create table documents (
  id uuid primary key,
  url text not null,
  folder uuid not null references organizations(id)
);
