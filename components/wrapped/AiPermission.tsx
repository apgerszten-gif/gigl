import Link from 'next/link'
import { Sheet } from '@/components/Sheet'
import { btnPrimary, btnQuiet } from '@/components/ui'

// Asked once, before the first screenshot goes to Anthropic to be read
// (/api/wrapped/read). Apple wants sharing with an outside AI spelled out and
// agreed to first (guideline 5.1.2(i)); a line in the Privacy Policy isn't
// enough. Typed names never go there, so they don't ask.

const KEY = 'gigl_ai_reading_ok'

export function aiReadingAllowed(): boolean {
  try { return window.localStorage.getItem(KEY) === '1' } catch { return false }
}

export function rememberAiReading() {
  try { window.localStorage.setItem(KEY, '1') } catch { /* private mode: asked again next time */ }
}

export function AiPermission({ onAllow, onDecline }: { onAllow: () => void; onDecline: () => void }) {
  return (
    <Sheet title="AI reads your screenshots" onClose={onDecline}>
      <p className="text-[15px] leading-normal text-ink-muted">
        Gigl sends them to Anthropic, an AI company, to pick out the artists and songs. We don&apos;t add your name
        or account, and Gigl doesn&apos;t keep them.{' '}
        <Link href="/privacy" target="_blank" className="underline underline-offset-[3px]">Privacy Policy</Link>
      </p>
      <div className="mt-5 flex flex-col gap-2">
        <button type="button" onClick={onAllow} className={`${btnPrimary} w-full py-4 text-sm`}>Allow</button>
        <button type="button" onClick={onDecline} className={`${btnQuiet} w-full py-3.5 text-sm`}>Don&apos;t allow</button>
      </div>
    </Sheet>
  )
}
