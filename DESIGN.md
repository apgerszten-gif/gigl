# Gigl Design System: Mojave Night

Gigl looks like a gig poster under a desert night sky: a warm near-black page, bone-coloured type, a clay-amber spot colour, a neon logo and a fine film grain over everything. It keeps a few things from the earlier riso zine look (the halftone photo placeholders, the tan tape date tags, the marker-underlined tabs and the stars-only ratings) and drops the rest (hard offset shadows, thick ink borders, square corners). The screen layouts still come from the Stitch "Option A" exploration (Gigl × Beli / DICE). The visual language is Gigl's own.

This document is the source of truth. Every screen is built from the shared pieces in `components/ui.tsx`, plus `components/AppHeader.tsx`, `components/BottomNav.tsx`, `components/Logo.tsx` and `components/Sheet.tsx`. The style guide at `/design` (`app/design/DesignPreview.tsx`) shows the same pieces with sample data. It only exists in local dev and preview deployments.

**Two looks, one set of names.** Every colour is a CSS variable in `app/globals.css`, with one palette for dark and one for light, keyed on `<html data-theme>`. Dark is the default (`app/layout.tsx`). The light look is the old warm-paper palette, kept as an alternative; an admin switches everyone between the two from `/admin` without a deploy (`lib/theme-setting.ts`, the `theme` row in `app_settings`). The token names (`paper`, `cream`, `ink`, `accent`, `terra`) are the riso-era ones and mean the same job in both looks, so components never name a theme. The values below are the dark ones, with light in brackets where it matters. Older text in this file that says "sienna" means `accent`.

---

## 1. Brand identity

- **Personality**: A night out, not a spreadsheet. Seventies print type on a dark, warm page, with one hot colour. Tactile but soft: hairlines and gentle shadows, not hard printed edges.
- **Surfaces**: A near-black brown page (`paper` `#1B1612`), slightly lighter cards (`cream` `#251E18`) and a between shade for alternating rows (`cream-alt` `#211A15`).
- **Ink**: Bone `#EDE4D1` for text. Muted text is `#A99D89`; faint text is `#908573`. Borders in ink are soft hairlines (`border-ink` is bone at 16%), not full-strength lines.
- **Accent**: Clay amber `#BF734A` (hover `#CB8158`) for primary actions, active states, star ratings and the full stop at the end of sheet titles. Small accent text uses the lighter `accent-light` `#D3916A`, since the full accent is too dim at 10–12px on the dark page. Text on an accent button is `cream`, the dark card colour.
- **Terra**: Dusty rose `#C08B7E` for places: the map pin on place lines and the place chips (Near me, a typed city, the radius).
- **Tape**: Tan `#CBB084` with dark type, the colour of the tilted date tags on artist photos and the rating-word sticker.
- **Ratings**: Always stars out of 5, in the accent, with partial fills for averages. No numeric scores and no tier descriptors (Elite, Epic, Top Tier…). The one place words appear is while someone rates: a tape sticker under each star row names the star they tapped ("Never again", "Meh", "Solid", "Loved it", "Best ever"), as a prompt (`components/StarRatingRow.tsx`); a saved rating is still shown as stars alone.
- **Type**: Four faces, each with one job (`lib/fonts.ts`, self-hosted through `next/font`):
  - **Fraunces** (`font-display`) for headlines, names and pull quotes, with its soft, wonky axes turned on (`.font-display` in `globals.css`), which is what makes it read as seventies print rather than a bookish serif.
  - **Instrument Sans** (`font-sans`, the body default) for everything else: UI, body copy, small numbers.
  - **Alfa Slab One** (`font-slab`) for big numbers only: profile stats, rank numbers, year headings.
  - **Courier Prime** (`font-mono`) for labels, the marker tabs and the tape dates, always bold and uppercase.
- **Shape**: 12px corners on cards and inputs (`rounded-card`), 10px on artist photos, and pills (`rounded-full`) for every button, chip and toggle. Buttons and chips are in sentence case; only Courier labels are uppercase.
- **Texture**: A fixed film-grain overlay on the whole page (`body::after`, `/grain.svg`, click-through). Halftone dots fill missing artist photos.
- **Photos**: Artists and people are shown with photos. Artist photos are square with 10px corners and no border; profile photos are round. When there's no photo, artists get a halftone tile with a mic icon and people get their initial. Show dates are stuck onto an artist photo's lower-left corner as a tilted strip of tan tape with torn ends.
- **Places**: A venue and city sit on one quiet line behind a small dusty-rose map pin, in sentence case, not in uppercase labels.

---

## 2. Tokens (`tailwind.config.js`, values in `app/globals.css`)

| Token | Dark (default) | Light | Use |
|---|---|---|---|
| `paper` | `#1B1612` | `#EDE3D0` | Page background, sheets, the dock, inset tiles |
| `cream` / `cream-alt` | `#251E18` / `#211A15` | `#FAF3E2` / `#F5EDD8` | Cards / alternating rows; `cream` is also the text on accent buttons |
| `ink` | `#EDE4D1` | `#4A3528` | Text, filled toggles |
| `ink-muted` | `#A99D89` | `#8B7560` | Secondary text, labels |
| `ink-faint` | `#908573` | `#A08F7E` | Timestamps, placeholders, inactive icons |
| `accent` / `accent-hover` | `#BF734A` / `#CB8158` | `#B85827` / `#9C4B21` | Primary actions, active states |
| `accent-light` | `#D3916A` | `#B85827` | Small accent text (accent `Label`s, active chips) |
| `terra` / `terra-light` | `#C08B7E` / `#D4A396` | `#A8685A` | Place pins and place chips |
| `star` | = `accent` | = `accent` | Star ratings |
| `tape` / `tape-ink` | `#CBB084` / `#1B1612` | `#CBB084` / `#4A3528` | Tape date tags and the rating-word sticker |
| `danger` | `#E0786B` | `#B03030` | Errors, delete, block |
| `scrim` | black at 60% | dark brown at 50% | Behind bottom sheets (`bg-scrim`) |
| `border-ink` | bone at 16% | brown at 22% | The default hairline; `border-ink/30` etc. set their own alpha |
| `font-display` / `font-sans` / `font-slab` / `font-mono` | Fraunces / Instrument Sans / Alfa Slab One / Courier Prime | same | Headlines / body / big numbers / labels |
| `border-1.5` | `1.5px` | | Sheets, empty states, switches |
| `rounded-card` | `12px` | | Cards, inputs, sheets |
| `shadow-riso` / `shadow-riso-lg` | `0 1px 0` black 35% / `0 10px 28px` black 50% | softer brown | Cards / floating elements (pills, popovers, mock phones) |
| `shadow-marker` | inset `0 -8px 0` accent at 60% | accent at 40% | The highlighter stroke under the active marker tab |
| `tracking-label` | `0.08em` | | Sans uppercase labels (loading text, dock labels) |
| `.halftone` | 5px bone dot grid | brown dots | Texture for photo placeholders |
| `.tape-edge` | | | The torn ends of tape tags |

