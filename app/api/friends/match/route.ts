import { NextRequest, NextResponse } from 'next/server'
import { createHash } from 'node:crypto'
import { getAuthenticatedUserId } from '@/lib/apiAuth'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

// POST /api/friends/match — which of these contacts are already on Gigl?
//
// The body is hashes, never numbers. The client normalises each contact to
// E.164 and SHA-256s it (lib/contacts.ts); this route hashes its own users'
// numbers the same way and returns the intersection. Numbers belonging to
// people who aren't on Gigl are therefore never transmitted, never logged
// and never stored - the server cannot reverse a hash it has no user for.
//
// Nothing is persisted either way. This is a lookup, not an import: no
// "contacts" table, no social graph built from people who never signed up.
//
// The numbers are the ones phone sign-up confirmed, which live on the auth
// users and nowhere else. They are read through public.admin_users() (end of
// supabase-schema.sql; service role only).

// supabase-js reads land in Next's Data Cache without this, which for a route
// keyed on request body would be actively wrong.
export const fetchCache = 'default-no-store'

// Off until the iOS app, which is where searching contacts will happen. To
// switch it back on, set this to true, drop the /find-friends redirect in
// next.config.js and look at the limit below again.
const CONTACT_MATCHING_ON: boolean = false

// A big enough address book for one check.
const MAX_HASHES = 1000

// Per person, in this instance's memory, so the route can't be looped to walk
// the phone-number space looking for accounts. Instances come and go, so this
// is a speed bump against a script, not an exact quota.
const CHECKS_PER_WINDOW = 10
const WINDOW_MS = 10 * 60 * 1000
const recentChecks = new Map<string, number[]>()

function allowCheck(userId: string): boolean {
  const now = Date.now()
  const times = (recentChecks.get(userId) ?? []).filter(t => now - t < WINDOW_MS)
  const allowed = times.length < CHECKS_PER_WINDOW
  if (allowed) times.push(now)
  recentChecks.set(userId, times)
  return allowed
}

// Rows per read of the account list, and ids per profile read (they go in the
// URL).
const USERS_PAGE = 1000
const IDS_PAGE = 100

function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex')
}

// The accounts whose confirmed number hashes to one of `wanted`. Hashed here
// on each request rather than stored: at this size the cost is nothing, but
// past a few thousand accounts this wants an indexed hash instead of a scan.
async function accountsMatching(wanted: Set<string>): Promise<string[]> {
  const ids: string[] = []
  for (let from = 0; ; from += USERS_PAGE) {
    const { data, error } = await supabaseAdmin().rpc('admin_users').range(from, from + USERS_PAGE - 1)
    if (error) throw new Error(error.message)

    const users = (data ?? []) as { id: string; phone: string | null; phone_confirmed_at: string | null }[]
    for (const u of users) {
      // Auth stores the number without its "+"; the phone hashes it with one.
      if (u.phone && u.phone_confirmed_at && wanted.has(sha256Hex(`+${u.phone}`))) ids.push(u.id)
    }
    if (users.length < USERS_PAGE) return ids
  }
}

// Everyone the viewer has blocked, or been blocked by.
async function blockedWith(userId: string): Promise<Set<string>> {
  const { data, error } = await supabaseAdmin()
    .from('blocks')
    .select('blocker_id, blocked_id')
    .or(`blocker_id.eq.${userId},blocked_id.eq.${userId}`)
  if (error) throw new Error(error.message)
  return new Set((data ?? []).map(b => (b.blocker_id === userId ? b.blocked_id : b.blocker_id)))
}

// The profiles to show for those accounts: an account with no profile is
// dropped, and so is anyone who has left contact matching.
async function discoverableProfiles(ids: string[]) {
  const profiles: { id: string; username: string | null; display_name: string | null; avatar_url: string | null }[] = []
  for (let i = 0; i < ids.length; i += IDS_PAGE) {
    const read = () => supabaseAdmin()
      .from('profiles')
      .select('id, username, display_name, avatar_url')
      .in('id', ids.slice(i, i + IDS_PAGE))

    let { data, error } = await read().eq('discoverable_by_phone', true)
    // 42703: the column isn't there yet (it's added by hand, end of
    // supabase-schema.sql), so nobody can have left.
    if (error?.code === '42703') ({ data, error } = await read())
    if (error) throw new Error(error.message)
    profiles.push(...(data ?? []))
  }
  return profiles
}

export async function POST(req: NextRequest) {
  if (!CONTACT_MATCHING_ON) {
    return NextResponse.json({ error: 'Finding friends is switched off for now.' }, { status: 503 })
  }

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error('[friends/match] SUPABASE_SERVICE_ROLE_KEY is not set; refusing to run')
    return NextResponse.json({ error: 'Finding friends is not configured yet.' }, { status: 503 })
  }

  const userId = await getAuthenticatedUserId(req)
  if (!userId) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })

  let hashes: unknown
  try {
    hashes = (await req.json())?.hashes
  } catch {
    return NextResponse.json({ error: 'Malformed request.' }, { status: 400 })
  }

  if (!Array.isArray(hashes)) {
    return NextResponse.json({ error: 'Expected an array of hashes.' }, { status: 400 })
  }

  const wanted = new Set(
    hashes
      .filter((h): h is string => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h))
      .slice(0, MAX_HASHES),
  )
  if (wanted.size === 0) return NextResponse.json({ matches: [] })

  if (!allowCheck(userId)) {
    return NextResponse.json({ error: "That's a lot of checks. Try again in a few minutes." }, { status: 429 })
  }

  try {
    const [ids, blocked] = await Promise.all([accountsMatching(wanted), blockedWith(userId)])
    const matches = await discoverableProfiles(ids.filter(id => id !== userId && !blocked.has(id)))

    // Who the viewer already follows, so the list can render the right state
    // rather than flashing "Follow" on people they follow already.
    const { data: existing } = await supabaseAdmin()
      .from('follows')
      .select('following_id')
      .eq('follower_id', userId)

    const following = new Set((existing ?? []).map(r => r.following_id))

    return NextResponse.json({
      matches: matches.map(m => ({ ...m, following: following.has(m.id) })),
    })
  } catch (err) {
    console.error('friends/match failed:', err)
    return NextResponse.json({ error: "Couldn't check your contacts right now." }, { status: 502 })
  }
}
