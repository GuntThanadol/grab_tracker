import { SupabaseClient } from '@supabase/supabase-js';
import { BotUndoSnapshot, Entry } from '@/types';
import {
  deleteEntryServer,
  fetchBotSettingsServer,
  fetchFuelSettingsServer,
  getMonthRange,
  getWeekRange,
  upsertBotSettingsServer,
  upsertEntryServer,
} from '@/lib/supabaseAdmin';
import {
  formatThaiMonthTitle,
  generateGoalsFlex,
  generateGrabFlexMessage,
  generateMaintenanceFlex,
  generatePeriodSummaryFlex,
  ParsedEntryDraft,
} from '@/lib/lineFlex';
import { encodeDraftPostback } from '@/lib/lineBotParser';
import { fmtDateSlash, isWorkDay, odometerValue, profit } from '@/lib/utils';

export function resolveAppUrl(origin?: string | null): string {
  const envUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (envUrl) return envUrl;
  if (origin && origin.startsWith('http')) return `${origin.replace(/\/$/, '')}/`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}/`;
  return 'https://grab-tracker-alpha.vercel.app/';
}

export async function getMonthlyProfitForDate(client: SupabaseClient, dateStr: string): Promise<number> {
  const { start, end } = getMonthRange(dateStr, 0);
  const { data } = await client
    .from('entries')
    .select('*')
    .gte('date', start)
    .lte('date', end);
  if (!data) return 0;
  return data.reduce((sum, row) => sum + profit(row as Entry), 0);
}

export async function getLatestOdometerServer(
  client: SupabaseClient,
  beforeDate?: string
): Promise<{ odometer: number; date: string } | null> {
  let query = client
    .from('entries')
    .select('date, odometer')
    .not('odometer', 'is', null)
    .gt('odometer', 0)
    .order('date', { ascending: false })
    .limit(1);

  if (beforeDate) {
    query = query.lt('date', beforeDate);
  }

  const { data } = await query;
  if (!data || data.length === 0) return null;
  const odo = Number(data[0].odometer);
  if (!Number.isFinite(odo) || odo <= 0) return null;
  return { odometer: Number(odo.toFixed(1)), date: String(data[0].date) };
}

export async function buildDailyReportMessage(
  client: SupabaseClient,
  entry: Entry,
  appUrl: string,
  opts?: { includeUndoButton?: boolean }
) {
  const [{ settings: botSettings }, monthlyProfit] = await Promise.all([
    fetchBotSettingsServer(client),
    getMonthlyProfitForDate(client, entry.date),
  ]);
  return generateGrabFlexMessage(entry, {
    appUrl,
    botSettings,
    monthlyProfit,
    includeQuickActions: entry.id !== 'test_preview',
    ...(opts?.includeUndoButton ? { includeUndoButton: true } : {}),
  });
}

export async function buildPeriodSummaryMessage(
  client: SupabaseClient,
  periodType: 'week' | 'month',
  offset: 0 | -1,
  todayStr: string,
  appUrl: string
) {
  const { settings: botSettings } = await fetchBotSettingsServer(client);

  if (periodType === 'week') {
    const cur = getWeekRange(todayStr, offset);
    const prev = getWeekRange(todayStr, offset - 1);
    const [{ data: curRows }, { data: prevRows }] = await Promise.all([
      client.from('entries').select('*').gte('date', cur.start).lte('date', cur.end).order('date', { ascending: true }),
      client.from('entries').select('*').gte('date', prev.start).lte('date', prev.end),
    ]);

    return generatePeriodSummaryFlex({
      periodType: 'week',
      title: offset === 0 ? 'สรุปยอดสัปดาห์นี้' : 'สรุปยอดสัปดาห์ก่อน',
      subtitle: `${fmtDateSlash(cur.start)} – ${fmtDateSlash(cur.end)}`,
      entries: (curRows || []) as Entry[],
      prevEntries: (prevRows || []) as Entry[],
      botSettings,
      appUrl,
    });
  }

  const cur = getMonthRange(todayStr, offset);
  const prev = getMonthRange(todayStr, offset - 1);
  const [{ data: curRows }, { data: prevRows }] = await Promise.all([
    client.from('entries').select('*').gte('date', cur.start).lte('date', cur.end).order('date', { ascending: true }),
    client.from('entries').select('*').gte('date', prev.start).lte('date', prev.end),
  ]);

  return generatePeriodSummaryFlex({
    periodType: 'month',
    title: `สรุปเดือน ${formatThaiMonthTitle(cur.monthKey)}`,
    subtitle: `${fmtDateSlash(cur.start)} – ${fmtDateSlash(cur.end)}`,
    entries: (curRows || []) as Entry[],
    prevEntries: (prevRows || []) as Entry[],
    botSettings,
    appUrl,
  });
}

export async function buildGoalsMessage(client: SupabaseClient, todayStr: string) {
  const { settings: botSettings } = await fetchBotSettingsServer(client);
  const week = getWeekRange(todayStr, 0);
  const month = getMonthRange(todayStr, 0);

  const [{ data: todayRow }, { data: weekRows }, { data: monthRows }] = await Promise.all([
    client.from('entries').select('*').eq('date', todayStr).maybeSingle(),
    client.from('entries').select('*').gte('date', week.start).lte('date', week.end),
    client.from('entries').select('*').gte('date', month.start).lte('date', month.end),
  ]);

  const todayProfit = todayRow ? profit(todayRow as Entry) : 0;
  const weekTrips = (weekRows || []).reduce((sum, r) => {
    const row = r as Entry;
    return sum + (Number(row.trips) || 0);
  }, 0);
  const monthProfit = (monthRows || []).reduce((sum, r) => sum + profit(r as Entry), 0);

  return generateGoalsFlex(todayProfit, weekTrips, monthProfit, botSettings);
}

export async function buildMaintenanceMessage(client: SupabaseClient, todayStr: string) {
  const [{ settings: botSettings }, latestOdo] = await Promise.all([
    fetchBotSettingsServer(client),
    getLatestOdometerServer(client),
  ]);
  return generateMaintenanceFlex(
    latestOdo?.odometer ?? null,
    latestOdo?.date ?? null,
    botSettings,
    todayStr
  );
}

export async function prepareEntryDraft(
  client: SupabaseClient,
  rawDraft: ParsedEntryDraft,
  options?: { transcript?: string }
) {
  const draft: ParsedEntryDraft = {
    ...rawDraft,
    tip_system: Number(rawDraft.tip_system) || 0,
  };
  const [prevOdoInfo, fuelSettings, existingRes] = await Promise.all([
    getLatestOdometerServer(client, draft.date),
    fetchFuelSettingsServer(client),
    client.from('entries').select('*').eq('date', draft.date).maybeSingle(),
  ]);

  const existingRow = existingRes.data as Entry | null;

  const isWorkDraft =
    draft.grab > 0 ||
    draft.tip > 0 ||
    draft.tip_system > 0 ||
    (draft.trips !== null && draft.trips > 0) ||
    (draft.hours !== null && draft.hours > 0);

  // Preserve earlier same-day quick-adds (e.g. morning credit/fuel) when logging evening work
  if (existingRow && isWorkDraft) {
    if (draft.credit === 0 && Number(existingRow.credit) > 0) {
      draft.credit = Number(existingRow.credit);
    }
    if (draft.oil_real === 0 && Number(existingRow.oil_real) > 0) {
      draft.oil_real = Number(existingRow.oil_real);
    }
    if (draft.withdraw === 0 && Number(existingRow.withdraw) > 0) {
      draft.withdraw = Number(existingRow.withdraw);
    }
  }

  if (!isWorkDraft && draft.odometer) {
    draft.distance = null;
    draft.oil = 0;
  } else {
    if (draft.odometer && prevOdoInfo && draft.odometer >= prevOdoInfo.odometer && !draft.distance) {
      draft.distance = Number((draft.odometer - prevOdoInfo.odometer).toFixed(1));
    }

    if (draft.distance && draft.distance > 0 && draft.oil === null) {
      const price = fuelSettings.manual_price || fuelSettings.last_fetched_price || 39.09;
      const rate = fuelSettings.rate_km_per_l || 71.4;
      draft.oil = Number(((draft.distance / rate) * price).toFixed(2));
    } else if (draft.oil === null) {
      draft.oil = 0;
    }
  }

  // Save full draft in bot_settings if table exists (preserves long notes beyond 300-char postback limit)
  const draftRecord = draft as unknown as Record<string, unknown>;
  await upsertBotSettingsServer(client, {
    pending_draft: draftRecord,
    pending_action: {
      type: 'upsert_entry',
      date: draft.date,
      draft: draftRecord,
      ...(options?.transcript ? { transcript: options.transcript } : {}),
      created_at: new Date().toISOString(),
    },
  });

  return {
    draft,
    prevOdoInfo,
    isExistingDate: Boolean(existingRow),
    confirmData: encodeDraftPostback(draft),
  };
}

export async function recordUndoSnapshotServer(
  client: SupabaseClient,
  snapshot: BotUndoSnapshot
): Promise<void> {
  await upsertBotSettingsServer(client, { last_undo_snapshot: snapshot });
}

export async function commitEntryDraft(client: SupabaseClient, draft: ParsedEntryDraft) {
  const { data: existingData } = await client
    .from('entries')
    .select('*')
    .eq('date', draft.date)
    .maybeSingle();

  const existing = (existingData as Entry | null) ?? null;

  const id = existing?.id
    ? String(existing.id)
    : Date.now() + Math.random().toString(36).slice(2, 6);
  const candidate: Entry = {
    id,
    date: draft.date,
    grab: Number(draft.grab) || 0,
    tip: Number(draft.tip) || 0,
    tip_system: Number(draft.tip_system) || 0,
    trips: draft.trips && draft.trips > 0 ? Math.round(draft.trips) : null,
    odometer: draft.odometer && draft.odometer > 0 ? Number(draft.odometer.toFixed(1)) : null,
    distance: draft.distance && draft.distance > 0 ? Number(draft.distance.toFixed(2)) : null,
    oil: Number(draft.oil) || 0,
    oil_real: Number(draft.oil_real) || 0,
    credit: Number(draft.credit) || 0,
    withdraw: Number(draft.withdraw) || 0,
    hours: draft.hours && draft.hours > 0 ? Number(draft.hours.toFixed(2)) : null,
    note: (draft.note || '').trim(),
  };

  if (candidate.hours === null && isWorkDay(candidate)) {
    candidate.hours = 3;
  }

  const res = await upsertEntryServer(client, candidate);
  if (res.error) {
    await upsertBotSettingsServer(client, { pending_draft: null, pending_action: null });
    return res;
  }

  const actionType: BotUndoSnapshot['action'] = existing ? 'update' : 'create';
  const summary = `${existing ? 'แก้ไข' : 'บันทึก'}ยอดวันที่ ${fmtDateSlash(draft.date)} (กำไร ${profit(res.entry).toFixed(0)} บ.)`;

  await upsertBotSettingsServer(client, {
    pending_draft: null,
    pending_action: null,
    last_undo_snapshot: {
      action: actionType,
      date: draft.date,
      before: existing,
      after: res.entry,
      summary,
      committed_at: new Date().toISOString(),
    },
  });

  return res;
}

export function extractLatestOdometerFromEntry(entry: Entry): number | null {
  return odometerValue(entry);
}

/**
 * Formats a draft or entry as a clean, copy-pasteable multi-line LINE message template.
 */
export function formatEntryCopyTemplate(draft: ParsedEntryDraft, todayStr: string): string {
  const lines = ['บันทึก'];
  if (draft.date && draft.date !== todayStr) {
    lines.push(`วันที่ ${fmtDateSlash(draft.date)}`);
  }
  lines.push(
    `ค่ารอบ ${draft.grab || 0}`,
    `ทิปมือ ${draft.tip || 0}`,
    `ทิประบบ ${draft.tip_system || 0}`,
    `งาน ${draft.trips || 0}`,
    `ไมล์ ${draft.odometer || 0}`,
    `ชม ${draft.hours || 0}`,
    `ถอน ${draft.withdraw || 0}`,
    `เครดิต ${draft.credit || 0}`,
    `เติมจริง ${draft.oil_real || 0}`,
    `โน้ต ${draft.note || ''}`
  );
  return lines.join('\n');
}

/**
 * Loads an existing Supabase entry (or pending draft) for `date`, merges `patch`,
 * recalculates distance/oil when odometer or distance is updated, and returns a preview draft.
 */
export async function prepareEditEntryDraft(
  client: SupabaseClient,
  date: string,
  patch: Partial<ParsedEntryDraft>,
  options?: { transcript?: string }
) {
  const [{ data: existing }, { settings: botSettings }] = await Promise.all([
    client.from('entries').select('*').eq('date', date).maybeSingle(),
    fetchBotSettingsServer(client),
  ]);

  const pendingActionDraft =
    botSettings.pending_action?.type === 'upsert_entry' &&
    botSettings.pending_action.date === date &&
    botSettings.pending_action.draft
      ? (botSettings.pending_action.draft as unknown as ParsedEntryDraft)
      : null;
  const pending = pendingActionDraft || (botSettings.pending_draft as ParsedEntryDraft | null | undefined);
  let baseDraft: ParsedEntryDraft | null = null;

  if (pending && pending.date === date) {
    baseDraft = {
      ...pending,
      tip_system: Number(pending.tip_system) || 0,
    };
  } else if (existing) {
    const row = existing as Entry;
    baseDraft = {
      date: row.date,
      grab: Number(row.grab) || 0,
      tip: Number(row.tip) || 0,
      tip_system: Number(row.tip_system) || 0,
      trips: row.trips !== null && row.trips !== undefined ? Number(row.trips) : null,
      odometer: row.odometer !== null && row.odometer !== undefined ? Number(row.odometer) : null,
      distance: row.distance !== null && row.distance !== undefined ? Number(row.distance) : null,
      oil: Number(row.oil) || 0,
      oil_real: Number(row.oil_real) || 0,
      credit: Number(row.credit) || 0,
      withdraw: Number(row.withdraw) || 0,
      hours: row.hours !== null && row.hours !== undefined ? Number(row.hours) : null,
      note: row.note || '',
    };
  }

  if (!baseDraft) {
    return { found: false as const };
  }

  const cleanPatch = Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== undefined)
  ) as Partial<ParsedEntryDraft>;

  const merged: ParsedEntryDraft = {
    ...baseDraft,
    ...cleanPatch,
    date,
  };

  if (cleanPatch.odometer !== undefined && cleanPatch.distance === undefined) {
    merged.distance = null;
    if (cleanPatch.oil === undefined) merged.oil = null;
  } else if (cleanPatch.distance !== undefined && cleanPatch.oil === undefined) {
    merged.oil = null;
  }

  const prepared = await prepareEntryDraft(client, merged, options);
  return { found: true as const, prepared };
}

export async function prepareDeleteEntryAction(
  client: SupabaseClient,
  date: string,
  transcript?: string
): Promise<{ found: true; entry: Entry; confirmData: string } | { found: false }> {
  const { data } = await client
    .from('entries')
    .select('*')
    .eq('date', date)
    .maybeSingle();

  if (!data) {
    return { found: false };
  }

  const entry = data as Entry;
  await upsertBotSettingsServer(client, {
    pending_action: {
      type: 'delete_entry',
      date,
      target_entry: entry,
      ...(transcript ? { transcript } : {}),
      created_at: new Date().toISOString(),
    },
  });

  return {
    found: true,
    entry,
    confirmData: `a=confirm_delete&d=${date}`,
  };
}

export async function commitDeleteEntryAction(
  client: SupabaseClient,
  date: string
): Promise<{ ok: boolean; deleted?: Entry; error?: string }> {
  const res = await deleteEntryServer(client, date);
  if (res.error) {
    return { ok: false, error: res.error };
  }
  if (!res.deleted) {
    await upsertBotSettingsServer(client, { pending_action: null, pending_draft: null });
    return { ok: false, error: `ไม่พบข้อมูลวันที่ ${fmtDateSlash(date)}` };
  }

  await upsertBotSettingsServer(client, {
    pending_action: null,
    pending_draft: null,
    last_undo_snapshot: {
      action: 'delete',
      date,
      before: res.deleted,
      after: null,
      summary: `ลบข้อมูลวันที่ ${fmtDateSlash(date)}`,
      committed_at: new Date().toISOString(),
    },
  });

  return { ok: true, deleted: res.deleted };
}

export async function undoLastActionServer(
  client: SupabaseClient
): Promise<{
  ok: boolean;
  undoneAction?: BotUndoSnapshot['action'];
  date?: string;
  restoredEntry?: Entry | null;
  summary?: string;
  error?: string;
}> {
  const { settings } = await fetchBotSettingsServer(client);
  const snap = settings.last_undo_snapshot;

  if (!snap) {
    return { ok: false, error: 'ไม่มีรายการล่าสุดให้ย้อนกลับ' };
  }

  if (snap.action === 'create') {
    const delRes = await deleteEntryServer(client, snap.date);
    if (delRes.error) {
      return { ok: false, error: delRes.error };
    }
    await upsertBotSettingsServer(client, { last_undo_snapshot: null });
    return {
      ok: true,
      undoneAction: 'create',
      date: snap.date,
      restoredEntry: null,
      summary: snap.summary || `ยกเลิกการบันทึกวันที่ ${fmtDateSlash(snap.date)}`,
    };
  }

  if (!snap.before) {
    return { ok: false, error: 'ไม่พบข้อมูลเดิมสำหรับกู้คืน' };
  }

  const upRes = await upsertEntryServer(client, snap.before);
  if (upRes.error) {
    return { ok: false, error: upRes.error };
  }

  await upsertBotSettingsServer(client, { last_undo_snapshot: null });
  return {
    ok: true,
    undoneAction: snap.action,
    date: snap.date,
    restoredEntry: upRes.entry,
    summary: snap.summary || `กู้คืนข้อมูลวันที่ ${fmtDateSlash(snap.date)}`,
  };
}
