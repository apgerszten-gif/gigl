'use client'

import { useState } from 'react'
import { Plus } from 'lucide-react'
import { SuggestField } from '@/components/SuggestField'
import { ArtistPhoto, Label, btnPrimary, btnSecondary } from '@/components/ui'
import { useArtistImages } from '@/lib/useArtistImages'

// "Who else did you see?" on the "Logged." sheet: the rest of the night, each
// act a tap from its own log (lib/openers.ts). "Someone else" is for an act
// the listing doesn't have. `onLog` gets no id for a typed name.
export function NightActs({ acts, onLog }: {
  acts:  { id: string; name: string }[]
  onLog: (name: string, id?: string) => void
}) {
  const [typing, setTyping] = useState(false)
  const [name, setName]     = useState('')
  const photo = useArtistImages(acts.map(act => act.name))

  return (
    <section>
      <Label tone="ink" className="mb-2">Who else did you see?</Label>
      <div className="rounded-card border-1.5 border-ink bg-cream overflow-hidden py-1">
        {acts.map(act => (
          <button
            key={act.id}
            type="button"
            onClick={() => onLog(act.name, act.id)}
            aria-label={`Log ${act.name}`}
            className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-accent/5"
          >
            <ArtistPhoto name={act.name} src={photo(act.name)} className="w-11 h-11" iconSize={16} />
            <span className="flex-1 min-w-0 font-display text-[15px] font-bold leading-tight truncate">{act.name}</span>
            <span className={`${btnSecondary} flex-shrink-0 px-2.5 py-1 text-[10px]`}>+ Log</span>
          </button>
        ))}
        {typing ? (
          <form
            onSubmit={e => { e.preventDefault(); if (name.trim()) onLog(name.trim()) }}
            className="px-3 py-2 space-y-2.5"
          >
            <SuggestField field="artist" label="Artist" placeholder="Beach House" value={name} onChange={setName} />
            <button type="submit" disabled={!name.trim()} className={`${btnPrimary} w-full py-2.5 text-[11px] disabled:opacity-40`}>Log them</button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setTyping(true)}
            className="w-full flex items-center gap-3 px-3 py-2 text-left text-[13px] text-ink-muted hover:bg-accent/5"
          >
            <span className="w-11 flex-shrink-0 flex justify-center"><Plus className="w-4 h-4" strokeWidth={2} /></span> Someone else
          </button>
        )}
      </div>
    </section>
  )
}
