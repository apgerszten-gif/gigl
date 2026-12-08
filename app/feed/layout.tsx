// Impact's tag for the Ticketmaster affiliate programme, exactly as Impact
// gave it. It sits on the Feed, which is where gigl.space opens, and has to be
// in the server's HTML for Impact to verify the site.
const IMPACT_TAG = `(function(i,m,p,a,c,t){c.ire_o=p;c[p]=c[p]||function(){(c[p].a=c[p].a||[]).push(arguments)};t=a.createElement(m);var z=a.getElementsByTagName(m)[0];t.async=1;t.src=i;z.parentNode.insertBefore(t,z)})('https://utt.impactcdn.com/P-A8418039-48f6-4b4f-8a5b-6dda710fd4301.js','script','impactStat',document,window);impactStat('transformLinks');impactStat('trackImpression');`

export default function FeedLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: IMPACT_TAG }} />
      {children}
    </>
  )
}
