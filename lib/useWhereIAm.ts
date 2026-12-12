'use client'

import { useMemo } from 'react'
import { useNearby } from './useNearby'
import { useSearchCity } from './useSearchCity'

// Where this person is, for pages that aren't about location but can put it
// to use: search results that float the nearby shows to the top, the Add a
// show form that starts from your own city. It reads what was already shared
// (lib/useNearby.ts, in passive mode, so it never prompts) or the city picked
// on Upcoming, which wins when both exist, as it does on the artist pages.
//
// Coordinates come back rounded to about a kilometre, ready to go in a URL.

const COORD_PRECISION = 2

export interface WhereIAm {
  /** False while a position is still on its way; a search should wait for it. */
  ready:       boolean
  lat:         number | null
  lng:         number | null
  radiusMiles: number
  /** A city the person picked, when that's what lat/lng stand for. */
  city:        { city: string; state: string } | null
  /** "near you · 50 mi" or "near Portland, OR · 50 mi"; null with no location. */
  nearLabel:   string | null
}

export function useWhereIAm(): WhereIAm {
  const nearby = useNearby({ passive: true })
  const { city } = useSearchCity()

  const centre = city ?? (nearby.active ? nearby.coords : null)
  const lat = centre ? Number(centre.lat.toFixed(COORD_PRECISION)) : null
  const lng = centre ? Number(centre.lng.toFixed(COORD_PRECISION)) : null
  const radiusMiles = nearby.radiusMiles
  const cityName = city ? city.city : null
  const cityState = city ? city.state : null

  return useMemo(() => ({
    ready: nearby.ready,
    lat,
    lng,
    radiusMiles,
    city: cityName != null && cityState != null ? { city: cityName, state: cityState } : null,
    nearLabel: lat == null ? null : `near ${cityName != null ? `${cityName}, ${cityState}` : 'you'} · ${radiusMiles} mi`,
  }), [nearby.ready, lat, lng, radiusMiles, cityName, cityState])
}
