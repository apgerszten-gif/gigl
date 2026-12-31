import Link from 'next/link'

// Under the buttons wherever an account can be made: going on is agreeing to
// the Terms. Apple expects that of an app with user posts (guideline 1.2), so
// a new way to sign up needs this line too.
//
// `newTab` in a sheet, so reading them doesn't leave the page (and any photos
// waiting on it) behind.
export function AgreeLine({ newTab = false, className = '' }: { newTab?: boolean; className?: string }) {
  const target = newTab ? '_blank' : undefined
  return (
    <p className={`text-center text-[12px] leading-snug text-ink-muted ${className}`}>
      By continuing you agree to the{' '}
      <Link href="/terms" target={target} className="underline underline-offset-[3px]">Terms</Link> and{' '}
      <Link href="/privacy" target={target} className="underline underline-offset-[3px]">Privacy Policy</Link>.
    </p>
  )
}
