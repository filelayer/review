create table files (
  id uuid primary key,
  storage_key text not null,
  storage_account text not null,
  namespace text not null
);
