import { NextRequest, NextResponse } from 'next/server';
import { isLineFeatureEnabledServer } from '@/lib/appConfig';
import { pushLineMessages } from '@/lib/lineApi';
import {
  buildMaintenanceMessage,
  buildPeriodSummaryMessage,
  getLatestOdometerServer,
  resolveAppUrl,
} from '@/lib/lineBotService';
import { evaluateMaintenance, generateFuelPriceFlex } from '@/lib/lineFlex';
import { getLiveFuelPrices } from '@/lib/oilPrice';
import {
  ensureAutoRestDayEntryServer,
  fetchBotSettingsServer,
  fetchFuelSettingsServer,
  getSupabaseAdmin,
  shiftDateStr,
  upsertBotSettingsServer,
  verifyAdminBearer,
} from '@/lib/supabaseAdmin';
import { getTodayThai } from '@/lib/utils';

export const dynamic = 'force-dynamic';

type AutoRestDayStatus =
  | { status: 'created'; entryId: string }
  | { status: 'skipped'; entryId?: string }
  | { status: 'error'; error: string }
  | { status: 'not_due' };

function getBangkokMinutesOfDay(now = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);

  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return hour * 60 + minute;
}

function formatAutoRestMessage(autoRestDay: AutoRestDayStatus, dateStr: string): string {
  switch (autoRestDay.status) {
    case 'created':
      return `บันทึกวันไม่ได้วิ่งงานอัตโนมัติสำหรับวันที่ ${dateStr} เรียบร้อยแล้ว`;
    case 'skipped':
      return `วันที่ ${dateStr} มีข้อมูลอยู่แล้ว ข้ามการบันทึกอัตโนมัติ`;
    case 'error':
      return `บันทึกวันไม่ได้วิ่งงานอัตโนมัติไม่สำเร็จ: ${autoRestDay.error}`;
    case 'not_due':
      return `ยังไม่ถึงเวลา 18:00 น. (เวลาไทย) สำหรับบันทึกวันไม่ได้วิ่งงานอัตโนมัติ`;
  }
}

async function isAuthorizedCron(req: NextRequest): Promise<boolean> {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = req.headers.get('authorization') || '';

  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    return true;
  }

  const { isAdmin } = await verifyAdminBearer(req);
  if (isAdmin) return true;

  // Allow Vercel Cron user-agent when CRON_SECRET is not configured
  if (!cronSecret && req.headers.get('x-vercel-cron')) {
    return true;
  }

  return false;
}

