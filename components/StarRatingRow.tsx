'use client'

// One tappable 1-5 star sub-rating (Performance or Venue), as used on the log
// screen, the Wrapped and photo-finder log sheet, and the style guide. Once a
// star is tapped, a tape sticker under the stars says what that score means
// (RATING_WORDS in lib/rating.ts), so a 5 reads as "Best ever" rather than
// "good"; until then it asks for a tap.

const STAR_POINTS = '12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2'

export function StarRatingRow({ label, value, onChange, words, size = 30, hideLabel = false, hints = false }: {
  label:    string
  value:    number
  onChange: (n: number) => void
  // Five words, 1 star first.
  words:    readonly string[]
  size?:    number
  // Just the stars and the sticker, as wide as the stars, where the question
  // is already asked beside them (the feedback chat's "How's Gigl so far?").
  // The label is still there for screen readers.
  hideLabel?: boolean
  // Spell out what each star means under it (RATING_WORDS), before anything is
  // tapped, so a rater can see the scale while choosing. The log screen uses it.
  hints?: boolean
}) {
  const word = value > 0 ? words[value - 1] : null
  return (
    <div className={hideLabel ? 'w-fit space-y-1' : 'space-y-1.5'}>
      <div className="flex items-center justify-between gap-3">
        <p className={hideLabel ? 'sr-only' : 'font-display text-base font-bold'}>
          {label}{!hideLabel && <span className="text-accent">*</span>}
        </p>
        <div className="flex gap-0.5 text-star">
          {[1, 2, 3, 4, 5].map(n => (
            <div key={n} className="flex flex-col items-center">
              <button
                type="button"
                aria-label={`${label} ${n} star${n === 1 ? '' : 's'}: ${words[n - 1]}`}
                aria-pressed={n === value}
                onClick={() => onChange(n)}
                className="p-0.5"
              >
                <svg width={size} height={size} viewBox="0 0 24 24" fill={n <= value ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.5">
                  <polygon points={STAR_POINTS} />
                </svg>
              </button>
              {hints && (
                <span
                  aria-hidden="true"
                  className={`w-[34px] text-center font-mono text-[9px] font-bold uppercase leading-[10px] tracking-tight ${n === value ? 'text-ink' : 'text-ink-faint'}`}
                >
                  {words[n - 1].split(' ').map((w, i) => <span key={i} className="block">{w}</span>)}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
      <div aria-live="polite" className="flex min-h-[26px] items-center justify-end">
        {word ? (
          <span className="tape-edge -rotate-2 bg-tape px-3.5 py-1 font-mono text-[12px] font-bold uppercase tracking-[0.06em] text-tape-ink whitespace-nowrap">
            {word}
          </span>
        ) : hints ? null : (
          <span className="font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-ink-faint">Tap a star</span>
        )}
      </div>
    </div>
  )
}
