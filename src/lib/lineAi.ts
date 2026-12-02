import { GoogleGenAI } from '@google/genai';
import { SupabaseClient } from '@supabase/supabase-js';
import { evaluateMaintenance } from '@/lib/lineFlex';
import { getLatestOdometerServer } from '@/lib/lineBotService';
import {
  fetchBotSettingsServer,
  fetchFuelSettingsServer,
  getMonthRange,
  getWeekRange,
  shiftDateStr,
} from '@/lib/supabaseAdmin';
import {
  fmt,
  income,
  isWorkDay,
  profit,
  TH_DOWS,
  TH_DOWS_S,
  tripsCount,
  workDistance,
  workHours,
  workOil,
} from '@/lib/utils';
import { Entry } from '@/types';

const CONFIGURED_MODEL = process.env.GEMINI_MODEL?.trim();
const DEFAULT_MODEL_ORDER = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.1-flash-lite'] as const;

function getThinkingLevelForModel(model: string): 'minimal' | 'low' {
  return model.toLowerCase().includes('lite') ? 'minimal' : 'low';
}

function summarizeRows(rows: Entry[]) {
  const workRows = rows.filter(isWorkDay);
  const totalGrab = rows.reduce((s, r) => s + (Number(r.grab) || 0), 0);
  const totalTip = rows.reduce((s, r) => s + (Number(r.tip) || 0), 0);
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
    parts.push(`วันรายได้ต่อชม.สูงสุด: ${bestHourlyDay.date} (${bestHourlyVal.toFixed(0)} ฿/ชม., กำไร ${fmt(profit(bestHourlyDay))} ฿)`);
  }
  return parts.join(' | ');
}

