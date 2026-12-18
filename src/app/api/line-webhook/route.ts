import { NextRequest, NextResponse } from 'next/server';
import { SupabaseClient } from '@supabase/supabase-js';
import { isLineFeatureEnabledServer } from '@/lib/appConfig';
import {
  generateDeleteDoneFlex,
  generateEntryPreviewFlex,
  generateFuelPriceFlex,
  generateHelpFlex,
  ParsedEntryDraft,
} from '@/lib/lineFlex';
import {
  downloadLineMessageContent,
  pushLineMessages,
  replyLineMessages,
  showLineLoadingAnimation,
  verifyLineSignature,
} from '@/lib/lineApi';
import { askGrabAiAssistant } from '@/lib/lineAi';
import { decodeDraftPostback, parseLineCommand } from '@/lib/lineBotParser';
import {
  buildDailyReportMessage,
  buildGoalsMessage,
  buildMaintenanceMessage,
  buildPeriodSummaryMessage,
  commitDeleteEntryAction,
  commitEntryDraft,
  formatEntryCopyTemplate,
  getLatestOdometerServer,
  prepareEditEntryDraft,
  prepareEntryDraft,
  recordUndoSnapshotServer,
  resolveAppUrl,
  undoLastActionServer,
} from '@/lib/lineBotService';
import { getLiveFuelPrices } from '@/lib/oilPrice';
import {
  fetchBotSettingsServer,
  getSupabaseAdmin,
  upsertBotSettingsServer,
  upsertEntryServer,
} from '@/lib/supabaseAdmin';
import { fmt, fmtDateSlash, getNowThaiIso, getTodayThai } from '@/lib/utils';
import { Entry } from '@/types';

interface LineWebhookEvent {
  type: string;
  replyToken?: string;
  source?: {
    type?: string;
    userId?: string;
  };
  message?: {
    id?: string;
    type?: string;
    text?: string;
    duration?: number;
  };
  postback?: {
    data?: string;
  };
}

export const maxDuration = 30;

async function sendReplyWithPushFallback(
  replyToken: string,
  senderId: string,
  messages: Record<string, unknown>[],
  accessToken: string | undefined
): Promise<void> {
  const replyRes = await replyLineMessages(replyToken, messages, accessToken);
  if (!replyRes.ok) {
    console.error('LINE reply failed, falling back to push:', replyRes.status, replyRes.error);
    await pushLineMessages(senderId, messages, accessToken);
  }
}

async function handleUndoLast(
  adminDb: SupabaseClient,
  replyToken: string,
  accessToken: string | undefined,
  appUrl: string
): Promise<void> {
  const undoRes = await undoLastActionServer(adminDb);
  if (!undoRes.ok) {
    await replyLineMessages(
      replyToken,
      [{ type: 'text', text: `ℹ️ ${undoRes.error || 'ไม่มีรายการล่าสุดให้ย้อนกลับครับ'}` }],
      accessToken
    );
    return;
  }

  const dateLabel = undoRes.date ? fmtDateSlash(undoRes.date) : '';
  if (undoRes.restoredEntry) {
    const card = await buildDailyReportMessage(adminDb, undoRes.restoredEntry, appUrl);
    await replyLineMessages(
      replyToken,
      [
        {
          type: 'text',
          text: `↩️ ย้อนกลับสำเร็จ: กู้คืนข้อมูลวันที่ ${fmtDateSlash(undoRes.restoredEntry.date)} เรียบร้อยแล้วครับ`,
        },
        card,
      ],
      accessToken
    );
    return;
  }

  await replyLineMessages(
    replyToken,
    [
      {
        type: 'text',
        text: `↩️ ย้อนกลับสำเร็จ: ยกเลิกรายการ${dateLabel ? `วันที่ ${dateLabel}` : ''}ที่เพิ่งบันทึกออกแล้วครับ`,
      },
    ],
    accessToken
  );
}

export async function GET() {
  if (!isLineFeatureEnabledServer()) {
    return NextResponse.json({ success: false, error: 'LINE feature is disabled' }, { status: 404 });
  }
  return NextResponse.json({ ok: true, service: 'Grab Tracker LINE Webhook' });
}

