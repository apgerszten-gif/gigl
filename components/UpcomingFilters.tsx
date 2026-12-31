'use client'

import { useRef, useState } from 'react'
import { Building2, CalendarDays, X } from 'lucide-react'
import { Sheet } from '@/components/Sheet'
import { CityPicker, placeName } from '@/components/CityPicker'
import { MonthCalendar } from '@/components/MonthCalendar'
import { Chip, Label, btnPrimary, btnQuiet } from '@/components/ui'
import { GENRE_CHIPS, type GenreId } from '@/lib/shows/genre'
import { RADIUS_OPTIONS, type Nearby } from '@/lib/useNearby'
import { RANGES, dayRangeOf, isDay, pickableDays, shortDay, type UpcomingRange } from '@/lib/upcomingRange'
import type { useSearchCity } from '@/lib/useSearchCity'

// The Upcoming tab's one Filters sheet: when, which genres, how close. It
// replaces the Near me / Search city / radius chips and the date chips that
// used to sit under the search box. Every change applies at once (the list
// behind the sheet reloads), so the footer button just reads off how many
// shows that leaves.

function Section({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <Label>{title}</Label>
        <span className="text-[10.5px] text-ink-faint">{hint}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  )
}

function Pick({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}>
      <Chip active={on}>{children}</Chip>
    </button>
  )
}

export function UpcomingFilters({
  range, onRange, genres, onGenres, nearby, searchCity, count, hasMore, loading, onClear, onClose,
}: {
  range:      UpcomingRange
  onRange:    (next: UpcomingRange) => void
  genres:     GenreId[]
  onGenres:   (next: GenreId[]) => void
  nearby:     Nearby
  searchCity: ReturnType<typeof useSearchCity>
  // How many shows the list behind the sheet holds, and whether more pages follow.
  count:      number
  hasMore:    boolean
  loading:    boolean
  onClear:    () => void
  onClose:    () => void
}) {
  const [pickingCity, setPickingCity] = useState(false)
  const [pickingDay, setPickingDay] = useState(false)
  const dayChip = useRef<HTMLButtonElement>(null)
  const day = isDay(range) ? range : null
  const city = searchCity.city
  const centred = city != null || nearby.active

  const picked = (ids: GenreId[]) => ids.every(id => genres.includes(id))
  const toggleChip = (ids: GenreId[]) => {
    const rest = genres.filter(g => !ids.includes(g))
    onGenres(picked(ids) ? rest : [...rest, ...ids])
  }

  function pickMiles(miles: (typeof RADIUS_OPTIONS)[number]) {
    if (centred) nearby.setRadius(miles)
    else nearby.enable(miles)
  }

  function anywhere() {
    searchCity.clear()
    nearby.disable()
  }

  const countLabel = loading
    ? 'Show shows'
    : count === 0 ? 'No shows' : `Show ${count}${hasMore ? '+' : ''} ${count === 1 && !hasMore ? 'show' : 'shows'}`

  return (
    <Sheet title="Filters" onClose={onClose}>
      <div className="space-y-5">
        <div className="space-y-2.5">
          <Section title="Time" hint="Pick one">
            {RANGES.map(r => (
              <Pick key={r.id} on={range === r.id} onClick={() => { onRange(r.id); setPickingDay(false) }}>{r.label}</Pick>
            ))}
            <button ref={dayChip} type="button" aria-pressed={day != null} aria-expanded={pickingDay} onClick={() => setPickingDay(open => !open)}>
              <Chip active={day != null}>
                <CalendarDays className="w-3 h-3" strokeWidth={2.25} />{day ? shortDay(day) : 'Pick a date'}
              </Chip>
            </button>
          </Section>
          {/* Closes on a pick, so the button that shows the list stays in reach. */}
          {pickingDay && (
            <MonthCalendar value={day} {...pickableDays()} onPick={picked => { onRange(dayRangeOf(picked)); setPickingDay(false); dayChip.current?.focus() }} />
          )}
        </div>

        <Section title="Genre" hint="Pick any">
          {GENRE_CHIPS.map(c => <Pick key={c.label} on={picked(c.ids)} onClick={() => toggleChip(c.ids)}>{c.label}</Pick>)}
        </Section>

        <div className="space-y-2">
          <Section title="How close to me" hint="Pick one">
            {RADIUS_OPTIONS.map(miles => (
              <Pick key={miles} on={centred && nearby.radiusMiles === miles} onClick={() => pickMiles(miles)}>
                {miles} miles
              </Pick>
            ))}
            <Pick on={!centred && nearby.status !== 'locating'} onClick={anywhere}>
              {nearby.status === 'locating' ? 'Locating…' : 'Anywhere'}
            </Pick>
          </Section>

          {/* A typed city is still the way to search by place without sharing
              a location, and it wins while it's set. */}
          {city ? (
            <p className="text-[11px] leading-snug text-ink-faint">
              Around {placeName(city)}.{' '}
              <button type="button" onClick={() => searchCity.clear()} className="inline-flex items-center gap-0.5 font-semibold text-accent underline underline-offset-[3px]">
                <X className="w-3 h-3" strokeWidth={2.5} />Clear city
              </button>
            </p>
          ) : pickingCity ? (
            <CityPicker
              onPick={picked => { searchCity.choose(picked); setPickingCity(false); nearby.disable() }}
              onClose={() => setPickingCity(false)}
            />
          ) : (
            <>
              <button type="button" onClick={() => setPickingCity(true)} className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent underline underline-offset-[3px]">
                <Building2 className="w-3 h-3" strokeWidth={2.5} />Somewhere else? Pick a city
              </button>
              {(nearby.status === 'denied' || nearby.status === 'unavailable') && (
                <p className="text-[11px] leading-snug text-ink-faint">
                  {nearby.status === 'denied'
                    ? 'Gigl can’t see your location. Allow it in your browser’s site settings, or pick a city.'
                    : 'Couldn’t get your location. Check that location services are on and tap a distance again, or pick a city.'}
                </p>
              )}
            </>
          )}
        </div>

        <div className="flex gap-2 pt-1">
          <button type="button" onClick={() => { onClear(); setPickingDay(false) }} className={`${btnQuiet} flex-1 py-2.5 text-[11px]`}>Clear all</button>
          <button type="button" onClick={onClose} className={`${btnPrimary} flex-[2] py-2.5 text-[11px]`}>{countLabel}</button>
        </div>
      </div>
    </Sheet>
  )
}
