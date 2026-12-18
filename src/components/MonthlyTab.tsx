'use client';

import React, { useMemo } from 'react';
import { Entry, UserRole } from '@/types';
import { IS_PUBLIC_MULTI_USER } from '@/lib/appConfig';
import { fmt, fmtInt, income, profit, isWorkDay, tripsCount, TH_MONTHS, workOil, workDistance, tipSystemValue } from '@/lib/utils';
import { Calendar, Lock } from 'lucide-react';

interface MonthlyTabProps {
  entries: Entry[];
  userRole?: UserRole | null;
}

/** Masked pill shown in Guest Mode for locked monthly profit/income metrics. */
function LockedMetric({ size = 'sm' }: { size?: 'sm' | 'md' }) {
  return (
    <span
      title="เฉพาะผู้ดูแลระบบ (Admin)"
      className={`inline-flex items-center gap-1 rounded-lg border border-slate-200/80 bg-slate-100/80 font-mono font-bold text-slate-400 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-500 select-none ${
        size === 'md' ? 'mt-0.5 px-2.5 py-0.5 text-sm sm:text-base' : 'mt-1 px-2 py-0.5 text-xs sm:text-sm'
      }`}
    >
      <Lock className={`${size === 'md' ? 'h-3.5 w-3.5' : 'h-3 w-3'} text-amber-500/90 dark:text-amber-400/90 shrink-0`} />
      <span>••••</span>
    </span>
  );
}