export async function POST(req: NextRequest) {
  if (!isLineFeatureEnabledServer()) {
    return NextResponse.json({ success: false, error: 'LINE feature is disabled' }, { status: 404 });
  }
  try {
    const rawBody = await req.text();
    const channelSecret = process.env.LINE_CHANNEL_SECRET?.trim();
    const accessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN?.trim();
    const allowedUserId = process.env.LINE_USER_ID?.trim();

    if (!channelSecret) {
      return NextResponse.json(
        { success: false, error: 'Missing LINE_CHANNEL_SECRET' },
        { status: 500 }
      );
    }

    const signature = req.headers.get('x-line-signature');
    if (!verifyLineSignature(rawBody, signature, channelSecret)) {
      return NextResponse.json({ success: false, error: 'Invalid LINE signature' }, { status: 401 });
    }

    const payload = JSON.parse(rawBody || '{}') as { events?: LineWebhookEvent[] };
    const events = Array.isArray(payload.events) ? payload.events : [];
    if (events.length === 0) {
      return NextResponse.json({ success: true });
    }

    const appUrl = resolveAppUrl(req.nextUrl.origin);
    const todayStr = getTodayThai();
    const adminDb = getSupabaseAdmin();

    for (const event of events) {
      const replyToken = event.replyToken;
      const senderId = event.source?.userId;
      if (!replyToken || !senderId) continue;

      // Setup helper: if LINE_USER_ID is not configured yet, reply with the caller's User ID
      if (!allowedUserId) {
        await replyLineMessages(
          replyToken,
          [
            {
              type: 'text',
              text: `🆔 LINE User ID ของคุณคือ:\n${senderId}\n\nนำค่านี้ไปตั้งใน Environment Variable ชื่อ LINE_USER_ID เพื่อเปิดใช้งานบอทได้เลยครับ`,
            },
          ],
          accessToken,
          false
        );
        continue;
      }

      if (senderId !== allowedUserId) {
        continue;
      }

      if (!adminDb) {
        await replyLineMessages(
          replyToken,
          [
            {
              type: 'text',
              text: '⚠️ ยังไม่ได้ตั้งค่า SUPABASE_SERVICE_ROLE_KEY บนเซิร์ฟเวอร์ จึงยังไม่สามารถอ่าน/บันทึกฐานข้อมูลผ่านแชท LINE ได้ครับ',
            },
          ],
          accessToken,
          false
        );
        continue;
      }

      // Handle Postback Events (Confirm/Cancel/Delete/Undo/Quick Add/Maintenance Reset)
      if (event.type === 'postback' && event.postback?.data) {
        const params = new URLSearchParams(event.postback.data);
        const action = params.get('a');

        if (action === 'cancel') {
          await upsertBotSettingsServer(adminDb, { pending_draft: null, pending_action: null });
          await replyLineMessages(
            replyToken,
            [{ type: 'text', text: '❌ ยกเลิกรายการเรียบร้อยแล้วครับ' }],
            accessToken
          );
          continue;
        }

        if (action === 'undo_last') {
          await handleUndoLast(adminDb, replyToken, accessToken, appUrl);
          continue;
        }

        if (action === 'confirm_delete') {
          const { settings } = await fetchBotSettingsServer(adminDb);
          const targetDate =
            params.get('d') ||
            (settings.pending_action?.type === 'delete_entry' ? settings.pending_action.date : '');

          if (!targetDate) {
            await replyLineMessages(
              replyToken,
              [{ type: 'text', text: '⚠️ ไม่พบวันที่ที่ต้องการลบ หรือคำขอลบหมดอายุแล้วครับ' }],
              accessToken
            );
            continue;
          }

          const res = await commitDeleteEntryAction(adminDb, targetDate);
          if (!res.ok || !res.deleted) {
            await replyLineMessages(
              replyToken,
              [{ type: 'text', text: `❌ ลบข้อมูลไม่สำเร็จ: ${res.error || 'ไม่พบข้อมูล'}` }],
              accessToken
            );
            continue;
          }

          await replyLineMessages(replyToken, [generateDeleteDoneFlex(res.deleted)], accessToken);
          continue;
        }

        if (action === 'confirm_save') {
          const targetDate = params.get('d') || todayStr;
          const { settings } = await fetchBotSettingsServer(adminDb);
          const pendingActionDraft =
            settings.pending_action?.type === 'upsert_entry' &&
            settings.pending_action.date === targetDate &&
            settings.pending_action.draft
              ? (settings.pending_action.draft as unknown as ParsedEntryDraft)
              : null;
          const pending = settings.pending_draft as ParsedEntryDraft | null | undefined;
          const draft: ParsedEntryDraft = pendingActionDraft
            ? {
                ...pendingActionDraft,
                tip_system: Number(pendingActionDraft.tip_system) || 0,
              }
            : pending && pending.date === targetDate
            ? pending
            : decodeDraftPostback(params, todayStr);

          const saved = await commitEntryDraft(adminDb, draft);
          if (saved.error) {
            await replyLineMessages(
              replyToken,
              [{ type: 'text', text: `❌ บันทึกไม่สำเร็จ: ${saved.error}` }],
              accessToken
            );
            continue;
          }

          const card = await buildDailyReportMessage(adminDb, saved.entry, appUrl, {
            includeUndoButton: true,
          });
          await replyLineMessages(
            replyToken,
            [{ type: 'text', text: `✅ บันทึกข้อมูลวันที่ ${fmtDateSlash(saved.entry.date)} เรียบร้อยแล้ว!` }, card],
            accessToken
          );
          continue;
        }

        if (action === 'add_tip' || action === 'add_tip_system' || action === 'add_oil_real' || action === 'add_credit') {
          const targetDate = params.get('d') || todayStr;
          const delta = parseFloat(params.get('v') || '0');
          if (delta > 0) {
            const { data: existing } = await adminDb
              .from('entries')
              .select('*')
              .eq('date', targetDate)
              .maybeSingle();

            if (!existing) {
              await replyLineMessages(
                replyToken,
                [{ type: 'text', text: `ℹ️ ยังไม่พบข้อมูลวันที่ ${fmtDateSlash(targetDate)} กรุณาพิมพ์บันทึกยอดก่อนครับ` }],
                accessToken
              );
              continue;
            }

            const cur = existing as Entry;
            const updated: Entry = {
              ...cur,
              tip: action === 'add_tip' ? Number(((Number(cur.tip) || 0) + delta).toFixed(2)) : Number(cur.tip) || 0,
              tip_system:
                action === 'add_tip_system'
                  ? Number(((Number(cur.tip_system) || 0) + delta).toFixed(2))
                  : Number(cur.tip_system) || 0,
              oil_real:
                action === 'add_oil_real'
                  ? Number(((Number(cur.oil_real) || 0) + delta).toFixed(2))
                  : Number(cur.oil_real) || 0,
              credit:
                action === 'add_credit'
                  ? Number(((Number(cur.credit) || 0) + delta).toFixed(2))
                  : Number(cur.credit) || 0,
            };

            const res = await upsertEntryServer(adminDb, updated);
            if (res.error) {
              await replyLineMessages(replyToken, [{ type: 'text', text: `❌ อัปเดตไม่สำเร็จ: ${res.error}` }], accessToken);
              continue;
            }

            await recordUndoSnapshotServer(adminDb, {
              action: 'update',
              date: targetDate,
              before: cur,
              after: res.entry,
              summary: `เพิ่มยอดวันที่ ${fmtDateSlash(targetDate)} (+${fmt(delta)} บ.)`,
              committed_at: getNowThaiIso(),
            });

            const card = await buildDailyReportMessage(adminDb, res.entry, appUrl, {
              includeUndoButton: true,
            });
            const actionText =
              action === 'add_tip'
                ? `🎁 บวกทิปมือเพิ่ม +${fmt(delta)} ฿ ให้วันที่ ${fmtDateSlash(targetDate)} แล้ว`
                : action === 'add_tip_system'
                ? `📱 บวกทิประบบเพิ่ม +${fmt(delta)} ฿ ให้วันที่ ${fmtDateSlash(targetDate)} แล้ว`
                : action === 'add_oil_real'
                ? `⛽ บันทึกเติมน้ำมันจริง +${fmt(delta)} ฿ ให้วันที่ ${fmtDateSlash(targetDate)} แล้ว`
                : `💳 บันทึกเติมเครดิต Grab +${fmt(delta)} ฿ ให้วันที่ ${fmtDateSlash(targetDate)} แล้ว`;
            await replyLineMessages(
              replyToken,
              [{ type: 'text', text: actionText }, card],
              accessToken
            );
            continue;
          }
        }

        if (action === 'edit_draft' || action === 'edit_entry') {
          const targetDate = params.get('d') || todayStr;
          const { settings } = await fetchBotSettingsServer(adminDb);
          const pendingActionDraft =
            settings.pending_action?.type === 'upsert_entry' &&
            settings.pending_action.date === targetDate &&
            settings.pending_action.draft
              ? (settings.pending_action.draft as unknown as ParsedEntryDraft)
              : null;
          const pending = pendingActionDraft || (settings.pending_draft as ParsedEntryDraft | null | undefined);
          let draftToEdit: ParsedEntryDraft | null = null;

          if (action === 'edit_draft' && pending && pending.date === targetDate) {
            draftToEdit = {
              ...pending,
              tip_system: Number(pending.tip_system) || 0,
            };
          } else {
            const { data: existing } = await adminDb
              .from('entries')
              .select('*')
              .eq('date', targetDate)
              .maybeSingle();
            if (existing) {
              const row = existing as Entry;
              draftToEdit = {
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
            } else if (pending && pending.date === targetDate) {
              draftToEdit = {
                ...pending,
                tip_system: Number(pending.tip_system) || 0,
              };
            }
          }

          if (!draftToEdit) {
            await replyLineMessages(
              replyToken,
              [{ type: 'text', text: `ℹ️ ไม่พบข้อมูลวันที่ ${fmtDateSlash(targetDate)} สำหรับแก้ไขครับ` }],
              accessToken
            );
            continue;
          }

          const guideMsg = {
            type: 'text',
            text:
              `✏️ วิธีแก้ข้อมูลวันที่ ${fmtDateSlash(targetDate)}:\n` +
              '• พิมพ์แก้เฉพาะช่องได้เลย เช่น:\n' +
              `  "แก้ ${targetDate !== todayStr ? `${fmtDateSlash(targetDate)} ` : ''}ไมล์ 6763.3"\n` +
              `  "แก้ ${targetDate !== todayStr ? `${fmtDateSlash(targetDate)} ` : ''}ทิป 20 ถอน 380"\n` +
              '• หรือเพิ่มยอด: "เติมเครดิต 200" / "เติมน้ำมัน 120"\n' +
              '• หรือกดค้างก๊อปข้อความด้านล่างไปแก้เลขแล้วส่งกลับได้เลยครับ 👇',
          };
          const copyMsg = {
            type: 'text',
            text: formatEntryCopyTemplate(draftToEdit, todayStr),
          };
          await replyLineMessages(replyToken, [guideMsg, copyMsg], accessToken);
          continue;
        }

        if (action === 'reset_oil' || action === 'reset_gear') {
          const paramOdo = parseFloat(params.get('odo') || '0');
          const latest = paramOdo > 0 ? { odometer: paramOdo } : await getLatestOdometerServer(adminDb);
          const nextOdo = latest?.odometer || 0;

          if (nextOdo <= 0) {
            await replyLineMessages(
              replyToken,
              [{ type: 'text', text: '⚠️ ยังไม่มีเลขไมล์ล่าสุดในระบบ กรุณาพิมพ์ "ถ่ายน้ำมันเครื่อง 15420" เพื่อระบุเลขไมล์ครับ' }],
              accessToken
            );
            continue;
          }

          const patch =
            action === 'reset_oil'
              ? { last_engine_oil_odo: nextOdo }
              : { last_gear_oil_odo: nextOdo };
          const updateRes = await upsertBotSettingsServer(adminDb, patch);
          if (!updateRes.success) {
            await replyLineMessages(
              replyToken,
              [{ type: 'text', text: `⚠️ ${updateRes.error}` }],
              accessToken
            );
            continue;
          }

          const card = await buildMaintenanceMessage(adminDb, todayStr);
          await replyLineMessages(
            replyToken,
            [
              {
                type: 'text',
                text:
                  action === 'reset_oil'
                    ? `🛢️ รีเซ็ตรอบน้ำมันเครื่องที่เลขไมล์ ${nextOdo.toLocaleString('th-TH')} กม. เรียบร้อย!`
                    : `⚙️ รีเซ็ตรอบเฟืองท้าย/โซ่ที่เลขไมล์ ${nextOdo.toLocaleString('th-TH')} กม. เรียบร้อย!`,
              },
              card,
            ],
            accessToken
          );
          continue;
        }
      }

      // Handle Voice / Audio Messages
      if (event.type === 'message' && event.message?.type === 'audio' && event.message.id) {
        if (event.message.duration && event.message.duration > 60000) {
          await replyLineMessages(
            replyToken,
            [
              {
                type: 'text',
                text: '⚠️ ข้อความเสียงยาวเกิน 60 วินาทีครับ กรุณาอัดสั้นลง (ไม่เกิน 1 นาที) แล้วส่งใหม่อีกครั้งนะครับ',
              },
            ],
            accessToken
          );
          continue;
        }

        void showLineLoadingAnimation(senderId, accessToken, 25);
        const dl = await downloadLineMessageContent(event.message.id, accessToken);
        if (!dl.ok || !dl.buffer) {
          await replyLineMessages(
            replyToken,
            [
              {
                type: 'text',
                text: `⚠️ ไม่สามารถดาวน์โหลดข้อความเสียงได้ (${dl.error || 'ไฟล์ไม่สมบูรณ์หรือใหญ่เกินไป'}) กรุณาลองส่งใหม่อีกครั้งครับ`,
              },
            ],
            accessToken
          );
          continue;
        }

        const aiRes = await askGrabAiAssistant(
          adminDb,
          {
            audio: {
              dataBase64: dl.buffer.toString('base64'),
              mimeType: dl.mimeType || 'audio/m4a',
              durationMs: event.message.duration,
            },
            appUrl,
          },
          todayStr
        );

        if (!aiRes.configured) {
          await replyLineMessages(
            replyToken,
            [
              {
                type: 'text',
                text: '⚠️ ยังไม่ได้ตั้งค่า GEMINI_API_KEY บนเซิร์ฟเวอร์ จึงยังไม่สามารถประมวลผลข้อความเสียงได้ครับ',
              },
            ],
            accessToken
          );
          continue;
        }

        const outgoing = [
          ...(aiRes.replyText ? [{ type: 'text', text: aiRes.replyText }] : []),
          ...aiRes.flexMessages,
        ].slice(0, 5);
        const safeOutgoing =
          outgoing.length > 0
            ? outgoing
            : [{ type: 'text', text: '⚠️ ไม่สามารถเข้าใจข้อความเสียงได้ กรุณาลองพูดใหม่อีกครั้งครับ' }];

        await sendReplyWithPushFallback(replyToken, senderId, safeOutgoing, accessToken);
        continue;
      }

      // Handle Text Messages
      if (event.type === 'message' && event.message?.type === 'text' && event.message.text) {
        const cmd = parseLineCommand(event.message.text, todayStr);

        if (cmd.kind === 'help') {
          await replyLineMessages(replyToken, [generateHelpFlex(appUrl)], accessToken);
          continue;
        }

        if (cmd.kind === 'show_template') {
          const latestOdo = await getLatestOdometerServer(adminDb);
          const odoHint = latestOdo ? String(latestOdo.odometer) : '0';
          const guideMsg = {
            type: 'text',
            text:
              '⚡ วิธีบันทึกแบบไวสุด (พิมพ์แค่ตัวเลขคั่นด้วย / ไม่ต้องพิมพ์ภาษาไทย):\n' +
              '• ค่ารอบ/ทิป/งาน/ไมล์/ชม.\n' +
              '  ตัวอย่าง: 371.9/14/11/' + odoHint + '/3.5\n' +
              '  หรือครบทุกช่อง: ค่ารอบ/ทิป/งาน/ไมล์/ชม/ถอน/เครดิต/เติมจริง\n\n' +
              '⚡ หรือพิมพ์เพิ่มแยกทีละรายการได้เลย:\n' +
              '• เติมเครดิต 200\n' +
              '• เติมน้ำมัน 120\n' +
              '• +ทิป 20 (ทิปมือ) / +ทิประบบ 20\n' +
              '• ถอน 350\n\n' +
              '📋 หรือกดค้างคัดลอกแบบฟอร์มด้านล่างไปแก้ตัวเลขแล้วส่งกลับได้เลยครับ 👇',
          };
          const templateMsg = {
            type: 'text',
            text:
              'บันทึก\n' +
              'ค่ารอบ 0\n' +
              'ทิปมือ 0\n' +
              'ทิประบบ 0\n' +
              'งาน 0\n' +
              `ไมล์ ${odoHint}\n` +
              'ชม 3\n' +
              'ถอน 0\n' +
              'เครดิต 0\n' +
              'เติมจริง 0\n' +
              'โน้ต ',
          };
          await replyLineMessages(replyToken, [guideMsg, templateMsg], accessToken);
          continue;
        }

        if (cmd.kind === 'undo_last') {
          await handleUndoLast(adminDb, replyToken, accessToken, appUrl);
          continue;
        }

        if (cmd.kind === 'query_day') {
          const { data: row } = await adminDb
            .from('entries')
            .select('*')
            .eq('date', cmd.date)
            .maybeSingle();

          if (!row) {
            await replyLineMessages(
              replyToken,
              [
                {
                  type: 'text',
                  text: `📭 ยังไม่มีข้อมูลของวันที่ ${fmtDateSlash(cmd.date)} ครับ\n\nพิมพ์บันทึกงานได้เลย เช่น: "450 ทิป 30 งาน 11 ไมล์ 15420 3.5ชม" หรือพิมพ์ "หยุด" ถ้าเป็นวันหยุด`,
                },
              ],
              accessToken
            );
            continue;
          }

          const card = await buildDailyReportMessage(adminDb, row as Entry, appUrl);
          await replyLineMessages(replyToken, [card], accessToken);
          continue;
        }

        if (cmd.kind === 'query_week') {
          const card = await buildPeriodSummaryMessage(adminDb, 'week', cmd.offset, todayStr, appUrl);
          await replyLineMessages(replyToken, [card], accessToken);
          continue;
        }

        if (cmd.kind === 'query_month') {
          const card = await buildPeriodSummaryMessage(adminDb, 'month', cmd.offset, todayStr, appUrl);
          await replyLineMessages(replyToken, [card], accessToken);
          continue;
        }

        if (cmd.kind === 'query_oil') {
          const oilData = await getLiveFuelPrices('bcp');
          if (!oilData) {
            await replyLineMessages(
              replyToken,
              [{ type: 'text', text: '⚠️ ไม่สามารถดึงราคาน้ำมันสดจากบางจาก/ปตท. ได้ในขณะนี้ครับ' }],
              accessToken
            );
            continue;
          }
          await replyLineMessages(replyToken, [generateFuelPriceFlex(oilData)], accessToken);
          continue;
        }

        if (cmd.kind === 'query_maintenance') {
          const card = await buildMaintenanceMessage(adminDb, todayStr);
          await replyLineMessages(replyToken, [card], accessToken);
          continue;
        }

        if (cmd.kind === 'query_goals') {
          const card = await buildGoalsMessage(adminDb, todayStr);
          await replyLineMessages(replyToken, [card], accessToken);
          continue;
        }

        if (cmd.kind === 'rest_day') {
          const { data: existing } = await adminDb
            .from('entries')
            .select('*')
            .eq('date', cmd.date)
            .maybeSingle();

          const restDraft: ParsedEntryDraft = {
            date: cmd.date,
            grab: 0,
            tip: 0,
            tip_system: 0,
            trips: null,
            odometer: cmd.odometer ?? null,
            distance: null,
            oil: 0,
            oil_real: 0,
            credit: 0,
            withdraw: 0,
            hours: null,
            note: cmd.note,
          };

          if (existing) {
            const prepared = await prepareEntryDraft(adminDb, restDraft);
            await replyLineMessages(
              replyToken,
              [
                generateEntryPreviewFlex(
                  prepared.draft,
                  prepared.prevOdoInfo,
                  true,
                  prepared.confirmData
                ),
              ],
              accessToken
            );
          } else {
            const saved = await commitEntryDraft(adminDb, restDraft);
            if (saved.error) {
              await replyLineMessages(replyToken, [{ type: 'text', text: `❌ บันทึกวันหยุดไม่สำเร็จ: ${saved.error}` }], accessToken);
              continue;
            }
            await recordUndoSnapshotServer(adminDb, {
              action: 'create',
              date: cmd.date,
              before: null,
              after: saved.entry,
              summary: `บันทึกวันหยุดวันที่ ${fmtDateSlash(cmd.date)}`,
              committed_at: getNowThaiIso(),
            });
            const card = await buildDailyReportMessage(adminDb, saved.entry, appUrl, {
              includeUndoButton: true,
            });
            const odoText = cmd.odometer ? ` • ไมล์ ${cmd.odometer.toLocaleString('th-TH')} กม.` : '';
            await replyLineMessages(
              replyToken,
              [
                {
                  type: 'text',
                  text: `🛌 บันทึกวันหยุด (${fmtDateSlash(cmd.date)})${odoText} หมายเหตุ: "${cmd.note}" เรียบร้อยแล้วครับ`,
                },
                card,
              ],
              accessToken
            );
          }
          continue;
        }

        if (cmd.kind === 'add_field') {
          const { data: existing } = await adminDb
            .from('entries')
            .select('*')
            .eq('date', cmd.date)
            .maybeSingle();

          const cur: Entry = existing
            ? (existing as Entry)
            : {
                id: Date.now() + Math.random().toString(36).slice(2, 6),
                date: cmd.date,
                grab: 0,
                tip: 0,
                tip_system: 0,
                trips: null,
                odometer: null,
                distance: null,
                oil: 0,
                oil_real: 0,
                credit: 0,
                withdraw: 0,
                hours: null,
                note: '',
              };

          const updated: Entry = {
            ...cur,
            tip: cmd.field === 'tip' ? Number(((Number(cur.tip) || 0) + cmd.amount).toFixed(2)) : Number(cur.tip) || 0,
            tip_system:
              cmd.field === 'tip_system'
                ? Number(((Number(cur.tip_system) || 0) + cmd.amount).toFixed(2))
                : Number(cur.tip_system) || 0,
            oil_real:
              cmd.field === 'oil_real'
                ? Number(((Number(cur.oil_real) || 0) + cmd.amount).toFixed(2))
                : Number(cur.oil_real) || 0,
            credit:
              cmd.field === 'credit'
                ? Number(((Number(cur.credit) || 0) + cmd.amount).toFixed(2))
                : Number(cur.credit) || 0,
            withdraw:
              cmd.field === 'withdraw'
                ? Number(((Number(cur.withdraw) || 0) + cmd.amount).toFixed(2))
                : Number(cur.withdraw) || 0,
          };

          const res = await upsertEntryServer(adminDb, updated);
          if (res.error) {
            await replyLineMessages(replyToken, [{ type: 'text', text: `❌ อัปเดตไม่สำเร็จ: ${res.error}` }], accessToken);
            continue;
          }

          await recordUndoSnapshotServer(adminDb, {
            action: existing ? 'update' : 'create',
            date: cmd.date,
            before: (existing as Entry | null) ?? null,
            after: res.entry,
            summary: `อัปเดตยอดวันที่ ${fmtDateSlash(cmd.date)} (+${fmt(cmd.amount)} บ.)`,
            committed_at: getNowThaiIso(),
          });

          const card = await buildDailyReportMessage(adminDb, res.entry, appUrl, {
            includeUndoButton: true,
          });
          const confirmMsg =
            cmd.field === 'tip'
              ? `🎁 เพิ่มทิปมือ +${fmt(cmd.amount)} ฿ (รวมทิปมือ ${fmt(res.entry.tip)} ฿)`
              : cmd.field === 'tip_system'
              ? `📱 เพิ่มทิประบบ +${fmt(cmd.amount)} ฿ (รวมทิประบบ ${fmt(res.entry.tip_system)} ฿)`
              : cmd.field === 'oil_real'
              ? `⛽ เพิ่มเติมน้ำมันจริง +${fmt(cmd.amount)} ฿ (รวม ${fmt(res.entry.oil_real)} ฿)`
              : cmd.field === 'credit'
              ? `💳 บันทึกเติมเครดิต Grab +${fmt(cmd.amount)} ฿ (รวม ${fmt(res.entry.credit)} ฿)`
              : `🏦 บันทึกถอนเข้าบัญชี +${fmt(cmd.amount)} ฿ (รวม ${fmt(res.entry.withdraw)} ฿)`;

          await replyLineMessages(
            replyToken,
            [{ type: 'text', text: confirmMsg }, card],
            accessToken
          );
          continue;
        }

        if (cmd.kind === 'set_goal') {
          const patch =
            cmd.target === 'daily'
              ? { daily_goal: cmd.value }
              : cmd.target === 'weekly_trips'
              ? { weekly_trips_goal: Math.max(1, Math.round(cmd.value)) }
              : { monthly_goal: cmd.value };

          const updateRes = await upsertBotSettingsServer(adminDb, patch);
          if (!updateRes.success) {
            await replyLineMessages(
              replyToken,
              [{ type: 'text', text: `⚠️ ${updateRes.error}` }],
              accessToken
            );
            continue;
          }

          const card = await buildGoalsMessage(adminDb, todayStr);
          await replyLineMessages(
            replyToken,
            [{ type: 'text', text: '🎯 อัปเดตเป้าหมายเรียบร้อยแล้ว!' }, card],
            accessToken
          );
          continue;
        }

        if (cmd.kind === 'reset_maint') {
          const latest =
            cmd.odometer && cmd.odometer > 0
              ? { odometer: cmd.odometer }
              : await getLatestOdometerServer(adminDb);
          const nextOdo = latest?.odometer || 0;
          if (nextOdo <= 0) {
            await replyLineMessages(
              replyToken,
              [{ type: 'text', text: '⚠️ ยังไม่พบเลขไมล์ในระบบ กรุณาระบุเลขไมล์ เช่น "ถ่ายน้ำมันเครื่อง 15420"' }],
              accessToken
            );
            continue;
          }

          const patch =
            cmd.target === 'engine_oil'
              ? { last_engine_oil_odo: nextOdo }
              : { last_gear_oil_odo: nextOdo };

          const updateRes = await upsertBotSettingsServer(adminDb, patch);
          if (!updateRes.success) {
            await replyLineMessages(
              replyToken,
              [{ type: 'text', text: `⚠️ ${updateRes.error}` }],
              accessToken
            );
            continue;
          }

          const card = await buildMaintenanceMessage(adminDb, todayStr);
          await replyLineMessages(
            replyToken,
            [
              {
                type: 'text',
                text:
                  cmd.target === 'engine_oil'
                    ? `🛢️ บันทึกเปลี่ยนน้ำมันเครื่องที่ไมล์ ${nextOdo.toLocaleString('th-TH')} กม. แล้วครับ`
                    : `⚙️ บันทึกเปลี่ยนเฟืองท้าย/โซ่ที่ไมล์ ${nextOdo.toLocaleString('th-TH')} กม. แล้วครับ`,
              },
              card,
            ],
            accessToken
          );
          continue;
        }

        if (cmd.kind === 'edit_entry') {
          const editRes = await prepareEditEntryDraft(adminDb, cmd.date, cmd.patch);
          if (!editRes.found) {
            await replyLineMessages(
              replyToken,
              [
                {
                  type: 'text',
                  text: `ℹ️ ยังไม่พบข้อมูลวันที่ ${fmtDateSlash(cmd.date)} ให้แก้ไขครับ กรุณาพิมพ์บันทึกยอดก่อน เช่น "371.9/14/11/6763.3/3.5"`,
                },
              ],
              accessToken
            );
            continue;
          }

          const previewCard = generateEntryPreviewFlex(
            editRes.prepared.draft,
            editRes.prepared.prevOdoInfo,
            editRes.prepared.isExistingDate,
            editRes.prepared.confirmData
          );
          const replyRes = await replyLineMessages(replyToken, [previewCard], accessToken);
          if (!replyRes.ok) {
            console.error('Edit preview reply failed:', replyRes.status, replyRes.error);
            await replyLineMessages(
              replyToken,
              [
                {
                  type: 'text',
                  text: `⚠️ แสดงการ์ดพรีวิวแก้ไขไม่สำเร็จ (${replyRes.error || replyRes.status}) กรุณาลองใหม่อีกครั้งครับ`,
                },
              ],
              accessToken
            );
          }
          continue;
        }

        if (cmd.kind === 'entry_draft') {
          const prepared = await prepareEntryDraft(adminDb, cmd.draft);
          const previewCard = generateEntryPreviewFlex(
            prepared.draft,
            prepared.prevOdoInfo,
            prepared.isExistingDate,
            prepared.confirmData
          );
          const replyRes = await replyLineMessages(replyToken, [previewCard], accessToken);
          if (!replyRes.ok) {
            console.error('Entry preview reply failed:', replyRes.status, replyRes.error);
            await replyLineMessages(
              replyToken,
              [
                {
                  type: 'text',
                  text: `⚠️ แสดงการ์ดพรีวิวไม่สำเร็จ (${replyRes.error || replyRes.status}) กรุณาลองใหม่อีกครั้งหรือบันทึกผ่านหน้าเว็บครับ`,
                },
              ],
              accessToken
            );
          }
          continue;
        }

        // AI Q&A, Natural-Language Write/Delete Drafts & Excel Export
        const aiQuestion = cmd.kind === 'ask_ai' ? cmd.question : cmd.raw;
        void showLineLoadingAnimation(senderId, accessToken, 20);
        const aiRes = await askGrabAiAssistant(adminDb, { text: aiQuestion, appUrl }, todayStr);
        if (aiRes.configured) {
          const outgoing = [
            ...(aiRes.replyText ? [{ type: 'text', text: aiRes.replyText }] : []),
            ...aiRes.flexMessages,
          ].slice(0, 5);
          const safeOutgoing =
            outgoing.length > 0
              ? outgoing
              : [{ type: 'text', text: '⚠️ ไม่สามารถสร้างคำตอบได้ กรุณาลองใหม่อีกครั้งครับ' }];
          await sendReplyWithPushFallback(replyToken, senderId, safeOutgoing, accessToken);
          continue;
        }

        // Fallback guidance when GEMINI_API_KEY is not configured yet
        await replyLineMessages(
          replyToken,
          [
            {
              type: 'text',
              text: '🤖 ไม่เข้าใจคำสั่งนี้ครับ ลองเลือกจากปุ่มด้านล่าง หรือพิมพ์ "ช่วยเหลือ" เพื่อดูตัวอย่างคำสั่ง\n\n💡 หากต้องการให้บอทตอบคำถามภาษาพูดได้ฟรี สามารถเพิ่ม GEMINI_API_KEY ในการตั้งค่าเซิร์ฟเวอร์ได้เลยครับ',
            },
          ],
          accessToken
        );
      }
    }

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal Server Error';
    console.error('LINE Webhook Error:', message);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
