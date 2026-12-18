'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { Entry, FuelSettings, UserRole } from '@/types';
import { supabase } from '@/lib/supabase';
import { getAuthorizationHeaders } from '@/lib/auth';
import { IS_PUBLIC_MULTI_USER, IS_LINE_ENABLED } from '@/lib/appConfig';
import { fmt, fmtInt, fmtDateSlash, fmtDateTh, getNowThaiIso, isWorkDay, income, profit, tripsCount, tipSystemValue, totalTipValue, setLocalCustomTrip, odometerValue, setLocalCustomOdometer, TH_MONTHS, formatDuration, isOdometerOnlyEntry, workOil, workDistance, workHours } from '@/lib/utils';
import { exportEntriesToExcel, parseExcelBuffer } from '@/lib/excel';
import { Search, Edit2, Trash2, Loader2, Send, Calendar, Gift, RotateCcw, Lock } from 'lucide-react';
import confetti from 'canvas-confetti';
import { ImportPreviewModal, EditEntryModal, DeleteConfirmModal } from './HistoryModals';

interface HistoryTabProps {
  entries: Entry[];
  fuelSettings: FuelSettings;
  onRefresh: () => void;
  userRole?: UserRole | null;
  userId?: string | null;
}

type TypeFilter = 'all' | 'work' | 'rest';
type TipFilter = 'all' | 'has_tip' | 'has_hand_tip' | 'has_system_tip' | 'has_both_tips' | 'no_tip';
type IncFilter = 'all' | 'any' | 'special' | 'gem' | 'both' | 'none';

// Helpers to detect incentives in note
export const checkHasSpecialInc = (n: string | null | undefined): boolean => {
  if (!n) return false;
  return n.includes('อินพิเศษ') || (n.includes('พิเศษ') && n.includes('อิน'));
};

export const checkHasGemInc = (n: string | null | undefined): boolean => {
  if (!n) return false;
  return n.includes('อินเพชร') || n.includes('เพชร');
};

export const checkHasAnyInc = (n: string | null | undefined): boolean => {
  if (!n) return false;
  return checkHasSpecialInc(n) || checkHasGemInc(n) || n.includes('อิน');
};

const fmtCompact = (n: number): string => {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('th-TH', { maximumFractionDigits: 2 });
};

/** Masked cell placeholder shown in Guest Mode for locked financial/note columns. */
function LockedCell({ align = 'right' }: { align?: 'left' | 'right' }) {
  return (
    <span
      title="เฉพาะผู้ดูแลระบบ (Admin)"
      className={`inline-flex items-center gap-1 rounded-md border border-slate-200/80 bg-slate-100/80 px-1.5 py-0.5 text-[11px] font-mono text-slate-400 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-500 select-none ${
        align === 'right' ? 'ml-auto' : ''
      }`}
    >
      <Lock className="h-2.5 w-2.5 text-amber-500/90 dark:text-amber-400/90 shrink-0" />
      <span>••••</span>
    </span>
  );
}