Use opacity modifiers for tints: `bg-accent/10`, `bg-accent/15`, `border-ink/30`, `border-ink/15`, `border-ink/10`. Never hard-code a hex in a component: it won't follow the theme switch.

---

## 3. Logo & app chrome

- **Logo** (`components/Logo.tsx`): the neon "Gigl/" sign, `public/logo-neon.png` (520×266, background removed so the glow sits straight on the page). It's sized by height: 40px in headers (`md`), 32px where the header is tighter (`sm`, the Wrapped popup) and 150px on sign-in and choose-username (`hero`). In a header it hangs past its box (`-my-2`) and drops 6.6% of its height so the middle of the G lines up with the profile photo beside it. The glow only reads on the dark page; in the light look it sits on a small dark pill (`.logo-plate`). On Feed and You it takes an `href` and links home; it stays inert on sign-in, choose-username, the intro demo and the style guide, where there is nowhere to go or navigating would break the demo. Headers with a back control pass it to `BackHeader`, which already routes to the feed.
- **Header** (`headerClass`, `TopBar`): sticky, `bg-paper/90` with a backdrop blur, `px-5 py-3` and a `border-ink/10` bottom rule. The logo or page title sits on the left, and any page actions (such as a share icon button) sit to its right.
  - On Feed, Upcoming, Rankings and the Log picker, **your profile photo sits at the far right** (`HeaderPhoto`: 36px round, `border-ink/30`). The header is sticky, so the photo stays in view while scrolling. Tapping it opens You.
  - Leave the photo off on You itself, which has a share button instead, and in the Log flow.
- **Bottom dock**: Five tabs with Log in the centre, using `lucide-react` icons at stroke 1.75:
  1. **Feed** (`Newspaper`)
  2. **Upcoming** (`CalendarDays`), what's on near you (`/upcoming`)
  3. **Log** (`Plus`), shown as an accent pill sitting in the bar, level with the other tabs
  4. **Rankings** (`ListOrdered`)
  5. **You** (`CircleUser`), the profile

  The dock is `bg-paper` with a `border-ink` hairline on top, pinned flush to the bottom edge of the screen: on an iPhone its background runs under the home indicator and the tabs sit just above it (`viewportFit: 'cover'` in `app/layout.tsx`, `.safe-bottom`). In iPhone Safari, whose address bar floats over the bottom of the page, the dock's colour carries on below it behind that bar, so no feed shows between the dock and the bottom edge. Icons are 24px, labels 10px bold uppercase (10 rather than 11 so "Upcoming" and "Rankings" fit a fifth of a small phone); the active tab is `accent` and inactive tabs are `ink-faint`. Log is a 44×24px accent pill with a 20px `cream` `Plus` at stroke 2.75, inside the bar rather than raised above it, so its label lines up with the others; it's the same height as the other tabs' icons, so changing one means changing both. When there are new notifications, You's icon carries an 18px accent circle with the count in 10px bold `cream` and a 2px `paper` ring, on its top-right corner; past nine it reads "9+". Signed out, or at zero, there's no badge.

  It has been three and five before. **Search** was removed because it opened the same screen as Log, and **Rankings** became a view on Feed. Then user interviews found the job Gigl wasn't doing — working out what to see next — and **Upcoming** joined the dock as a real destination, not a spacer. With it, Rankings came back as a tab so Log keeps the middle, and Feed went back to being only the stream.

  Log opens `/select-festival`. Signed out, You opens sign-in (`/auth`), since there's no profile to show.
