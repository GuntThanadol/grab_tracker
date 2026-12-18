'use client';

import React from 'react';
import { Entry, UserRole } from '@/types';
import { IS_PUBLIC_MULTI_USER } from '@/lib/appConfig';
import { fmt, fmtInt, income, profit, isWorkDay, tripsCount, formatDuration, workOil, workDistance, workHours, tipSystemValue } from '@/lib/utils';
import { TrendingUp, Fuel, Bike, Wallet, ArrowDownRight, Clock, Award, DollarSign, CalendarCheck, PackageCheck, Lock } from 'lucide-react';
import AnalyticsCharts from './AnalyticsCharts';

interface DashboardTabProps {
  entries: Entry[];
  userRole?: UserRole | null;
}

/** Masked value pill for locked metrics inside the emerald welcome banner. */
function LockedBannerValue() {
  return (
    <span
      title="เฉพาะผู้ดูแลระบบ (Admin)"
      className="mt-0.5 inline-flex items-center gap-1 rounded-lg border border-white/25 bg-white/15 px-2 py-0.5 text-sm font-mono font-bold text-white select-none"
    >
      <Lock className="h-3.5 w-3.5 text-amber-300 shrink-0" />
      <span>••••</span>
    </span>
  );
}

/** Masked value pill for locked KPI cards in Guest Mode. */
function LockedKpiValue() {
  return (
    <span
      title="เฉพาะผู้ดูแลระบบ (Admin)"
      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/80 bg-slate-100/80 px-2.5 py-1 text-base sm:text-lg font-mono font-bold text-slate-400 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-500 select-none"
    >
      <Lock className="h-4 w-4 text-amber-500/90 dark:text-amber-400/90 shrink-0" />
      <span>••••</span>
    </span>
  );
}

