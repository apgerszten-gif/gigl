import { createClient } from './supabase/client'

// "Get tickets" addresses for shows already known by id (saved shows, an
// invite, a reminder), read from the catalogue when they're shown rather than
// stored beside them, so a link follows a show that's been rescheduled and
// never goes stale in someone's saved list.
//
// shows.ticket_url is added by hand in Supabase (end of supabase-schema.sql).
// Until it exists, naming it fails the read, so a failure here means "no
// links yet" and is never an error for the screen asking: it answers with
// whatever it found. Browser only.

const CHUNK = 100

export async function fetchTicketUrls(ids: string[]): Promise<Record<string, string>> {
  const unique = Array.from(new Set(ids.filter(Boolean)))
  const found: Record<string, string> = {}
  const supabase = createClient()
  for (let i = 0; i < unique.length; i += CHUNK) {
    const { data, error } = await supabase
      .from('shows')
      .select('id, ticket_url')
      .in('id', unique.slice(i, i + CHUNK))
      .not('ticket_url', 'is', null)
    if (error) return found
    for (const row of (data ?? []) as { id: string; ticket_url: string | null }[]) {
      if (row.ticket_url) found[row.id] = row.ticket_url
    }
  }
  return found
}
