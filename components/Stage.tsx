import Link from 'next/link'
import { Photo } from '@/components/Photo'

// The top three of a Leaders board, up on a festival's screens: a real crowd
// (public/leaders/stage.jpg, from Unsplash) with the screens standing between
// its lights and its heads. First place is in the middle and biggest. One or
// two entries get one or two screens.
//
// It's a photo of a night, so its colours (the --stage ones in globals.css)
// are the same in the light and dark looks; only its edges fade into the page.
export interface StageAct {
  key:     string
  rank:    number
  // As drawn: "@gertrude", "RÜFÜS DU SOL".
  name:    string
  // The initial shown when there's no photo is taken from this.
  initial: string
  image:   string | null
  detail:  React.ReactNode
  href:    string
  you?:    boolean
}

// First, second, third.
const SPOTS = [
  { order: 'order-2', width: 'flex-[156_1_0%] max-w-[152px]', height: 'h-[147px]', rank: 'text-[27px]', name: 12, letter: 'text-[42px]' },
  { order: 'order-1', width: 'flex-[98_1_0%] max-w-[96px]',   height: 'h-[114px]', rank: 'text-[18px]', name: 10, letter: 'text-[30px]' },
  { order: 'order-3', width: 'flex-[98_1_0%] max-w-[96px]',   height: 'h-[114px]', rank: 'text-[18px]', name: 10, letter: 'text-[30px]' },
]

// Long names step down to fit a screen, and are cut off only below 9px.
function nameSize(name: string, spot: number): number {
  const room = spot === 0 ? 106 : 66
  const perLetter = name === name.toUpperCase() ? 0.7 : 0.57
  return Math.max(9, Math.min(SPOTS[spot].name, room / (name.length * perLetter)))
}

// A username and its review count, set at one size: 14.5px in the middle, 12px
// either side. A long username takes both down until it fits, to 10px at the
// least; past that it's cut off. Letter widths are Instrument Sans bold's.
function pairSize(name: string, spot: number): number {
  const room = spot === 0 ? 110 : 66
  const ems = Array.from(name).reduce((sum, c) => sum + (/[@mw]/i.test(c) ? 0.92 : /[fijlrt1._-]/.test(c) ? 0.38 : 0.59), 0)
  return Math.max(10, Math.min(spot === 0 ? 14.5 : 12, room / ems))
}

export function Stage({ acts, paired = false, youRef, children }: {
  acts: StageAct[]
  // The name and the line under it at one size (Reviewers). Off, the line under
  // is smaller: a score and a ratings count don't fit a side screen otherwise.
  paired?: boolean
  // Goes on the viewer's own screen, so the page knows it's in view.
  youRef?: React.Ref<HTMLElement>
  // The controls across the top of the photo. A dropdown among them can hang
  // down past it, so nothing here is clipped.
  children: React.ReactNode
}) {
  return (
    <section className="stage relative h-[300px]">
      <div className="stage-photo absolute inset-0" />
      <div className="stage-sky absolute inset-x-0 top-0 h-[70px]" />

      {/* Held in from the sides so the screens stay small on a narrow phone too. */}
      <ol className="absolute inset-x-[calc(8%_+_10px)] top-[48px] h-[147px] flex items-end justify-center gap-1.5">
        {acts.slice(0, SPOTS.length).map((act, i) => {
          const spot = SPOTS[i]
          const size = paired ? pairSize(act.name, i) : nameSize(act.name, i)
          return (
            <li
              key={act.key}
              ref={act.you ? (youRef as React.Ref<HTMLLIElement>) : undefined}
              className={`stage-screen relative min-w-0 ${spot.order} ${spot.width} ${spot.height} ${act.you ? 'stage-screen-you' : ''}`}
            >
              {/* What it stands on: the outer two hold up the row, unless
                  there's only one or two. */}
              {(i > 0 || acts.length < 3) && (
                <span className={`stage-post absolute top-full w-1.5 h-[48px] ${i === 0 ? 'left-1/2 -ml-[3px]' : i === 1 ? 'left-[27%]' : 'right-[27%]'}`} />
              )}
              <Link href={act.href} className="absolute inset-0 overflow-hidden rounded-[2px]">
                {/* The picture stops above the caption, so a face low in the
                    frame isn't under the name. */}
                <span className={`absolute inset-x-0 top-0 ${paired ? 'bottom-[31px]' : 'bottom-[25px]'} block`}>
                  <Photo
                    src={act.image}
                    fallback={<span className={`w-full h-full flex items-center justify-center font-display font-bold ${spot.letter}`}>{act.initial}</span>}
                  />
                </span>
                <span className="stage-pixels absolute inset-0" />
                <span className={`stage-caption absolute inset-x-0 bottom-0 pt-7 pb-[5px] text-center px-1`}>
                  <span className="block truncate font-bold leading-tight" style={{ fontSize: size }}>{act.name}</span>
                  <span className="block truncate font-semibold leading-tight opacity-90" style={{ fontSize: paired ? size : i === 0 ? 10 : 9 }}>{act.detail}</span>
                </span>
                <span className={`stage-rank absolute left-1 top-1 font-slab leading-none ${spot.rank}`}>{act.rank}</span>
              </Link>
            </li>
          )
        })}
      </ol>

      <div className="stage-photo stage-crowd absolute inset-0 pointer-events-none" />
      {/* 2px past the photo, or a sliver of it shows under the fade. */}
      <div className="stage-ground absolute inset-x-0 -bottom-0.5 h-[112px] pointer-events-none" />
      <div className="absolute inset-x-5 top-2.5 flex items-center justify-between gap-3">{children}</div>
    </section>
  )
}
