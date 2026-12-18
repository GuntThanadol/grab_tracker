import { NextRequest, NextResponse } from 'next/server';
import { getLiveFuelPrices } from '@/lib/oilPrice';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const brandParam = req.nextUrl.searchParams.get('brand');
  const brand = brandParam === 'ptt' ? 'ptt' : 'bcp';

  const result = await getLiveFuelPrices(brand);
  if (result) {
    return NextResponse.json(result, {
      headers: {
        'Cache-Control': 'public, s-maxage=900, stale-while-revalidate=1800',
      },
    });
  }

  return NextResponse.json(
    {
      success: false,
      error: 'ไม่สามารถดึงราคาน้ำมันได้จากทั้งบางจากและ ปตท. ในขณะนี้',
    },
    { status: 502 }
  );
}
