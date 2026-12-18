import { NextRequest, NextResponse } from 'next/server';
import { isLineFeatureEnabledServer } from '@/lib/appConfig';
import { Entry } from '@/types';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { verifyExcelExportToken } from '@/lib/exportToken';
import { buildEntriesWorkbookBuffer } from '@/lib/excel';

export const dynamic = 'force-dynamic';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: NextRequest) {
  if (!isLineFeatureEnabledServer()) {
    return NextResponse.json({ success: false, error: 'LINE feature is disabled' }, { status: 404 });
  }
  const sp = req.nextUrl.searchParams;
  const start = sp.get('start')?.trim() || '';
  const end = sp.get('end')?.trim() || '';
  const exp = sp.get('exp')?.trim() || '';
  const sig = sp.get('sig')?.trim() || '';

  if ((start && !DATE_RE.test(start)) || (end && !DATE_RE.test(end))) {
    return NextResponse.json({ success: false, error: 'รูปแบบวันที่ไม่ถูกต้อง' }, { status: 400 });
  }

  const verification = verifyExcelExportToken({
    start: start || undefined,
    end: end || undefined,
    exp,
    sig,
  });
  if (!verification.valid) {
    return NextResponse.json(
      { success: false, error: 'ลิงก์ดาวน์โหลดหมดอายุหรือไม่ถูกต้อง' },
      { status: 403 }
    );
  }

  const adminDb = getSupabaseAdmin();
  if (!adminDb) {
    return NextResponse.json({ success: false, error: 'ไม่พบการตั้งค่าฐานข้อมูล' }, { status: 500 });
  }

  let query = adminDb.from('entries').select('*');
  if (start) {
    query = query.gte('date', start);
  }
  if (end) {
    query = query.lte('date', end);
  }

  const { data, error } = await query.order('date', { ascending: false });
  if (error) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }

  const buf = buildEntriesWorkbookBuffer((data || []) as Entry[]);
  const suffix =
    start && end
      ? `${start}_to_${end}`
      : start
      ? `from_${start}`
      : end
      ? `until_${end}`
      : new Date().toISOString().slice(0, 10);
  const filename = `Grab_Tracker_${suffix}.xlsx`;

  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}
