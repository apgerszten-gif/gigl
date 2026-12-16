import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { btnPrimary } from '@/components/ui'

// The top of someone's own nimino review on the Feed while it is only the two
// star ratings they gave on the landing page (app/nimino): a nudge to finish
// it. "Start here" opens the same Update log screen the pencil does (editHref,
// lib/editLog.ts), so there's one way to add a review, photos and friends.
// The re:frame sign is the show's, which is why this only ever sits on nimino.
export function FinishNiminoPrompt({ editHref }: { editHref: string }) {
  return (
    <div
      className="pl-3.5 pr-2 py-3 flex items-center gap-2"
      style={{ background: 'linear-gradient(135deg, rgba(255,140,60,.40), rgba(255,120,40,.10) 75%)' }}
    >
      <div className="flex-1 min-w-0">
        <h3 className="font-display text-[17px] font-bold leading-tight text-ink">Finish rating nimino</h3>
        <p className="mt-0.5 text-[12.5px] leading-snug text-ink/80">Add a review, upload pictures and tag friends.</p>
        <Link href={editHref} className={`${btnPrimary} mt-2.5 px-4 py-1.5 text-[11px] whitespace-nowrap`}>
          Start here <ArrowRight className="w-3.5 h-3.5" strokeWidth={2.5} />
        </Link>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/reframe-neon.png" alt="re:frame" style={{ height: 50, width: 'auto', marginTop: -6 }} className="flex-shrink-0 self-start" />
    </div>
  )
}
