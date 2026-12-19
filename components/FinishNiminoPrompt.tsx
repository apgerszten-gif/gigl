import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { btnPrimary } from '@/components/ui'
import { Logo } from '@/components/Logo'

// The top of someone's own nimino review on the Feed while it is only the two
// star ratings they gave on the landing page (app/nimino): a nudge to finish
// it. "Start here" opens the same Update log screen the pencil does (editHref,
// lib/editLog.ts), so there's one way to add a review, photos and friends.
// The re:frame sign is the show's, which is why this only ever sits on nimino.
export function FinishNiminoPrompt({ editHref }: { editHref: string }) {
  return (
    <div
      className="px-3.5 pt-3 pb-3.5 text-center"
      style={{ background: 'linear-gradient(135deg, rgba(255,140,60,.40), rgba(255,120,40,.10) 75%)' }}
    >
      {/* The Gigl × re:frame lockup, as at the top of the scan page (app/nimino). */}
      <div className="flex items-center justify-center gap-4">
        <Logo size={47} />
        <span className="font-mono text-[15px] leading-none" style={{ color: '#ffb048', textShadow: '0 0 6px #ff7a22, 0 0 14px #ee4a10' }}>×</span>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/reframe-neon.png" alt="re:frame" style={{ height: 64, width: 'auto', marginTop: -6, marginBottom: -6 }} />
      </div>
      <h3 className="mt-1.5 font-display text-[22px] font-bold leading-tight text-ink">Finish rating nimino</h3>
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