export default function HistoryTab({ entries, fuelSettings, onRefresh, userRole, userId }: HistoryTabProps) {
  const isGuest = userRole === 'guest';
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [dowFilter, setDowFilter] = useState<string>('all');
  const [tipFilter, setTipFilter] = useState<TipFilter>('all');
  const [incFilter, setIncFilter] = useState<IncFilter>('all');
  const [profitFilter, setProfitFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<string>('date_desc');

  // Edit modal state
  const [editingEntry, setEditingEntry] = useState<Entry | null>(null);
  const [editLoading, setEditLoading] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [sendingLineId, setSendingLineId] = useState<string | null>(null);

  // Import Excel state
  const [isImporting, setIsImporting] = useState(false);
  const [pendingImport, setPendingImport] = useState<Entry[] | null>(null);
  const [importStatusMsg, setImportStatusMsg] = useState<string | null>(null);

  // Prevent background scroll while any modal is open
  useEffect(() => {
    if (editingEntry || pendingImport || deleteConfirmId) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [editingEntry, pendingImport, deleteConfirmId]);

  // Available months
  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    entries.forEach((r) => {
      if (r.date) set.add(r.date.slice(0, 7));
    });
    return Array.from(set).sort().reverse();
  }, [entries]);

  // Filtered rows
  const filteredEntries = useMemo(() => {
    let list = [...entries];

    if (selectedMonth !== 'all') {
      list = list.filter((r) => r.date.startsWith(selectedMonth));
    }

    if (typeFilter === 'work') {
      list = list.filter(isWorkDay);
    } else if (typeFilter === 'rest') {
      list = list.filter((r) => !isWorkDay(r));
    }

    // Day of Week Filter
    if (dowFilter !== 'all') {
      list = list.filter((r) => {
        if (!r.date) return false;
        const parts = r.date.slice(0, 10).split('-').map(Number);
        if (parts.length !== 3) return false;
        const dt = new Date(parts[0], parts[1] - 1, parts[2]);
        const dow = dt.getDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
        if (dowFilter === 'weekday') return dow >= 1 && dow <= 5;
        if (dowFilter === 'weekend') return dow === 0 || dow === 6;
        return dow === Number(dowFilter);
      });
    }

    // Tip Filter
    if (tipFilter === 'has_tip') {
      list = list.filter((r) => (Number(r.tip) || 0) > 0 || tipSystemValue(r) > 0);
    } else if (tipFilter === 'has_hand_tip') {
      list = list.filter((r) => (Number(r.tip) || 0) > 0);
    } else if (tipFilter === 'has_system_tip') {
      list = list.filter((r) => tipSystemValue(r) > 0);
    } else if (tipFilter === 'has_both_tips') {
      list = list.filter((r) => (Number(r.tip) || 0) > 0 && tipSystemValue(r) > 0);
    } else if (tipFilter === 'no_tip') {
      list = list.filter((r) => (Number(r.tip) || 0) <= 0 && tipSystemValue(r) <= 0);
    }

    // Incentive Filter (อินพิเศษ / อินเพชร)
    if (!isGuest) {
      if (incFilter === 'any') {
        list = list.filter((r) => checkHasAnyInc(r.note));
      } else if (incFilter === 'special') {
        list = list.filter((r) => checkHasSpecialInc(r.note));
      } else if (incFilter === 'gem') {
        list = list.filter((r) => checkHasGemInc(r.note));
      } else if (incFilter === 'both') {
        list = list.filter((r) => checkHasSpecialInc(r.note) && checkHasGemInc(r.note));
      } else if (incFilter === 'none') {
        list = list.filter((r) => !checkHasAnyInc(r.note));
      }
    }

    // Profit Filter (Ranges: 300-399.99, 400-499.99, etc.)
    if (!isGuest) {
      if (profitFilter === 'profit_300_399') {
        list = list.filter((r) => {
          const p = profit(r);
          return p >= 300 && p < 400;
        });
      } else if (profitFilter === 'profit_400_499') {
        list = list.filter((r) => {
          const p = profit(r);
          return p >= 400 && p < 500;
        });
      } else if (profitFilter === 'profit_500_599') {
        list = list.filter((r) => {
          const p = profit(r);
          return p >= 500 && p < 600;
        });
      } else if (profitFilter === 'profit_gte600') {
        list = list.filter((r) => profit(r) >= 600);
      } else if (profitFilter === 'profit_lt300') {
        list = list.filter((r) => {
          const p = profit(r);
          return isWorkDay(r) && p > 0 && p < 300;
        });
      } else if (profitFilter === 'loss') {
        list = list.filter((r) => isWorkDay(r) && profit(r) <= 0);
      }
    }

    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      list = list.filter((r) =>
        isGuest
          ? r.date.includes(q) ||
            fmtDateSlash(r.date).toLowerCase().includes(q) ||
            fmtDateTh(r.date).toLowerCase().includes(q)
          : r.date.includes(q) || (r.note && r.note.toLowerCase().includes(q))
      );
    }

    // Sorting (ignore locked financial sorts in Guest Mode)
    const effectiveSort =
      isGuest && (sortBy === 'profit_desc' || sortBy === 'profit_asc' || sortBy === 'income_desc')
        ? 'date_desc'
        : sortBy;

    list.sort((a, b) => {
      switch (effectiveSort) {
        case 'date_asc':
          return a.date.localeCompare(b.date);
        case 'profit_desc':
          return profit(b) - profit(a);
        case 'profit_asc':
          return profit(a) - profit(b);
        case 'income_desc':
          return income(b) - income(a);
        case 'trips_desc':
          return tripsCount(b) - tripsCount(a);
        case 'tip_desc':
          return (totalTipValue(b) - totalTipValue(a)) || b.date.localeCompare(a.date);
        case 'tip_hand_desc':
          return ((Number(b.tip) || 0) - (Number(a.tip) || 0)) || b.date.localeCompare(a.date);
        case 'tip_system_desc':
          return (tipSystemValue(b) - tipSystemValue(a)) || b.date.localeCompare(a.date);
        case 'distance_desc':
          return workDistance(b) - workDistance(a);
        case 'hours_desc':
          return workHours(b) - workHours(a);
        case 'date_desc':
        default:
          return b.date.localeCompare(a.date);
      }
    });

    return list;
  }, [entries, selectedMonth, typeFilter, dowFilter, tipFilter, incFilter, profitFilter, searchTerm, sortBy, isGuest]);

  // Active filter count
  const activeFilterCount = useMemo(() => {
    const effectiveSort =
      isGuest && (sortBy === 'profit_desc' || sortBy === 'profit_asc' || sortBy === 'income_desc')
        ? 'date_desc'
        : sortBy;
    let count = 0;
    if (searchTerm.trim()) count++;
    if (selectedMonth !== 'all') count++;
    if (typeFilter !== 'all') count++;
    if (dowFilter !== 'all') count++;
    if (tipFilter !== 'all') count++;
    if (!isGuest && incFilter !== 'all') count++;
    if (!isGuest && profitFilter !== 'all') count++;
    if (effectiveSort !== 'date_desc') count++;
    return count;
  }, [searchTerm, selectedMonth, typeFilter, dowFilter, tipFilter, incFilter, profitFilter, sortBy, isGuest]);

  const hasActiveFilters = activeFilterCount > 0;

  const resetFilters = () => {
    setSearchTerm('');
    setSelectedMonth('all');
    setTypeFilter('all');
    setDowFilter('all');
    setTipFilter('all');
    setIncFilter('all');
    setProfitFilter('all');
    setSortBy('date_desc');
  };

  // Aggregated metrics for filtered rows
  const filterStats = useMemo(() => {
    const workCount = filteredEntries.filter(isWorkDay).length;
    const restCount = filteredEntries.length - workCount;
    const sumGrab = filteredEntries.reduce((s, r) => s + (Number(r.grab) || 0), 0);
    const sumTip = filteredEntries.reduce((s, r) => s + (Number(r.tip) || 0), 0);
    const sumTipSystem = filteredEntries.reduce((s, r) => s + tipSystemValue(r), 0);
    const sumTotalTip = sumTip + sumTipSystem;
    const sumIncome = filteredEntries.reduce((s, r) => s + income(r), 0);
    const sumTrips = filteredEntries.reduce((s, r) => s + tripsCount(r), 0);
    const sumProfit = filteredEntries.reduce((s, r) => s + profit(r), 0);
    const sumOil = filteredEntries.reduce((s, r) => s + workOil(r), 0);
    const sumDist = filteredEntries.reduce((s, r) => s + workDistance(r), 0);
    const sumHours = filteredEntries.reduce((s, r) => s + workHours(r), 0);
    const incCount = filteredEntries.filter((r) => checkHasAnyInc(r.note)).length;
    const specialIncCount = filteredEntries.filter((r) => checkHasSpecialInc(r.note)).length;
    const gemIncCount = filteredEntries.filter((r) => checkHasGemInc(r.note)).length;

    return {
      workCount,
      restCount,
      sumGrab,
      sumTip,
      sumTipSystem,
      sumTotalTip,
      sumIncome,
      sumTrips,
      sumProfit,
      sumOil,
      sumDist,
      sumHours,
      incCount,
      specialIncCount,
      gemIncCount,
    };
  }, [filteredEntries]);

  // Export Excel
  const handleExportExcel = () => {
    if (isGuest) return;
    exportEntriesToExcel(filteredEntries);
  };

  // Delete Action
  const handleDelete = async (id: string) => {
    if (isGuest) return;
    if (IS_PUBLIC_MULTI_USER && !userId) return;
    try {
      let query = supabase.from('entries').delete().eq('id', id);
      if (IS_PUBLIC_MULTI_USER && userId) {
        query = query.eq('user_id', userId);
      }
      const { error } = await query;
      if (error) throw error;
      setDeleteConfirmId(null);
      onRefresh();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'ไม่สามารถลบข้อมูลได้';
      alert(`ลบไม่สำเร็จ: ${message}`);
    }
  };

  const runWithOptionalColumnFallback = async (
    execute: (colsToStrip: Set<string>) => Promise<{ error: { message?: string } | null }>
  ) => {
    const optionalCols = ['tip_system', 'trips', 'odometer'] as const;
    const stripped = new Set<string>();
    for (let attempt = 0; attempt <= optionalCols.length; attempt++) {
      const { error } = await execute(stripped);
      if (!error) return;
      const msg = (error.message || '').toLowerCase();
      const newlyMissing = optionalCols.filter((col) => !stripped.has(col) && msg.includes(col));
      if (newlyMissing.length === 0) throw error;
      newlyMissing.forEach((col) => stripped.add(col));
    }
  };

  // Save Edit Action
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isGuest || !editingEntry) return;

    setEditLoading(true);
    const parsedTrips = editingEntry.trips ? Math.round(Number(editingEntry.trips)) : null;
    const parsedOdo = editingEntry.odometer ? parseFloat(Number(editingEntry.odometer).toFixed(1)) : null;
    const tipSystemVal = Number(editingEntry.tip_system) || 0;
    setLocalCustomTrip(editingEntry.date, parsedTrips);
    setLocalCustomOdometer(editingEntry.date, parsedOdo);

    const hasWork =
      (Number(editingEntry.grab) || 0) > 0 ||
      (Number(editingEntry.tip) || 0) > 0 ||
      tipSystemVal > 0 ||
      (parsedTrips !== null && parsedTrips > 0);
    const odoOnly = !hasWork && parsedOdo !== null && parsedOdo > 0;

    const fullUpdate: Record<string, unknown> = {
      date: editingEntry.date,
      grab: Number(editingEntry.grab) || 0,
      tip: Number(editingEntry.tip) || 0,
      tip_system: odoOnly ? 0 : tipSystemVal,
      distance: odoOnly ? null : editingEntry.distance ? Number(editingEntry.distance) : null,
      oil: odoOnly ? 0 : Number(editingEntry.oil) || 0,
      oil_real: Number(editingEntry.oil_real) || 0,
      credit: Number(editingEntry.credit) || 0,
      withdraw: Number(editingEntry.withdraw) || 0,
      hours: odoOnly ? null : editingEntry.hours ? Number(Number(editingEntry.hours).toFixed(2)) : null,
      note: editingEntry.note || '',
      trips: parsedTrips,
      odometer: parsedOdo,
      updated_at: getNowThaiIso(),
    };

    try {
      await runWithOptionalColumnFallback(async (stripped) => {
        const payload = { ...fullUpdate };
        stripped.forEach((col) => delete payload[col]);
        let query = supabase.from('entries').update(payload).eq('id', editingEntry.id);
        if (IS_PUBLIC_MULTI_USER && userId) {
          query = query.eq('user_id', userId);
        }
        return query;
      });
      setEditingEntry(null);
      onRefresh();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'ไม่สามารถแก้ไขข้อมูลได้';
      alert(`แก้ไขไม่สำเร็จ: ${message}`);
    } finally {
      setEditLoading(false);
    }
  };

  // Send single entry report to LINE
  const handleSendLine = async (entry: Entry) => {
    if (!IS_LINE_ENABLED || isGuest) return;
    setSendingLineId(entry.id);
    try {
      const authorizationHeaders = await getAuthorizationHeaders();
      const res = await fetch('/api/notify-line', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authorizationHeaders },
        body: JSON.stringify({ entry }),
      });
      const data = await res.json();
      if (data.success) {
        alert(`✅ ส่งสรุปยอดวันที่ ${fmtDateSlash(entry.date)} เข้า LINE เรียบร้อยแล้ว! 📲`);
      } else {
        alert(`❌ ${data.error || 'ส่งไม่สำเร็จ กรุณาตรวจสอบการตั้งค่า LINE'}`);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'เกิดข้อผิดพลาด';
      alert(`❌ เกิดข้อผิดพลาด: ${message}`);
    } finally {
      setSendingLineId(null);
    }
  };

  // Handle Excel File Selection
  const handleImportExcel = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isGuest) return;
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = ev.target?.result;
        if (!data) return;
        const parsed = parseExcelBuffer(data, fuelSettings);
        if (parsed.length === 0) {
          alert('ไม่พบข้อมูลที่สามารถนำเข้าได้');
          return;
        }
        setPendingImport(parsed);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์ได้';
        alert(`เกิดข้อผิดพลาดในการอ่านไฟล์: ${message}`);
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const confirmImport = async () => {
    if (isGuest || !pendingImport || pendingImport.length === 0) return;
    setIsImporting(true);
    setImportStatusMsg(`กำลังนำเข้าข้อมูล ${pendingImport.length} วันลง Supabase...`);

    try {
      if (IS_PUBLIC_MULTI_USER && !userId) {
        alert('ไม่พบข้อมูลบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่');
        return;
      }
      const chunkSize = 50;
      const conflictTarget = IS_PUBLIC_MULTI_USER ? 'user_id,date' : 'date';
      for (let i = 0; i < pendingImport.length; i += chunkSize) {
        const chunk = pendingImport.slice(i, i + chunkSize);
        chunk.forEach((row) => {
          if (row.trips !== undefined && row.trips !== null) {
            setLocalCustomTrip(row.date, Number(row.trips) || null);
          }
        });
        await runWithOptionalColumnFallback(async (stripped) => {
          const rows = chunk.map((row) => {
            const copy: Record<string, unknown> = { ...row };
            if (IS_PUBLIC_MULTI_USER && userId) {
              copy.user_id = userId;
              copy.id = `${userId.slice(0, 8)}_${row.id}`;
            }
            stripped.forEach((col) => delete copy[col]);
            return copy;
          });
          return supabase.from('entries').upsert(rows, { onConflict: conflictTarget });
        });
      }

      const count = pendingImport.length;
      setPendingImport(null);
      confetti({
        particleCount: 80,
        spread: 70,
        origin: { y: 0.6 },
      });
      alert(`✅ นำเข้าข้อมูลสำเร็จทั้งหมด ${count} รายการ!`);
      onRefresh();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'ไม่สามารถนำเข้าข้อมูลได้';
      alert(`นำเข้าไม่สำเร็จ: ${message}`);
    } finally {
      setIsImporting(false);
      setImportStatusMsg(null);
    }
  };

  return (
    <div className="space-y-4 pb-12">
      {/* Control Bar: Search & Filters */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 space-y-3">
        {/* Row 1: Search Box, Month Selector, Type Selector & Actions */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-1 flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 sm:gap-3">
            {/* Search Box */}
            <div className="relative flex-1 min-w-0 sm:min-w-[200px]">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                placeholder={isGuest ? 'ค้นหาวันที่ เช่น 2026-09...' : 'ค้นหาวันที่ เช่น 2026-09 หรือหมายเหตุ...'}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3.5 py-2 text-base sm:text-sm text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-800 dark:bg-slate-800 dark:text-white transition"
              />
            </div>

            <div className="flex items-center gap-2">
              {/* Month Filter */}
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="flex-1 sm:flex-initial rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 focus:border-emerald-500 focus:outline-none dark:border-slate-800 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="all">📅 ทุกเดือน ({entries.length} วัน)</option>
                {availableMonths.map((m) => {
                  const [y, mo] = m.split('-');
                  const thYear = parseInt(y, 10) + 543;
                  const thMonthName = TH_MONTHS[parseInt(mo, 10) - 1] || m;
                  return (
                    <option key={m} value={m}>
                      {thMonthName} {thYear}
                    </option>
                  );
                })}
              </select>

              {/* Type Filter */}
              <div className="flex shrink-0 rounded-xl border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-800 dark:bg-slate-800">
                {(
                  [
                    { id: 'all', label: 'ทั้งหมด' },
                    { id: 'work', label: 'วิ่งงาน' },
                    { id: 'rest', label: 'หยุด' },
                  ] as const
                ).map((btn) => (
                  <button
                    key={btn.id}
                    onClick={() => setTypeFilter(btn.id)}
                    className={`rounded-lg px-2 sm:px-2.5 py-1.5 text-xs font-semibold transition ${
                      typeFilter === btn.id
                        ? 'bg-white text-emerald-600 shadow-sm dark:bg-slate-700 dark:text-emerald-400'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                    }`}
                  >
                    {btn.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Actions: Import & Export Excel */}
          <div className="flex items-center gap-2 shrink-0">
            {!isGuest && (
              <label
                className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 transition shadow-sm cursor-pointer active:scale-95 touch-manipulation"
                title="นำเข้าไฟล์ Excel (.xlsx, .xls, .csv)"
              >
                <span className="text-base">📥</span>
                <span>Import</span>
                <input
                  type="file"
                  accept=".xlsx, .xls, .csv"
                  onChange={handleImportExcel}
                  className="hidden"
                  disabled={isImporting}
                />
              </label>
            )}

            {isGuest ? (
              <button
                type="button"
                disabled
                title="เฉพาะผู้ดูแลระบบ (Admin)"
                className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2 text-xs sm:text-sm font-bold text-slate-400 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-500 cursor-not-allowed opacity-70"
              >
                <Lock className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
                <span>Export</span>
              </button>
            ) : (
              <button
                onClick={handleExportExcel}
                className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs sm:text-sm font-bold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60 transition shadow-sm active:scale-95 touch-manipulation"
              >
                <span className="text-base">📤</span>
                <span>Export ({filteredEntries.length})</span>
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Day of Week Pills (จันทร์ - อาทิตย์) & Quick Tip Toggle */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
          {/* Day of Week Selector */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 shrink-0 flex items-center gap-1 mr-1">
              <Calendar className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>วัน:</span>
            </span>

            {[
              { id: 'all', label: 'ทุกวัน' },
              { id: '1', label: 'จ.', title: 'เฉพาะวันจันทร์', dot: 'bg-amber-400' },
              { id: '2', label: 'อ.', title: 'เฉพาะวันอังคาร', dot: 'bg-pink-400' },
              { id: '3', label: 'พ.', title: 'เฉพาะวันพุธ', dot: 'bg-emerald-500' },
              { id: '4', label: 'พฤ.', title: 'เฉพาะวันพฤหัสบดี', dot: 'bg-orange-400' },
              { id: '5', label: 'ศ.', title: 'เฉพาะวันศุกร์', dot: 'bg-sky-400' },
              { id: '6', label: 'ส.', title: 'เฉพาะวันเสาร์', dot: 'bg-purple-400' },
              { id: '0', label: 'อา.', title: 'เฉพาะวันอาทิตย์', dot: 'bg-rose-500' },
              { id: 'weekday', label: 'จ.-ศ.', title: 'วันธรรมดา (จันทร์ - ศุกร์)' },
              { id: 'weekend', label: 'ส.-อา.', title: 'วันหยุด (เสาร์ - อาทิตย์)' },
            ].map((p) => {
              const active = dowFilter === p.id;
              return (
                <button
                  key={p.id}
                  title={p.title || p.label}
                  onClick={() => setDowFilter(p.id)}
                  className={`flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition active:scale-95 ${
                    active
                      ? 'bg-emerald-600 text-white shadow-sm dark:bg-emerald-500 dark:text-slate-950 font-bold'
                      : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  {p.dot && <span className={`h-1.5 w-1.5 rounded-full ${p.dot}`} />}
                  <span>{p.label}</span>
                </button>
              );
            })}
          </div>

          {/* Quick Chips: Tip & Incentives */}
          <div className="flex items-center gap-1.5 self-start sm:self-auto shrink-0 flex-wrap">
            <button
              onClick={() => setTipFilter(tipFilter === 'has_tip' ? 'all' : 'has_tip')}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition active:scale-95 border ${
                tipFilter === 'has_tip'
                  ? 'bg-amber-500 text-white border-amber-600 shadow-sm font-bold dark:bg-amber-500 dark:text-slate-950'
                  : 'border-amber-200/80 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-900/60'
              }`}
            >
              <Gift className="h-3.5 w-3.5" />
              <span>{tipFilter === 'has_tip' ? '✓ มีทิป' : '🎁 มีทิป'}</span>
            </button>

            <button
              onClick={() => setTipFilter(tipFilter === 'has_hand_tip' ? 'all' : 'has_hand_tip')}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition active:scale-95 border ${
                tipFilter === 'has_hand_tip'
                  ? 'bg-amber-500 text-white border-amber-600 shadow-sm font-bold dark:bg-amber-500 dark:text-slate-950'
                  : 'border-amber-200/80 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-900/60'
              }`}
            >
              <span>{tipFilter === 'has_hand_tip' ? '✓ ทิปมือ' : '👋 ทิปมือ'}</span>
            </button>

            <button
              onClick={() => setTipFilter(tipFilter === 'has_system_tip' ? 'all' : 'has_system_tip')}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition active:scale-95 border ${
                tipFilter === 'has_system_tip'
                  ? 'bg-sky-600 text-white border-sky-700 shadow-sm font-bold dark:bg-sky-500 dark:text-slate-950'
                  : 'border-sky-200/80 bg-sky-50 text-sky-800 hover:bg-sky-100 dark:border-sky-900/50 dark:bg-sky-950/40 dark:text-sky-300 dark:hover:bg-sky-900/60'
              }`}
            >
              <span>{tipFilter === 'has_system_tip' ? '✓ ทิประบบ' : '📱 ทิประบบ'}</span>
            </button>

            {!isGuest && (
              <>
                <button
                  onClick={() => setIncFilter(incFilter === 'special' ? 'all' : 'special')}
                  className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition active:scale-95 border ${
                    incFilter === 'special'
                      ? 'bg-orange-500 text-white border-orange-600 shadow-sm font-bold dark:bg-orange-500 dark:text-slate-950'
                      : 'border-orange-200/80 bg-orange-50 text-orange-800 hover:bg-orange-100 dark:border-orange-900/50 dark:bg-orange-950/40 dark:text-orange-300 dark:hover:bg-orange-900/60'
                  }`}
                >
                  <span>🔥</span>
                  <span>{incFilter === 'special' ? '✓ อินพิเศษ' : 'อินพิเศษ'}</span>
                </button>

                <button
                  onClick={() => setIncFilter(incFilter === 'gem' ? 'all' : 'gem')}
                  className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition active:scale-95 border ${
                    incFilter === 'gem'
                      ? 'bg-purple-600 text-white border-purple-700 shadow-sm font-bold dark:bg-purple-500 dark:text-slate-950'
                      : 'border-purple-200/80 bg-purple-50 text-purple-800 hover:bg-purple-100 dark:border-purple-900/50 dark:bg-purple-950/40 dark:text-purple-300 dark:hover:bg-purple-900/60'
                  }`}
                >
                  <span>💎</span>
                  <span>{incFilter === 'gem' ? '✓ อินเพชร' : 'อินเพชร'}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Row 3: Dropdowns for Day of Week, Tip, Profit, Sort Order & Reset */}
        <div className={`grid grid-cols-2 ${isGuest ? 'sm:grid-cols-4' : 'sm:grid-cols-3 lg:grid-cols-6'} gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-xs`}>
          {/* Day of Week Dropdown */}
          <div className="relative">
            <label className="block text-[10px] text-slate-400 font-medium mb-1">วันในสัปดาห์</label>
            <select
              value={dowFilter}
              onChange={(e) => setDowFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-emerald-500 focus:outline-none dark:border-slate-800 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">🗓️ ทุกวันในสัปดาห์</option>
              <option value="1">🟡 เฉพาะวันจันทร์</option>
              <option value="2">🌸 เฉพาะวันอังคาร</option>
              <option value="3">🟢 เฉพาะวันพุธ</option>
              <option value="4">🟠 เฉพาะวันพฤหัสบดี</option>
              <option value="5">🔵 เฉพาะวันศุกร์</option>
              <option value="6">🟣 เฉพาะวันเสาร์</option>
              <option value="0">🔴 เฉพาะวันอาทิตย์</option>
              <option value="weekday">💼 วันธรรมดา (จ.-ศ.)</option>
              <option value="weekend">🏖️ วันหยุด (ส.-อา.)</option>
            </select>
          </div>

          {/* Tip Filter Dropdown */}
          <div className="relative">
            <label className="block text-[10px] text-slate-400 font-medium mb-1">ตัวกรองทิป</label>
            <select
              value={tipFilter}
              onChange={(e) => setTipFilter(e.target.value as TipFilter)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-emerald-500 focus:outline-none dark:border-slate-800 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">🎁 ทิปทั้งหมด</option>
              <option value="has_tip">🎁 มีทิป (มือ/ระบบ)</option>
              <option value="has_hand_tip">👋 เฉพาะ Tip มือ</option>
              <option value="has_system_tip">📱 เฉพาะทิประบบ</option>
              <option value="has_both_tips">✨ ได้ทั้งมือ + ระบบ</option>
              <option value="no_tip">⚪ ไม่ได้ทิป</option>
            </select>
          </div>

          {/* Incentive Filter Dropdown */}
          {!isGuest && (
            <div className="relative">
              <label className="block text-[10px] text-slate-400 font-medium mb-1">อินเซนทีฟ (พิเศษ/เพชร)</label>
              <select
                value={incFilter}
                onChange={(e) => setIncFilter(e.target.value as IncFilter)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-emerald-500 focus:outline-none dark:border-slate-800 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="all">🎯 อินเซนทีฟทั้งหมด</option>
                <option value="any">🎯 มีอิน (พิเศษ/เพชร)</option>
                <option value="special">🔥 เฉพาะอินพิเศษ</option>
                <option value="gem">💎 เฉพาะอินเพชร</option>
                <option value="both">⭐ ได้ทั้งพิเศษ + เพชร</option>
                <option value="none">⚪ ไม่มีอินเซนทีฟ</option>
              </select>
            </div>
          )}

          {/* Profit Filter Dropdown */}
          {!isGuest && (
            <div className="relative">
              <label className="block text-[10px] text-slate-400 font-medium mb-1">ระดับกำไร</label>
              <select
                value={profitFilter}
                onChange={(e) => setProfitFilter(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-emerald-500 focus:outline-none dark:border-slate-800 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="all">💰 กำไรทุกระดับ</option>
                <option value="profit_300_399">💵 300 – 399.99 บาท</option>
                <option value="profit_400_499">💵 400 – 499.99 บาท</option>
                <option value="profit_500_599">💵 500 – 599.99 บาท</option>
                <option value="profit_gte600">💎 600 บาทขึ้นไป (600+ ฿)</option>
                <option value="profit_lt300">💵 ต่ำกว่า 300 บาท (&lt; 300 ฿)</option>
                <option value="loss">🔻 ขาดทุน/ไม่คุ้มน้ำมัน (≤ 0 ฿)</option>
              </select>
            </div>
          )}

          {/* Sort By Dropdown */}
          <div className="relative">
            <label className="block text-[10px] text-slate-400 font-medium mb-1">เรียงลำดับตาม</label>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-emerald-500 focus:outline-none dark:border-slate-800 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="date_desc">📅 วันที่: ล่าสุด → เก่าสุด</option>
              <option value="date_asc">📅 วันที่: เก่าสุด → ล่าสุด</option>
              {!isGuest && (
                <>
                  <option value="profit_desc">💰 กำไรสุทธิ: มากสุด</option>
                  <option value="profit_asc">💰 กำไรสุทธิ: น้อยสุด</option>
                  <option value="income_desc">📈 รายได้รวม: มากสุด</option>
                </>
              )}
              <option value="trips_desc">🛵 จำนวนงาน: มากสุด</option>
              <option value="tip_desc">🎁 รวมทิปทั้งหมด: มากสุด</option>
              <option value="tip_hand_desc">👋 Tip มือ: มากสุด</option>
              <option value="tip_system_desc">📱 ทิประบบ: มากสุด</option>
              <option value="distance_desc">🛵 ระยะทาง: มากสุด</option>
              <option value="hours_desc">⏱️ ชม.ขับ: มากสุด</option>
            </select>
          </div>

          {/* Reset Filters Button */}
          <div className={`flex flex-col justify-end ${isGuest ? 'col-span-1' : 'col-span-2 sm:col-span-3 lg:col-span-1'}`}>
            {hasActiveFilters ? (
              <button
                onClick={resetFilters}
                className="flex items-center justify-center gap-1.5 w-full rounded-xl border border-rose-300 bg-rose-50 py-1.5 px-3 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/60 transition active:scale-95 shadow-sm"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>ล้างตัวกรอง ({activeFilterCount})</span>
              </button>
            ) : (
              <div className="hidden lg:flex items-center justify-center py-1.5 text-[11px] text-slate-400">
                <span>(ตัวกรองมาตรฐาน)</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Dynamic Results Summary HUD Ribbon */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-emerald-200/80 bg-emerald-50/60 px-3.5 py-2.5 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/30">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700 dark:text-slate-300 font-medium">
          <span className="flex items-center gap-1 font-bold text-emerald-800 dark:text-emerald-300">
            <span>📊 แสดง {filteredEntries.length} วัน</span>
            <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
              (วิ่งงาน {filterStats.workCount} / หยุด {filterStats.restCount})
            </span>
          </span>
          <span>•</span>
          <span>
            กำไรสุทธิ:{' '}
            {isGuest ? (
              <span
                title="เฉพาะผู้ดูแลระบบ (Admin)"
                className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400 select-none"
              >
                <Lock className="h-3 w-3 text-amber-500 dark:text-amber-400" />
                <span>ล็อค</span>
              </span>
            ) : (
              <strong className="font-bold text-emerald-700 dark:text-emerald-400 font-mono">{fmt(filterStats.sumProfit)} ฿</strong>
            )}
          </span>
          <span>•</span>
          <span>
            รายได้รวม:{' '}
            {isGuest ? (
              <span
                title="เฉพาะผู้ดูแลระบบ (Admin)"
                className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400 select-none"
              >
                <Lock className="h-3 w-3 text-amber-500 dark:text-amber-400" />
                <span>ล็อค</span>
              </span>
            ) : (
              <strong className="font-bold text-slate-900 dark:text-white font-mono">{fmt(filterStats.sumIncome)} ฿</strong>
            )}
          </span>
          <span>•</span>
          <span>
            จำนวนงาน: <strong className="font-bold text-violet-700 dark:text-violet-300 font-mono">{fmtInt(filterStats.sumTrips)} งาน</strong>
          </span>
          {filterStats.sumTip > 0 && (
            <>
              <span>•</span>
              <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-bold font-mono">
                <span>🎁 ทิปมือ {fmt(filterStats.sumTip)} ฿</span>
              </span>
            </>
          )}
          {filterStats.sumTipSystem > 0 && (
            <>
              <span>•</span>
              <span className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 font-bold font-mono">
                <span>📱 ทิประบบ {fmt(filterStats.sumTipSystem)} ฿</span>
              </span>
            </>
          )}
          {filterStats.sumTotalTip > 0 && (
            <>
              <span>•</span>
              <span className="inline-flex items-center gap-1 text-orange-700 dark:text-orange-400 font-bold font-mono">
                <span>✨ รวมทิป {fmt(filterStats.sumTotalTip)} ฿</span>
              </span>
            </>
          )}
          {!isGuest && filterStats.incCount > 0 && (
            <>
              <span>•</span>
              <span className="inline-flex items-center gap-1 text-purple-700 dark:text-purple-400 font-bold font-mono">
                <span>🎯 มีอิน {filterStats.incCount} วัน</span>
              </span>
            </>
          )}
          <span>•</span>
          <span>
            น้ำมัน: <strong className="font-bold text-rose-600 dark:text-rose-400 font-mono">{fmt(filterStats.sumOil)} ฿</strong>
          </span>
          {filterStats.sumDist > 0 && (
            <>
              <span>•</span>
              <span>
                ระยะทาง: <strong className="font-bold text-blue-600 dark:text-blue-400 font-mono">{filterStats.sumDist.toFixed(1)} กม.</strong>
              </span>
            </>
          )}
        </div>

        {hasActiveFilters && (
          <button
            onClick={resetFilters}
            className="flex sm:hidden items-center gap-1 text-xs font-semibold text-rose-600 hover:underline dark:text-rose-400"
          >
            <RotateCcw className="h-3 w-3" />
            <span>ล้าง</span>
          </button>
        )}
      </div>

      {/* Table Card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto -webkit-overflow-scrolling-touch">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <th className="sticky left-0 z-20 bg-slate-100 dark:bg-slate-800 px-2.5 py-2.5 whitespace-nowrap border-r border-slate-200 dark:border-slate-700 shadow-[2px_0_4px_-1px_rgba(0,0,0,0.06)] dark:shadow-[2px_0_4px_-1px_rgba(0,0,0,0.35)]">วันที่</th>
                <th className="px-2 py-2.5 whitespace-nowrap text-right text-violet-600 dark:text-violet-400">งาน</th>
                <th
                  className="px-2 py-2.5 whitespace-nowrap text-right"
                  title={isGuest ? 'เฉพาะผู้ดูแลระบบ (Admin)' : undefined}
                >
                  <span className="inline-flex items-center justify-end gap-1">
                    <span>Grab (฿)</span>
                    {isGuest && <Lock className="h-3 w-3 text-amber-500 dark:text-amber-400 shrink-0" />}
                  </span>
                </th>
                <th className="px-2 py-2.5 whitespace-nowrap text-right text-orange-600 dark:text-orange-400">ทิป (฿)</th>
                <th
                  className="px-2 py-2.5 whitespace-nowrap text-right font-bold text-emerald-600 dark:text-emerald-400"
                  title={isGuest ? 'เฉพาะผู้ดูแลระบบ (Admin)' : undefined}
                >
                  <span className="inline-flex items-center justify-end gap-1">
                    <span>รวม (฿)</span>
                    {isGuest && <Lock className="h-3 w-3 text-amber-500 dark:text-amber-400 shrink-0" />}
                  </span>
                </th>
                <th className="px-2 py-2.5 whitespace-nowrap text-right">ระยะทาง</th>
                <th className="px-2 py-2.5 whitespace-nowrap text-right text-rose-500">น้ำมัน (฿)</th>
                <th className="px-2 py-2.5 whitespace-nowrap text-right">เติมจริง (฿)</th>
                <th
                  className="px-2 py-2.5 whitespace-nowrap text-right"
                  title={isGuest ? 'เฉพาะผู้ดูแลระบบ (Admin)' : undefined}
                >
                  <span className="inline-flex items-center justify-end gap-1">
                    <span>เครดิต (฿)</span>
                    {isGuest && <Lock className="h-3 w-3 text-amber-500 dark:text-amber-400 shrink-0" />}
                  </span>
                </th>
                <th
                  className="px-2 py-2.5 whitespace-nowrap text-right"
                  title={isGuest ? 'เฉพาะผู้ดูแลระบบ (Admin)' : undefined}
                >
                  <span className="inline-flex items-center justify-end gap-1">
                    <span>ถอน (฿)</span>
                    {isGuest && <Lock className="h-3 w-3 text-amber-500 dark:text-amber-400 shrink-0" />}
                  </span>
                </th>
                <th className="px-2 py-2.5 whitespace-nowrap text-right">ชม.</th>
                <th
                  className="px-2 py-2.5 whitespace-nowrap text-right font-black"
                  title={isGuest ? 'เฉพาะผู้ดูแลระบบ (Admin)' : undefined}
                >
                  <span className="inline-flex items-center justify-end gap-1">
                    <span>กำไรสุทธิ</span>
                    {isGuest && <Lock className="h-3 w-3 text-amber-500 dark:text-amber-400 shrink-0" />}
                  </span>
                </th>
                <th
                  className="px-2 py-2.5 whitespace-nowrap"
                  title={isGuest ? 'เฉพาะผู้ดูแลระบบ (Admin)' : undefined}
                >
                  <span className="inline-flex items-center gap-1">
                    <span>หมายเหตุ</span>
                    {isGuest && <Lock className="h-3 w-3 text-amber-500 dark:text-amber-400 shrink-0" />}
                  </span>
                </th>
                {!isGuest && (
                  <th className="sticky right-0 z-20 bg-slate-100 dark:bg-slate-800 px-2 py-2.5 text-center whitespace-nowrap border-l border-slate-200 dark:border-slate-700 shadow-[-2px_0_4px_-1px_rgba(0,0,0,0.06)] dark:shadow-[-2px_0_4px_-1px_rgba(0,0,0,0.35)]">
                    จัดการ
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredEntries.length === 0 ? (
                <tr>
                  <td colSpan={isGuest ? 13 : 14} className="py-12 text-center text-slate-400">
                    ไม่พบรายการข้อมูลตามตัวกรอง
                  </td>
                </tr>
              ) : (
                filteredEntries.map((r) => {
                  const p = profit(r);
                  const isW = isWorkDay(r);
                  const isOdoOnly = isOdometerOnlyEntry(r);
                  const tCount = tripsCount(r);
                  const odoVal = odometerValue(r);
                  const wDist = workDistance(r);
                  const wOil = workOil(r);
                  const wHours = workHours(r);
                  const distVal = wDist > 0 ? wDist.toFixed(1) : '—';
                  const handTip = Number(r.tip) || 0;
                  const sysTip = tipSystemValue(r);
                  const allTip = totalTipValue(r);
                  const oilReal = Number(r.oil_real) || 0;
                  const withdrawVal = Number(r.withdraw) || 0;
                  const creditVal = Number(r.credit) || 0;

                  return (
                    <tr
                      key={r.id}
                      className={`group hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition ${
                        isW ? '' : 'bg-slate-50/60 dark:bg-slate-900/50 text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      <td
                        className={`sticky left-0 z-10 ${
                          isW ? 'bg-white dark:bg-slate-900' : 'bg-slate-50 dark:bg-slate-900'
                        } group-hover:bg-slate-50 dark:group-hover:bg-slate-800 whitespace-nowrap px-2.5 py-2 text-slate-900 dark:text-white border-r border-slate-100 dark:border-slate-800 shadow-[2px_0_4px_-1px_rgba(0,0,0,0.04)] dark:shadow-[2px_0_4px_-1px_rgba(0,0,0,0.3)]`}
                      >
                        <div
                          className={`text-xs font-bold tracking-wide font-mono ${
                            isW ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {fmtDateSlash(r.date)}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">{fmtDateTh(r.date)}</div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right font-bold text-violet-600 dark:text-violet-400">
                        {tCount > 0 ? (
                          <span className="inline-flex items-center justify-end gap-1 rounded-md bg-violet-50 px-1.5 py-0.5 text-[11px] font-bold text-violet-700 dark:bg-violet-950/60 dark:text-violet-300 font-mono">
                            <span>{tCount}</span>
                            <span className="text-[10px] font-medium">งาน</span>
                          </span>
                        ) : (
                          <span className="text-slate-300 font-normal">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right font-mono font-medium">
                        {isGuest ? (
                          <LockedCell align="right" />
                        ) : Number(r.grab) > 0 ? (
                          fmt(r.grab)
                        ) : (
                          <span className="text-slate-300 font-sans font-normal">—</span>
                        )}
                      </td>
                      <td
                        className="whitespace-nowrap px-2 py-2 text-right text-orange-600 dark:text-orange-400 font-medium"
                        title={allTip > 0 ? `รวมทิป ${fmt(allTip)} ฿ (มือ ${fmt(handTip)} ฿ / ระบบ ${fmt(sysTip)} ฿)` : undefined}
                      >
                        {allTip <= 0 ? (
                          <span className="text-slate-300">—</span>
                        ) : handTip > 0 && sysTip > 0 ? (
                          <div className="flex flex-col items-end">
                            <span className="inline-flex items-center justify-end gap-0.5 rounded bg-orange-50 px-1.5 py-0.5 text-[11px] font-bold text-orange-700 dark:bg-orange-950/60 dark:text-orange-300 font-mono">
                              <span>✨</span>
                              <span>{fmt(allTip)}</span>
                            </span>
                            <div className="text-[10px] font-mono leading-tight mt-0.5 whitespace-nowrap">
                              <span className="text-amber-600 dark:text-amber-400">มือ {fmtCompact(handTip)}</span>
                              <span className="mx-0.5 text-slate-300 dark:text-slate-600">·</span>
                              <span className="text-sky-600 dark:text-sky-400">ระบบ {fmtCompact(sysTip)}</span>
                            </div>
                          </div>
                        ) : handTip > 0 ? (
                          <div className="flex flex-col items-end">
                            <span className="inline-flex items-center justify-end gap-0.5 text-xs font-bold text-amber-600 dark:text-amber-400 font-mono">
                              <span>🎁</span>
                              <span>{fmt(handTip)}</span>
                            </span>
                            <div className="text-[10px] text-amber-600/80 dark:text-amber-400/80 leading-tight">ทิปมือ</div>
                          </div>
                        ) : (
                          <div className="flex flex-col items-end">
                            <span className="inline-flex items-center justify-end gap-0.5 rounded bg-sky-50 px-1.5 py-0.5 text-[11px] font-bold text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 font-mono">
                              <span>📱</span>
                              <span>{fmt(sysTip)}</span>
                            </span>
                            <div className="text-[10px] text-sky-600/80 dark:text-sky-400/80 leading-tight">ทิประบบ</div>
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        {isGuest ? (
                          <LockedCell align="right" />
                        ) : isOdoOnly ? (
                          <span className="text-slate-300 font-sans font-normal">—</span>
                        ) : (
                          fmt(income(r))
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right font-bold text-blue-600 dark:text-blue-400">
                        {isOdoOnly && odoVal !== null ? (
                          <div className="flex flex-col items-end gap-0.5">
                            <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-1.5 py-0.5 text-[11px] font-bold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 font-mono">
                              <span>📟</span>
                              <span>{odoVal.toLocaleString('th-TH')} กม.</span>
                            </span>
                            <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500">
                              บันทึกไมล์ (ไม่วิ่งงาน)
                            </span>
                          </div>
                        ) : distVal !== '—' ? (
                          <div>
                            <div className="font-mono">{distVal} กม.</div>
                            {odoVal !== null && (
                              <div className="text-[10px] font-medium text-slate-400 dark:text-slate-500 font-mono">
                                ไมล์ {odoVal.toLocaleString('th-TH')}
                              </div>
                            )}
                          </div>
                        ) : odoVal !== null ? (
                          <div className="text-[10px] font-medium text-slate-400 dark:text-slate-500 font-mono">
                            ไมล์ {odoVal.toLocaleString('th-TH')}
                          </div>
                        ) : (
                          <span className="text-slate-300 font-normal">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right font-mono font-medium text-rose-600 dark:text-rose-400">
                        {wOil > 0 ? fmt(wOil) : <span className="text-slate-300 font-sans font-normal">—</span>}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right font-mono text-slate-600 dark:text-slate-400">
                        {oilReal > 0 ? fmt(oilReal) : <span className="text-slate-300 font-sans">—</span>}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right font-mono text-slate-600 dark:text-slate-400">
                        {isGuest ? (
                          <LockedCell align="right" />
                        ) : creditVal > 0 ? (
                          fmt(creditVal)
                        ) : (
                          <span className="text-slate-300 font-sans">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right font-mono text-slate-600 dark:text-slate-400">
                        {isGuest ? (
                          <LockedCell align="right" />
                        ) : withdrawVal > 0 ? (
                          fmt(withdrawVal)
                        ) : (
                          <span className="text-slate-300 font-sans">—</span>
                        )}
                      </td>
                      <td
                        className="whitespace-nowrap px-2 py-2 text-right text-slate-600 dark:text-slate-300 font-mono font-medium"
                        title={wHours > 0 ? `${wHours.toFixed(2)} ชม.` : undefined}
                      >
                        {wHours > 0 ? formatDuration(wHours, 'short') : <span className="text-slate-300 font-sans font-normal">—</span>}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right font-black">
                        {isGuest ? (
                          <LockedCell align="right" />
                        ) : isOdoOnly ? (
                          <span
                            className="text-xs font-medium text-slate-400 dark:text-slate-500"
                            title="บันทึกเฉพาะเลขไมล์ ไม่คิดกำไร"
                          >
                            —
                          </span>
                        ) : (
                          <span className={`font-mono font-black ${p >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'}`}>
                            {fmt(p)}
                          </span>
                        )}
                      </td>
                      <td
                        className="max-w-[140px] px-2 py-2 text-[11px] text-slate-500 dark:text-slate-400"
                        title={isGuest ? 'เฉพาะผู้ดูแลระบบ (Admin)' : (r.note || '')}
                      >
                        {isGuest ? (
                          <LockedCell align="left" />
                        ) : r.note ? (
                          <div className="flex items-center gap-1 flex-wrap">
                            {checkHasSpecialInc(r.note) && (
                              <span className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold bg-orange-100 text-orange-800 dark:bg-orange-950/70 dark:text-orange-300 shrink-0">
                                🔥 อินพิเศษ
                              </span>
                            )}
                            {checkHasGemInc(r.note) && (
                              <span className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-300 shrink-0">
                                💎 อินเพชร
                              </span>
                            )}
                            <span className="truncate">{r.note}</span>
                          </div>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      {!isGuest && (
                        <td
                          className={`sticky right-0 z-10 ${
                            isW ? 'bg-white dark:bg-slate-900' : 'bg-slate-50 dark:bg-slate-900'
                          } group-hover:bg-slate-50 dark:group-hover:bg-slate-800 whitespace-nowrap px-1.5 py-2 text-center border-l border-slate-100 dark:border-slate-800 shadow-[-2px_0_4px_-1px_rgba(0,0,0,0.04)] dark:shadow-[-2px_0_4px_-1px_rgba(0,0,0,0.3)]`}
                        >
                          <div className="flex items-center justify-center gap-0.5">
                            {IS_LINE_ENABLED && (
                              <button
                                onClick={() => handleSendLine(r)}
                                disabled={sendingLineId === r.id}
                                title="ส่งสรุปยอดวันนี้เข้า LINE"
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-emerald-50 hover:text-emerald-600 dark:hover:bg-emerald-950/50 transition active:scale-95 disabled:opacity-50"
                              >
                                {sendingLineId === r.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
                                ) : (
                                  <Send className="h-3.5 w-3.5" />
                                )}
                              </button>
                            )}
                            <button
                              onClick={() =>
                                setEditingEntry({
                                  ...r,
                                  tip_system: Number(r.tip_system) || 0,
                                  trips: tCount > 0 ? tCount : null,
                                  odometer: odoVal,
                                  ...(isOdoOnly ? { distance: null, oil: 0, hours: null } : {}),
                                })
                              }
                              title="แก้ไขข้อมูล"
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-emerald-600 dark:hover:bg-slate-800 transition active:scale-95"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              onClick={() => setDeleteConfirmId(r.id)}
                              title="ลบข้อมูล"
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 transition active:scale-95"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modals (Admin only) */}
      {!isGuest && (
        <>
          <ImportPreviewModal
            pendingImport={pendingImport}
            isImporting={isImporting}
            importStatusMsg={importStatusMsg}
            onCancel={() => setPendingImport(null)}
            onConfirm={confirmImport}
          />

          <EditEntryModal
            editingEntry={editingEntry}
            entries={entries}
            editLoading={editLoading}
            fuelSettings={fuelSettings}
            onChange={setEditingEntry}
            onClose={() => setEditingEntry(null)}
            onSave={handleSaveEdit}
          />

          <DeleteConfirmModal
            deleteConfirmId={deleteConfirmId}
            onCancel={() => setDeleteConfirmId(null)}
            onConfirm={handleDelete}
          />
        </>
      )}
    </div>
  );
}
