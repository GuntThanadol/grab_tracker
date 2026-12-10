import { GoogleGenAI, Interactions } from '@google/genai';
import { SupabaseClient } from '@supabase/supabase-js';
import { buildSignedExcelUrl } from '@/lib/exportToken';
import {
  prepareDeleteEntryAction,
  prepareEditEntryDraft,
  prepareEntryDraft,
  resolveAppUrl,
} from '@/lib/lineBotService';
import {
  evaluateMaintenance,
  generateDeletePreviewFlex,
  generateEntryPreviewFlex,
  generateExcelExportFlex,
  ParsedEntryDraft,
} from '@/lib/lineFlex';
import { getLatestOdometerServer } from '@/lib/lineBotService';
import { getLiveFuelPrices } from '@/lib/oilPrice';
import {
  appendChatMemoryServer,
  fetchBotSettingsServer,
  fetchFuelSettingsServer,
  getMonthRange,
  getRecentChatMemoryServer,
  getWeekRange,
  shiftDateStr,
} from '@/lib/supabaseAdmin';
import {
  fmt,
  fmtDateSlash,
  income,
  isWorkDay,
  profit,
  TH_DOWS,
  TH_DOWS_S,
  tipSystemValue,
  tripsCount,
  workDistance,
  workHours,
  workOil,
} from '@/lib/utils';
import { BotSettings, Entry, PendingBotAction } from '@/types';

const CONFIGURED_MODEL = process.env.GEMINI_MODEL?.trim();
const DEFAULT_MODEL_ORDER = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.1-flash-lite'] as const;
const PENDING_ACTION_TTL_MS = 30 * 60_000;

export interface GrabAiInput {
  text?: string;
  audio?: {
    dataBase64: string;
    mimeType: string;
    durationMs?: number;
  };
  appUrl: string;
}

export interface GrabAiResult {
  ok: boolean;
  configured: boolean;
  replyText: string;
  flexMessages: Record<string, unknown>[];
  transcript?: string;
}

function getThinkingLevelForModel(model: string): 'minimal' | 'low' {
  // gemini-3.5-flash-lite supports 'low' (far more accurate math/filtering than 'minimal')
  // while 3.1-flash-lite uses 'minimal' for speed as last fallback
  return model.includes('3.1-flash-lite') ? 'minimal' : 'low';
}

function getThaiDowIndex(dateStr: string): number {
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function isValidIsoDate(val: unknown): val is string {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim());
}

function finiteNumber(val: unknown): number | undefined {
  return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
}

function summarizeRows(rows: Entry[]) {
  const workRows = rows.filter(isWorkDay);
  const totalGrab = rows.reduce((s, r) => s + (Number(r.grab) || 0), 0);
  const totalTip = rows.reduce((s, r) => s + (Number(r.tip) || 0), 0);
  const totalTipSystem = rows.reduce((s, r) => s + tipSystemValue(r), 0);
  const totalIncome = rows.reduce((s, r) => s + income(r), 0);
  const totalTrips = rows.reduce((s, r) => s + tripsCount(r), 0);
  const totalOil = rows.reduce((s, r) => s + workOil(r), 0);
  const totalOilReal = rows.reduce((s, r) => s + (Number(r.oil_real) || 0), 0);
  const totalDist = rows.reduce((s, r) => s + workDistance(r), 0);
  const totalHours = rows.reduce((s, r) => s + workHours(r), 0);
  const totalWithdraw = rows.reduce((s, r) => s + (Number(r.withdraw) || 0), 0);
  const totalCredit = rows.reduce((s, r) => s + (Number(r.credit) || 0), 0);
  const totalProfit = rows.reduce((s, r) => s + profit(r), 0);

  return {
    daysRecorded: rows.length,
    workDays: workRows.length,
    restDays: rows.length - workRows.length,
    totalGrab,
    totalTip,
    totalTipSystem,
    totalIncome,
    totalTrips,
    totalOil,
    totalOilReal,
    totalDist,
    totalHours,
    totalWithdraw,
    totalCredit,
    totalProfit,
    avgProfitPerDay: workRows.length > 0 ? totalProfit / workRows.length : 0,
    avgIncomePerHr: totalHours > 0 ? totalIncome / totalHours : 0,
    avgIncomePerKm: totalDist > 0 ? totalIncome / totalDist : 0,
    workRows,
  };
}

function summarizeMonthHighlights(label: string, workRows: Entry[]): string {
  if (workRows.length === 0) return `${label}: ยังไม่มีวันวิ่งงาน`;

  let bestProfitDay: Entry | null = null;
  let worstProfitDay: Entry | null = null;
  let bestHourlyDay: Entry | null = null;
  let bestHourlyVal = -1;

  for (const r of workRows) {
    if (!bestProfitDay || profit(r) > profit(bestProfitDay)) bestProfitDay = r;
    if (!worstProfitDay || profit(r) < profit(worstProfitDay)) worstProfitDay = r;
    const hrs = workHours(r);
    if (hrs > 0) {
      const rate = income(r) / hrs;
      if (rate > bestHourlyVal) {
        bestHourlyVal = rate;
        bestHourlyDay = r;
      }
    }
  }

  const parts = [
    `${label} วันกำไรสูงสุด: ${bestProfitDay!.date} (${fmt(profit(bestProfitDay!))} ฿, ${tripsCount(bestProfitDay!)} งาน, ${workHours(bestProfitDay!)} ชม.)`,
    `วันกำไรต่ำสุด: ${worstProfitDay!.date} (${fmt(profit(worstProfitDay!))} ฿)`,
  ];
  if (bestHourlyDay) {
    parts.push(
      `วันรายได้ต่อชม.สูงสุด: ${bestHourlyDay.date} (${bestHourlyVal.toFixed(2)} ฿/ชม., กำไร ${fmt(profit(bestHourlyDay))} ฿)`
    );
  }
  return parts.join(' | ');
}

