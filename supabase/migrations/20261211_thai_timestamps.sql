-- ========================================================
-- CONVERT TIMESTAMPS TO THAILAND TIME (Asia/Bangkok, UTC+7)
-- ========================================================
-- Idempotent: only converts columns that are still `timestamp with time zone`
-- so re-running never double-shifts existing data.

do $$
begin
  -- 1. public.entries (created_at, updated_at)
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'entries'
      and column_name = 'created_at' and data_type = 'timestamp with time zone'
  ) then
    alter table public.entries
      alter column created_at type timestamp without time zone using (created_at at time zone 'Asia/Bangkok');
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'entries'
      and column_name = 'updated_at' and data_type = 'timestamp with time zone'
  ) then
    alter table public.entries
      alter column updated_at type timestamp without time zone using (updated_at at time zone 'Asia/Bangkok');
  end if;

  alter table public.entries
    alter column created_at set default (now() at time zone 'Asia/Bangkok'),
    alter column updated_at set default (now() at time zone 'Asia/Bangkok');

  -- 2. public.fuel_settings (updated_at)
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'fuel_settings'
      and column_name = 'updated_at' and data_type = 'timestamp with time zone'
  ) then
    alter table public.fuel_settings
      alter column updated_at type timestamp without time zone using (updated_at at time zone 'Asia/Bangkok');
  end if;

  alter table public.fuel_settings
    alter column updated_at set default (now() at time zone 'Asia/Bangkok');

  -- 3. public.bot_settings (updated_at)
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'bot_settings'
      and column_name = 'updated_at' and data_type = 'timestamp with time zone'
  ) then
    alter table public.bot_settings
      alter column updated_at type timestamp without time zone using (updated_at at time zone 'Asia/Bangkok');
  end if;

  alter table public.bot_settings
    alter column updated_at set default (now() at time zone 'Asia/Bangkok');

  -- 4. public.app_admins (created_at)
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'app_admins'
      and column_name = 'created_at' and data_type = 'timestamp with time zone'
  ) then
    alter table public.app_admins
      alter column created_at type timestamp without time zone using (created_at at time zone 'Asia/Bangkok');
  end if;

  alter table public.app_admins
    alter column created_at set default (now() at time zone 'Asia/Bangkok');
end
$$;

-- Trigger function to automatically stamp updated_at in Thailand time on UPDATE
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

create or replace trigger trg_bot_settings_set_updated_at_bangkok
  before update on public.bot_settings
  for each row
  execute function public.set_updated_at_bangkok();
