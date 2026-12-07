'use client'

import { useState } from 'react'
import { Check, ImagePlus, Loader2, Plus, X } from 'lucide-react'
import { CityPicker, placeName } from '@/components/CityPicker'
import type { NamedPlace } from '@/lib/geo'
import { ArtistPhoto, Card, Chip, DateTag, EmptyState, Place, Segmented, Stars, btnPrimary, btnQuiet, btnSecondary, fieldInput, headerClass, inputBox } from '@/components/ui'
import { UpcomingShowRows, type ListedShow, type RowText } from '@/components/ShowRows'
import { computeShowScore } from '@/lib/rating'
import type { GuestDraft } from '@/lib/pendingLogs'
import type { WrappedArtist, WrappedShow } from '@/lib/wrapped/types'

// The full-screen step of the Wrapped flow (components/wrapped/WrappedFlow.tsx):
// the artists that were read, as chips to drop or put back, over the two
// lists of shows. It sits over the Feed, under its own header, and the ✕
// ends the flow.

export function FlowScreen({ title, onClose, children, footer }: {
  // Text, or the logo on the share screen.
  title:   React.ReactNode
  onClose: () => void
  children: React.ReactNode
  footer?: React.ReactNode
}) {
  return (
    <div data-wrapped-screen className="fixed inset-0 z-[100] bg-paper text-ink overflow-y-auto">
      <div className="max-w-md mx-auto min-h-full flex flex-col">
        <header className={headerClass}>
          <h1 className="flex-1 min-w-0 font-display text-[17px] font-bold tracking-tight truncate">{title}</h1>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 text-ink-muted">
            <X className="w-5 h-5" strokeWidth={2} />
          </button>
        </header>
        <div className="flex-1 px-5 pt-4 pb-6 space-y-4">{children}</div>
        {footer && (
          <div className="sticky bottom-0 px-5 pt-5 pb-[calc(16px+env(safe-area-inset-bottom))] bg-gradient-to-t from-paper via-paper to-transparent">
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}

// ── The two lists ────────────────────────────────────────────────────────────

export type ResultsTab = 'upcoming' | 'past'
// Where the lists are measured from: the phone's own location, or a city
// they typed (the show may have been somewhere they aren't now), or nowhere.
export type PlaceFilter = 'near' | 'anywhere'

export function WrappedResults({
  tab, onTab, place, onPlace, radiusMiles, canFilterNearby, city, onPickCity, onClearCity, hasDeviceLocation,
  artists, ticked, onToggle, onAddTyped, adding, addNote, onAnother,
  artistCount, upcoming, past, rankOf, photo,
  savedIds, onToggleSave, logs, onLog,
  following, onFollowAll,
}: {
  tab:          ResultsTab
  onTab:        (tab: ResultsTab) => void
  place:        PlaceFilter
  onPlace:      (place: PlaceFilter) => void
  radiusMiles:  number
  canFilterNearby: boolean
  // The city typed in instead of using the phone's location, if any.
  city:         NamedPlace | null
  onPickCity:   (city: NamedPlace) => void
  onClearCity:  () => void
  hasDeviceLocation: boolean
  // Everyone read off the screenshots (or typed), and which of them are kept.
  artists:      WrappedArtist[]
  ticked:       Set<string>
  onToggle:     (name: string) => void
  // Type in an artist the reading missed.
  onAddTyped:   (name: string) => Promise<void>
  adding:       boolean
  // What happened to the last one typed ("Added Bon Iver", "Couldn't find...").
  addNote:      string | null
  // Add another screenshot's artists to this list.
  onAnother:    () => void
  // Kept artists Gigl has shows for, for Follow all.
  artistCount:  number
  upcoming:     WrappedShow[]
  past:         WrappedShow[]
  rankOf:       (name: string) => number | null
  photo:        (name: string) => string | null
  savedIds:     Set<string>
  onToggleSave: (show: WrappedShow) => void
  logs:         Record<string, GuestDraft>
  onLog:        (show: WrappedShow) => void
  following:    boolean
  onFollowAll:  () => void
}) {
  const describe = (show: ListedShow): RowText => {
    const wrapped = (show as WrappedShow).wrappedArtist
    const rank = rankOf(wrapped)
    const onBill = wrapped && wrapped !== show.artist ? `With ${wrapped} · ` : ''
    return {
      title: show.artist,
      place: [show.venue, show.city, show.state].filter(Boolean).join(', '),
      note:  rank ? `${onBill}#${rank} on your Wrapped` : null,
    }
  }

  const byId = new Map(upcoming.map(s => [s.id, s]))
  const kept = artists.filter(a => ticked.has(a.name)).length

  return (
    <>
      <div>
        <h2 className="font-display text-[24px] font-bold tracking-tight leading-tight">
          We found {kept} artist{kept === 1 ? '' : 's'}<span className="text-accent">.</span>
        </h2>
        <p className="mt-1 text-[13px] leading-snug text-ink-muted">
          Tap ✕ on anyone we got wrong. Their shows drop out below.
        </p>
      </div>

      <ArtistChips
        artists={artists}
        ticked={ticked}
        onToggle={onToggle}
        onAddTyped={onAddTyped}
        adding={adding}
        addNote={addNote}
        onAnother={onAnother}
      />

      <Segmented
        options={[
          { value: 'upcoming', label: `Coming up · ${upcoming.length}` },
          { value: 'past',     label: `Were you there · ${past.length}` },
        ]}
        value={tab}
        onChange={onTab}
      />

      <PlaceChips
        place={place}
        onPlace={onPlace}
        radiusMiles={radiusMiles}
        canFilterNearby={canFilterNearby}
        city={city}
        onPickCity={onPickCity}
        onClearCity={onClearCity}
        hasDeviceLocation={hasDeviceLocation}
      />

      {tab === 'upcoming' ? (
        <>
          {upcoming.length > 0 ? (
            <UpcomingShowRows
              shows={upcoming}
              savedIds={savedIds}
              onToggleSave={show => { const s = byId.get(show.id); if (s) onToggleSave(s) }}
              describe={describe}
            />
          ) : (
            <EmptyState>
              {place === 'near' && canFilterNearby
                ? 'None of your artists have a show near you in the next year. Try Anywhere, Another city, or follow them below to hear about new dates.'
                : 'None of your artists have a show coming up in Gigl yet. Follow them below to hear about new dates.'}
            </EmptyState>
          )}

          {artistCount > 0 && (
            <Card className="p-3.5 flex items-center gap-3">
              <p className="flex-1 min-w-0 font-display text-[15px] font-bold leading-tight">Follow all {artistCount}</p>
              {following ? (
                <span className={`${btnQuiet} px-3 py-2 text-[11px]`}><Check className="w-3.5 h-3.5" strokeWidth={2.5} />Following</span>
              ) : (
                <button type="button" onClick={onFollowAll} className={`${btnSecondary} px-3 py-2 text-[10px]`}>Follow</button>
              )}
            </Card>
          )}
        </>
      ) : (
        <>
          {past.length > 0 ? (
            <div className="rounded-card border-1.5 border-ink bg-cream shadow-riso overflow-hidden">
              {past.map((show, i) => {
                const log = logs[show.id]
                const text = describe(show)
                return (
                  <div key={show.id} className={`flex items-center gap-3 px-3 py-2.5 ${i % 2 ? 'bg-cream-alt' : ''} ${i > 0 ? 'border-t border-ink/10' : ''}`}>
                    <ArtistPhoto name={show.artist} src={show.imageUrl ?? photo(show.artist)} className="w-14 h-14" iconSize={18}>
                      <DateTag isoDate={show.isoDate} />
                    </ArtistPhoto>
                    <div className="flex-1 min-w-0">
                      <h3 className="font-display text-[15px] font-bold leading-tight truncate">{show.artist}</h3>
                      <Place className="mt-0.5">{text.place}</Place>
                      {log ? (
                        <span className="mt-1 flex items-center gap-1.5">
                          <Stars score={computeShowScore(log.performance_rating, log.venue_rating)} size={11} />
                          <span className="text-[10px] font-semibold uppercase tracking-label text-ink-faint">Yours</span>
                        </span>
                      ) : text.note && (
                        <p className="mt-0.5 text-[11px] text-ink-faint truncate">{text.note}</p>
                      )}
                    </div>
                    {log ? (
                      <button type="button" onClick={() => onLog(show)} className={`${btnQuiet} flex-shrink-0 gap-1 px-2.5 py-1 text-[10px] uppercase tracking-label`}>
                        <Check className="w-3 h-3" strokeWidth={2.5} />Logged
                      </button>
                    ) : (
                      <button type="button" onClick={() => onLog(show)} className={`${btnSecondary} flex-shrink-0 px-2.5 py-1 text-[10px]`}>
                        I was there
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
            <EmptyState>
              {place === 'near' && canFilterNearby
                ? 'Gigl has no shows by your artists near you from the past year. Try Anywhere.'
                : 'Gigl has no shows by your artists from the past year.'}
            </EmptyState>
          )}
        </>
      )}
    </>
  )
}

// The artists that were read, as chips: ✕ drops one (and its shows), and a
// dropped one stays, struck through, to tap back. "Add artist" types in one
// the reading missed; "Screenshot" adds another screenshot's.
function ArtistChips({ artists, ticked, onToggle, onAddTyped, adding, addNote, onAnother }: {
  artists: WrappedArtist[]; ticked: Set<string>; onToggle: (name: string) => void
  onAddTyped: (name: string) => Promise<void>; adding: boolean; addNote: string | null; onAnother: () => void
}) {
  const [typing, setTyping] = useState(false)
  const [typed, setTyped] = useState('')
  const extra = 'inline-flex items-center gap-1 h-8 px-3 rounded-full border border-dashed border-ink/35 text-[12px] font-semibold text-ink-muted whitespace-nowrap'

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {artists.map(artist => {
          const on = ticked.has(artist.name)
          return (
            <button
              key={`${artist.rank}-${artist.read}`}
              type="button"
              onClick={() => onToggle(artist.name)}
              aria-pressed={on}
              aria-label={on ? `Remove ${artist.name}` : `Put ${artist.name} back`}
              className={`inline-flex items-center gap-1.5 h-8 pl-3 pr-2.5 rounded-full border text-[12px] font-semibold whitespace-nowrap ${
                on ? 'bg-accent/15 border-accent text-accent-light' : 'border-ink/25 text-ink-faint'
              }`}
            >
              <span className={on ? '' : 'line-through'}>{artist.name}</span>
              {on ? <X className="w-3 h-3" strokeWidth={3} /> : <Plus className="w-3 h-3" strokeWidth={3} />}
            </button>
          )
        })}
        <button type="button" onClick={() => setTyping(t => !t)} aria-expanded={typing} className={extra}>
          <Plus className="w-3 h-3" strokeWidth={2.5} />Add artist
        </button>
        <button type="button" onClick={onAnother} disabled={adding} className={extra}>
          <ImagePlus className="w-3.5 h-3.5" strokeWidth={2} />Screenshot
        </button>
      </div>

      {typing && (
        <form
          onSubmit={e => {
            e.preventDefault()
            const name = typed.trim()
            if (!name || adding) return
            onAddTyped(name).then(() => setTyped(''))
          }}
          className="flex gap-2"
        >
          <label className={`${inputBox} flex-1 min-w-0 flex items-center px-3 py-2.5 focus-within:ring-2 focus-within:ring-accent/40`}>
            <input
              value={typed}
              onChange={e => setTyped(e.target.value)}
              placeholder="Type an artist"
              aria-label="Type an artist"
              enterKeyHint="done"
              autoFocus
              className={fieldInput}
            />
          </label>
          <button type="submit" disabled={!typed.trim() || adding} className={`${btnSecondary} flex-shrink-0 gap-1 px-4 text-[11px]`}>
            {adding ? <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={2.5} /> : <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />}
            Add
          </button>
        </form>
      )}
      {addNote && <p className="text-[12px] leading-snug text-ink-muted">{addNote}</p>}
    </div>
  )
}

function PlaceChips({ place, onPlace, radiusMiles, canFilterNearby, city, onPickCity, onClearCity, hasDeviceLocation }: {
  place: PlaceFilter; onPlace: (place: PlaceFilter) => void; radiusMiles: number; canFilterNearby: boolean
  city: NamedPlace | null; onPickCity: (city: NamedPlace) => void; onClearCity: () => void; hasDeviceLocation: boolean
}) {
  const [picking, setPicking] = useState(false)
  const onCity = !!city && place === 'near' && canFilterNearby
  const onMe = !city && place === 'near' && canFilterNearby

  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {(hasDeviceLocation || !city) && (
          <button type="button" onClick={() => { onClearCity(); onPlace('near'); setPicking(false) }}>
            <Chip active={onMe}>Near me · {radiusMiles} mi</Chip>
          </button>
        )}
        {city && (
          <button type="button" onClick={() => { onPlace('near'); setPicking(false) }}>
            <Chip active={onCity}>{placeName(city)} · {radiusMiles} mi</Chip>
          </button>
        )}
        <button type="button" onClick={() => setPicking(p => !p)}>
          <Chip active={picking}>{city ? 'Change city' : 'Another city'}</Chip>
        </button>
        <button type="button" onClick={() => { onPlace('anywhere'); setPicking(false) }}>
          <Chip active={place === 'anywhere' || !canFilterNearby}>Anywhere</Chip>
        </button>
      </div>
      {picking && (
        <CityPicker
          onPick={picked => { onPickCity(picked); onPlace('near'); setPicking(false) }}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  )
}

// The footer of the results: Next takes Coming up to Were you there? (the
// tab does too), and there Share (the story card) or Done finishes it.
export function ResultsFooter({ tab, signedIn, onNext, onShare, onDone }: {
  tab:      ResultsTab
  signedIn: boolean
  onNext:   () => void
  onShare:  () => void
  onDone:   () => void
}) {
  if (tab === 'upcoming') {
    return (
      <button type="button" onClick={onNext} className={`${btnPrimary} w-full py-4 text-xs`}>
        Next: were you there?
      </button>
    )
  }
  return (
    <>
      <div className="flex gap-2">
        {/* An outlined button, on the page's colour so the list doesn't show through it. */}
        <span className="flex-1 rounded-full bg-paper">
          <button type="button" onClick={onShare} className={`${btnSecondary} w-full py-4 text-xs`}>Share</button>
        </span>
        <button type="button" onClick={onDone} className={`${btnPrimary} flex-[2] py-4 text-xs`}>Done</button>
      </div>
      {!signedIn && (
        <p className="mt-2 text-center text-[11px] text-ink-faint">Next, your phone number, to keep your logs and saves.</p>
      )}
    </>
  )
}
