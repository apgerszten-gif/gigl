import { NextRequest } from 'next/server'
import { supabase } from '@/lib/supabase'
import { formatShowDate } from '@/lib/dates'
import { firstName, type ShowInvite } from '@/lib/invites'
import { ogCard, themeParam } from '@/lib/ogCard'

// GET /api/og/invite?t=<token> - the link preview for an invite (/i/<token>).
// theme=light|dark draws that look instead of the app's current one.
export const fetchCache = 'default-no-store'

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('t') ?? ''
  const theme = themeParam(req.nextUrl.searchParams.get('theme'))
  const { data } = await supabase.rpc('get_show_invite', { invite_token: token })
  const invite = ((data ?? []) as ShowInvite[])[0]
  const { data: going } = invite ? await supabase.rpc('get_invite_going', { invite_token: token }) : { data: [] }
  if (!invite) return ogCard({ title: 'This invite has ended' }, { theme })

  return ogCard({
    label:    `${invite.owner_name ?? 'A friend'} is going`,
    title:    invite.artist,
    place:    [invite.venue, invite.city, formatShowDate(invite.show_date)].filter(Boolean).join(' · '),
    imageUrl: invite.image_url,
    isoDate:  invite.show_date,
    // Empty until get_invite_going() has been run, which leaves the card as it was.
    people:   ((going ?? []) as { username: string; display_name: string | null; avatar_url: string | null }[])
      .map(p => ({ name: firstName(p.display_name, p.username), avatarUrl: p.avatar_url })),
  }, { theme })
}