export default function DashboardTab({ entries, userRole }: DashboardTabProps) {
  const isGuest = userRole === 'guest';
  const workRows = entries.filter(isWorkDay);
  const totalGrab = entries.reduce((s, r) => s + (Number(r.grab) || 0), 0);
  const totalTip = entries.reduce((s, r) => s + (Number(r.tip) || 0), 0);
  const totalTipSystem = entries.reduce((s, r) => s + tipSystemValue(r), 0);
  const totalAllTips = totalTip + totalTipSystem;
  const totalIncome = entries.reduce((s, r) => s + income(r), 0);
  const totalTrips = entries.reduce((s, r) => s + tripsCount(r), 0);
  const totalOil = entries.reduce((s, r) => s + workOil(r), 0);
  const totalOilReal = entries.reduce((s, r) => s + (Number(r.oil_real) || 0), 0);
  const totalDistance = entries.reduce((s, r) => s + workDistance(r), 0);
  const totalCredit = entries.reduce((s, r) => s + (Number(r.credit) || 0), 0);
  const totalWithdraw = entries.reduce((s, r) => s + (Number(r.withdraw) || 0), 0);
  const totalHours = entries.reduce((s, r) => s + workHours(r), 0);
  const totalProfit = entries.reduce((s, r) => s + profit(r), 0);

  const avgProfit = workRows.length ? totalProfit / workRows.length : 0;
  const avgIncome = workRows.length ? totalIncome / workRows.length : 0;
  const avgTripsPerDay = workRows.length ? totalTrips / workRows.length : 0;
  const avgIncomePerTrip = totalTrips > 0 ? totalIncome / totalTrips : 0;
  const revPerKm = totalDistance > 0 ? totalIncome / totalDistance : 0;
  const costPerKm = totalDistance > 0 ? totalOil / totalDistance : 0;
  const avgHourlyRate = totalHours > 0 ? totalProfit / totalHours : 0;

  return (
    <div className="space-y-6 pb-12">
      {/* Welcome Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-emerald-600 via-emerald-700 to-green-800 p-4 sm:p-6 text-white shadow-xl">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-white/20 px-2 py-0.5 text-[10px] sm:text-xs font-semibold uppercase tracking-wider backdrop-blur-sm">
                Grab Driver Tracker
              </span>
              <span className="text-[11px] sm:text-xs text-emerald-100">ขับขี่ปลอดภัย 🛵💨</span>
            </div>
            <h2 className="mt-2 text-xl sm:text-3xl font-black tracking-tight flex flex-wrap items-center gap-2">
              {isGuest ? (
                <>
                  <span>กำไรสุทธิรวม</span>
                  <span
                    title="เฉพาะผู้ดูแลระบบ (Admin)"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-white/15 px-3 py-1 text-base sm:text-xl font-mono font-bold text-white select-none"
                  >
                    <Lock className="h-4 w-4 sm:h-5 sm:w-5 text-amber-300 shrink-0" />
                    <span>••••</span>
                  </span>
                </>
              ) : (
                `กำไรสุทธิรวม ${fmt(totalProfit)} บาท`
              )}
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-emerald-100 leading-relaxed">
              วิ่งงาน {workRows.length} วัน • รวม {fmtInt(totalTrips)} งาน • เฉลี่ยกำไร{' '}
              {isGuest ? (
                <span
                  title="เฉพาะผู้ดูแลระบบ (Admin)"
                  className="inline-flex items-center gap-1 rounded bg-white/15 px-1.5 py-0.5 text-[11px] font-mono text-white select-none align-baseline"
                >
                  <Lock className="inline h-3 w-3 text-amber-300 align-text-bottom shrink-0" />
                  <span>••••</span>
                </span>
              ) : (
                `${fmt(avgProfit)} บ./วัน`
              )}{' '}
              • รวม {fmtInt(totalDistance)} กม.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-3">
            <div className="rounded-xl bg-white/10 p-2.5 sm:p-3 backdrop-blur-md border border-white/20 text-center">
              <div className="text-[11px] font-medium text-emerald-100">ความคุ้มค่าเฉลี่ย</div>
              {isGuest ? (
                <LockedBannerValue />
              ) : (
                <div className="text-base sm:text-lg font-bold">{fmt(revPerKm)} ฿/กม.</div>
              )}
            </div>
            <div className="rounded-xl bg-white/10 p-2.5 sm:p-3 backdrop-blur-md border border-white/20 text-center">
              <div className="text-[11px] font-medium text-emerald-100">กำไรเฉลี่ย/ชม.</div>
              {isGuest ? (
                <LockedBannerValue />
              ) : (
                <div className="text-base sm:text-lg font-bold">{fmt(avgHourlyRate)} ฿/ชม.</div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 12 KPI Cards Grid */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
        {/* 1. Grab Income */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1" title={isGuest ? 'เฉพาะผู้ดูแลระบบ (Admin)' : undefined}>
              <span>รายได้ Grab รวม</span>
              {isGuest && <Lock className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400 shrink-0" />}
            </span>
            <span className="text-emerald-600 dark:text-emerald-400 font-bold">💚 Grab</span>
          </div>
          <div className="mt-2 text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
            {isGuest ? <LockedKpiValue /> : fmt(totalGrab)}
          </div>
          <div className="mt-1 text-xs text-slate-400">บาท (ไม่รวมทิป)</div>
        </div>

        {/* 2. Tips */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Tip มือรวม</span>
            <span className="text-amber-500 font-bold">👋 ทิปมือ</span>
          </div>
          <div className="mt-2 text-xl sm:text-2xl font-black text-amber-600 dark:text-amber-400">{fmt(totalTip)}</div>
          <div className="mt-1 text-xs text-slate-400">บาท</div>
        </div>

        {/* 2b. System Tips */}
        <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-4 shadow-sm dark:border-sky-900/50 dark:bg-sky-950/20">
          <div className="flex items-center justify-between text-xs font-medium text-sky-800 dark:text-sky-300">
            <span>ทิประบบรวม</span>
            <span className="text-sky-600 dark:text-sky-400 font-bold">📱 ทิประบบ</span>
          </div>
          <div className="mt-2 text-xl sm:text-2xl font-black text-sky-600 dark:text-sky-400">{fmt(totalTipSystem)}</div>
          <div className="mt-1 text-xs text-sky-600/80 dark:text-sky-400/80">บาท (ทิปในแอป Grab)</div>
        </div>

        {/* 2c. Total All Tips */}
        <div className="rounded-xl border border-orange-200 bg-orange-50/40 p-4 shadow-sm dark:border-orange-900/50 dark:bg-orange-950/20">
          <div className="flex items-center justify-between text-xs font-medium text-orange-800 dark:text-orange-300">
            <span>รวมทิปทั้งหมด</span>
            <span className="text-orange-600 dark:text-orange-400 font-bold">✨ รวมทิป</span>
          </div>
          <div className="mt-2 text-xl sm:text-2xl font-black text-orange-600 dark:text-orange-400">{fmt(totalAllTips)}</div>
          <div className="mt-1 text-xs text-orange-600/80 dark:text-orange-400/80">
            มือ {fmt(totalTip)} + ระบบ {fmt(totalTipSystem)} ฿
          </div>
        </div>

        {/* 3. Total Income */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1" title={isGuest ? 'เฉพาะผู้ดูแลระบบ (Admin)' : undefined}>
              <span>รายได้รวมทั้งสิ้น</span>
              {isGuest && <Lock className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400 shrink-0" />}
            </span>
            <DollarSign className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="mt-2 text-xl sm:text-2xl font-black text-emerald-600 dark:text-emerald-400">
            {isGuest ? <LockedKpiValue /> : fmt(totalIncome)}
          </div>
          <div className="mt-1 text-xs text-slate-400">บาท (Grab + ทิปมือ + ทิประบบ)</div>
        </div>

        {/* 4. Total Trips (จำนวนงานรวม) */}
        <div className="rounded-xl border border-violet-200 bg-violet-50/40 p-4 shadow-sm dark:border-violet-900/50 dark:bg-violet-950/20">
          <div className="flex items-center justify-between text-xs font-medium text-violet-800 dark:text-violet-300">
            <span>จำนวนงานรวม</span>
            <PackageCheck className="h-4 w-4 text-violet-600 dark:text-violet-400" />
          </div>
          <div className="mt-2 text-xl sm:text-2xl font-black text-violet-700 dark:text-violet-300">{fmtInt(totalTrips)}</div>
          <div className="mt-1 text-xs text-violet-600/80 dark:text-violet-400/80">
            {isGuest
              ? `งาน • เฉลี่ย ${avgTripsPerDay.toFixed(1)} งาน/วัน`
              : `งาน • เฉลี่ย ${avgTripsPerDay.toFixed(1)} งาน/วัน (${fmt(avgIncomePerTrip)} ฿/งาน)`}
          </div>
        </div>

        {/* 4. Distance */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>ระยะทางวิ่งรวม</span>
            <Bike className="h-4 w-4 text-blue-500" />
          </div>
          <div className="mt-2 text-xl sm:text-2xl font-black text-blue-600 dark:text-blue-400">{fmtInt(totalDistance)}</div>
          <div className="mt-1 text-xs text-slate-400">
            {isGuest ? 'กม.' : `กม. • เฉลี่ย ${fmt(revPerKm)} ฿/กม.`}
          </div>
        </div>

        {/* 5. Fuel Est & Real */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>ค่าน้ำมัน (ประมาณ)</span>
            <Fuel className="h-4 w-4 text-rose-500" />
          </div>
          <div className="mt-2 text-xl sm:text-2xl font-black text-rose-600 dark:text-rose-400">{fmt(totalOil)}</div>
          <div className="mt-1 text-xs text-slate-400">
            เติมจริง {fmt(totalOilReal)} บ. (~{fmt(costPerKm)} ฿/กม.)
          </div>
        </div>

        {/* 6. Net Profit */}
        <div className="rounded-xl border border-emerald-300 bg-emerald-50/50 p-4 shadow-sm dark:border-emerald-900/60 dark:bg-emerald-950/20">
          <div className="flex items-center justify-between text-xs font-medium text-emerald-800 dark:text-emerald-300">
            <span className="inline-flex items-center gap-1" title={isGuest ? 'เฉพาะผู้ดูแลระบบ (Admin)' : undefined}>
              <span>กำไรสุทธิ</span>
              {isGuest && <Lock className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400 shrink-0" />}
            </span>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-xl sm:text-2xl font-black text-emerald-700 dark:text-emerald-400">
            {isGuest ? <LockedKpiValue /> : fmt(totalProfit)}
          </div>
          <div className="mt-1 text-xs text-emerald-600/80">หักค่าน้ำมันประมาณการแล้ว</div>
        </div>

        {/* 7. Credit */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1" title={isGuest ? 'เฉพาะผู้ดูแลระบบ (Admin)' : undefined}>
              <span>เติมเครดิต Grab</span>
              {isGuest && <Lock className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400 shrink-0" />}
            </span>
            <Wallet className="h-4 w-4 text-amber-500" />
          </div>
          <div className="mt-2 text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
            {isGuest ? <LockedKpiValue /> : fmt(totalCredit)}
          </div>
          <div className="mt-1 text-xs text-slate-400">บาท</div>
        </div>

        {/* 8. Withdraw */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1" title={isGuest ? 'เฉพาะผู้ดูแลระบบ (Admin)' : undefined}>
              <span>{IS_PUBLIC_MULTI_USER ? 'ถอนเข้าบัญชี' : 'ถอนเข้ากรุงศรี'}</span>
              {isGuest && <Lock className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400 shrink-0" />}
            </span>
            <ArrowDownRight className="h-4 w-4 text-sky-500" />
          </div>
          <div className="mt-2 text-xl sm:text-2xl font-black text-sky-600 dark:text-sky-400">
            {isGuest ? <LockedKpiValue /> : fmt(totalWithdraw)}
          </div>
          <div className="mt-1 text-xs text-slate-400">บาท</div>
        </div>

        {/* 9. Hours */}
        <div
          className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
          title={totalHours > 0 ? formatDuration(totalHours, 'full') : undefined}
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>ชั่วโมงขับรวม</span>
            <Clock className="h-4 w-4 text-indigo-500" />
          </div>
          <div className="mt-2 text-lg sm:text-2xl font-black leading-tight text-indigo-600 dark:text-indigo-400">
            {totalHours > 0 ? formatDuration(totalHours, 'short') : '0 ชม.'}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            {isGuest
              ? totalHours > 0
                ? `${totalHours.toFixed(1)} ชม.`
                : '0 ชม.'
              : `${totalHours > 0 ? `${totalHours.toFixed(1)} ชม. • ` : ''}เฉลี่ย ${fmt(avgHourlyRate)} ฿/ชม.`}
          </div>
        </div>

        {/* 10. Avg Income / Day */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1" title={isGuest ? 'เฉพาะผู้ดูแลระบบ (Admin)' : undefined}>
              <span>รายได้เฉลี่ย/วัน</span>
              {isGuest && <Lock className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400 shrink-0" />}
            </span>
            <CalendarCheck className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="mt-2 text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
            {isGuest ? <LockedKpiValue /> : fmt(avgIncome)}
          </div>
          <div className="mt-1 text-xs text-slate-400">บาท/วันทำงาน</div>
        </div>

        {/* 11. Avg Profit / Day */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1" title={isGuest ? 'เฉพาะผู้ดูแลระบบ (Admin)' : undefined}>
              <span>กำไรเฉลี่ย/วัน</span>
              {isGuest && <Lock className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400 shrink-0" />}
            </span>
            <Award className="h-4 w-4 text-yellow-500" />
          </div>
          <div className="mt-2 text-xl sm:text-2xl font-black text-emerald-600 dark:text-emerald-400">
            {isGuest ? <LockedKpiValue /> : fmt(avgProfit)}
          </div>
          <div className="mt-1 text-xs text-slate-400">บาท/วันทำงาน</div>
        </div>
      </div>

      {/* Advanced Performance & Analytics Charts Suite */}
      <AnalyticsCharts entries={entries} userRole={userRole} />
    </div>
  );
}