export default function MonthlyTab({ entries, userRole }: MonthlyTabProps) {
  const isGuest = userRole === 'guest';
  const monthlyStats = useMemo(() => {
    const groups: { [m: string]: Entry[] } = {};
    entries.forEach((r) => {
      const m = r.date.slice(0, 7);
      if (!groups[m]) groups[m] = [];
      groups[m].push(r);
    });

    const sortedMonths = Object.keys(groups).sort().reverse();

    return sortedMonths.map((m) => {
      const list = groups[m];
      const workList = list.filter(isWorkDay);
      const totalGrab = list.reduce((s, r) => s + (Number(r.grab) || 0), 0);
      const totalTip = list.reduce((s, r) => s + (Number(r.tip) || 0), 0);
      const totalTipSystem = list.reduce((s, r) => s + tipSystemValue(r), 0);
      const totalInc = list.reduce((s, r) => s + income(r), 0);
      const totalTrips = list.reduce((s, r) => s + tripsCount(r), 0);
      const totalO = list.reduce((s, r) => s + workOil(r), 0);
      const totalDist = list.reduce((s, r) => s + workDistance(r), 0);
      const totalProf = list.reduce((s, r) => s + profit(r), 0);
      const avgProf = workList.length ? totalProf / workList.length : 0;
      const avgInc = workList.length ? totalInc / workList.length : 0;
      const avgTrips = workList.length ? totalTrips / workList.length : 0;

      const [y, mo] = m.split('-');
      const thYear = parseInt(y, 10) + 543;
      const thMonthName = TH_MONTHS[parseInt(mo, 10) - 1] || m;

      return {
        monthKey: m,
        title: `${thMonthName} ${thYear}`,
        daysCount: list.length,
        workDays: workList.length,
        restDays: list.length - workList.length,
        totalGrab,
        totalTip,
        totalTipSystem,
        totalInc,
        totalTrips,
        totalO,
        totalDist,
        totalProf,
        avgProf,
        avgInc,
        avgTrips,
      };
    });
  }, [entries]);

  return (
    <div className="space-y-6 pb-12">
      <div className="border-b border-slate-200 pb-4 dark:border-slate-800">
        <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <span>📅 สรุปผลการขับขี่แยกตามรายเดือน</span>
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          วิเคราะห์จำนวนงาน รายรับ ค่าใช้จ่ายน้ำมัน และกำไรสุทธิในแต่ละเดือน
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
        {monthlyStats.map((item) => (
          <div
            key={item.monthKey}
            className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 space-y-4 transition hover:border-emerald-300 dark:hover:border-emerald-800"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-400 font-bold">
                  <Calendar className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 dark:text-white">{item.title}</h3>
                  <p className="text-xs text-slate-500">
                    วิ่งงาน {item.workDays} วัน • หยุด {item.restDays} วัน • รวม {fmtInt(item.totalTrips)} งาน
                  </p>
                </div>
              </div>
              <div className="text-right">
                <span
                  className="inline-flex items-center justify-end gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400"
                  title={isGuest ? 'เฉพาะผู้ดูแลระบบ (Admin)' : undefined}
                >
                  <span>กำไรสุทธิ</span>
                  {isGuest && <Lock className="h-3 w-3 text-amber-500 dark:text-amber-400 shrink-0" />}
                </span>
                {isGuest ? (
                  <div>
                    <LockedMetric size="md" />
                  </div>
                ) : (
                  <div className="text-lg sm:text-xl font-black text-emerald-600 dark:text-emerald-400">
                    {fmt(item.totalProf)} ฿
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              <div className="rounded-xl bg-violet-50/60 p-3 dark:bg-violet-950/30 border border-violet-100 dark:border-violet-900/40">
                <div className="text-[11px] font-medium text-violet-700 dark:text-violet-300">จำนวนงานรวม</div>
                <div className="mt-1 font-bold text-violet-700 dark:text-violet-300">{fmtInt(item.totalTrips)} งาน</div>
                <div className="text-[10px] text-violet-500/80 dark:text-violet-400/80">เฉลี่ย {item.avgTrips.toFixed(1)} งาน/วัน</div>
              </div>

              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <div
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500"
                  title={isGuest ? 'เฉพาะผู้ดูแลระบบ (Admin)' : undefined}
                >
                  <span>รายได้รวม</span>
                  {isGuest && <Lock className="h-3 w-3 text-amber-500 dark:text-amber-400 shrink-0" />}
                </div>
                {isGuest ? (
                  <div>
                    <LockedMetric size="sm" />
                  </div>
                ) : (
                  <div className="mt-1 font-bold text-slate-900 dark:text-white">{fmt(item.totalInc)} ฿</div>
                )}
                <div className="text-[10px] text-slate-400 mt-0.5">
                  {isGuest ? (
                    <span className="inline-flex items-center gap-1" title="เฉพาะผู้ดูแลระบบ (Admin)">
                      <span>(เฉลี่ย</span>
                      <Lock className="inline h-2.5 w-2.5 text-amber-500 dark:text-amber-400 align-middle shrink-0" />
                      <span>••••)</span>
                    </span>
                  ) : (
                    `(เฉลี่ย ${fmt(item.avgInc)}/วัน)`
                  )}
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <div className="text-[11px] font-medium text-slate-500">ค่าน้ำมันประมาณ</div>
                <div className="mt-1 font-bold text-rose-600 dark:text-rose-400">{fmt(item.totalO)} ฿</div>
                <div className="text-[10px] text-slate-400">{IS_PUBLIC_MULTI_USER ? 'ประมาณการตามรถ' : 'Wave 125i'}</div>
              </div>

              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <div className="text-[11px] font-medium text-slate-500">ระยะทางวิ่ง</div>
                <div className="mt-1 font-bold text-blue-600 dark:text-blue-400">{fmtInt(item.totalDist)} กม.</div>
                <div className="text-[10px] text-slate-400">เฉลี่ย {(item.workDays ? (item.totalDist / item.workDays).toFixed(1) : 0)} กม./วัน</div>
              </div>
            </div>

            {(item.totalTip > 0 || item.totalTipSystem > 0) && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs">
                <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50/60 px-2.5 py-1 font-medium text-amber-700 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
                  👋 ทิปมือ {fmt(item.totalTip)} ฿
                </span>
                <span className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50/60 px-2.5 py-1 font-medium text-sky-700 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-300">
                  📱 ทิประบบ {fmt(item.totalTipSystem)} ฿
                </span>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
