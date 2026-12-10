import { NextRequest } from 'next/server'
import { handleScan } from '@/lib/qrScan'

// GET /qr/tee - the QR code printed on the Gigl T-shirts (Dec 2026). Same
// landing as /qr, but its scans, visits and sign-ups are tagged 'tee' so the
// shirts can be measured on their own. See lib/qrScan.ts.

export const dynamic = 'force-dynamic'
export const fetchCache = 'default-no-store'

export function GET(req: NextRequest) {
  return handleScan(req, 'tee')
}
