import Link from 'next/link'

// The Gigl logo: the neon "Gigl/" (public/logo-neon.png, background removed so
// the glow sits straight on the page). `size` is a step, not a font size:
// `md` for headers, `sm` where the header is tighter (the Wrapped popup),
// `hero` for the sign-in and username screens, where it is the top of the screen.
//
// The glow only reads on the dark look. In the light look (the /admin switch)
// it sits on a small dark pill instead (.logo-plate in app/globals.css).
//
// `href` makes it a link home. Opt-in rather than always-on because the
// logo also appears where navigating would be wrong: the sign-in and
// username screens (no feed to go to yet), the intro demo, and the style
// guide. Headers that already have a back control pass the logo to
// BackHeader instead, which is its own route home.
const HEIGHT = { sm: 32, md: 40, hero: 150 } as const

// The letters sit above the middle of the picture (the glow and the slash hang
// below them), so in a header it is dropped by this share of its height to put
// the letters level with the profile photo or the button beside it.
const DROP = 0.07

export function Logo({ size = 'md', className = '', href }: {
  size?: keyof typeof HEIGHT; className?: string; href?: string
}) {
  const height = HEIGHT[size]
  const mark = (
    <span className={`logo-plate inline-flex ${size === 'hero' ? '' : '-my-2'} ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/logo-neon.png"
        alt="Gigl"
        height={height}
        style={{ height, width: 'auto', ...(size === 'hero' ? {} : { transform: `translateY(${Math.round(height * DROP)}px)` }) }}
        decoding="async"
      />
    </span>
  )

  return href ? <Link href={href} aria-label="Go to your feed">{mark}</Link> : mark
}
