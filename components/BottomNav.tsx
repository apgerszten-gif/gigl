'use client'

import { useEffect, useLayoutEffect, useRef } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { CalendarDays, CircleUser, Newspaper, Plus, Trophy, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useAuth } from '@/components/AuthProvider'
import { FeedbackBubble } from '@/components/FeedbackChat'
import { useNotificationCount } from '@/lib/notifications'

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

export type DockTab = 'feed' | 'upcoming' | 'log' | 'leaders' | 'profile'

// Five tabs, Log dead centre with two either side.
//
// It was three for a while. Search had been the fourth tab and pointed at
// the same screen as Log, so it went; Rankings became a view on Feed. Then
// the interviews found the job Gigl wasn't doing: working out what to see
// next. Upcoming (/upcoming) is that, a destination of its own rather than a
// spacer, and with it in the dock Rankings came back as a tab too, so Log
// keeps the middle and Feed is only the stream. Leaders took Rankings' place
// (Dec 2026): the top reviewers, with the artists and
// venues one tap inside it.
//
// Feed reads "Discovery" since Dec 2026: the tab is the stream and the search
// for every artist, venue and show. Its address and its name in the code are
// still feed.
const TABS: { id: DockTab; label: string; href: string; Icon: LucideIcon; nudge?: string }[] = [
  { id: 'feed',     label: 'Discovery', href: '/feed',           Icon: Newspaper },
  { id: 'upcoming', label: 'Upcoming', href: '/upcoming',        Icon: CalendarDays },
  { id: 'log',      label: 'Log',      href: '/log', Icon: Plus },
  { id: 'leaders',  label: 'Leaders',  href: '/leaders',         Icon: Trophy },
  { id: 'profile',  label: 'You',      href: '/profile',         Icon: CircleUser },
]

interface Props {
  // The speech bubble above the Log button, for the intro demo only
  // (components/IntroDemo.tsx). The app itself shows no first-visit tip: the
  // first-run tour (lib/firstRun.ts) is the only welcome.
  logTip?: React.ReactNode
  logExtras?: React.ReactNode
  logButtonStyle?: React.CSSProperties
}

// The persistent dock from DESIGN.md, routed. No Suspense wrapper: nothing
// here needs the query string.
export default function BottomNav(props: Props) {
  const pathname = usePathname()
  const { user, loading } = useAuth()

  let active: DockTab | null = null
  if (pathname.startsWith('/feed')) active = 'feed'
  else if (pathname.startsWith('/upcoming')) active = 'upcoming'
  else if (pathname.startsWith('/leaders')) active = 'leaders'
  else if (pathname.startsWith('/profile') || pathname.startsWith('/settings')) active = 'profile'
  // /log and /log-show are both caught by the /log prefix.
  else if (pathname.startsWith('/log')) active = 'log'

  // Someone who hasn't signed up has no profile to open, so You is where
  // they sign up or sign in.
  const profileHref = !loading && !user ? '/auth' : undefined
  // New notifications (lib/notifications.ts), shown on You. Opening You
  // clears it.
  const notificationCount = useNotificationCount(user?.id ?? null)

  // "Talk to Gigl." (components/FeedbackChat.tsx): a chat bubble just above
  // the dock's right end on Feed, Upcoming and You, never in the log flow, and
  // only signed in (an answer needs somewhere to go). The spacer lets the end
  // of the page scroll clear of the bubble, so it never sits on a page's
  // last line.
  // Nor on /settings, where it would sit on the rows and Contact us is one of them.
  const showFeedback = !loading && !!user && !!active && FEEDBACK_TABS.includes(active) && !pathname.startsWith('/settings')

  return (
    <>
      {showFeedback && <div aria-hidden="true" className="h-10" />}
      <DockBar active={active} mode="links" profileHref={profileHref} profileBadge={notificationCount} {...props} />
      {showFeedback && <FeedbackBubble />}
    </>
  )
}

// Not Leaders: the bubble would sit on the scores, or on the bar with your
// own place (components/ReviewerBoard.tsx).
const FEEDBACK_TABS: DockTab[] = ['feed', 'upcoming', 'profile']

