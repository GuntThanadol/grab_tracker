-- ========================================================
-- ADD TIP_SYSTEM COLUMN & IDEMPOTENT HISTORICAL BACKFILL
-- Separates in-app system tips (tip_system) from hand tips (tip)
-- Group A: 13 days before 2026-07-16 (395 THB moved from grab)
-- Group B: 18 days 2026-07-16..2026-12-02 (275 THB moved from tip)
-- ========================================================

alter table public.entries
add column if not exists tip_system numeric(10,2) default 0;

-- Group A backfill: 13 days before 2026-07-16 (total 395 THB currently in grab)
UPDATE public.entries AS e
SET
  tip_system = v.tip_sys,
  grab = round((e.grab - v.tip_sys)::numeric, 2),
  updated_at = now()
FROM (
  VALUES
    ('2026-04-24'::date, 80),
    ('2026-04-30'::date, 110),
    ('2026-05-01'::date, 10),
    ('2026-05-06'::date, 15),
    ('2026-05-07'::date, 20),
    ('2026-05-11'::date, 10),
    ('2026-05-13'::date, 20),
    ('2026-05-15'::date, 40),
    ('2026-05-25'::date, 20),
    ('2026-05-26'::date, 20),
    ('2026-05-27'::date, 20),
    ('2026-06-15'::date, 20),
    ('2026-06-22'::date, 10)
) AS v(date, tip_sys)
WHERE e.date = v.date
  AND coalesce(e.tip_system, 0) = 0
  AND e.grab >= v.tip_sys;

-- Group B backfill: 18 days from 2026-07-16 to 2026-12-02 (total 275 THB currently in tip)
UPDATE public.entries AS e
SET
  tip_system = v.tip_sys,
  tip = round((e.tip - v.tip_sys)::numeric, 2),
  updated_at = now()
FROM (
  VALUES
    ('2026-07-16'::date, 10),
    ('2026-07-22'::date, 10),
    ('2026-07-23'::date, 10),
    ('2026-07-24'::date, 10),
    ('2026-07-27'::date, 10),
    ('2026-08-11'::date, 15),
    ('2026-08-20'::date, 35),
    ('2026-08-27'::date, 10),
    ('2026-09-02'::date, 10),
    ('2026-09-04'::date, 10),
    ('2026-09-17'::date, 15),
    ('2026-10-30'::date, 20),
    ('2026-11-02'::date, 20),
    ('2026-11-09'::date, 10),
    ('2026-11-13'::date, 30),
    ('2026-11-18'::date, 20),
    ('2026-12-01'::date, 20),
    ('2026-12-02'::date, 10)
) AS v(date, tip_sys)
WHERE e.date = v.date
  AND coalesce(e.tip_system, 0) = 0
  AND e.tip >= v.tip_sys;
