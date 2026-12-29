import PullToRefresh from '@/components/PullToRefresh'
import AppDock from '@/components/AppDock'
import type { Metadata, Viewport } from 'next'
import './globals.css'
import { FestivalThemeProvider } from '@/components/FestivalThemeProvider'
import { AuthProvider } from '@/components/AuthProvider'
import { PendingLogsSync } from '@/components/PendingLogsSync'
import { VisitTracker } from '@/components/VisitTracker'
import { MovedMarker } from '@/components/MovedMarker'
import { WrappedStashSync } from '@/components/wrapped/WrappedStashSync'
import { ThemeSync } from '@/components/ThemeSync'
import { ServiceWorkerRegister } from '@/components/ServiceWorkerRegister'
import { alfaSlab, courierPrime, fraunces, instrumentSans } from '@/lib/fonts'

export const metadata: Metadata = {
  // Link previews (shared invites and reviews) need absolute image URLs.
  metadataBase: new URL('https://www.gigl.space'),
  title: 'Gigl — be the critic.',
  description: "Log, rate and rank the live shows you've been to",
  // The title on the link card iMessage and others draw when the link is shared.
  openGraph: {
    title: 'Gigl — be the critic.',
    description: "Log, rate and rank the live shows you've been to",
    siteName: 'Gigl',
    type: 'website',
  },
  manifest: '/manifest.json',
  // The home-screen icon (the logo's G). iPhones use the apple-touch-icon.
  icons: { icon: [{ url: '/icon-192.png', sizes: '192x192', type: 'image/png' }], apple: '/apple-touch-icon.png' },
}

// Declared here rather than as a <meta> in <head>: Next always emits its own
// viewport tag, and a hand-written one ends up first and is overridden by it.
// maximumScale stops iOS zooming in when a field under 16px is focused (pinch
// zoom still works there); every input is text-base regardless.
//
// viewportFit 'cover' lets the page reach the very bottom of an iPhone's
// screen, under the home indicator. Without it the page stops above that
// strip, so the dock sat a little way up with the feed scrolling past
// underneath it, and env(safe-area-inset-*) always read 0. The dock and the
// other bottom bars pad themselves by the inset instead (`.safe-bottom`).
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  viewportFit: 'cover',
}

const THEME_SCRIPT = `try{var t=localStorage.getItem('gigl-theme');if(t==='dark'||t==='light'){var d=document.documentElement;d.dataset.theme=t;document.querySelector('meta[name="theme-color"]').setAttribute('content',t==='dark'?'#1B1612':'#EDE3D0');document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]').setAttribute('content',t==='dark'?'black':'default')}}catch(e){}`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // Dark by default so a first visit never flashes light; the script below
    // may change it before paint, so it can differ from the server's HTML.
    <html lang="en" data-theme="dark" suppressHydrationWarning className={`${fraunces.variable} ${instrumentSans.variable} ${alfaSlab.variable} ${courierPrime.variable}`}>
      <head>
        <meta name="theme-color" content="#1B1612" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black" />
        {/* The look this phone last saw, applied before first paint
            (lib/theme-setting.ts). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="bg-paper font-sans antialiased">
        <AuthProvider>
          <FestivalThemeProvider>
            <ThemeSync />
            <ServiceWorkerRegister />
            <PendingLogsSync />
            <WrappedStashSync />
            <VisitTracker />
            <MovedMarker />
            <PullToRefresh />
            <div className="max-w-md mx-auto min-h-full">
              {children}
            </div>
            <AppDock />
          </FestivalThemeProvider>
        </AuthProvider>
      </body>
    </html>
  )
}
