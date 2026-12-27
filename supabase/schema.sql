create table if not exists public.experiment_studio_collections (
  name text primary key,
  records jsonb not null default '[]'::jsonb
);