function getThaiDowIndex(dateStr: string): number {
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function formatSummaryLine(label: string, s: ReturnType<typeof summarizeRows>): string {
  return `${label}: วิ่ง ${s.workDays} วัน (หยุด ${s.restDays} วัน) | งาน ${s.totalTrips} งาน | ค่ารอบ ${fmt(s.totalGrab)} ฿ | ทิป ${fmt(s.totalTip)} ฿ | รายรับ ${fmt(s.totalIncome)} ฿ | น้ำมันประมาณ ${fmt(s.totalOil)} ฿ | เติมจริง ${fmt(s.totalOilReal)} ฿ | ระยะ ${s.totalDist.toFixed(1)} กม. | ชม. ${s.totalHours.toFixed(1)} | กำไรสุทธิ ${fmt(s.totalProfit)} ฿ (เฉลี่ย ${fmt(s.avgProfitPerDay)} ฿/วัน, ${s.avgIncomePerHr.toFixed(0)} ฿/ชม., ${s.avgIncomePerKm.toFixed(1)} ฿/กม.) | ถอน ${fmt(s.totalWithdraw)} ฿ | เครดิต ${fmt(s.totalCredit)} ฿`;
}

/**
 * Builds a compact, PII-free snapshot of the driver's Grab Tracker data from Supabase for Gemini RAG.
 */
export async function buildGrabDataContext(client: SupabaseClient, todayStr: string): Promise<string> {
  const since60 = shiftDateStr(todayStr, -60);
  const curWeek = getWeekRange(todayStr, 0);
  const prevWeek = getWeekRange(todayStr, -1);
  const curMonth = getMonthRange(todayStr, 0);
  const prevMonth = getMonthRange(todayStr, -1);
  const earliestDate = prevMonth.start < since60 ? prevMonth.start : since60;

  const [entriesRes, { settings: botSettings }, fuelSettings, latestOdo] = await Promise.all([
    client
      .from('entries')
      .select('*')
      .gte('date', earliestDate)
      .lte('date', todayStr)
      .order('date', { ascending: false }),
    fetchBotSettingsServer(client),
    fetchFuelSettingsServer(client),
    getLatestOdometerServer(client),
  ]);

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

  // Day-of-week breakdown across last 60 days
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
  const fuelPrice = fuelSettings.manual_price || fuelSettings.last_fetched_price || 39.09;
  const recent35 = allRows.slice(0, 35).map((r) => {
    const dow = TH_DOWS_S[getThaiDowIndex(r.date)] || '';
    return `• ${r.date} (${dow}): grab=${Number(r.grab) || 0}, tip=${Number(r.tip) || 0}, trips=${tripsCount(r)}, dist=${workDistance(r).toFixed(1)}km, oil=${workOil(r).toFixed(1)}, oil_real=${Number(r.oil_real) || 0}, profit=${profit(r).toFixed(1)}, hrs=${workHours(r)}, withdraw=${Number(r.withdraw) || 0}${r.note ? `, note="${r.note}"` : ''}`;
  });

  const todayDow = TH_DOWS[getThaiDowIndex(todayStr)] || '';
  const todayLine = todayRow
    ? `grab=${Number(todayRow.grab) || 0}฿, tip=${Number(todayRow.tip) || 0}฿, trips=${tripsCount(todayRow)}, dist=${workDistance(todayRow).toFixed(1)}km, oil=${workOil(todayRow).toFixed(1)}฿, profit=${profit(todayRow).toFixed(1)}฿, hrs=${workHours(todayRow)}`
    : 'ยังไม่มีข้อมูลบันทึกวันนี้';

  return [
    `[ข้อมูลจริงจากระบบ Grab Tracker ณ วันที่ ${todayStr} (วัน${todayDow})]`,
    `รถ & น้ำมัน: ปั๊ม=${fuelSettings.brand.toUpperCase()} (${fuelSettings.fuel_type}) ราคา ${fuelPrice} ฿/ล. | อัตราสิ้นเปลือง ${fuelSettings.rate_km_per_l} กม./ล.`,
    `เป้าหมาย: กำไร/วัน ${botSettings.daily_goal} ฿ | งาน/สัปดาห์ ${botSettings.weekly_trips_goal} งาน | กำไร/เดือน ${botSettings.monthly_goal} ฿`,
    `ไมล์ล่าสุด & บำรุงรักษา: ${latestOdo ? `${latestOdo.odometer} กม. (${latestOdo.date})` : 'ไม่มีข้อมูลไมล์'} | ${maint.messages.length > 0 ? maint.messages.join(', ') : 'สถานะปกติ'} (น้ำมันเครื่องเหลือ ${maint.engineRemainingKm ?? '-'} กม., เฟืองท้ายเหลือ ${maint.gearRemainingKm ?? '-'} กม., พ.ร.บ.เหลือ ${maint.taxDaysLeft ?? '-'} วัน)`,
    `วันนี้ (${todayStr}): ${todayLine}`,
    formatSummaryLine(`สัปดาห์นี้ (${curWeek.start}..${curWeek.end})`, thisWeekSum),
    formatSummaryLine(`สัปดาห์ก่อน (${prevWeek.start}..${prevWeek.end})`, lastWeekSum),
    formatSummaryLine(`เดือนนี้ (${curMonth.monthKey})`, thisMonthSum),
    summarizeMonthHighlights(`เดือนนี้ (${curMonth.monthKey})`, thisMonthSum.workRows),
    formatSummaryLine(`เดือนก่อน (${prevMonth.monthKey})`, lastMonthSum),
    summarizeMonthHighlights(`เดือนก่อน (${prevMonth.monthKey})`, lastMonthSum.workRows),
    `สถิติแยกตามวันในสัปดาห์ (60 วันล่าสุด): ${dowStats.map((d) => `${d.name}(${d.days}วัน): เฉลี่ยกำไร ${d.avgProfit.toFixed(0)}฿/วัน, ${d.avgTrips.toFixed(1)}งาน, ${d.avgHourly.toFixed(0)}฿/ชม.`).join(' | ')}`,
    'รายการ 35 วันล่าสุด:',
    ...(recent35.length > 0 ? recent35 : ['ไม่มีข้อมูล']),
  ].join('\n');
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

/**
 * Answers free-form driver or general questions via Gemini Interactions API (Free Tier) grounded with Supabase data.
 */
export async function askGrabAiAssistant(
  client: SupabaseClient,
  question: string,
  todayStr: string
): Promise<{ ok: boolean; configured: boolean; replyText: string }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return { ok: false, configured: false, replyText: '' };
  }

  let dataContext = '';
  try {
    dataContext = await buildGrabDataContext(client, todayStr);
  } catch (ctxErr) {
    console.error('Failed to build Grab RAG context:', ctxErr);
    dataContext = `[ไม่สามารถโหลดข้อมูลสถิติจากฐานข้อมูลได้ชั่วคราว วันที่ ${todayStr}]`;
  }

  const systemInstruction = [
    'คุณคือ "ผู้ช่วยอัจฉริยะ Grab Smart Tracker" ประจำแชท LINE ของไรเดอร์',
    'กติกาการตอบ:',
    '1. ตอบเป็นภาษาไทยที่สุภาพ เป็นกันเอง กระชับ อ่านง่ายบนหน้าจอมือถือ LINE (ใช้หัวข้อสั้นๆ, bullet "•", และอีโมจิช่วยให้อ่านง่าย ห้ามใช้ตาราง Markdown และหลีกเลี่ยงเครื่องหมาย ** หรือ ```)',
    '2. ถ้าผู้ใช้ถามเกี่ยวกับรายได้ กำไร ค่ารอบ ทิป จำนวนงาน ค่าน้ำมัน ระยะทาง ชั่วโมงวิ่ง เป้าหมาย หรือการเช็คระยะรถ ให้คำนวณและอ้างอิงจาก [ข้อมูลจริงจากระบบ Grab Tracker] ด้านล่างนี้เท่านั้น ห้ามเดาหรือเมคตัวเลขเอง ถ้าไม่มีข้อมูลในระบบให้บอกตรงๆ',
    '3. ถ้าผู้ใช้ถามคำถามทั่วไป (เช่น การดูแลรักษามอเตอร์ไซค์ Wave 125i, การวางแผนการเงิน, เทคนิคขับ Grab, หรือเรื่องอื่นๆ) ให้ตอบอย่างมีประโยชน์ กระชับ และเป็นมิตร',
    '4. ถ้าดูเหมือนผู้ใช้ตั้งใจจะพิมพ์บันทึกยอดแต่พิมพ์ไม่ครบ ให้แนะนำตัวอย่างสั้นๆ เช่น: "450 ทิป 30 งาน 11 ไมล์ 15420 3.5ชม"',
    '',
    dataContext,
  ].join('\n');

  const modelQueue = Array.from(
    new Set(
      CONFIGURED_MODEL
        ? [CONFIGURED_MODEL, 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']
        : [...DEFAULT_MODEL_ORDER]
    )
  );

  const ai = new GoogleGenAI({ apiKey });
  let lastError: unknown = null;

  for (const model of modelQueue) {
    try {
      // Fail fast on 503/429 without long default SDK backoff so LINE webhook replies well under Vercel timeout
      const interaction = await ai.interactions.create(
        {
          model,
          input: question,
          system_instruction: systemInstruction,
          store: false,
          generation_config: {
            max_output_tokens: 900,
            thinking_level: getThinkingLevelForModel(model),
          },
        },
        {
          timeout_ms: 8500,
          retries: { strategy: 'none' },
        }
      );

      const output = interaction.output_text?.trim();
      if (output) {
        return {
          ok: true,
          configured: true,
          replyText: cleanTextForLine(output),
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
        '⏳ ตอนนี้โควตาฟรีของ Gemini AI ถูกใช้งานเต็มชั่วคราว (Rate Limit) รอประมาณ 1 นาทีแล้วลองถามใหม่อีกครั้งนะครับ\n\n💡 ระหว่างนี้กดปุ่มลัดด้านล่าง (วันนี้ / สัปดาห์นี้ / เดือนนี้) ใช้งานได้ตามปกติเลยครับ',
    };
  }

  return {
    ok: false,
    configured: true,
    replyText:
      '⚠️ ขออภัยครับ ระบบ AI ขัดข้องชั่วคราว ลองถามใหม่อีกครั้งหรือพิมพ์ "ช่วยเหลือ" เพื่อดูคำสั่งลัดทั้งหมดครับ',
  };
}