// The dock itself, without routing. `mode` picks what the tabs are: links
// (the app), buttons calling onSelect (the style guide), or inert (the intro
// demo, which sits it inside a mock phone with `contained`).
export function DockBar({
  active, mode, onSelect, contained = false, logTip, logExtras, logButtonStyle, profileHref, profileBadge = 0,
}: Props & {
  active: DockTab | null
  mode: 'links' | 'buttons' | 'static'
  onSelect?: (tab: DockTab) => void
  // Where You goes instead of /profile (sign-in, when signed out).
  profileHref?: string
  // New notifications, as a sienna count on You's icon. Hidden at 0.
  profileBadge?: number
  contained?: boolean
}) {
  const tab = { mode, onSelect }
  const navRef = useRef<HTMLElement>(null)

  // The page body ends where the dock starts (see html.has-dock in
  // globals.css), so the dock's height is published as --dock-h and kept
  // current as the safe-area padding or font size changes it.
  useIsoLayoutEffect(() => {
    if (contained) return
    const nav = navRef.current
    if (!nav) return
    const root = document.documentElement
    const update = () => root.style.setProperty('--dock-h', `${nav.offsetHeight}px`)
    update()
    root.classList.add('has-dock')
    const ro = new ResizeObserver(update)
    ro.observe(nav)
    return () => {
      ro.disconnect()
      root.classList.remove('has-dock')
      root.style.removeProperty('--dock-h')
    }
  }, [contained])

  return (
    <nav ref={navRef} data-app-dock className={`${contained ? 'absolute' : 'fixed'} bottom-0 inset-x-0 z-40 bg-paper`}>
      <div className="relative max-w-md mx-auto bg-paper border-t border-ink flex safe-bottom">
        {TABS.map(({ id, label, href, Icon, nudge }) => {
          const isActive = active === id
          // 10px rather than 11 with five tabs, so "Upcoming" and "Leaders"
          // fit a fifth of a 320px phone.
          const labelClass = `text-[10px] font-bold uppercase tracking-label max-[359px]:text-[9px] max-[359px]:tracking-normal ${isActive ? 'text-accent' : 'text-ink-faint'}`

          if (id === 'log') {
            return (
              <div key={id} data-tour="log" className="relative flex-1 flex flex-col items-center">
                {logTip}
                <Tab {...tab} id={id} href={href} className="flex flex-col items-center gap-1 pt-2.5 pb-1">
                  {/* Sits in the bar like the other tabs, not raised above
                      it, but it is the one lit thing in it: a sienna pill
                      with a halo, a ring and a soft bloom in the accent.
                      It is 30px tall and 6px of that hangs out of its
                      24px slot (-my-[3px]), so it takes the same room as
                      the other icons and every label still lines up. */}
                  <span
                    style={{
                      boxShadow: '0 0 0 4px rgb(var(--c-accent) / 0.2), 0 0 22px 4px rgb(var(--c-accent-light) / 0.55), 0 0 52px 12px rgb(var(--c-accent) / 0.28)',
                      ...logButtonStyle,
                    }}
                    className="relative w-[54px] h-[30px] -my-[3px] rounded-full bg-accent text-cream flex items-center justify-center"
                  >
                    <Icon className="w-5 h-5" strokeWidth={2.75} />
                    {logExtras}
                  </span>
                  <span className={`text-[10px] font-bold uppercase tracking-label max-[359px]:text-[9px] max-[359px]:tracking-normal ${isActive ? 'text-accent' : 'text-accent-light'}`}>{label}</span>
                </Tab>
              </div>
            )
          }

          return (
            <Tab key={id} {...tab} id={id} href={id === 'profile' && profileHref ? profileHref : href} className={`flex-1 min-w-0 flex flex-col items-center gap-1 pt-2.5 pb-1 ${nudge ?? ''}`}>
              <span className="relative">
                <Icon className={`w-6 h-6 ${isActive ? 'text-accent' : 'text-ink-faint'}`} strokeWidth={1.75} />
                {id === 'profile' && profileBadge > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-accent text-cream border-2 border-paper text-[10px] font-bold leading-none flex items-center justify-center">
                    {profileBadge > 9 ? '9+' : profileBadge}
                    <span className="sr-only"> new notifications</span>
                  </span>
                )}
              </span>
              <span className={labelClass}>{label}</span>
            </Tab>
          )
        })}
      </div>
    </nav>
  )
}

function Tab({ mode, onSelect, id, href, className, children }: {
  mode: 'links' | 'buttons' | 'static'
  onSelect?: (tab: DockTab) => void
  id: DockTab
  href: string
  className: string
  children: React.ReactNode
}) {
  if (mode === 'links') return <Link href={href} className={className}>{children}</Link>
  if (mode === 'buttons') return <button type="button" onClick={() => onSelect?.(id)} className={className}>{children}</button>
  return <span className={className}>{children}</span>
}

// Speech-bubble card above the Log button.
export function LogTip({ onDismiss, style }: { onDismiss?: () => void; style?: React.CSSProperties }) {
  return (
    <div style={style} className="absolute bottom-full left-1/2 -translate-x-1/2 mb-3 w-[min(300px,calc(100vw-32px))] z-10">
      <div className="relative rounded-card border border-ink/30 bg-cream shadow-riso-lg pl-4 pr-9 py-3.5">
        <p className="text-[15px] leading-snug">
          <strong className="font-display">Welcome to Gigl.</strong> Log and rate your first show here.
        </p>
        {onDismiss && (
          <button type="button" onClick={onDismiss} aria-label="Dismiss" className="absolute top-2 right-2 p-1 text-ink-faint">
            <X className="w-4 h-4" />
          </button>
        )}
        <span className="absolute -bottom-[7px] left-1/2 -translate-x-1/2 w-3 h-3 rotate-45 bg-cream border-r border-b border-ink/30" />
      </div>
    </div>
  )
}