export async function GET(req: NextRequest) {
  try {
    if (!isLineFeatureEnabledServer()) {
      return NextResponse.json(
        { success: true, skipped: true, reason: 'LINE feature is disabled' },
        { status: 200 }
      );
    }

    if (!(await isAuthorizedCron(req))) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const token = process.env.LINE_CHANNEL_ACCESS_TOKEN?.trim();
    const userId = process.env.LINE_USER_ID?.trim();
    const adminDb = getSupabaseAdmin();

    if (!adminDb) {
      return NextResponse.json(
        {
          success: false,
          error: 'ยังไม่ได้ตั้งค่า SUPABASE_SERVICE_ROLE_KEY บนเซิร์ฟเวอร์',
        },
        { status: 400 }
      );
    }

    const force = req.nextUrl.searchParams.get('force');
    const todayStr = getTodayThai();
    const appUrl = resolveAppUrl(req.nextUrl.origin);

    const isVercelCron =
      Boolean(req.headers.get('x-vercel-cron')) ||
      (req.headers.get('user-agent') || '').toLowerCase().includes('vercel-cron');
    const bangkokMinutes = getBangkokMinutesOfDay();
    const shouldRunAutoRest =
      force === 'auto_rest' ||
      (!force && (bangkokMinutes >= 18 * 60 || (isVercelCron && bangkokMinutes >= 17 * 60 + 55)));

    // 0. Auto-save blank non-working-day entry at/after 18:00 Asia/Bangkok if today has no entry
    let autoRestDay: AutoRestDayStatus = { status: 'not_due' };
    if (shouldRunAutoRest) {
      const restRes = await ensureAutoRestDayEntryServer(adminDb, todayStr);
      if (restRes.error) {
        console.error('[line-cron] auto_rest failed:', restRes.error);
        autoRestDay = { status: 'error', error: restRes.error };
      } else if (restRes.created && restRes.entry) {
        autoRestDay = { status: 'created', entryId: restRes.entry.id };
      } else {
        autoRestDay = {
          status: 'skipped',
          ...(restRes.entry?.id ? { entryId: restRes.entry.id } : {}),
        };
      }
    }

    if (force === 'auto_rest') {
      const hasError = autoRestDay.status === 'error';
      return NextResponse.json(
        {
          success: !hasError,
          date: todayStr,
          autoRestDay,
          pushed: [],
          ...(autoRestDay.status === 'error' ? { error: autoRestDay.error } : {}),
          message: formatAutoRestMessage(autoRestDay, todayStr),
        },
        { status: hasError ? 500 : 200 }
      );
    }

    if (!token || !userId) {
      if (shouldRunAutoRest) {
        const hasError = autoRestDay.status === 'error';
        return NextResponse.json(
          {
            success: !hasError,
            date: todayStr,
            autoRestDay,
            pushed: [],
            lineSkipped: true,
            ...(autoRestDay.status === 'error' ? { error: autoRestDay.error } : {}),
            message: formatAutoRestMessage(autoRestDay, todayStr),
          },
          { status: hasError ? 500 : 200 }
        );
      }

      return NextResponse.json(
        {
          success: false,
          error: 'ยังไม่ได้ตั้งค่า LINE_CHANNEL_ACCESS_TOKEN, LINE_USER_ID หรือ SUPABASE_SERVICE_ROLE_KEY',
        },
        { status: 400 }
      );
    }

    const [{ settings: botSettings }, fuelSettings, latestOdo] = await Promise.all([
      fetchBotSettingsServer(adminDb),
      fetchFuelSettingsServer(adminDb),
      getLatestOdometerServer(adminDb),
    ]);

    const pushed: string[] = [];
    const messagesToSend: Record<string, unknown>[] = [];

    // 1. Fuel Price Tomorrow Change Check (live Bangchak with PTT fallback)
    const oilData = await getLiveFuelPrices('bcp');
    if (oilData) {
      const activeKey = fuelSettings.fuel_type || 'gasohol_95';
      const activeDiff = oilData.diffs?.[activeKey] || 0;
      if ((activeDiff !== 0 && botSettings.last_notified_oil_date !== todayStr) || force === 'oil') {
        messagesToSend.push(generateFuelPriceFlex(oilData, fuelSettings));
        await upsertBotSettingsServer(adminDb, { last_notified_oil_date: todayStr });
        pushed.push('oil_alert');
      }
    }

    // 2. Vehicle Maintenance & Tax Expiry Check
    const maintStatus = evaluateMaintenance(latestOdo?.odometer ?? null, botSettings, todayStr);
    if (maintStatus.hasWarning || force === 'maintenance') {
      messagesToSend.push(await buildMaintenanceMessage(adminDb, todayStr));
      pushed.push('maintenance_alert');
    }

    // 3. Weekly Summary (Sundays in Asia/Bangkok or ?force=weekly)
    const bangkokWeekday = new Date().toLocaleDateString('en-US', {
      timeZone: 'Asia/Bangkok',
      weekday: 'short',
    });
    if ((bangkokWeekday === 'Sun' && botSettings.last_weekly_report_date !== todayStr) || force === 'weekly') {
      messagesToSend.push(await buildPeriodSummaryMessage(adminDb, 'week', 0, todayStr, appUrl));
      await upsertBotSettingsServer(adminDb, { last_weekly_report_date: todayStr });
      pushed.push('weekly_summary');
    }

    // 4. Monthly Summary (Last day of month or ?force=monthly)
    const tomorrowStr = shiftDateStr(todayStr, 1);
    if (tomorrowStr.slice(0, 7) !== todayStr.slice(0, 7) || force === 'monthly') {
      messagesToSend.push(await buildPeriodSummaryMessage(adminDb, 'month', 0, todayStr, appUrl));
      pushed.push('monthly_summary');
    }

    if (messagesToSend.length > 0) {
      const sendRes = await pushLineMessages(userId, messagesToSend.slice(0, 5), token, true);
      if (!sendRes.ok) {
        return NextResponse.json(
          { success: false, error: sendRes.error || 'Push failed', pushed, autoRestDay },
          { status: sendRes.status || 500 }
        );
      }
    }

    if (autoRestDay.status === 'error') {
      return NextResponse.json(
        {
          success: false,
          date: todayStr,
          autoRestDay,
          pushed,
          error: autoRestDay.error,
          message: formatAutoRestMessage(autoRestDay, todayStr),
        },
        { status: 500 }
      );
    }

    const lineSummary =
      pushed.length > 0 ? `ส่งแจ้งเตือนแล้ว (${pushed.join(', ')})` : 'ไม่มีแจ้งเตือนที่ต้องส่งวันนี้';
    const fullMessage =
      autoRestDay.status === 'created' || autoRestDay.status === 'skipped'
        ? `${formatAutoRestMessage(autoRestDay, todayStr)} • ${lineSummary}`
        : lineSummary;

    return NextResponse.json({
      success: true,
      date: todayStr,
      autoRestDay,
      pushed,
      message: fullMessage,
    });
  } catch (err: unknown) {
    console.error('[line-cron] error:', err);
    const message = err instanceof Error ? err.message : 'Internal Server Error';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
