import { NextRequest, NextResponse } from 'next/server'
import { placesNear } from '@/lib/shows/repository'
import { readNearby } from '@/lib/shows/nearby'

// GET /api/shows/place?lat=37.77&lng=-122.42 - the catalogue's nearest city
// to a point, as "San Francisco, CA", so the Add a show form can start from
// where someone is. There's no geocoder: this is the closest city the
// catalogue has shows in, within PLACE_MILES, or null. The point comes from
// what the person already shared and is never stored.

// See the note on fetchCache in app/api/shows/search/route.ts.
export const fetchCache = 'default-no-store'

const PLACE_MILES = 30

export async function GET(req: NextRequest) {
  const nearby = readNearby(req.nextUrl.searchParams)
  if (!nearby) return NextResponse.json({ place: null })

  try {
    const [nearest] = await placesNear(nearby.centre, PLACE_MILES, 1)
    return NextResponse.json({ place: nearest ? `${nearest.city}, ${nearest.state}` : null })
  } catch (err) {
    console.error('shows/place failed:', err)
    // Null rather than an error: the field is only a head start.
    return NextResponse.json({ place: null })
  }
}
