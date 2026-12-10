import { NextRequest } from 'next/server'
import { handleScan } from '@/lib/qrScan'

// GET /qr - the original QR code (stickers, flyers). See lib/qrScan.ts.
//
// The codes already printed encode the bare gigl-review.vercel.app,
// which next.config.js rewrites to here. Anything printed from now on can
// encode gigl.space/qr directly.

export const dynamic = 'force-dynamic'
export const fetchCache = 'default-no-store'

export function GET(req: NextRequest) {
  return handleScan(req, 'qr')
}
