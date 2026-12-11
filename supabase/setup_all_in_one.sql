-- ========================================================
-- GRAB TRACKER SUPABASE SCHEMA
-- ========================================================

-- Enable UUID extension
create extension if not exists "uuid-ossp";

-- 1. ENTRIES TABLE (Daily Driver Records)
create table if not exists public.entries (
    id text primary key,
    date date not null unique,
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
    updated_at timestamp default (now() at time zone 'Asia/Bangkok')
);

-- Index for fast date range queries
create index if not exists idx_entries_date on public.entries(date desc);

-- 2. FUEL SETTINGS TABLE
create table if not exists public.fuel_settings (
    id int primary key default 1,
    brand text default 'bcp',
    fuel_type text default 'gasohol_95',
    rate_km_per_l numeric(5,2) default 71.4,
    manual_price numeric(6,2),
    last_fetched_price numeric(6,2) default 39.09,
    last_fetched_date text default '',
    updated_at timestamp default (now() at time zone 'Asia/Bangkok'),
    constraint single_row check (id = 1)
);

-- Insert default fuel settings if not present
insert into public.fuel_settings (id, brand, fuel_type, rate_km_per_l, last_fetched_price)
values (1, 'bcp', 'gasohol_95', 71.4, 39.09)
on conflict (id) do nothing;

-- 3. ENABLE REALTIME
alter publication supabase_realtime add table public.entries;
alter publication supabase_realtime add table public.fuel_settings;

-- 4. ROW LEVEL SECURITY (RLS)
alter table public.entries enable row level security;
alter table public.fuel_settings enable row level security;

create table if not exists public.app_admins (
    user_id uuid primary key references auth.users(id) on delete cascade,
    created_at timestamp not null default (now() at time zone 'Asia/Bangkok')
);
alter table public.app_admins enable row level security;

create or replace function public.is_app_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.app_admins where user_id = auth.uid()); $$;
revoke all on function public.is_app_admin() from public;
grant execute on function public.is_app_admin() to authenticated;

drop policy if exists "Allow all access to entries" on public.entries;
drop policy if exists "Allow all access to fuel_settings" on public.fuel_settings;
drop policy if exists "Authenticated users can read entries" on public.entries;
drop policy if exists "Admins can manage entries" on public.entries;
drop policy if exists "Authenticated users can read fuel settings" on public.fuel_settings;
drop policy if exists "Admins can manage fuel settings" on public.fuel_settings;
drop policy if exists "Users can read their own admin role" on public.app_admins;

create policy "Authenticated users can read entries" on public.entries for select to authenticated using (true);
create policy "Admins can manage entries" on public.entries for all to authenticated using (public.is_app_admin()) with check (public.is_app_admin());
create policy "Authenticated users can read fuel settings" on public.fuel_settings for select to authenticated using (true);
create policy "Admins can manage fuel settings" on public.fuel_settings for all to authenticated using (public.is_app_admin()) with check (public.is_app_admin());
create policy "Users can read their own admin role" on public.app_admins for select to authenticated using (user_id = auth.uid());

-- Thailand time (Asia/Bangkok) updated_at triggers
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


-- ========================================================
-- ========================================================
-- GRAB TRACKER - SEED 150 HISTORICAL ROWS (21 APR - 17 SEP 2026)
-- ========================================================

