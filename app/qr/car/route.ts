import { NextRequest } from 'next/server'
import { handleScan } from '@/lib/qrScan'

// GET /qr/car - the QR code on the cards left on parked cars (Dec 2026). Same
// landing as /qr, but its scans, visits and sign-ups are tagged 'car' so the
// cards can be measured on their own. See lib/qrScan.ts.

export const dynamic = 'force-dynamic'
export const fetchCache = 'default-no-store'

export function GET(req: NextRequest) {
  return handleScan(req, 'car')
}
