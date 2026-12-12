import type { ReactNode } from 'react'
import { Label } from '@/components/ui'
import type { ListedShow } from '@/components/ShowRows'

// A list of shows under one label, split in two when some of them are near
// the person: "Coming up near you · 50 mi", then "Coming up elsewhere". The
// near ones are the rows that came back with a distanceMiles (the server only
// sets it for shows inside the radius). With none near, or no location
// shared (`nearLabel` null), it's the plain single list it always was.
export function NearGroups({ shows, label, nearLabel, render }: {
  shows:     ListedShow[]
  label:     string
  nearLabel: string | null
  render:    (shows: ListedShow[]) => ReactNode
}) {
  const near = nearLabel ? shows.filter(show => show.distanceMiles != null) : []
  if (near.length === 0) {
    return (
      <section>
        <Label className="mb-2">{label}</Label>
        {render(shows)}
      </section>
    )
  }
  const rest = shows.filter(show => show.distanceMiles == null)
  return (
    <section className="space-y-2">
      <Label>{label} {nearLabel}</Label>
      {render(near)}
      {rest.length > 0 && (
        <>
          <Label className="pt-1">{label} elsewhere</Label>
          {render(rest)}
        </>
      )}
    </section>
  )
}