function formatSummaryLine(label: string, s: ReturnType<typeof summarizeRows>): string {
  return `${label}: วิ่ง ${s.workDays} วัน (หยุด ${s.restDays} วัน) | งาน ${s.totalTrips} งาน | ค่ารอบ ${fmt(s.totalGrab)} ฿ | ทิปมือ ${fmt(s.totalTip)} ฿ | ทิประบบ ${fmt(s.totalTipSystem)} ฿ | รายรับ ${fmt(s.totalIncome)} ฿ | น้ำมันประมาณ ${fmt(s.totalOil)} ฿ | เติมจริง ${fmt(s.totalOilReal)} ฿ | ระยะ ${s.totalDist.toFixed(1)} กม. | ชม. ${s.totalHours.toFixed(2)} | กำไรสุทธิ ${fmt(s.totalProfit)} ฿ (เฉลี่ย ${fmt(s.avgProfitPerDay)} ฿/วัน, ${s.avgIncomePerHr.toFixed(2)} ฿/ชม., ${s.avgIncomePerKm.toFixed(2)} ฿/กม.) | ถอน ${fmt(s.totalWithdraw)} ฿ | เครดิต ${fmt(s.totalCredit)} ฿`;
}

function formatExactWorkdayRow(r: Entry): string {
  const dow = TH_DOWS_S[getThaiDowIndex(r.date)] || '';
  return `• ${r.date} (${dow}): grab=${(Number(r.grab) || 0).toFixed(2)}, tip=${(Number(r.tip) || 0).toFixed(2)}, tip_system=${tipSystemValue(r).toFixed(2)}, trips=${tripsCount(r)}, dist=${workDistance(r).toFixed(1)}km, oil=${workOil(r).toFixed(2)}, oil_real=${(Number(r.oil_real) || 0).toFixed(2)}, profit=${profit(r).toFixed(2)}, hrs=${workHours(r)}, withdraw=${(Number(r.withdraw) || 0).toFixed(2)}${r.note ? `, note="${r.note}"` : ''}`;
}

/**
 * Builds a compact, PII-free, 2-decimal-exact snapshot of recent Grab Tracker data for Gemini RAG.
 */
export async function buildGrabDataContext(
  client: SupabaseClient,
  todayStr: string,
  preloadedBotSettings?: BotSettings
): Promise<string> {
  const since60 = shiftDateStr(todayStr, -60);
  const curWeek = getWeekRange(todayStr, 0);
  const prevWeek = getWeekRange(todayStr, -1);
  const curMonth = getMonthRange(todayStr, 0);
  const prevMonth = getMonthRange(todayStr, -1);
  const earliestDate = prevMonth.start < since60 ? prevMonth.start : since60;

  const [entriesRes, botSettingsRes, fuelSettings, latestOdo, liveOil] = await Promise.all([
    client
      .from('entries')
      .select('*')
      .gte('date', earliestDate)
      .lte('date', todayStr)
      .order('date', { ascending: false }),
    preloadedBotSettings
      ? Promise.resolve({ settings: preloadedBotSettings })
      : fetchBotSettingsServer(client),
    fetchFuelSettingsServer(client),
    getLatestOdometerServer(client),
    getLiveFuelPrices('bcp'),
  ]);

  const botSettings = botSettingsRes.settings;
  const allRows = (entriesRes.data || []) as Entry[];
  const todayRow = allRows.find((r) => r.date === todayStr);
  const thisWeekRows = allRows.filter((r) => r.date >= curWeek.start && r.date <= curWeek.end);
  const lastWeekRows = allRows.filter((r) => r.date >= prevWeek.start && r.date <= prevWeek.end);
  const thisMonthRows = allRows.filter((r) => r.date >= curMonth.start && r.date <= curMonth.end);
  const lastMonthRows = allRows.filter((r) => r.date >= prevMonth.start && r.date <= prevMonth.end);
  const last60Rows = allRows.filter((r) => r.date >= since60);

  const thisWeekSum = summarizeRows(thisWeekRows);
  const lastWeekSum = summarizeRows(lastWeekRows);
  const thisMonthSum = summarizeRows(thisMonthRows);
  const lastMonthSum = summarizeRows(lastMonthRows);

  const dowStats = Array.from({ length: 7 }, (_, idx) => {
    const dayRows = last60Rows.filter((r) => isWorkDay(r) && getThaiDowIndex(r.date) === idx);
    const totalP = dayRows.reduce((s, r) => s + profit(r), 0);
    const totalTr = dayRows.reduce((s, r) => s + tripsCount(r), 0);
    const totalH = dayRows.reduce((s, r) => s + workHours(r), 0);
    const totalInc = dayRows.reduce((s, r) => s + income(r), 0);
    return {
      name: TH_DOWS[idx],
      days: dayRows.length,
      avgProfit: dayRows.length > 0 ? totalP / dayRows.length : 0,
      avgTrips: dayRows.length > 0 ? totalTr / dayRows.length : 0,
      avgHourly: totalH > 0 ? totalInc / totalH : 0,
    };
  });

  const maint = evaluateMaintenance(latestOdo?.odometer ?? null, botSettings, todayStr);
  const trackerFuelPrice = fuelSettings.manual_price || fuelSettings.last_fetched_price || 39.09;
  const liveOilSummary = liveOil
    ? `ราคาน้ำมันหน้าปั๊มสดวันนี้ (${liveOil.brand.toUpperCase()} วันที่ ${liveOil.date}): แก๊สโซฮอล์ 95=${liveOil.prices.gasohol_95?.toFixed(2) ?? '-'}฿, 91=${liveOil.prices.gasohol_91?.toFixed(2) ?? '-'}฿, E20=${liveOil.prices.gasohol_e20?.toFixed(2) ?? '-'}฿, E85=${liveOil.prices.gasohol_e85?.toFixed(2) ?? '-'}฿, ดีเซล=${liveOil.prices.diesel?.toFixed(2) ?? '-'}฿ (ใช้ตอบเมื่อผู้ใช้ถามราคาน้ำมันวันนี้ โดยไม่ต้องอ้างอิง Grab Tracker)`
    : 'ราคาน้ำมันหน้าปั๊มสด: ดึงข้อมูลไม่สำเร็จชั่วคราว';
  const recentWorkdays = allRows.filter(isWorkDay).slice(0, 20).map(formatExactWorkdayRow);

  const todayDow = TH_DOWS[getThaiDowIndex(todayStr)] || '';
  const todayLine = todayRow
    ? `grab=${(Number(todayRow.grab) || 0).toFixed(2)}฿, tip=${(Number(todayRow.tip) || 0).toFixed(2)}฿, tip_system=${tipSystemValue(todayRow).toFixed(2)}฿, trips=${tripsCount(todayRow)}, dist=${workDistance(todayRow).toFixed(1)}km, oil=${workOil(todayRow).toFixed(2)}฿, profit=${profit(todayRow).toFixed(2)}฿, hrs=${workHours(todayRow)}`
    : 'ยังไม่มีข้อมูลบันทึกวันนี้';

  return [
    `[ข้อมูลจริงจากระบบ Grab Tracker ณ วันที่ ${todayStr} (วัน${todayDow})]`,
    liveOilSummary,
    `ตั้งค่าคำนวณค่าน้ำมันใน Grab Tracker: ปั๊ม=${fuelSettings.brand.toUpperCase()} (${fuelSettings.fuel_type}) ราคาที่ใช้คำนวณ=${trackerFuelPrice.toFixed(2)} ฿/ล. | อัตราสิ้นเปลือง ${fuelSettings.rate_km_per_l} กม./ล.`,
    `เป้าหมาย: กำไร/วัน ${botSettings.daily_goal.toFixed(2)} ฿ | งาน/สัปดาห์ ${botSettings.weekly_trips_goal} งาน | กำไร/เดือน ${botSettings.monthly_goal.toFixed(2)} ฿`,
    `ไมล์ล่าสุด & บำรุงรักษา: ${latestOdo ? `${latestOdo.odometer} กม. (${latestOdo.date})` : 'ไม่มีข้อมูลไมล์'} | ${maint.messages.length > 0 ? maint.messages.join(', ') : 'สถานะปกติ'} (น้ำมันเครื่องเหลือ ${maint.engineRemainingKm ?? '-'} กม., เฟืองท้ายเหลือ ${maint.gearRemainingKm ?? '-'} กม., พ.ร.บ.เหลือ ${maint.taxDaysLeft ?? '-'} วัน)`,
    `วันนี้ (${todayStr}): ${todayLine}`,
    formatSummaryLine(`สัปดาห์นี้ (${curWeek.start}..${curWeek.end})`, thisWeekSum),
    formatSummaryLine(`สัปดาห์ก่อน (${prevWeek.start}..${prevWeek.end})`, lastWeekSum),
    formatSummaryLine(`เดือนนี้ (${curMonth.monthKey}: ${curMonth.start}..${curMonth.end})`, thisMonthSum),
    summarizeMonthHighlights(`เดือนนี้ (${curMonth.monthKey})`, thisMonthSum.workRows),
    formatSummaryLine(`เดือนก่อน (${prevMonth.monthKey}: ${prevMonth.start}..${prevMonth.end})`, lastMonthSum),
    summarizeMonthHighlights(`เดือนก่อน (${prevMonth.monthKey})`, lastMonthSum.workRows),
    `สถิติแยกตามวันในสัปดาห์ (60 วันล่าสุด): ${dowStats.map((d) => `${d.name}(${d.days}วัน): เฉลี่ยกำไร ${d.avgProfit.toFixed(2)}฿/วัน, ${d.avgTrips.toFixed(1)}งาน, ${d.avgHourly.toFixed(2)}฿/ชม.`).join(' | ')}`,
    'วันวิ่งงานล่าสุด 20 วัน (ตัดวันหยุดออกแล้ว):',
    ...(recentWorkdays.length > 0 ? recentWorkdays : ['ไม่มีข้อมูล']),
  ].join('\n');
}

