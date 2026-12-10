// What GET /api/admin/stats returns to the admin page. Types only, so the
// page can import them without pulling in anything server-side.

import type { VenueSyncSummary } from './venues/report'

export interface AdminLog {
  id: string
  username: string | null
  artistName: string
  // For placeOf (components/ui.tsx): a festival stage and day, or a venue.
  stage: string | null
  day: string | null
  venue: string | null
  score: number // 0 when a rating is missing
  review: string | null
  photos: number
  createdAt: string
}

export interface AdminSignup {
  id: string
  username: string | null
  method: 'phone' | 'email'
  fromQr: boolean
  // A phone number that asked for a code and never typed it in.
  unfinished: boolean
  createdAt: string
}

export interface AdminStats {
  generatedAt: string
  // Today runs from midnight Pacific time, like analytics.funnel_by_day.
  today: {
    scans: number
    phonesScanned: number
    opens: number
    visitors: number
    visitorsFromQr: number
    // By phone (saved copies of days before Dec 9 2026 counted email and Google too).
    signups: number
    signupsByPhone: number
    signupsByEmail: number
    signupsFromQr: number
    // The T-shirt QR code (app/qr/tee) on its own; missing from days saved before Dec 2026.
    teeScans?: number
    teeVisitors?: number
    teeSignups?: number
    // The parking-lot card QR code (app/qr/car) on its own; missing from days saved before Dec 10 2026.
    carScans?: number
    carVisitors?: number
    carSignups?: number
    newNumbers: number
    unfinishedNumbers: number
    returningPhoneSignIns: number
    logs: number
    preludeEur: number
    // Taps on "Get tickets" (site_events kind 'ticket') and the phones they came from.
    ticketTaps: number
    ticketPhones: number
  }
  totals: {
    // Finished phone accounts (saved copies of days before Dec 9 2026 counted email ones too).
    accounts: number
    logs: number
    // A floor: one code per phone account plus today's returning sign-ins;
    // resends and sign-ins on earlier days aren't knowable from here.
    preludeEurAtLeast: number
  }
  // null when app_settings doesn't exist yet.
  signupMethod: 'phone' | 'email' | null
  // The app's look, from the `theme` row; light until it's been switched.
  theme: 'light' | 'dark'
  latestLogs: AdminLog[]
  latestSignups: AdminSignup[]
  venueSync: VenueSyncSummary
  wrapped: WrappedSummary
  // The Battle Mode switch (lib/battleMode.ts); off when never set.
  battleMode: boolean
  // The morning-after review texts (lib/reviewTexts.ts). Missing from
  // /admin/history copies saved before they existed.
  reviewTexts?: {
    mode:       'off' | 'live'
    // Whether PRELUDE_API_KEY and PRELUDE_REVIEW_TEMPLATE_ID are set.
    configured: boolean
    lastRun:    import('./reviewTexts').ReviewTextsReport | null
  }
  // Set when the account list couldn't be read; sign-up and texting numbers
  // are then missing, not zero.
  usersError: string | null
}

// The Wrapped popup's switch (lib/wrapped/settings.ts) and how far people get
// through it since it was switched on: distinct phones per step.
export interface WrappedSummary {
  on: boolean
  since: string | null
  // The last moment it runs (the end of that December 31), as an ISO time.
  endsAt: string | null
  seen: number
  added: number
  logged: number
  signedUp: number
}

// One day of /admin as it stood when that Pacific day ended
// (lib/adminSnapshots.ts). stats.today is that whole day; the totals and the
// latest lists are as they stood when the copy was taken, just after midnight.
export interface AdminSnapshot {
  day: string // YYYY-MM-DD, Pacific
  takenAt: string
  stats: AdminStats
  // Reports still waiting on a decision then; null when it couldn't be read.
  openReports: number | null
}

// A row in /admin/history's list of days.
export interface AdminSnapshotDay {
  day: string
  takenAt: string
  scans: number
  visitors: number
  signups: number
  logs: number
}
