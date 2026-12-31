import { Label } from '@/components/ui'

// "or", between one way to sign in and the others.
export function OrDivider() {
  return (
    <div className="my-4 flex items-center gap-3" aria-hidden>
      <span className="h-px flex-1 bg-ink/20" />
      <Label>or</Label>
      <span className="h-px flex-1 bg-ink/20" />
    </div>
  )
}