function buildPendingActionPromptNote(pendingAction: PendingBotAction | null | undefined): string {
  if (!pendingAction || !pendingAction.created_at) return '';
  const createdMs = Date.parse(pendingAction.created_at);
  if (!Number.isFinite(createdMs) || Date.now() - createdMs > PENDING_ACTION_TTL_MS) {
    return '';
  }

  if (pendingAction.type === 'upsert_entry') {
    const transcriptPart = pendingAction.transcript ? ` | transcript="${pendingAction.transcript}"` : '';
    return `[สถานะ Pending Draft ที่รอยืนยันอยู่ในขณะนี้]: type=upsert_entry, date=${pendingAction.date}, draft=${JSON.stringify(pendingAction.draft || {})}${transcriptPart}. หากผู้ใช้ส่งข้อความต่อยอด (เช่น "เพิ่มไมล์ 15680 ด้วย", "แก้ทิปเป็น 40", "ใส่หมายเหตุ...") ให้เรียก prepare_upsert_entry_draft โดยตั้ง date="${pendingAction.date}" และ merge_with_pending_or_existing=true พร้อมส่งเฉพาะฟิลด์ที่เพิ่มหรือแก้ไข`;
  }

  if (pendingAction.type === 'delete_entry') {
    return `[สถานะ Pending Delete ที่รอยืนยันอยู่ในขณะนี้]: type=delete_entry, date=${pendingAction.date} (รอผู้ใช้กดปุ่มยืนยันลบใน LINE)`;
  }

  return '';
}

interface QueryGrabEntriesArgs {
  start_date?: string;
  end_date?: string;
  workdays_only?: boolean;
  profit_lt?: number;
  profit_lte?: number;
  profit_gt?: number;
  profit_gte?: number;
  trips_lt?: number;
  trips_gte?: number;
  weekday?: number;
  note_contains?: string;
  sort_by?: 'date_asc' | 'date_desc' | 'profit_desc' | 'profit_asc' | 'hourly_desc' | 'trips_desc';
  limit?: number;
}

interface PrepareUpsertEntryDraftArgs {
  date?: string;
  grab?: number;
  tip?: number;
  tip_system?: number;
  trips?: number;
  odometer?: number;
  distance?: number;
  oil?: number;
  oil_real?: number;
  credit?: number;
  withdraw?: number;
  hours?: number;
  note?: string;
  merge_with_pending_or_existing?: boolean;
  is_rest_day?: boolean;
  transcript?: string;
}

interface PrepareDeleteEntryArgs {
  date: string;
  transcript?: string;
}

interface CreateExcelExportLinkArgs {
  start_date?: string;
  end_date?: string;
  label?: string;
}

interface ToolExecutionContext {
  appUrl: string;
  todayStr: string;
  flexMessages: Record<string, unknown>[];
  transcript?: string;
}

