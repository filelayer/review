create table if not exists public.files (
  id uuid primary key default gen_random_uuid(),
  storage_key text not null,
  name text not null,
  size_bytes bigint not null,
  created_at timestamptz not null default now()
);
