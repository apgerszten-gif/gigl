# Link-preview fonts

The app's own fonts, as static files for `lib/ogCard.tsx` (link previews) and
`app/api/wrapped/card` (the Wrapped story card). `next/og` can't read the app's
`next/font` copies, and it can't use variable fonts or woff2, so these are cut
from the Google Fonts sources (github.com/google/fonts, OFL) with fontTools,
subset to Latin and Latin Extended-A:

| File | Source | Instance |
| --- | --- | --- |
| `Fraunces-Bold.ttf` | `Fraunces[SOFT,WONK,opsz,wght].ttf` | wght 700, SOFT 100, WONK 1, opsz 24 |
| `Fraunces-Italic.ttf` | `Fraunces-Italic[SOFT,WONK,opsz,wght].ttf` | wght 400, SOFT 100, WONK 1, opsz 16 |
| `InstrumentSans-Regular.ttf` | `InstrumentSans[wdth,wght].ttf` | wght 400, wdth 100 |
| `CourierPrime-Bold.ttf` | `CourierPrime-Bold.ttf` | as is |

SOFT 100 and WONK 1 are what `.font-display` turns on in `app/globals.css`.
The opsz values are the sizes the review page's card uses
(`components/ReviewLanding.tsx`: the 24px title, the 16px pull quote), so the
preview has the same letterforms scaled up. Fraunces swaps in its plain letters
below opsz 18 through the `rvrn` feature, which `next/og` doesn't run, so the
italic's swaps are written into its character map instead.

`next.config.js` lists this folder in `outputFileTracingIncludes` for each
route that draws with these fonts, since they are read from disk at request
time. Add any new such route to that list, or it may fall back to the default
font.