const QUERY_GRAB_ENTRIES_TOOL: Interactions.Tool = {
  type: 'function',
  name: 'query_grab_entries',
  description:
    'Deterministic SQL/TypeScript query over ALL Grab Tracker daily records in Supabase (any date range, any historical month). Always use this tool when counting days, filtering by profit/trips thresholds (e.g. profit_lt: 300), finding top/bottom days, searching notes, or querying dates older than the summary snapshot.',
  parameters: {
    type: 'object',
    properties: {
      start_date: {
        type: 'string',
        description: 'Inclusive start date in YYYY-MM-DD (e.g. 2026-11-01).',
      },
      end_date: {
        type: 'string',
        description: 'Inclusive end date in YYYY-MM-DD (e.g. 2026-11-30).',
      },
      workdays_only: {
        type: 'boolean',
        description: 'If true (default), includes only actual working days and excludes rest/odometer-only days.',
      },
      profit_lt: { type: 'number', description: 'Filter days where net profit is strictly less than (<) this THB value.' },
      profit_lte: { type: 'number', description: 'Filter days where net profit is <= this THB value.' },
      profit_gt: { type: 'number', description: 'Filter days where net profit is strictly greater than (>) this THB value.' },
      profit_gte: { type: 'number', description: 'Filter days where net profit is >= this THB value.' },
      trips_lt: { type: 'number', description: 'Filter days where trips count < value.' },
      trips_gte: { type: 'number', description: 'Filter days where trips count >= value.' },
      weekday: { type: 'number', description: 'Day of week filter: 0=Sunday, 1=Monday, ..., 6=Saturday.' },
      note_contains: { type: 'string', description: 'Case-insensitive substring match against note.' },
      sort_by: {
        type: 'string',
        enum: ['date_asc', 'date_desc', 'profit_desc', 'profit_asc', 'hourly_desc', 'trips_desc'],
        description: 'Sort order for returned rows (defaults to date_asc).',
      },
      limit: { type: 'number', description: 'Maximum detailed rows to return (default 35, max 60).' },
    },
  },
};

const PREPARE_UPSERT_ENTRY_DRAFT_TOOL: Interactions.Tool = {
  type: 'function',
  name: 'prepare_upsert_entry_draft',
  description:
    'Prepares a preview Flex Card for saving or editing a daily Grab Tracker entry (never writes directly to entries until the user clicks Confirm). Use for natural language/voice commands to record daily work, rest day, or edit/append fields on an existing or pending draft.',
  parameters: {
    type: 'object',
    properties: {
      date: { type: 'string', description: 'Target date in YYYY-MM-DD. Defaults to today if omitted.' },
      grab: { type: 'number', description: 'Grab fare revenue in THB.' },
      tip: { type: 'number', description: 'Cash tip (ทิปมือ) in THB.' },
      tip_system: { type: 'number', description: 'In-app/system tip (ทิประบบ) in THB.' },
      trips: { type: 'number', description: 'Number of completed trips/jobs.' },
      odometer: { type: 'number', description: 'Vehicle odometer reading in km.' },
      distance: { type: 'number', description: 'Distance travelled in km (if stated directly).' },
      oil: { type: 'number', description: 'Estimated fuel cost in THB (usually omitted so it auto-calculates).' },
      oil_real: { type: 'number', description: 'Actual fuel pump receipt paid in THB.' },
      credit: { type: 'number', description: 'Grab driver credit top-up in THB.' },
      withdraw: { type: 'number', description: 'Cash withdrawn to bank in THB.' },
      hours: { type: 'number', description: 'Working hours (decimal hours, e.g. 3.5 for 3h 30m).' },
      note: { type: 'string', description: 'Optional note or rest day reason.' },
      merge_with_pending_or_existing: {
        type: 'boolean',
        description:
          'Set true when editing/adding fields to an existing DB entry or an active pending draft (e.g. "เพิ่มไมล์ 15680 ด้วย", "แก้ทิปเป็น 40").',
      },
      is_rest_day: {
        type: 'boolean',
        description: 'Set true when user says they took a rest/day off (วันหยุด/พัก).',
      },
      transcript: {
        type: 'string',
        description: 'Short Thai transcript of what the user said when input was a voice message.',
      },
    },
  },
};

const PREPARE_DELETE_ENTRY_TOOL: Interactions.Tool = {
  type: 'function',
  name: 'prepare_delete_entry',
  description:
    'Prepares a Delete Confirmation Flex Card for a specific date (never deletes directly until the user clicks Confirm).',
  parameters: {
    type: 'object',
    properties: {
      date: { type: 'string', description: 'Target date to delete in YYYY-MM-DD.' },
      transcript: {
        type: 'string',
        description: 'Short Thai transcript of what the user said when input was a voice message.',
      },
    },
    required: ['date'],
  },
};

const CREATE_EXCEL_EXPORT_LINK_TOOL: Interactions.Tool = {
  type: 'function',
  name: 'create_excel_export_link',
  description:
    'Generates a time-limited signed Excel (.xlsx) download Flex Card for a requested date range or all data.',
  parameters: {
    type: 'object',
    properties: {
      start_date: { type: 'string', description: 'Optional inclusive start date YYYY-MM-DD.' },
      end_date: { type: 'string', description: 'Optional inclusive end date YYYY-MM-DD.' },
      label: { type: 'string', description: 'Short Thai period label for card title, e.g. "เดือนนี้", "สัปดาห์นี้", "ทั้งหมด".' },
    },
  },
};

const ALL_TOOLS: Interactions.Tool[] = [
  QUERY_GRAB_ENTRIES_TOOL,
  PREPARE_UPSERT_ENTRY_DRAFT_TOOL,
  PREPARE_DELETE_ENTRY_TOOL,
  CREATE_EXCEL_EXPORT_LINK_TOOL,
];

/**
 * Executes deterministic filtering, sorting, and exact 2-decimal aggregation against Supabase `entries`.
 */
