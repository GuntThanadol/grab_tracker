-- ========================================================
-- GRAB SMART TRACKER — PUBLIC MULTI-USER SUPABASE SCHEMA
-- ========================================================
-- Run this SQL once in a NEW free Supabase project dedicated to
-- the public multi-user deployment (NEXT_PUBLIC_APP_MODE=public).
-- Every table is strictly isolated per authenticated user via RLS.

-- Enable UUID extension
create extension if not exists "uuid-ossp";

-- 1. ENTRIES TABLE (Per-User Daily Driver Records)
create table if not exists public.entries (
    id text primary key,
    user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
    date date not null,
    grab numeric(10,2) default 0,
    tip numeric(10,2) default 0,
    tip_system numeric(10,2) default 0,
    trips integer,
    odometer numeric(10,1),
    distance numeric(10,2),
    oil numeric(10,2) default 0,
    oil_real numeric(10,2) default 0,
    credit numeric(10,2) default 0,
    withdraw numeric(10,2) default 0,
    hours numeric(5,2),
    note text default '',
    created_at timestamp default (now() at time zone 'Asia/Bangkok'),
    updated_at timestamp default (now() at time zone 'Asia/Bangkok'),
    constraint entries_user_date_unique unique (user_id, date)
);

-- Index for fast per-user date range queries
create index if not exists idx_entries_user_date on public.entries(user_id, date desc);

-- 2. FUEL SETTINGS TABLE (Per-User Vehicle & Fuel Config)
create table if not exists public.fuel_settings (
    user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
    brand text not null default 'bcp',
    fuel_type text not null default 'gasohol_95',
    rate_km_per_l numeric(5,2) not null default 50.0,
    manual_price numeric(6,2),
    last_fetched_price numeric(6,2) not null default 39.09,
    last_fetched_date text not null default '',
    updated_at timestamp default (now() at time zone 'Asia/Bangkok')
);

-- 3. ENABLE REALTIME
alter publication supabase_realtime add table public.entries;
alter publication supabase_realtime add table public.fuel_settings;

-- 4. STRICT PER-USER ROW LEVEL SECURITY (RLS)
alter table public.entries enable row level security;
alter table public.fuel_settings enable row level security;

revoke all on public.entries from anon;
revoke all on public.fuel_settings from anon;

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.entries to authenticated;
grant select, insert, update, delete on public.fuel_settings to authenticated;

drop policy if exists "Users can view their own entries" on public.entries;
drop policy if exists "Users can insert their own entries" on public.entries;
drop policy if exists "Users can update their own entries" on public.entries;
drop policy if exists "Users can delete their own entries" on public.entries;

create policy "Users can view their own entries"
on public.entries for select to authenticated
using (user_id = auth.uid());

create policy "Users can insert their own entries"
on public.entries for insert to authenticated
with check (user_id = auth.uid());

create policy "Users can update their own entries"
on public.entries for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

create policy "Users can delete their own entries"
on public.entries for delete to authenticated
using (user_id = auth.uid());

drop policy if exists "Users can view their own fuel settings" on public.fuel_settings;
drop policy if exists "Users can insert their own fuel settings" on public.fuel_settings;
drop policy if exists "Users can update their own fuel settings" on public.fuel_settings;
drop policy if exists "Users can delete their own fuel settings" on public.fuel_settings;

create policy "Users can view their own fuel settings"
on public.fuel_settings for select to authenticated
using (user_id = auth.uid());

create policy "Users can insert their own fuel settings"
on public.fuel_settings for insert to authenticated
with check (user_id = auth.uid());

create policy "Users can update their own fuel settings"
on public.fuel_settings for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

create policy "Users can delete their own fuel settings"
on public.fuel_settings for delete to authenticated
using (user_id = auth.uid());

-- 5. THAILAND TIME (Asia/Bangkok) UPDATED_AT TRIGGERS
create or replace function public.set_updated_at_bangkok()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := (now() at time zone 'Asia/Bangkok');
  return new;
end;
$$;

create or replace trigger trg_entries_set_updated_at_bangkok
  before update on public.entries
  for each row
  execute function public.set_updated_at_bangkok();

create or replace trigger trg_fuel_settings_set_updated_at_bangkok
  before update on public.fuel_settings
  for each row
  execute function public.set_updated_at_bangkok();
