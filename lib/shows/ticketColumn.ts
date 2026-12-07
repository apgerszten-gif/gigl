// Whether `shows.ticket_url` exists yet. The column is added by hand in the
// Supabase SQL editor (end of supabase-schema.sql), and until it is, naming
// it in a read or an upsert fails the whole request: search would go empty
// and the nightly syncs would store nothing, which is a permanent hole (see
// CLAUDE.md). So every read and write asks this first and leaves the column
// out while it's missing.
//
// Asked with a plain no-store fetch, not supabase-js, because Next 14 caches
// fetches indefinitely and a cached "missing" would never turn into "there".
// Once seen, it's remembered for the life of the instance; "missing" is
// re-checked every five minutes, so running the SQL turns links on without a
// deploy.

const RECHECK_MS = 5 * 60_000

let present = false
let checkedAt = 0
let pending: Promise<boolean> | null = null

async function probe(): Promise<boolean> {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key  = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!base || !key) return false
  try {
    const res = await fetch(`${base}/rest/v1/shows?select=ticket_url&limit=1`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(5_000),
    })
    return res.ok
  } catch {
    return false
  }
}

export async function hasTicketColumn(): Promise<boolean> {
  if (present) return true
  if (Date.now() - checkedAt < RECHECK_MS) return false
  pending ??= probe().then(found => {
    present = found
    checkedAt = Date.now()
    pending = null
    return found
  })
  return pending
}
