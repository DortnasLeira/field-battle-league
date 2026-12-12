alter table public.venues add column if not exists amenities text[] not null default array[]::text[];