async function executeQueryGrabEntries(client: SupabaseClient, args: QueryGrabEntriesArgs): Promise<string> {
  let query = client.from('entries').select('*').order('date', { ascending: true });
  if (args.start_date) query = query.gte('date', args.start_date);
  if (args.end_date) query = query.lte('date', args.end_date);

  const { data, error } = await query;
  if (error) {
    return JSON.stringify({ error: error.message });
  }

  const rangeRows = (data || []) as Entry[];
  const totalWorkdaysInRange = rangeRows.filter(isWorkDay).length;
  const totalRestDaysInRange = rangeRows.length - totalWorkdaysInRange;
  const workdaysOnly = args.workdays_only !== false;

  let filtered = rangeRows.filter((r) => {
    if (workdaysOnly && !isWorkDay(r)) return false;
    const p = profit(r);
    const tr = tripsCount(r);
    if (typeof args.profit_lt === 'number' && !(p < args.profit_lt)) return false;
    if (typeof args.profit_lte === 'number' && !(p <= args.profit_lte)) return false;
    if (typeof args.profit_gt === 'number' && !(p > args.profit_gt)) return false;
    if (typeof args.profit_gte === 'number' && !(p >= args.profit_gte)) return false;
    if (typeof args.trips_lt === 'number' && !(tr < args.trips_lt)) return false;
    if (typeof args.trips_gte === 'number' && !(tr >= args.trips_gte)) return false;
    if (typeof args.weekday === 'number' && getThaiDowIndex(r.date) !== args.weekday) return false;
    if (args.note_contains && !(r.note || '').toLowerCase().includes(args.note_contains.toLowerCase())) {
      return false;
    }
    return true;
  });

  const sortBy = args.sort_by || 'date_asc';
  filtered = [...filtered].sort((a, b) => {
    if (sortBy === 'date_desc') return b.date.localeCompare(a.date);
    if (sortBy === 'profit_desc') return profit(b) - profit(a);
    if (sortBy === 'profit_asc') return profit(a) - profit(b);
    if (sortBy === 'trips_desc') return tripsCount(b) - tripsCount(a);
    if (sortBy === 'hourly_desc') {
      const ha = workHours(a) > 0 ? income(a) / workHours(a) : 0;
      const hb = workHours(b) > 0 ? income(b) / workHours(b) : 0;
      return hb - ha;
    }
    return a.date.localeCompare(b.date);
  });

  const sum = summarizeRows(filtered);
  const maxRows = Math.min(60, Math.max(1, Number(args.limit) || 35));

  const rowsPayload = filtered.slice(0, maxRows).map((r) => {
    const hrs = workHours(r);
    const inc = income(r);
    return {
      date: r.date,
      weekday: TH_DOWS[getThaiDowIndex(r.date)] || '',
      grab: Number((Number(r.grab) || 0).toFixed(2)),
      tip: Number((Number(r.tip) || 0).toFixed(2)),
      tip_system: Number(tipSystemValue(r).toFixed(2)),
      income: Number(inc.toFixed(2)),
      oil: Number(workOil(r).toFixed(2)),
      oil_real: Number((Number(r.oil_real) || 0).toFixed(2)),
      profit: Number(profit(r).toFixed(2)),
      trips: tripsCount(r),
      distance_km: Number(workDistance(r).toFixed(1)),
      hours: hrs,
      income_per_hour: hrs > 0 ? Number((inc / hrs).toFixed(2)) : 0,
      withdraw: Number((Number(r.withdraw) || 0).toFixed(2)),
      note: r.note || '',
    };
  });

  return JSON.stringify({
    range_total_records: rangeRows.length,
    total_workdays_in_range: totalWorkdaysInRange,
    total_rest_days_in_range: totalRestDaysInRange,
    matched_count: filtered.length,
    summary: {
      total_grab: sum.totalGrab.toFixed(2),
      total_tip: sum.totalTip.toFixed(2),
      total_tip_system: sum.totalTipSystem.toFixed(2),
      total_income: sum.totalIncome.toFixed(2),
      total_oil: sum.totalOil.toFixed(2),
      total_oil_real: sum.totalOilReal.toFixed(2),
      total_profit: sum.totalProfit.toFixed(2),
      total_trips: sum.totalTrips,
      total_distance_km: sum.totalDist.toFixed(1),
      total_hours: sum.totalHours.toFixed(2),
      total_withdraw: sum.totalWithdraw.toFixed(2),
      avg_profit_per_matched_day: (filtered.length > 0 ? sum.totalProfit / filtered.length : 0).toFixed(2),
    },
    rows: rowsPayload,
    truncated: filtered.length > maxRows,
  });
}

function buildFreshDraftFromArgs(
  targetDate: string,
  args: PrepareUpsertEntryDraftArgs
): ParsedEntryDraft {
  if (args.is_rest_day) {
    const odo = finiteNumber(args.odometer);
    return {
      date: targetDate,
      grab: 0,
      tip: 0,
      tip_system: 0,
      trips: null,
      odometer: odo && odo > 0 ? Number(odo.toFixed(1)) : null,
      distance: null,
      oil: 0,
      oil_real: 0,
      credit: 0,
      withdraw: 0,
      hours: null,
      note: typeof args.note === 'string' && args.note.trim() ? args.note.trim() : 'หยุด',
    };
  }

  const grab = finiteNumber(args.grab);
  const tip = finiteNumber(args.tip);
  const tipSystem = finiteNumber(args.tip_system);
  const trips = finiteNumber(args.trips);
  const odo = finiteNumber(args.odometer);
  const dist = finiteNumber(args.distance);
  const oil = finiteNumber(args.oil);
  const oilReal = finiteNumber(args.oil_real);
  const credit = finiteNumber(args.credit);
  const withdraw = finiteNumber(args.withdraw);
  const hours = finiteNumber(args.hours);

  return {
    date: targetDate,
    grab: grab !== undefined && grab >= 0 ? grab : 0,
    tip: tip !== undefined && tip >= 0 ? tip : 0,
    tip_system: tipSystem !== undefined && tipSystem >= 0 ? tipSystem : 0,
    trips: trips !== undefined && trips > 0 ? Math.round(trips) : null,
    odometer: odo !== undefined && odo > 0 ? Number(odo.toFixed(1)) : null,
    distance: dist !== undefined && dist > 0 ? Number(dist.toFixed(1)) : null,
    oil: oil !== undefined && oil >= 0 ? oil : null,
    oil_real: oilReal !== undefined && oilReal >= 0 ? oilReal : 0,
    credit: credit !== undefined && credit >= 0 ? credit : 0,
    withdraw: withdraw !== undefined && withdraw >= 0 ? withdraw : 0,
    hours: hours !== undefined && hours > 0 ? Number(hours.toFixed(2)) : null,
    note: typeof args.note === 'string' ? args.note.trim() : '',
  };
}

