import Link from 'next/link'
import { X } from 'lucide-react'
import { splitMentions, type TaggedInLog } from '@/lib/tags'
import { ArtistPhoto, DateTag, Label, PersonPhoto, Place, placeOf } from '@/components/ui'
import { WentButton } from '@/components/WentSheet'
import { venueHref } from '@/lib/showLinks'

// How tags look once a log is posted (lib/tags.ts). No hooks, so server
// pages can render these too.

// A review with its @mentions of tagged people as links to their profiles.
// An @word that isn't a tag (nobody by that name, or they untagged
// themselves) stays plain text.
export function ReviewText({ text, tagged }: { text: string; tagged: string[] }) {
  return (
    <>
      {splitMentions(text).map((part, i) => part.username && tagged.includes(part.username)
        ? (
          <Link
            key={i}
            href={`/u/${part.username}`}
            className="font-semibold text-accent underline decoration-accent/40 underline-offset-2"
          >
            {part.text}
          </Link>
        )
        : <span key={i}>{part.text}</span>)}
    </>
  )
}

// "with @mo and @mei" under a review: everyone tagged on it. Compact is the
// feed card's size; `large` matches the bigger card on a shared review
// (/r/<handle>/<show id>), where it sits beside a 13px @username. One person
// tagged links to their profile. Two or more, given the log's id, make the
// whole line one button that opens the list of everyone who went.
export function WithLine({ people, large = false, logId }: {
  people: { username: string; avatar_url: string | null }[]
  large?: boolean
  logId?: string
}) {
  if (people.length === 0) return null
  const shown = people.length > 3 ? people.slice(0, 2) : people
  const rest = people.length - shown.length
  const asButton = !!logId && people.length >= 2
  const name = (p: { username: string }) => asButton
    ? <span key={p.username} className="font-semibold text-ink">@{p.username}</span>
    : <Link key={p.username} href={`/u/${p.username}`} className="font-semibold text-ink">@{p.username}</Link>

  const parts: React.ReactNode[] = []
  shown.forEach((p, i) => {
    if (i > 0) parts.push(i === shown.length - 1 && rest === 0 ? ' and ' : ', ')
    parts.push(name(p))
  })
  if (rest > 0) parts.push(` and ${rest} other${rest === 1 ? '' : 's'}`)

  const row = (
    <>
      <div className={`flex flex-shrink-0 ${large ? '-space-x-2' : '-space-x-1.5'}`}>
        {people.slice(0, 3).map(p => (
          <PersonPhoto
            key={p.username}
            name={p.username}
            src={p.avatar_url}
            className={large ? 'w-6 h-6 text-[10px] border-1.5 border-cream' : 'w-[18px] h-[18px] text-[8px] border border-cream'}
          />
        ))}
      </div>
      <p className={`min-w-0 truncate text-ink-muted ${large ? 'text-[13px]' : 'text-[10.5px]'}`}>with {parts}</p>
    </>
  )
  const layout = `flex items-center min-w-0 ${large ? 'gap-2' : 'gap-1.5'}`

  return asButton
    ? <WentButton loggedShowId={logId} className={`${layout} max-w-full text-left`}>{row}</WentButton>
    : <div className={layout}>{row}</div>
}

// "Tagged in" on a profile: logs other people tagged this person on. On
// your own profile, `onRemove` adds a way to untag yourself.
export function TaggedInList({ logs, artistImage, onRemove }: {
  logs:         TaggedInLog[]
  artistImage:  (name: string) => string | null | undefined
  onRemove?:    (log: TaggedInLog) => void
}) {
  if (logs.length === 0) return null
  return (
    <section>
      <Label className="mb-2.5">Tagged in</Label>
      <div className="flex flex-col gap-2">
        {logs.map(log => {
          const place = placeOf({ stage: log.stage, day: log.day, venue: log.venue, artist_id: log.artistId })
          return (
            <div key={log.logId} className="rounded-card border-1.5 border-ink bg-cream p-2.5 flex items-center gap-3">
              <Link href={`/artist/${log.artistId}`} className="flex-shrink-0">
                <ArtistPhoto name={log.artistName} src={artistImage(log.artistName)} className="w-11 h-11" iconSize={14}>
                  <DateTag isoDate={log.showDate} />
                </ArtistPhoto>
              </Link>
              <div className="flex-1 min-w-0">
                <Link href={`/artist/${log.artistId}`} className="block font-display text-[14px] font-bold leading-tight truncate">
                  {log.artistName}
                </Link>
                {/* A festival set's place opens its stage, a show's its venue.
                    No city comes with a tagged-in log, so the venue page
                    matches on the name alone. */}
                {place && (log.stage
                  ? <Link href={`/stage/${encodeURIComponent(log.stage)}`} className="block mt-0.5 hover:text-accent"><Place>{place}</Place></Link>
                  : log.venue
                    ? <Link href={venueHref({ name: log.venue })} className="block mt-0.5 hover:text-accent"><Place>{place}</Place></Link>
                    : <Place className="mt-0.5">{place}</Place>)}
                {log.by && (
                  <p className="mt-0.5 text-[11px] text-ink-muted truncate">
                    Tagged by <Link href={`/u/${log.by}`} className="font-semibold text-ink">@{log.by}</Link>
                  </p>
                )}
              </div>
              {onRemove && (
                <button
                  type="button"
                  onClick={() => onRemove(log)}
                  aria-label={`Untag yourself from ${log.artistName}`}
                  className="flex-shrink-0 p-1 text-ink-faint"
                >
                  <X className="w-4 h-4" strokeWidth={2} />
                </button>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