insert into public.entries (id, date, grab, tip, distance, oil, oil_real, credit, withdraw, hours, note)
values
  ('1783152110458lh8a', '2026-04-21', 42, 0, 36.5, 20, 0, 0, 0, null, 'วิ่งส่งคน 1 งาน'),
  ('1783152110458yyeu', '2026-04-22', 301.79, 0, 73.1, 40, 0, 0, 0, null, ''),
  ('178315211045826px', '2026-04-23', 348.99, 0, 73.1, 40, 0, 0, 500, null, ''),
  ('1783152110458qvlr', '2026-04-24', 473.88, 0, 73.1, 40, 0, 0, 500, null, ''),
  ('1783152110458rgk5', '2026-04-25', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1783152110458t01d', '2026-04-26', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('17831521104583bch', '2026-04-27', 435.52, 0, 73.1, 40, 0, 0, 185, null, ''),
  ('1783152110458hczn', '2026-04-28', 355.85, 0, 73.1, 40, 0, 0, 356, null, ''),
  ('1783152110458je3x', '2026-04-29', 400.18, 0, 73.1, 40, 0, 0, 400, null, ''),
  ('1783152110458gcwh', '2026-04-30', 504.36, 0, 73.1, 40, 0, 0, 504, null, ''),
  ('1783152110458xa1b', '2026-05-01', 472.01, 0, 73.1, 40, 0, 0, 0, null, ''),
  ('1783152110458lsrr', '2026-05-02', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1783152110458e8bp', '2026-05-03', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1783152110458wd0p', '2026-05-04', 486.58, 0, 73.1, 40, 0, 0, 335, null, ''),
  ('1783152110458kwe8', '2026-05-05', 283.93, 0, 73.1, 40, 0, 0, 304, null, ''),
  ('1783152110458gwp7', '2026-05-06', 376.11, 0, 73.1, 40, 0, 0, 376, null, ''),
  ('1783152110458c6la', '2026-05-07', 446.69, 0, 73.1, 40, 0, 0, 204, null, ''),
  ('1783152110458ysz6', '2026-05-08', 390.27, 0, 73.1, 40, 0, 0, 351, null, ''),
  ('1783152110458qt5d', '2026-05-09', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1783152110458oc7l', '2026-05-10', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1783152110458xtuf', '2026-05-11', 455.3, 0, 73.1, 40, 0, 0, 455, null, ''),
  ('1783152110458cdrr', '2026-05-12', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1783152110458j7tc', '2026-05-13', 627.65, 0, 73.1, 40, 120, 0, 601, null, ''),
  ('1783152110458gcy4', '2026-05-14', 333.78, 0, 73.1, 40, 0, 230, 360, null, ''),
  ('1783152110458ldwt', '2026-05-15', 315.64, 0, 51.1, 28, 0, 0, 316, null, ''),
  ('17831521104586mkh', '2026-05-16', 0, 0, null, 0, 170, 0, 0, null, ''),
  ('1783152110458tedv', '2026-05-17', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1783152110458bdpu', '2026-05-18', 353.07, 31, 56.6, 31, 0, 0, 384, null, ''),
  ('1783152110458z6jx', '2026-05-19', 343.51, 0, 53, 29, 0, 0, 345, null, ''),
  ('1783152110459g0vv', '2026-05-20', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1783152110459bd2l', '2026-05-21', 442.66, 3, 66.5, 36.4, 0, 667, 443, null, ''),
  ('178315211045971ln', '2026-05-22', 388.72, 0, 59.7, 32.7, 100, 0, 388, null, ''),
  ('1783152110459tiar', '2026-05-23', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1783152110459juc0', '2026-05-24', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1783152110459ktc3', '2026-05-25', 492.06, 1, 77, 42.13, 130, 553, 437, null, ''),
  ('1783152110459aeyb', '2026-05-26', 436.42, 4, 64, 35.05, 0, 109, 436, null, ''),
  ('1783152110459f8p5', '2026-05-27', 335.05, 0, 57.8, 31.64, 0, 250, 335, null, ''),
  ('1783152110459iq3k', '2026-05-28', 554.74, 0, 79.2, 43.37, 100, 537, 349, null, 'อินเพชร 25.80 บาท'),
  ('178315211045978c7', '2026-05-29', 337.9, 0, 43.4, 23.76, 0, 100, 364, null, ''),
  ('1783152110459n11c', '2026-05-30', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('178315211045920c3', '2026-05-31', 0, 0, null, 0, 140, 0, 0, null, ''),
  ('1783152110459d92n', '2026-06-01', 466.31, 0, 69.1, 37.85, 0, 232, 440, null, 'อินพิเศษ 26.19 บาท'),
  ('1783152110459e0kf', '2026-06-02', 325.66, 0, 63.8, 34.91, 0, 0, 352, null, ''),
  ('1783152110459xjos', '2026-06-03', 381.12, 2, 55, 30.1, 100, 787, 320, null, ''),
  ('1783152110459f2wx', '2026-06-04', 347.21, 0, 42.1, 23.04, 0, 96, 347, null, ''),
  ('1783152110459vbfa', '2026-06-05', 319.87, 0, 42.5, 23.28, 0, 201, 320, null, ''),
  ('17831521104596n0x', '2026-06-06', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1783152110459d19i', '2026-06-07', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1783152110459w856', '2026-06-08', 328.96, 0, 65.5, 35.85, 0, 0, 329, null, ''),
  ('1783152110459v1fl', '2026-06-09', 337.54, 0, 49.1, 26.86, 150, 123, 337, null, ''),
  ('1783152110459j3iu', '2026-06-10', 441.48, 6, 71.7, 39.24, 0, 300, 0, null, ''),
  ('17831521104597hr2', '2026-06-11', 408.48, 0, 58, 31.75, 0, 300, 281, null, ''),
  ('1783152110459ieyi', '2026-06-12', 252.38, 0, 47.4, 25.96, 0, 300, 253, null, ''),
  ('1783152110459lo4x', '2026-06-13', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1783152110459fu7z', '2026-06-14', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1783152110459pha9', '2026-06-15', 552.62, 0, 81.7, 44.73, 100, 300, 450, null, ''),
  ('1783152110459jzym', '2026-06-16', 424.59, 0, 54.7, 29.92, 0, 0, 382, null, 'อินพิเศษ 43.65 บาท'),
  ('1783152110459d1u2', '2026-06-17', 403.42, 0, 46.2, 25.27, 120, 198, 447, null, ''),
  ('1783152110459jlay', '2026-06-18', 438.99, 0, 68.3, 37.41, 0, 0, 439, null, ''),
  ('1783152110459d4pg', '2026-06-19', 421.97, 0, 54.6, 29.9, 0, 0, 422, null, ''),
  ('1783152110459sdqp', '2026-06-20', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('17831521104599hvy', '2026-06-21', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1783152110459w40j', '2026-06-22', 338.6, 0, 51.7, 28.31, 120, 137, 339, null, ''),
  ('1783152110459nlwh', '2026-06-23', 283.47, 9, 47.3, 25.9, 0, 300, 235, null, ''),
  ('178315211045965p6', '2026-06-24', 522.42, 0, 56.1, 30.74, 0, 440, 339, null, 'อินเพชร 25.51 บาท'),
  ('17831521104596r1i', '2026-06-25', 290.47, 0, 54.6, 29.87, 0, 300, 316, null, ''),
  ('1783152110459x560', '2026-06-26', 348.81, 20, 38.4, 21, 120, 0, 469, null, ''),
  ('1783489179537x3as', '2026-06-27', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1783489186149q223', '2026-06-28', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1783152110459qbl1', '2026-06-29', 162.88, 0, 41.3, 22.6, 0, 120, 0, null, 'ขาดงาน'),
  ('1783152110459so43', '2026-06-30', 466.64, 0, 57, 31.23, 0, 223, 437, null, 'อินพิเศษ 29.1 บาท'),
  ('17831521104590pux', '2026-07-01', 460.66, 14, 45.2, 24.73, 0, 543, 268, null, 'อินพิเศษ 53.35 บาท'),
  ('17834890059078tl8', '2026-07-02', 0, 0, null, 0, 0, 0, 0, null, '**หยุดยาว**'),
  ('1783489014480ld7i', '2026-07-03', 0, 0, null, 0, 0, 0, 0, null, '-'),
  ('1783152150960xnga', '2026-07-04', 0, 0, null, 0, 0, 0, 0, null, '-'),
  ('1783489020333lztr', '2026-07-05', 0, 0, null, 0, 0, 0, 0, null, '-'),
  ('1783489027114j9hr', '2026-07-06', 0, 0, null, 0, 0, 0, 0, null, '-'),
  ('1783489033935too3', '2026-07-07', 0, 0, null, 0, 0, 0, 0, null, '-'),
  ('1783489041588vuqe', '2026-07-08', 0, 0, null, 0, 0, 0, 0, null, '-'),
  ('17834894426158nt4', '2026-07-09', 0, 0, null, 0, 0, 0, 0, null, '-'),
  ('1783489450596phay', '2026-07-10', 0, 0, null, 0, 0, 0, 0, null, '-'),
  ('17834894576498x8g', '2026-07-11', 0, 0, null, 0, 0, 0, 0, null, '-'),
  ('1783954973809b44r', '2026-07-12', 0, 0, null, 0, 0, 0, 0, null, '-'),
  ('178395515318881tz', '2026-07-13', 304.66, 0, 44.8, 24.51, 0, 0, 358, null, ''),
  ('17840155742152tsa', '2026-07-14', 209, 15, 43.7, 23.93, 0, 105, 210, null, 'ขาดงาน'),
  ('1784105719201ciqc', '2026-07-15', 329.2, 0, 63.9, 35, 120, 0, 329, null, ''),
  ('17841903813724j1r', '2026-07-16', 360.84, 10, 47.2, 25.86, 0, 236, 371, null, ''),
  ('178428192496265pc', '2026-07-17', 388.87, 0, 55.5, 30.36, 0, 0, 389, null, ''),
  ('1784438170276vzhp', '2026-07-18', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1784438263492p9ak', '2026-07-19', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1784438404848hmzp', '2026-07-20', 425.7, 0, 45.6, 24.94, 0, 0, 425, null, ''),
  ('1784617476826hnib', '2026-07-21', 329.84, 40, 37.7, 20.63, 0, 100, 330, null, ''),
  ('17847168678428zt4', '2026-07-22', 310.42, 10, 36.3, 19.89, 0, 150, 321, null, ''),
  ('1784795241375zjio', '2026-07-23', 370.42, 10, 47.4, 25.94, 0, 0, 380, null, ''),
  ('1784890862586ac2h', '2026-07-24', 376.27, 10, 32.9, 18.01, 0, 200, 386, null, ''),
  ('1784966628693rzjd', '2026-07-25', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1784966642071x1ux', '2026-07-26', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1785145930283nh0l', '2026-07-27', 355.48, 23, 52.2, 28.57, 0, 200, 366, null, ''),
  ('17852259684234dy7', '2026-07-28', 185.82, 0, 36.8, 20.14, 0, 0, 186, 2, 'ไม่ได้จองรอบ'),
  ('1785321243978dm76', '2026-07-29', 331.57, 0, 47.6, 26.05, 0, 150, 331, null, ''),
  ('178548297123732sd', '2026-07-30', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1785483053386k2ke', '2026-07-31', 319.54, 20, 35.5, 19.42, 120, 0, 299, 2.5, 'อินพิเศษ 20.37'),
  ('1785597192351dlnr', '2026-08-01', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1785676338956d550', '2026-08-02', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('178575160023237u0', '2026-08-03', 504.13, 0, 58.8, 32.17, 0, 0, 475, 4, 'อินพิเศษ 26.19 อินเพชร 23.76'),
  ('1785853875079t3ag', '2026-08-04', 388.11, 0, 51.4, 28.16, 0, 150, 438, null, ''),
  ('1785923022394h1w5', '2026-08-05', 414.84, 0, 64.9, 35.51, 0, 100, 328, null, ''),
  ('1786031608930901y', '2026-08-06', 380.18, 0, 46.6, 25.49, 120, 100, 380, null, ''),
  ('1786263462964q9cp', '2026-08-07', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1786263478046s42e', '2026-08-08', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1786263484458w7w6', '2026-08-09', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1786362913855nbj1', '2026-08-10', 294.36, 0, 33.6, 18.37, 0, 140, 294, null, ''),
  ('1786447557458sg47', '2026-08-11', 332.76, 35, 58.4, 31.95, 0, 0, 348, null, 'ขาดงาน'),
  ('17869513010429lbt', '2026-08-12', 0, 0, null, 0, 0, 0, 0, null, 'หยุดยาว'),
  ('1786951311510xvbq', '2026-08-13', 0, 0, null, 0, 0, 0, 0, null, '-'),
  ('17869513187874l7z', '2026-08-14', 0, 0, null, 0, 0, 0, 0, null, '-'),
  ('1786951323529z2nt', '2026-08-15', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1786951329134arp6', '2026-08-16', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1786951242268b7fz', '2026-08-17', 329.24, 0, 37.5, 20.54, 120, 0, 329, 2.5, ''),
  ('1787043427354hoan', '2026-08-18', 417.4, 0, 37.9, 20.74, 0, 100, 418, 3, ''),
  ('17871240349444iqx', '2026-08-19', 240.7, 0, 40.9, 22.39, 0, 100, 240, 3, 'ขาดงาน'),
  ('1787237995752cw0x', '2026-08-20', 299.11, 35, 43.1, 23.58, 0, 0, 335, 3, ''),
  ('17873065070213z3n', '2026-08-21', 330.24, 0, 42, 23.01, 0, 0, 330, 2.5, ''),
  ('17876534327608blh', '2026-08-22', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1787653449225cuin', '2026-08-23', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1787653458118fcg0', '2026-08-24', 0, 0, null, 0, 0, 0, 0, null, '-'),
  ('1787653617440h0xw', '2026-08-25', 336.81, 0, 44.5, 24.37, 120, 200, 337, 3, ''),
  ('1787739454631wgto', '2026-08-26', 316.54, 0, 42, 23, 0, 0, 316, 3, ''),
  ('1787834577348gxjo', '2026-08-27', 339.2, 10, 52.6, 28.81, 0, 0, 349, 3.5, ''),
  ('1787903529698s8kn', '2026-08-28', 394.24, 0, 51.8, 28.38, 0, 250, 0, 3.5, 'อินพิเศษ 23.28'),
  ('1788169962974o0py', '2026-08-29', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1788169974304yik3', '2026-08-30', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1788170141536c013', '2026-08-31', 462.07, 0, 44.8, 24.53, 120, 0, 430, 3, 'อินพิเศษ 32.01'),
  ('17882570961036f35', '2026-09-01', 384.16, 3, 41.5, 22.73, 0, 250, 384, 3, 'อินพิเศษ 32.01'),
  ('1788260587002768i', '2026-09-02', 379.39, 10, 46.2, 25.27, 0, 0, 421, 3, ''),
  ('17884238876275zp2', '2026-09-03', 357.63, 0, 39.1, 21.41, 0, 0, 358, 3, ''),
  ('178851561386732kv', '2026-09-04', 379.97, 10, 48, 26.27, 0, 300, 390, 4, ''),
  ('17887609953592vy5', '2026-09-05', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1788761010887utc2', '2026-09-06', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('1788761038244nk50', '2026-09-07', 0, 0, null, 0, 0, 0, 0, null, '-หยุด-'),
  ('1788941548543svqq', '2026-09-08', 0, 0, null, 0, 0, 0, 0, null, 'หยุด'),
  ('1788941559602es72', '2026-09-09', 0, 0, null, 0, 0, 0, 0, null, 'หยุด'),
  ('17889415688068q0j', '2026-09-10', 0, 0, null, 0, 0, 0, 0, null, 'หยุด'),
  ('1788941583256br0r', '2026-09-11', 0, 0, null, 0, 0, 0, 0, null, 'หยุด'),
  ('1789455621943vyf2', '2026-09-12', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('17894556367418fg8', '2026-09-13', 0, 0, null, 0, 0, 0, 0, null, ''),
  ('17894556582457cpm', '2026-09-14', 0, 0, null, 0, 0, 0, 0, null, 'หยุด'),
  ('1789455910498uwus', '2026-09-15', 251.2, 22, 33.9, 18.56, 0, 200, 251, 2.75, ''),
  ('1789556988446a3jp', '2026-09-16', 231.56, 0, 36.6, 20.04, 0, 0, 232, 2.75, ''),
  ('1789627839190bjqv', '2026-09-17', 255.23, 15, 52.3, 28.63, 0, 100, 270, 2.75, '')
on conflict (id) do update set
  date = excluded.date,
  grab = excluded.grab,
  tip = excluded.tip,
  distance = excluded.distance,
  oil = excluded.oil,
  oil_real = excluded.oil_real,
  credit = excluded.credit,
  withdraw = excluded.withdraw,
  hours = excluded.hours,
  note = excluded.note,
  updated_at = (now() at time zone 'Asia/Bangkok');