function buildPatchFromArgs(args: PrepareUpsertEntryDraftArgs): Partial<ParsedEntryDraft> {
  const patch: Partial<ParsedEntryDraft> = {};

  if (args.is_rest_day) {
    patch.grab = 0;
    patch.tip = 0;
    patch.tip_system = 0;
    patch.trips = null;
    patch.hours = null;
    patch.note = typeof args.note === 'string' && args.note.trim() ? args.note.trim() : 'หยุด';
  }

  const grab = finiteNumber(args.grab);
  if (grab !== undefined && grab >= 0) patch.grab = grab;

  const tip = finiteNumber(args.tip);
  if (tip !== undefined && tip >= 0) patch.tip = tip;

  const tipSystem = finiteNumber(args.tip_system);
  if (tipSystem !== undefined && tipSystem >= 0) patch.tip_system = tipSystem;

  const trips = finiteNumber(args.trips);
  if (trips !== undefined && trips >= 0) patch.trips = trips > 0 ? Math.round(trips) : null;

  const odo = finiteNumber(args.odometer);
  if (odo !== undefined && odo > 0) patch.odometer = Number(odo.toFixed(1));

  const dist = finiteNumber(args.distance);
  if (dist !== undefined && dist > 0) patch.distance = Number(dist.toFixed(1));

  const oil = finiteNumber(args.oil);
  if (oil !== undefined && oil >= 0) patch.oil = oil;

  const oilReal = finiteNumber(args.oil_real);
  if (oilReal !== undefined && oilReal >= 0) patch.oil_real = oilReal;

  const credit = finiteNumber(args.credit);
  if (credit !== undefined && credit >= 0) patch.credit = credit;

  const withdraw = finiteNumber(args.withdraw);
  if (withdraw !== undefined && withdraw >= 0) patch.withdraw = withdraw;

  const hours = finiteNumber(args.hours);
  if (hours !== undefined && hours >= 0) patch.hours = hours > 0 ? Number(hours.toFixed(2)) : null;

  if (typeof args.note === 'string') patch.note = args.note.trim();

  return patch;
}

async function executePrepareUpsertEntryDraft(
  client: SupabaseClient,
  args: PrepareUpsertEntryDraftArgs,
  ctx: ToolExecutionContext
): Promise<string> {
  const targetDate = isValidIsoDate(args.date) ? args.date.trim() : ctx.todayStr;
  const transcript =
    typeof args.transcript === 'string' && args.transcript.trim() ? args.transcript.trim() : undefined;
  if (transcript) {
    ctx.transcript = transcript;
  }

  let prepared: Awaited<ReturnType<typeof prepareEntryDraft>> | null = null;

  if (args.merge_with_pending_or_existing) {
    const patch = buildPatchFromArgs(args);
    const editRes = await prepareEditEntryDraft(client, targetDate, patch, { transcript });
    if (editRes.found) {
      prepared = editRes.prepared;
    }
  }

  if (!prepared) {
    const draft = buildFreshDraftFromArgs(targetDate, args);
    prepared = await prepareEntryDraft(client, draft, { transcript });
  }

  ctx.flexMessages.push(
    generateEntryPreviewFlex(
      prepared.draft,
      prepared.prevOdoInfo,
      prepared.isExistingDate,
      prepared.confirmData,
      transcript
    )
  );

  return JSON.stringify({
    ok: true,
    status: 'pending_confirmation',
    is_existing_date: prepared.isExistingDate,
    draft: prepared.draft,
    message:
      'Preview Flex card prepared and pending user confirmation. Do NOT claim the entry is already saved.',
  });
}

async function executePrepareDeleteEntry(
  client: SupabaseClient,
  args: PrepareDeleteEntryArgs,
  ctx: ToolExecutionContext
): Promise<string> {
  if (!isValidIsoDate(args.date)) {
    return JSON.stringify({
      ok: false,
      error: 'invalid_date',
      message: 'ต้องระบุ date ในรูปแบบ YYYY-MM-DD',
    });
  }

  const targetDate = args.date.trim();
  const transcript =
    typeof args.transcript === 'string' && args.transcript.trim() ? args.transcript.trim() : undefined;
  if (transcript) {
    ctx.transcript = transcript;
  }

  const res = await prepareDeleteEntryAction(client, targetDate, transcript);
  if (!res.found) {
    return JSON.stringify({
      ok: false,
      found: false,
      date: targetDate,
      message: `ไม่พบข้อมูลของวันที่ ${targetDate} ในระบบ`,
    });
  }

  ctx.flexMessages.push(generateDeletePreviewFlex(res.entry, res.confirmData, transcript));

  return JSON.stringify({
    ok: true,
    found: true,
    status: 'pending_confirmation',
    date: res.entry.date,
    grab: Number(res.entry.grab) || 0,
    profit: Number(profit(res.entry).toFixed(2)),
    message:
      'Delete confirmation Flex card prepared. Do NOT claim the entry is already deleted; ask the user to press Confirm.',
  });
}

async function executeCreateExcelExportLink(
  client: SupabaseClient,
  args: CreateExcelExportLinkArgs,
  ctx: ToolExecutionContext
): Promise<string> {
  const startDate = args.start_date?.trim() || undefined;
  const endDate = args.end_date?.trim() || undefined;

  if ((startDate && !isValidIsoDate(startDate)) || (endDate && !isValidIsoDate(endDate))) {
    return JSON.stringify({
      ok: false,
      error: 'invalid_date',
      message: 'รูปแบบวันที่ start_date/end_date ต้องเป็น YYYY-MM-DD',
    });
  }

  let query = client.from('entries').select('*').order('date', { ascending: false });
  if (startDate) query = query.gte('date', startDate);
  if (endDate) query = query.lte('date', endDate);

  const { data, error } = await query;
  if (error) {
    return JSON.stringify({ ok: false, error: error.message });
  }

  const rows = (data || []) as Entry[];
  const totalProfit = rows.reduce((s, r) => s + profit(r), 0);
  const signed = buildSignedExcelUrl(ctx.appUrl, {
    start: startDate,
    end: endDate,
    ttlSeconds: 900,
  });

  if (!signed) {
    return JSON.stringify({
      ok: false,
      error: 'missing_export_secret',
      message:
        'ไม่สามารถสร้างลิงก์ดาวน์โหลด Excel ได้ เนื่องจากยังไม่ได้ตั้งค่า EXPORT_TOKEN_SECRET หรือ LINE_CHANNEL_SECRET บนเซิร์ฟเวอร์',
    });
  }

  const label = args.label?.trim();
  const title = label ? `📊 ไฟล์ Excel (${label})` : '📊 ดาวน์โหลดรายงาน Excel';
  const subtitle =
    startDate && endDate
      ? `${fmtDateSlash(startDate)} – ${fmtDateSlash(endDate)}`
      : startDate
      ? `ตั้งแต่ ${fmtDateSlash(startDate)}`
      : endDate
      ? `ถึง ${fmtDateSlash(endDate)}`
      : 'ข้อมูลทั้งหมดในระบบ';

  ctx.flexMessages.push(
    generateExcelExportFlex({
      title,
      subtitle,
      rowCount: rows.length,
      downloadUrl: signed.url,
      ttlMinutes: signed.ttlMinutes,
      totalProfit,
    })
  );

  return JSON.stringify({
    ok: true,
    row_count: rows.length,
    total_profit: Number(totalProfit.toFixed(2)),
    ttl_minutes: signed.ttlMinutes,
    subtitle,
  });
}