- **Feedback bubble** (`FeedbackBubbleButton` in `components/FeedbackChat.tsx`): a 40px `bg-cream` circle with a `border-ink` hairline, `shadow-riso` and an 18px `MessageCircle` in `ink-muted`, at 85% opacity so it's easy to miss. It floats 14px above the dock and 14px in from the right edge of the `max-w-md` column (not the screen's), at z-30, under the dock and every sheet, on Feed, Upcoming, Rankings and You only, and only for someone signed in: never signed out, in the log flow, on focused pages, or while the Feed's first-visit Log tip is up. Wherever it can show, the page ends with a 40px spacer so its last line scrolls clear of it. While a team reply is unread it carries a 9px accent dot in a 2px `paper` ring on its top-right and goes to full opacity. It opens "Talk to Gigl." in a `Sheet`.
- **Focused pages** (a show's reviews, an artist's or venue's shows, stage, public profile, follower lists, legal pages, battle, and the comment and tag-friends sheets) use `BackHeader` (a `ChevronLeft` in `ink-muted` plus a 17px display title) and no dock. The log flow uses its own title bar with a close button.
- **Bottom sheets** (`components/Sheet.tsx`, the sign-up sheet's look): a `bg-scrim` scrim, then a `bg-paper` panel with `rounded-t-card` and a `border-1.5 border-ink` hairline on the top and sides, at most 85% of the screen tall. A `text-2xl` display title ending in an accent full stop, an optional one-line blurb in 13px `ink-muted`, and a close `X`. It closes on the scrim and Escape. `Switch` in the same file is the on/off toggle for sheet options.

---

## 4. Component patterns

Use the component rather than retyping its classes. The class lists are here so the look can be read without opening code.

| Pattern | Component | Classes |
|---|---|---|
| Card | `Card` | `bg-cream border border-ink rounded-card shadow-riso` (the border is the soft hairline) |
| Quiet tile (secondary) | `Card flat` | The same with no shadow |
| Inset tile | — | `bg-paper border border-ink/10 rounded-card` |
| Label | `Label` (`tone`: muted, ink or accent) | `font-mono text-[12px] font-bold uppercase`, in `ink-muted`, `ink` or `accent-light` |
| Chip | `Chip` (`active`, `compact`, `tone`: accent or place) | `rounded-full border font-semibold`, `px-2.5 py-1 text-[12px]` (compact `px-2 text-[10.5px]`), sentence case. Inactive `border-ink/25 text-ink-muted`; active `bg-accent/15 border-accent text-accent-light`, or `bg-terra/15 border-terra text-terra-light` for place chips |
| Marker tabs | `Segmented` | A row on a `border-b border-ink/30` rule. Options `flex-1 h-10 font-mono text-[13px] font-bold uppercase`, active `text-ink` with the label underlined by a highlighter stroke (`shadow-marker`), inactive `text-ink-muted`. Used for Feed's All activity / Following, Upcoming's lists and every other two- or three-way view switch |
| Primary button | `btnPrimary` | `rounded-full bg-accent text-cream font-bold hover:bg-accent-hover`, disabled at 45% opacity. The caller sets size and padding |
| Secondary button | `btnSecondary` | `rounded-full border border-ink/30 bg-transparent text-ink font-bold` |
| Quiet button | `btnQuiet` | `rounded-full border border-ink bg-cream text-ink-muted font-semibold` |
| Danger button | `btnDanger` | `rounded-full border border-danger/40 bg-danger/10 text-danger font-bold`, for steps that can't be undone (delete an account, block someone) |
| Icon button | `iconBtn` | `p-2 rounded-full border border-ink/30 bg-cream` |
| Floating pill | — | `rounded-full bg-ink text-cream text-[10px] font-bold uppercase tracking-label shadow-riso-lg` (bone on the dark page) |
| Callout | — | `rounded-card bg-accent/10 border-1.5 border-accent/30` |
| Pull quote | `PullQuote` (`compact` on the feed) | `font-display italic leading-snug`, 16px (compact 13.5px), indented behind a large bold accent `“` |
| Headings | — | `font-display font-bold tracking-tight`: `text-xl` for card titles, `text-2xl` for page and sheet titles |
| Big numbers | `Stat` in stat rows | `font-slab text-[22px]` over an 11px Courier label. Rank numbers are `font-slab text-accent` |
| Artist photo | `ArtistPhoto` | Size set by the caller (`w-14 h-14` in lists, `w-[58px] h-[58px]` on feed cards). Frame: `rounded-[10px] overflow-hidden`, no border, the image `object-cover`. With no photo, the frame is tinted (`bg-terra/25`, `bg-accent/15` or `bg-ink/10`, picked per artist) and holds a `.halftone` layer with a `MicVocal` icon in `text-ink/45` (an all-DJ bill passes `DjDecks`). Overlays such as the date tag go outside the clipped frame so they can overhang |
| Date tag | `DateTag` (takes an ISO date) | A strip of tan tape on the photo's lower-left corner: `tape-edge absolute -bottom-1.5 -left-2 -rotate-6 bg-tape px-1.5 py-0.5 font-mono text-[10px] font-bold text-tape-ink`, reading "NOV 21", or "NOV 21 '25" outside the current year. Written dates (`formatShowDate`, e.g. the accent date above the artist on the log screen) read "Oct 19, 2025" |
| Place line | `Place` (`compact` on the feed) | `flex items-center gap-1 text-[12px] text-ink-muted`: a `MapPin` (`w-3 h-3 text-terra`, stroke 2.25), then "Venue, City" truncated to one line. A festival log's place is its stage and day with the festival after them, "Lands End · Saturday (Outside Lands)" (`placeOf`) |
| Your profile photo (header) | `HeaderPhoto` in `AppHeader` | `w-9 h-9 rounded-full border border-ink/30`, inside a link to You. On You itself it's `w-16 h-16` |
| Other people's photos | `PersonPhoto` | `rounded-full bg-paper`, `w-7 h-7` with `border-ink/15` in feed cards. Initial in `font-display font-bold text-ink-muted` when there's no photo |
| Star rating | `Stars` | `<StarDisplay accent="currentColor" />` inside a `text-star` element |
| Rating row | `StarRatingRow` | Tappable stars with the tape word sticker under them (`tape-edge -rotate-2 bg-tape font-mono text-[12px] uppercase text-tape-ink`) |
| Text input | `inputBox`; `Field` and `fieldInput` in forms | `rounded-card border border-ink bg-cream`, `placeholder:text-ink-faint`, `focus-within:ring-2 ring-accent/40`. `Field` puts an 11.5px Courier label above the input |
| Progress bar | — | Track `h-2 rounded-full bg-paper border border-ink/15`, fill `bg-accent` |
| Divider | — | `border-ink/10` |
| Empty state | `EmptyState` | `rounded-card border-1.5 border-dashed border-ink/30 bg-cream text-[13px] text-ink-muted`, centred |
| Loading | `LoadingLabel` | Centred 11px uppercase `ink-faint` text; `.shimmer` rows while lists load |
| Form error | `ErrorNote` | `rounded-card border border-danger/30 bg-danger/10 text-xs text-danger` |
| Back header | `BackHeader` | Sticky `headerClass` with a back chevron and a title |
| Show rows | `PastShowRows`, `UpcomingShowRows`, `ShimmerRows` (`components/ShowRows.tsx`) | One `Card` of rows alternating `cream` / `cream-alt`, divided by `border-ink/10`: the artist photo (`w-14 h-14`) with its date tag, a 15px display title, the place line, an 11px `ink-faint` note (support acts), and one action on the right — "+ Log" (`btnSecondary`, 10px) for a show that's happened, Save (`btnSecondary` with `Bookmark`, turning into a primary "Saved" with `Check`) for one that hasn't. A past row Gigl has ratings for shows small stars and "N ratings" under the place line, and tapping it opens that show's reviews; otherwise tapping a past row starts logging it |

---

## 5. Core screens

The real screens below all follow the patterns above. The style guide also shows items marked *(mockup)*: features Gigl doesn't have yet. Don't build them without asking.

Where the photos come from:
- **Artist photos**:
  - Search results use `shows.image_url`, the photo Ticketmaster sends with each listing. A listing without one, and every setlist.fm result, falls back to `artist_images`, and for an artist that table has never seen, a Ticketmaster artist lookup made while the search is answered (`artistPhotos` in `lib/shows/artistImageSync.ts`: up to 2 per catalogue search, 4 per setlist.fm search). The answer, photo or not, is saved, so each artist is looked up once a month at most.
  - Everywhere else a logged show appears, the photo comes from `public.artist_images`, looked up by artist name (`lib/artistImages.ts`; `useArtistImages` in client components).
  - The nightly sync fills that table from the headliners of the shows it fetches, then looks up up to 40 logged artists a night that are still missing (`lib/shows/artistImageSync.ts`).
  - Small local acts are often not on Ticketmaster at all, and show the placeholder.
  - Festival imports fill in acts Ticketmaster has no photo of. `scripts/import-festival.mjs` copies the festival's own press photos into the public `artist-photos` storage bucket, and writes them to `artist_images` with `source = 'festival'`.
  - Images load with a plain `<img>`, from Ticketmaster's CDN or the `artist-photos` bucket, so `next.config.js` needs no change.
- **Profile photos**: `profiles.avatar_url`. You set it by tapping your photo on You, which crops the image to a 512px square and uploads it to the `show-photos` bucket under your own folder (`lib/avatar.ts`).
- An artist or person without a photo falls back to the placeholders in section 4.

### Feed (`/feed`)
- `AppHeader` with the logo and your profile photo.
- **One Sort button, no Near me row** (Dec 2026). Beside the search box sits a `PromptButton` (`components/PromptButton.tsx`) reading "Sort" with an `ArrowUpDown` icon: `cream` with an `ink` border until a sort other than the default is picked, then tinted `accent`. It opens "Sort the feed" (`components/FeedSort.tsx`, a `Sheet`), one card of six radio rows, each just its name: **Most recent post** (the default), **Most recent show**, **Closest to me**, **Highest rated**, **Lowest rated** and **Shows I'm tagged in**. Picking one closes the sheet; a line under the search says "Sorted by highest rated" with a "Reset" link. Rating, show-date and tagged sorts each read their own 200 logs, so "highest rated" is the best of everything. Closest to me re-orders the newest 200 by distance from you (logs with no place go last), asks for the location if it isn't on, and says so in that line if it can't get it. Shows I'm tagged in needs an account and is really a filter. The button dims while a search is on.
- A search box under the two view bars (below), the same place as on Rankings (`components/FeedSearch.tsx`), shown signed in or out: `inputBox` with `shadow-riso`, a `Search` icon, "Artists, venues, shows, people", and an `X` to clear once something's typed (Escape clears too). From two characters, its results replace the stream below it; everything above stays where it is, so the box never moves while you type, and picking All activity or Following clears the search. The results come in sections under small `Label`s:
  - **Reviews** first: up to four shows people have rated whose artist or venue matches, most-rated first, in the show-row pattern with their stars and "N ratings". Tapping one opens that show's reviews and setlist; "+ Log" still logs it straight away.
  - **Artists** and **Venues**: one card of link rows (photo, or a halftone tile with a `Building2` icon for a venue; the name; a venue's place line; "N shows" in 10px uppercase `ink-faint`; a `ChevronRight`), each opening that artist's or venue's page.
  - **Coming up** (Save) and **Past shows** (+ Log), up to six each, in the show-row pattern. Tonight's shows go under Past, and a show already under Reviews isn't repeated there.
  - **People**, as the follower-list rows with a Follow button.
  - The dashed "Can't find your show?" tile last, and "Nothing on Gigl matches …" when every section is empty.
  - The search is kept in the URL (`/feed?q=…`), so back from an artist or venue page lands on the same results. Nothing in it is filtered by location.
- Review reminders (`components/ReviewReminders.tsx`) above the controls, only when a saved show has passed: a card per show, up to three, with the artist photo and date sticker, a "How was it?" accent label, the artist and place, a small "Rate it" primary button and a quiet "Didn't go".
- One segmented control, **All activity / Following**, filtering the stream in place. Arriving from Rankings carries the choice as `?filter=`. The rankings have their own dock tab now. The style guide also shows filter chips for weekend, city and genre *(mockup)*.
- Review cards, at **85% of the default component scale** so more fit on screen — `Place`, `PullQuote` and `Chip` take a `compact` prop for this rather than shrinking everywhere, since the same pieces set a slower density on rankings, profiles and the artist page. Each card has:
  - any photos or videos the reviewer attached, full-bleed at the top
  - a compact body (`px-4 pt-3 pb-3 space-y-2`) holding the rows below
  - the reviewer's photo, handle (`text-[12.6px] font-semibold`) and timestamp, with the star rating on the right
  - the artist heading and place line, with the artist photo and date sticker beside them (festival logs show the stage and day instead, with the festival in parentheses)
  - the review as a pull quote, with tagged people's `@username` as sienna underlined links to their profiles, then its tags as chips
  - when anyone is tagged, a "with @mo and @mei" line (`WithLine` in `components/TagDisplay.tsx`): up to three overlapping 18px photos, then the handles in `ink`, "and 2 others" past three
  - the reaction bar (`components/ReactionBar.tsx`): a heart (likes) and a comment button side by side on the left, 18px `lucide` line icons in `ink-muted` with an 11px count once there is one; the heart fills sienna when you've liked it. The old fire, laugh and wow reactions are gone.
- **Battle Mode is switched off for now** (the Battle Mode switch on `/admin`, `lib/battleMode.ts`): while it's off, the card, the win-loss records on Rankings and You, and `/battle` are hidden for everyone. When it's on:
- The Battle Mode card once it's unlocked (10 logs), and a first-visit tip pointing at the Log button. The card is the only invitation to Battle Mode: a `Trophy` tile, "Battle Mode" with a compact "Optional" `Chip`, two lines on what a battle is, a small primary "Try a battle" and an underlined "Not for me" that puts it away for good. Nothing pops up over the tenth log, and the trophy win-loss records on Rankings only show to people who have unlocked it.
- Signed out, a `Card` above the controls: "Rate the shows you've been to", a line in `ink-muted` saying an account is only needed to post, a small "Log a show" primary button (to `/select-festival`) and an "I have an account" link. Reacting, commenting or picking Following opens the sign-up sheet instead of doing nothing.

### Rankings (`/rankings`)
- Its own dock tab, and one list: artists, ranked on everyone's ratings. There are no bars above it. The **All activity / Following** and **Artist rankings / Venue rankings** bars were taken off in Dec 2026 to simplify the page; an older link's `?view=venues` or `?filter=following` opens the same list. `lib/rankings.ts` can still rank venues, or only the people you follow, if either comes back.
- The same `AppHeader` as Feed (the logo, linking home, and your profile photo on the right), then straight into the search. There's no page title: the dock already says it's Rankings.
- A search box (`inputBox` with `shadow-riso`, a `Search` icon and an `X` to clear): "Search artists". It narrows the list as you type, and every card keeps its real rank number ("#12"), not its place among the matches.
- A **Rank by** row: a `Label`, then three `Chip` toggles, **Performance / Venue / Both**. The list opens ranked on Performance. Both averages the Performance and Venue stars. Any other choice is kept in the URL (`?by=both`).
- Under the Rank by row, one 12px `ink-muted` line says what the list is built from: "Based on 111 ratings from everyone on Gigl."
- One card per artist across every show of theirs anyone has rated (names matched loosely, so "Charli XCX" and "Charli xcx" are one artist), not one card per show.
- Ranked cards: a sienna rank number, the artist photo, the name with the stars it's ranked on, and chips for shows and ratings. The card shows just the one set of stars; Performance and Venue aren't broken out on it, since two more star rows per card was too much to take in. An artist's card carries their battle record summed over all their shows. Tapping a card opens the artist's page. Ties go to the one with more ratings.
- The "N shows" and "N ratings" chips each end in a small `ChevronRight` and open a sheet over the list (`components/RankingDetailSheet.tsx`), styled like the sign-up sheet: the name as a `text-2xl` display title with the accent full stop, "5 ratings, ranked by Performance" in `ink-muted`, and a close `X`. **Shows** lists that artist's or venue's rated shows ranked on their own, the way Rankings used to list every show: a small sienna rank number, the artist photo with its date sticker, the venue (on an artist's card) or the act (on a venue's card), the stars on the current Rank by choice and "N ratings". **Ratings** lists every rating behind the card as small cards: the rater's photo and @handle with their stars, the show and date in 11px `ink-muted`, and their review as a compact pull quote. Every row opens that show's page of reviews. Read with the viewer's session, so people they've blocked stay out.
- One list, no day tabs. Splitting by day made sense when every logged show came from a festival lineup and "Saturday" named a real section of the event; with search covering the whole Ticketmaster catalogue it would slice a year of unrelated gigs by weekday.
- The style guide also shows a milestone callout and a "View gig map" pill *(mockup)*.

### Upcoming (`/upcoming`)
- A dock tab: what's on, where you are, soon. `AppHeader` with "What's on?" (the accent question mark) under a `Label` naming the place: the typed city, "Near you", or "Everywhere".
- **Everything / Following** (`Segmented`). Following lists only shows by the artists and at the venues you follow (`artist_venue_follows`, followed from their pages); signed out it opens the sign-up sheet, and with nothing followed an `EmptyState` points to the search box below it.
- **Search**, the Feed's search bar (`FeedSearchBar`) with "Search artists and venues", in the Feed's spot under the switch. While it holds two letters or more, the Filters button dims and its results stand in for the list, laid out like the Feed's (`components/UpcomingSearch.tsx`): **Artists** and **Venues** rows opening their pages (where Follow is), then **Coming up**, every matching upcoming show anywhere, soonest first, with "Show more". Picking Everything or Following clears it, and it's kept in the URL (`?q=`).
- **One Filters button** beside the search box (`PromptButton`, the same recipe as the Feed's Sort), replacing the place chips and the When row (Dec 2026). It reads "Filters" with a `SlidersHorizontal` icon and shows a small accent count of what's been changed from the defaults (next 7 days, within 50 miles, every genre); it dims while a search is on. A line under the search box says what's applied, "Within 50 mi · Next 7 days", with a "Clear" link once something's changed. The button opens "Filters" (`components/UpcomingFilters.tsx`, a `Sheet`) with three `Label`led sections of `Chip`s, every change applying at once:
  - **Time** (pick one): **Tonight**, **This weekend** (Friday to Sunday, from today once it's started), **Next 7 days** (the default) and **Next 30 days**, worked out on the phone's calendar so tonight is the phone's tonight.
  - **Genre** (pick any): Electronic, Hip-Hop / Rap, Rock, Indie / Alt, Pop, Latin, R&B / Soul (`lib/shows/genre.ts`, read from `shows.genre`). Shows with no genre drop out while one is on.
  - **How close to me** (pick one): 10, 50 or 100 miles of you, or Anywhere, and under them a "Somewhere else? Pick a city" link (`CityPicker`) for those who'd rather not share a location, with the same location notes as before.
  - The footer is "Clear all" and a primary button that reads off the list behind the sheet: "Show 12 shows".
- Shows grouped by day under a `Label` ("Tonight · Mon, Nov 16" in sienna, "Tomorrow · …", then "Fri, Nov 20" in ink), each day one card of upcoming show rows: the artist photo with its date sticker, the artist, place line, support acts, the distance when a place is set, then a small share button and Save. Tapping a row opens the artist's page, where they can be followed. Under the list, "Show more" adds the next 50 (Everything only).
- Empty states name what was asked: "Nothing listed near you this weekend. Try a wider radius or a longer stretch."

### Add a show (`/add-show`)
- `BackHeader` titled "Add a show", no dock — it's part of the log flow.
- Four `Field` inputs: **Artist**, **Date**, **Venue**, and an optional **City** that accepts "San Francisco, CA".
- Artist, Venue and City are all `SuggestField`s: up to five tappable chips of values already in the catalogue, and a "Did you mean …?" line when what's typed is a near miss for one of them. Venues and cities fragment on spelling exactly as artists do — "fillmore sf" is a different room from "The Fillmore" as far as every future search is concerned.
- The matching tolerates dropped articles ("fillmore" → "The Fillmore"), ordinary typos, and names typed short ("brick and morter" → "Brick and Mortar Music Hall"). It never blocks a new value — a band or a basement nobody has logged yet is the reason the page exists.
- The date input is capped at today. A show you haven't been to isn't one you can log.
- Submitting goes straight into logging the new show rather than back to search. If the show turns out to already exist, a card offers to log that one instead.

### Log a show (`/log-show`)
- Title bar ("Log a show" or "Update log") with a close button. There's no dock or profile photo in this flow.
- Selected-show card: the artist photo, the date as a sienna label, the artist and the place line.
- Rating card: the overall stars once both are set (or "Both required" in faint italic until then), then tappable Performance and Venue star rows (`components/StarRatingRow.tsx`, shared with the Wrapped and photo-finder log sheet). Under each row's stars, right-aligned, a tilted tan-tape sticker (`tape-edge`, `bg-tape`, 12px Courier caps, `text-tape-ink`) names the star tapped, from `RATING_WORDS` in `lib/rating.ts`, the same five on both rows: Never again / Meh / Solid / Loved it / Best ever. Before a tap it reads "Tap a star" in 11px `ink-faint` Courier. There's no Crowd rating any more.
- Field notes (the review) and "Photos & video" (up to 1 video and 2 photos). Highlight tags were taken off to keep logging quick; a log re-rated here keeps any it already had, and they still show on feed cards and can be edited from You.
- Tagging who you went with (`components/TagPeople.tsx`), in two places that add nothing to the screen until they're used:
  - Typing `@` in Field notes opens a list under the box: "People you follow" while nothing's typed after the @, then "Following" and "Everyone on Gigl" as you type. Each row is the person's photo, name and handle, with a small "+ Follow" (`btnSecondary`) on anyone you don't follow, which tags and follows in one tap; tapping the row just tags. Picking writes `@username` into the review, tinted `bg-accent/15 text-accent`.
  - Under Photos & video, a search field reading "Did you go with another Gigl user?" with the same list. Once anyone is tagged, a "Went with" label and their chips (round photo, `@username` in sienna, an × to untag) sit above it and the field reads "Anyone else?".
- Full-width primary button: "Save log". While a new photo or video is still on its way up it's disabled and says what it's waiting for ("Preparing video…", "Uploading video…", "Uploading photo…"), with an 11px `ink-faint` line under it saying Save works as soon as it's ready. Each video tile reads Preparing, Uploading, Ready or Failed; a failed one doesn't hold Save up. Signed out, uploads start once the sign-up sheet hands back an account, and the log posts by itself when they finish.
- Signed out, the whole screen works. An 11px `ink-faint` line under Save says posting asks for an account, and Save opens the sign-up sheet over the log rather than leaving it.
- `/log` is the older festival-lineup picker that leads here. It uses the same list-row pattern.

### Pick a show (`/select-festival`)
- The first step of logging, and what the Log button opens. `AppHeader` titled "What did you see?" under a "Log a show" label.
- Before anything is typed it's three things, in this order, and nothing else. **Search is the main way in**, so it's a card of its own (`accent` 1.5px border on `cream`, `shadow-riso`) with a "The quickest way in" label (`Label` in the `accent` tone), a big bar (`paper` fill, 18px text, a 22px `accent` `Search` icon, placeholder "Search for your show") and a 13px `ink-muted` line under it ("Artist, venue, city or date. Tap a result and you're logging."; any word that's a date or year narrows by it). Under an "or" divider (hairlines either side, 11px mono `ink-faint`) are two slim rows with a chevron, so neither outshouts the search: **Find shows in your photos** (a `cream` row with an `ImagePlus` icon) linking to `/photos`, and **Add a show yourself** in the same outline, a `cream` row with a `Plus` icon, linking to **Add a show**. There's no list of shows until a search is typed.
- Typing shrinks the search card to a plain bar (16px text, "Artist, venue, city or date" as the placeholder, the same input, so the keyboard stays up) and puts the results where the two rows were. A **Near me · 50 mi** chip (`MapPin`) comes first: off until tapped, and location is only asked for on the tap. When location is blocked or unavailable, an 11px `ink-faint` line under it says so. Then a "Results for …" label, which adds "within 50 mi of you" while Near me is on. A search reaches back a year; only shows that have already happened appear, newest first.
- One card of result rows, alternating `cream` / `cream-alt`. Each row has the artist photo with a date sticker carrying the year (these lists span years), the artist, the place line, any support acts and a "+ Log" button. A show you've already logged says **Logged** with a `Check` instead (`btnQuiet`), and still opens the log to update it. With Near me or a city on, the distance ("4.2 mi") sits above that button in the same 10px uppercase `ink-faint` style. Tapping a row goes straight into logging.
- Once a search is 3 or more characters, a second card, **More shows**, lists shows from the past five years from setlist.fm that the catalogue doesn't have, newest first, in the same row style. Under it, a full-width `btnSecondary` "Show earlier shows" (11px, "Loading…" while it works) appends the next, older batch; it disappears when there's nothing older. Its label row carries a "via setlist.fm" link on the right (10px uppercase `ink-faint`, underlined), which setlist.fm's terms require wherever its data appears. It shows two shimmer rows while loading, and "Nothing … matched" is held back until it has answered.
- After the results, the dashed "Can't find your show?" tile, linking to **Add a show**. Clearing the search brings back the card and the two rows.

### You (`/profile`)
- `AppHeader` with the logo and an "Invite friends to Gigl" button (`btnSecondary`, with the share icon), which shares or copies your public profile link. There's no profile photo in the header, since this page is your profile.
- Profile card:
  - your photo (`w-16 h-16`) with a sienna camera badge; tapping it adds or changes the photo. Under your name and handle, "+ Add a photo" or "Remove photo".
  - a "Search for other users" field (`components/UserSearch.tsx`) that looks up other accounts by name or handle, listing them in the follower-list row with a Follow button; tapping a row opens their profile
  - a stats row in two pairs, split by a 1.5px ink rule: gigs and average rating (stars), then followers and following
  - the style guide also shows a city place line *(mockup)*
- **Notifications** (`components/NotificationsSection.tsx`, worked out in `lib/notifications.ts`): a `Label`, with "4 new" in sienna on the right when there are any, then one card of alternating rows like the other lists. Each row is a 40px photo (the person's, or the artist's for a show) with a 20px sienna kind badge on its corner (`UserPlus`, `Heart` filled, `MessageCircle`, `AtSign`, `CalendarDays`), one 13px line in `ink-muted` with handles and artists in semibold `ink`, and a 10px uppercase time ("3h ago"; "Tomorrow" or "Tonight" in sienna for a show). New rows end in an 8px sienna dot; a new follower ends in a small primary "Follow back" instead, or "Following". Kinds: a new follower (opens their profile), likes on one of your logs grouped per log ("@mo and 2 others liked your Prospa review"; opens the review), a comment (opens the comments sheet), a tag ("@mo tagged you at…"; opens their review), and a saved show the day before and the day of (opens the artist's page; listed first). The last 30 days, five rows then "Show all". With none, one `ink-faint` line says what will show up here. Opening You marks them all seen, which clears the dock's badge.
- "Saved shows" (`components/SavedShowsSection.tsx`): your upcoming saved shows in alternating rows with a remove `X`, then a dashed "Going to a show soon?" tile linking to the Upcoming tab. A one-line `ink-faint` note under the heading says they show on your profile. The public profile lists the ones still to come under a "Going to" `Label` (`components/PublicSavedShows.tsx`), between the profile card and "Their shows": one `Card` of the same alternating rows with the photo and date sticker, the artist, the place and "Get tickets". Only the soonest three show; a full-width `btnSecondary` "Show all N" / "Show fewer" under the card opens the rest. A show with people going has a **Crew** line (`components/CrewLine.tsx`, also used under Saved shows on You) under its tickets pill, inside the show's text column with no rule above it, so a show and its crew read as one: the tiny uppercase `ink-faint` word, then a 24px `PersonPhoto` for each person side by side (each opens that profile) with their first name under it in 10px `ink-muted`, "You" first for the viewer. Four fit on a 375px phone; past four people the fourth is a "+N" circle that opens the rest. A visitor who follows the owner and is followed back gets a small primary "I'm going too" pill on each show they haven't saved; once in, it becomes an active compact `Chip` "You're going" with a small `btnSecondary` "Invite friends" that opens the invite sheet. The saved-show text note sits under the card while any join button shows. With nothing coming up the section isn't there at all.
- "My shows" (`components/ShowHistory.tsx`), read two ways through a **Timeline / Ranked** `Segmented` control, Timeline first:
  - Filter chips under it: **All years** and one per year you've logged, then **Artist** and **Venue** chips (with a `ChevronDown`) that open a short list in the `CityPicker` style (a type-to-narrow input once there are more than six, then rows with "N shows" in 10px uppercase `ink-faint`). A picked artist or venue shows on its chip with an `X`. A chip only appears when it has more than one thing to choose between. Both views read through the same filters; with nothing left, an `EmptyState` offers "Clear filters".
  - **Timeline**: a heading per year (the year in 28px display, "7 shows · 5 venues" in 12px `ink-muted`, a 1.5px ink rule under it, and a sienna "Top 5 →" that switches to Ranked for that year), then a `Card` per show, newest first: the artist photo, the full date with the weekday and year as a sienna `Label` ("Sat, Oct 11, 2026"), the artist, stars and place line, the review as a compact pull quote, up to three 72px photo and video thumbnails (videos with a `Play` mark, the third saying "+N" when there are more), then the "with" line of people tagged and up to two tag chips. Tapping a card opens that show's reviews. Logs with no date go last under "Undated".
  - **Ranked**: ranked cards like the Rankings page, with any media, the review and tags, numbered within whatever the filters leave ("Top of 2025"). Each card's edit button opens an inline editor for the photo, review and tags, with options to update the ratings or remove the log.
- "Tagged in" (`TaggedInList`), when anyone has tagged you: a card per log with the artist photo and date sticker, the artist, the place and "Tagged by @them", and an × that untags you. Public profiles show the same list without the ×.
- Footer links: Sign out, Privacy Policy, Terms of Service, Contact us, Delete account.
- The style guide also shows live streak, soundprint and yearly goal cards *(mockup)*.

### Artist and venue pages (`/artists?name=…`, `/venues?name=…&city=…&state=…`)
- Opened from the Feed's search, and from the artist name and the place line on a show's page. A venue is its name and its city: nine cities have a Fillmore. Query strings rather than path segments, because names carry slashes (`lib/showLinks.ts`).
- `BackHeader` with the logo, going back to wherever you came from (the Feed's search results).
- A header like a show's page: the artist photo (`w-24 h-24`), or a halftone tile with a `Building2` icon for a venue; an "Artist" or "Venue" `Label`; the name in 28px display; a venue's place line, or an artist's average stars across every rated show; then a small **Follow** (`components/FollowNameButton.tsx`): primary with a `Plus`, an ink-bordered "Following" with a `Check` once followed. Following puts their shows under Following on the Upcoming tab. Signed out it opens the sign-up sheet and follows after. The `BackHeader` carries a share `iconBtn` on the right that sends the page's link.
- A `Stat` card: Coming up, Past shows (Past year on a venue) and Ratings.
- **Coming up**: every listed show ahead, soonest first, in show rows with Save and a small share button beside it (below). **Past shows**: newest first, with + Log, and stars on any Gigl has ratings for. Ten of each, then a full-width `btnSecondary` "Show more" adds 25. On an artist's page a row is titled by the venue, with "Supporting <headliner>" when they weren't top of the bill; on a venue's page, by the act.
- **More past shows**, from setlist.fm, with the "via setlist.fm" link on its label row: loaded straight away when the page has fewer than five past shows, otherwise behind a "Look for older shows" button, then "Show earlier shows" for each older batch. Nights the page already lists are left out, so a show's openers don't turn up as shows of their own.
- An artist's page also lists shows people have logged that the catalogue doesn't have (setlist.fm logs, festival sets). A festival set has no + Log, since it's logged from its lineup.

### Sharing (`/i/<token>`, `/r/<handle>/<show>`)
- **Invite to an upcoming show** (`components/InviteSheet.tsx`): from the Share icon on each saved show on You, the small share button beside Save on Upcoming rows and artist and venue pages (`lib/useShowSharing.tsx`; no save needed first, and signed out it asks for an account, then opens the sheet), or the "Saved {artist} · Invite friends" bar that floats above the dock for six seconds after any save (a `bg-ink` pill, `shadow-riso-lg`). The sheet shows a preview card with an "I'm going" chip, a "Show my name" switch, and a primary "Send invite" that opens the phone's share sheet (or copies the link). "Turn off this link" ends it. Saved rows show a sienna "Richard's in" chip for each friend who said yes.
- **Invite page** (`/i/<token>`): logo bar, the artist photo large with a date sticker, "Alex is going" with their photo, the artist in 30px display, the place line (to the venue page) and date, then a primary "I'm going too" and a quiet "Not for me". Signed out, the button opens the sign-up sheet ("Tell Alex you're in") and finishes after; then "You're in" with a Follow card.
- **Text your take** (`components/ShareReviewSheet.tsx`): from the speech bubble (`TextBubble`) on your own feed cards and profile logs, "Text to friends" in the "Logged." sheet after saving a log and on your own review page, and the first-show celebration. A preview card, a "Hide my stars until they rate" switch, a primary "Text it" (with the speech bubble) that opens Messages with the link, and a quiet underlined "Copy link" under it for a computer. Sending a review is always a text: a feed card has one speech bubble and no share icon; on someone else's review it opens Messages straight away.
- **Review page** (`/r/<handle>/<show>`): one card with the review's photos, @handle and stars (or "?????" in sienna when hidden), the artist (to the show's reviews), place, date and pull quote, then the "with" line of people tagged (shown on a hidden-stars link too). Then a primary "Were you there? Rate it" and a quiet "Just reading? See everyone's reviews". Once the viewer has rated, a "You and Alex" pair of flat cards compares Performance and Venue stars with one line on where they differ. The author sees "Text to friends" instead.
- **Link previews** are 1200×630 riso cards: the artist photo with a tilted date sticker, an accent chip ("Alex is going", "Alex's take"), the artist, place, stars and a pull quote. A review's preview ends with who they went with ("with @mo and @mei", 28px `ink-muted`, cut off with "…" when long), on a hidden-stars link too.

### Other screens
- **Public profile** (`/u/[username]`): the You layout, read-only, with a Follow button and a "Join Gigl" call to action. "Their shows" has the same Timeline / Ranked views and filters (`components/PublicShowHistory.tsx`).
- **Show** (`/artist/[id]`), one show's reviews. The artist's name links to their page, and the place line to the venue's page when the catalogue knows the venue's city:
  - a large artist photo with the place line and average stars
  - a strip of fan photos
  - a stats card (`components/ShowRatingsCard.tsx`): number of ratings, plus average and top rating as stars. The average carries a small chevron and opens a flat Performance / Venue breakdown card under it; the breakdown is folded away by default
  - two buttons side by side, each half the row: **See the setlist** and a primary **+ Log it** (`components/LogThisShow.tsx`). Log it is hidden once you've logged the show, and for a festival set, which is logged from its lineup; the setlist button then takes the whole row
  - **Setlist sheet** (`components/SetlistPanel.tsx`, also on the review page), a `btnSecondary` "See the setlist" that opens a bottom sheet over the page (the `Sheet` pattern: `bg-scrim` scrim, `bg-paper` panel, the artist in `text-2xl` display with the accent full stop, venue, date and tour under it, an `X`). In it, "N songs" and the "via setlist.fm" link on one label row, then the songs in one `Card` of alternating rows numbered in sienna display type, each set or encore under an accent `Label`, covers, guests and setlist.fm's notes in an 11px `ink-muted` line, a song played from tape unnumbered in italic with a `Disc3` icon, and an arrow for a segue. With no setlist, an `EmptyState` says so
  - review cards ("What people are saying")
- **Stage** (`/stage/[name]`), **Battle** (`/battle`), the follower lists, sign-in, username and legal pages all use the same pieces.
- **Landing** (`/`): a server redirect to the feed (`next.config.js`), signed in or not, so a QR scan lands in one hop. The feed sends an account without a username on to Choose username. It used to play the intro tour in `components/IntroDemo.tsx`, a 14-second tour in a mock phone (ink bezel, `shadow-riso-lg`) with four scenes (the feed with the Log tip and a tap, show search with a pick, star rating, and rankings) that ended at sign-up. The tour is no longer shown but is kept in case it's wanted back.
- **Sign-up sheet** (`components/SignUpSheet.tsx`): asks for an account in place, over the page, when someone signed out tries to post, react, comment or follow. A bottom sheet (`Sheet`) on a `bg-scrim` scrim: `bg-paper`, a 1.5px ink border on the top and sides, `rounded-t-card`. A `text-2xl` display title with the accent full stop, a one-line reason in `ink-muted`, a close button, then the same phone and code steps as sign-in (`components/PhoneCodeForm.tsx`) and the same "Sign in with email" link for older accounts. An account without a username gets one more step for it, with a full-width primary button named for what happens next ("Post").
- **Sign-in** (`/auth`): logo header, then a slightly rotated collage of two app cards (an artist card with its date sticker and stars, and a review quote). Below that are the headline and a card that changes by step:
  - **Phone:** the phone number field, which adds dashes as you type (555-123-4567), and "Text me a code". This one step both signs people up and signs them back in. Under the card come an "or" divider, **Continue with Google** (Google's own button colours: its dark theme in the dark look) and an outlined **Continue with email**.
  - **Code:** the number the code went to, with a Change link; a large spaced code field that submits once all 6 digits are in; Continue; and a resend link with a 60-second countdown.
  - **Email:** a back button and the small logo in place of the big logo and the collage, then a Sign up / Sign in `Segmented` toggle over a card with the username (sign up only), email and password, and Create account / Sign in; then an "or" divider, Continue with Google, and a link back to the phone step.
- **Choose username** follows the same layout, with a feed-card preview that shows your handle as you type.
- **Admin** (`/admin`, admin accounts only): a `BackHeader` with how long ago the numbers loaded and a refresh button, then stacked cards. **Today** and **Texting** are `Stat` rows with a line of detail in 12px `ink-muted`; Texting adds an accent callout when most of today's new numbers never entered their code. **Sign-up method** is a Phone / Email `Segmented` toggle that asks before switching. Below them, **Latest logs** are flat cards (handle and time, artist, `Place`, `Stars`, review) with a quiet Remove button, and **Latest sign-ups** is one flat card divided into rows with compact `Chip`s for phone or email, QR, and "No code".
