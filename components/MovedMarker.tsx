'use client'

import { useMoved } from '@/lib/moved'

// Mounted once at the root of the app (no UI). Old links land on any page, not
// only the Feed, so the marker is picked up wherever it arrives - see
// lib/moved.ts.
export function MovedMarker() {
  useMoved()
  return null
}
