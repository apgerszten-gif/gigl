import type { Metadata } from 'next'

// The link preview for /nimino, which the nimino show's review text links to
// (lib/reviewTexts.ts): the same card other review texts get from /t/<code>
// (lib/reviewPreview.ts). The page itself is a client component, so its tags
// live here.

const title = 'Rate the nimino show'
const description = 'Reframe Studios Indoors · Dec 18'
// The page's nimino photo, at the size Messages wants.
const image = 'https://cdn-images.dzcdn.net/images/artist/d0455af8743c96937ee949937d944752/1000x1000-000000-80-0-0.jpg'

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description, siteName: 'Gigl', type: 'website', images: [{ url: image, width: 1000, height: 1000 }] },
  twitter: { card: 'summary_large_image', title, description, images: [image] },
}

export default function NiminoLayout({ children }: { children: React.ReactNode }) {
  return children
}
