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
      className="px-3.5 py-3.5 text-center"
      style={{ background: 'linear-gradient(135deg, rgba(255,140,60,.40), rgba(255,120,40,.10) 75%)' }}
    >
      <h3 className="font-display text-[22px] font-bold leading-tight text-ink">Finish rating nimino</h3>
      {/* One line on every phone: the size follows the screen width below 390px. */}
      <p className="mt-0.5 whitespace-nowrap text-[min(16px,4.1vw)] leading-snug text-ink/80">Add a review, upload pics, and tag friends.</p>
      <div className="mt-2.5 flex justify-center">
        <Link href={editHref} className={`${btnPrimary} !font-display w-[214px] max-w-full h-[34px] text-[20px] leading-none whitespace-nowrap`}>
          Start here <ArrowRight className="w-5 h-5" strokeWidth={2.5} />
        </Link>
      </div>
    </div>
  )
}