async function dispatchToolCall(
  client: SupabaseClient,
  call: Interactions.FunctionCallStep,
  ctx: ToolExecutionContext
): Promise<string> {
  const args = (call.arguments || {}) as Record<string, unknown>;
  switch (call.name) {
    case 'query_grab_entries':
      return executeQueryGrabEntries(client, args as unknown as QueryGrabEntriesArgs);
    case 'prepare_upsert_entry_draft':
      return executePrepareUpsertEntryDraft(client, args as unknown as PrepareUpsertEntryDraftArgs, ctx);
    case 'prepare_delete_entry':
      return executePrepareDeleteEntry(client, args as unknown as PrepareDeleteEntryArgs, ctx);
    case 'create_excel_export_link':
      return executeCreateExcelExportLink(client, args as unknown as CreateExcelExportLinkArgs, ctx);
    default:
      return JSON.stringify({ error: `Unknown tool ${call.name}` });
  }
}

function cleanTextForLine(raw: string): string {
  const cleaned = raw
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/`{1,3}([^`]*)`{1,3}/g, '$1')
    .trim();

  if (cleaned.length <= 4500) return cleaned;
  return `${cleaned.slice(0, 4450).trim()}\n\n...(ข้อความถูกตัดให้พอดีกับ LINE)`;
}

function isQuotaOrRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /429|RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(msg);
}

interface RunModelResult {
  text: string;
  flexMessages: Record<string, unknown>[];
  transcript?: string;
}

async function runModelWithTools(
  ai: GoogleGenAI,
  client: SupabaseClient,
  model: string,
  baseHistory: Interactions.Step[],
  systemInstruction: string,
  appUrl: string,
  todayStr: string
): Promise<RunModelResult | null> {
  const history: Interactions.Step[] = [...baseHistory];
  const toolCtx: ToolExecutionContext = {
    appUrl,
    todayStr,
    flexMessages: [],
  };

  const generationConfig: Interactions.GenerationConfig = {
    max_output_tokens: 1000,
    thinking_level: getThinkingLevelForModel(model),
  };
  const requestOptions = {
    timeout_ms: 12000,
    retries: { strategy: 'none' as const },
  };

  for (let round = 0; round < 3; round++) {
    const response = await ai.interactions.create(
      {
        model,
        input: history,
        system_instruction: systemInstruction,
        tools: ALL_TOOLS,
        store: false,
        generation_config: generationConfig,
      },
      requestOptions
    );

    const steps = response.steps || [];
    const functionCalls = steps.filter(
      (s): s is Interactions.FunctionCallStep => s.type === 'function_call'
    );

    if (functionCalls.length === 0) {
      const text = response.output_text?.trim() || '';
      if (!text && toolCtx.flexMessages.length === 0) {
        return null;
      }
      return {
        text: text || 'กรุณาตรวจสอบรายละเอียดในการ์ดด้านล่างครับ',
        flexMessages: toolCtx.flexMessages,
        transcript: toolCtx.transcript,
      };
    }

    history.push(...steps);

    const results = await Promise.all(
      functionCalls.map(async (call) => ({
        call,
        resultStr: await dispatchToolCall(client, call, toolCtx),
      }))
    );

    for (const { call, resultStr } of results) {
      history.push({
        type: 'function_result',
        name: call.name!,
        call_id: call.id!,
        result: resultStr,
      });
    }
  }

  if (toolCtx.flexMessages.length > 0) {
    return {
      text: 'กรุณาตรวจสอบรายละเอียดในการ์ดด้านล่างครับ',
      flexMessages: toolCtx.flexMessages,
      transcript: toolCtx.transcript,
    };
  }

  return null;
}

/**
 * Answers free-form driver questions, voice commands, and write/export actions via Gemini Interactions API
 * grounded with live Supabase data, short-term chat memory, and preview-confirmed write tools.
 */
export async function askGrabAiAssistant(
  client: SupabaseClient,
  input: GrabAiInput | string,
  todayStr: string
): Promise<GrabAiResult> {
  const normalized: GrabAiInput =
    typeof input === 'string'
      ? { text: input, appUrl: resolveAppUrl() }
      : { ...input, appUrl: input.appUrl || resolveAppUrl() };

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return { ok: false, configured: false, replyText: '', flexMessages: [] };
  }

  if (!normalized.audio && !(normalized.text || '').trim()) {
    return {
      ok: false,
      configured: true,
      replyText: 'กรุณาส่งข้อความหรือข้อความเสียงคำสั่งครับ',
      flexMessages: [],
    };
  }

  const [recentMemory, botSettingsRes] = await Promise.all([
    getRecentChatMemoryServer(client, 8, 15).catch(() => []),
    fetchBotSettingsServer(client).catch(() => ({ settings: undefined, tableExists: false })),
  ]);
  const botSettings = botSettingsRes.settings;

  let dataContext = '';
  try {
    dataContext = await buildGrabDataContext(client, todayStr, botSettings);
  } catch (ctxErr) {
    console.error('Failed to build Grab RAG context:', ctxErr);
    dataContext = `[ไม่สามารถโหลดข้อมูลสถิติจากฐานข้อมูลได้ชั่วคราว วันที่ ${todayStr}]`;
  }

  const curWeek = getWeekRange(todayStr, 0);
  const curMonth = getMonthRange(todayStr, 0);
  const prevMonth = getMonthRange(todayStr, -1);
  const yesterdayStr = shiftDateStr(todayStr, -1);
  const pendingNote = buildPendingActionPromptNote(botSettings?.pending_action);

  const systemInstruction = [
    'คุณคือ "ผู้ช่วยอัจฉริยะ Grab Smart Tracker" ประจำแชท LINE ของไรเดอร์',
    'กติกาสำคัญ (ต้องปฏิบัติตามอย่างเคร่งครัด):',
    '1. ตอบเป็นภาษาไทยที่สุภาพ เป็นกันเอง กระชับ อ่านง่ายบนหน้าจอมือถือ LINE ใช้เฉพาะอีโมจิ Unicode จริง (เช่น 🛵 📊 😊) ห้ามพิมพ์ shortcode แบบ :motor_scooter: และห้ามใช้ตาราง Markdown หรือ ** หรือ ```',
    `2. วันที่อ้างอิง: วันนี้=${todayStr}, เมื่อวาน=${yesterdayStr}, สัปดาห์นี้=${curWeek.start}..${curWeek.end}, เดือนนี้=${curMonth.start}..${curMonth.end}, เดือนก่อน=${prevMonth.start}..${prevMonth.end}`,
    '3. เมื่อผู้ใช้ถามคำถามที่ต้องนับจำนวนวัน, กรองตามเงื่อนไขตัวเลข (เช่น "กำไรไม่ถึง 300"), เปรียบเทียบรายเดือน/สัปดาห์, หาวันดีสุด/แย่สุด, ค้นหาหมายเหตุ, หรือถามข้อมูลย้อนหลัง ต้องเรียกใช้ query_grab_entries เสมอ และคัดลอก matched_count กับทศนิยม 2 ตำแหน่งอย่างแม่นยำ',
    '4. เมื่อผู้ใช้สั่งบันทึกยอด, วันหยุด, แก้ไขข้อมูล, หรือส่งเสียงพูดตัวเลขงาน ให้เรียก prepare_upsert_entry_draft เสมอ (หากเป็นการแก้/เพิ่มช่องจากรายการเดิมหรือ pending draft ให้ตั้ง merge_with_pending_or_existing=true)',
    '5. เมื่อผู้ใช้สั่งลบข้อมูลของวันที่ระบุ ให้เรียก prepare_delete_entry เสมอ',
    '6. เมื่อผู้ใช้ขอไฟล์ Excel / ส่งออกรายงาน / export xlsx ให้เรียก create_excel_export_link พร้อมกำหนด start_date, end_date และ label ให้ตรงช่วงเวลาที่ขอ',
    '7. กฎความปลอดภัยสำคัญที่สุด: ห้ามอ้างว่าข้อมูลถูกบันทึกหรือถูกลบเรียบร้อยแล้วเมื่อเรียกใช้ prepare_upsert_entry_draft หรือ prepare_delete_entry ให้บอกผู้ใช้ชัดเจนว่าได้เตรียมการ์ดพรีวิวไว้ให้แล้ว กรุณาตรวจสอบและกดปุ่ม "ยืนยัน" เพื่อบันทึก/ลบจริง',
    '8. เมื่อเครื่องมือสร้าง Flex Card ให้แล้ว (prepare_* หรือ create_excel_export_link) ให้ตอบข้อความสั้นกระชับเพียง 1-3 บรรทัดเพื่อชี้ให้ดูการ์ดด้านล่าง',
    '9. ถ้าเป็นคำถามทั่วไปที่ไม่เกี่ยวกับสถิติ Grab (เช่น ดูแลรักษามอเตอร์ไซค์, แปลภาษา) ให้ตอบได้เลยโดยไม่ต้องเรียกเครื่องมือ',
    ...(pendingNote ? ['', pendingNote] : []),
    '',
    dataContext,
  ].join('\n');

  const baseHistory: Interactions.Step[] = recentMemory.map((t) =>
    t.role === 'user'
      ? { type: 'user_input', content: [{ type: 'text', text: t.text }] }
      : { type: 'model_output', content: [{ type: 'text', text: t.text }] }
  );

  if (normalized.audio) {
    baseHistory.push({
      type: 'user_input',
      content: [
        {
          type: 'text',
          text: 'ผู้ใช้ส่งข้อความเสียงภาษาไทย ให้ฟังและเข้าใจคำสั่ง แล้วเรียกเครื่องมือที่เหมาะสม (หากเป็นการบันทึก/แก้ไข/ลบ ให้ใส่ข้อความที่ถอดเสียงได้สั้นๆ ในพารามิเตอร์ transcript ด้วย)',
        },
        {
          type: 'audio',
          data: normalized.audio.dataBase64,
          mime_type: normalized.audio.mimeType,
        },
      ],
    });
  } else {
    baseHistory.push({
      type: 'user_input',
      content: [{ type: 'text', text: (normalized.text || '').trim() }],
    });
  }

  const modelQueue = Array.from(
    new Set(
      CONFIGURED_MODEL
        ? [CONFIGURED_MODEL, ...DEFAULT_MODEL_ORDER]
        : [...DEFAULT_MODEL_ORDER]
    )
  );

  const ai = new GoogleGenAI({ apiKey });
  let lastError: unknown = null;

  for (const model of modelQueue) {
    try {
      const output = await runModelWithTools(
        ai,
        client,
        model,
        baseHistory,
        systemInstruction,
        normalized.appUrl,
        todayStr
      );
      if (output) {
        const cleanReply = output.text ? cleanTextForLine(output.text) : '';
        const userTurnText = normalized.audio
          ? output.transcript
            ? `[ข้อความเสียง] ${output.transcript}`
            : '[ข้อความเสียง]'
          : (normalized.text || '').trim();
        const modelTurnText =
          cleanReply ||
          (output.flexMessages.length > 0 ? '[ส่งการ์ดพรีวิว/ลิงก์ให้ผู้ใช้ยืนยัน]' : '');

        if (userTurnText && modelTurnText) {
          try {
            await appendChatMemoryServer(client, [
              { role: 'user', text: userTurnText },
              { role: 'model', text: modelTurnText },
            ]);
          } catch (memErr) {
            console.error('Failed to append chat memory:', memErr);
          }
        }

        return {
          ok: true,
          configured: true,
          replyText: cleanReply,
          flexMessages: output.flexMessages,
          ...(output.transcript ? { transcript: output.transcript } : {}),
        };
      }
    } catch (err) {
      lastError = err;
      console.error(`Gemini (${model}) error:`, err);
    }
  }

  if (isQuotaOrRateLimitError(lastError)) {
    return {
      ok: false,
      configured: true,
      replyText:
        '⏳ ตอนนี้โควตาฟรีของ Gemini AI ถูกใช้งานเต็มชั่วคราว (Rate Limit) รอประมาณ 1 นาทีแล้วลองใหม่อีกครั้งนะครับ\n\n💡 ระหว่างนี้กดปุ่มลัดด้านล่าง (วันนี้ / สัปดาห์นี้ / เดือนนี้) หรือพิมพ์ "ย้อนกลับ" ใช้งานได้ตามปกติเลยครับ',
      flexMessages: [],
    };
  }

  return {
    ok: false,
    configured: true,
    replyText:
      '⚠️ ขออภัยครับ ระบบ AI ขัดข้องชั่วคราว ลองถามใหม่อีกครั้งหรือพิมพ์ "ช่วยเหลือ" เพื่อดูคำสั่งลัดทั้งหมดครับ',
    flexMessages: [],
  };
}
