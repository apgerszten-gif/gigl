import Link from 'next/link'

// The Gigl logo: the neon "Gigl/" (public/logo-neon.png, background removed so
// the glow sits straight on the page). `size` is a step, not a font size:
// `md` for headers, `sm` where the header is tighter (the Wrapped popup),
// `hero` for the sign-in and username screens, where it is the top of the screen.
// A number is a height in px, for the one place that wants its own size (the
// Gigl × re:frame lockup on the Feed's finish-nimino card).
//
// The glow only reads on the dark look. In the light look (the /admin switch)
// it sits on a small dark pill instead (.logo-plate in app/globals.css).
//
// `href` makes it a link home. Opt-in rather than always-on because the
// logo also appears where navigating would be wrong: the sign-in and
// username screens (no feed to go to yet), the Wrapped flow (it has its own
// close), the intro demo, and the style guide. Everywhere else a header's
// logo is a link to the feed, including the ones beside a back arrow: the
// arrow goes back, the logo goes home.
const HEIGHT = { sm: 32, md: 40, hero: 150 } as const

// The G sits above the middle of the picture (the glow and the slash hang below
// it): its middle is 43.4% of the way down, so in a header the picture is dropped
// by the remaining 6.6% of its height to put the middle of the G level with the
// profile photo or the button beside it. Measured on the live header.
const DROP = 0.066

export function Logo({ size = 'md', className = '', href }: {
  size?: keyof typeof HEIGHT | number; className?: string; href?: string
}) {
  const height = typeof size === 'number' ? size : HEIGHT[size]
  // `flex`, not inline-flex: an inline box sits on its line's baseline, which
  // left the logo about 7px above the middle of the header.
  const mark = (
    <span className={`logo-plate ${size === 'hero' ? 'inline-flex' : 'flex -my-2'} ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/logo-neon.png"
        alt="Gigl"
        height={height}
        style={{ height, width: 'auto', ...(size === 'hero' ? {} : { transform: `translateY(${+(height * DROP).toFixed(2)}px)` }) }}
        decoding="async"
      />
    </span>
  )

  return href ? <Link href={href} aria-label="Go to your feed" className={size === 'hero' ? undefined : 'flex items-center'}>{mark}</Link> : mark
}
