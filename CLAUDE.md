# Gigl

A Letterboxd-style app for live music. People log shows they've been to (a festival set or a gig found through search), rate them, and rank them. Mobile-first and built for one-handed use.

## Stack

- Next.js 14.2 (App Router), React 18, TypeScript, Tailwind CSS 3.4
- Supabase (Postgres, auth, storage). `supabase-schema.sql` is append-only: new DDL goes at the end and is run by hand in the Supabase SQL editor.
- Show data: Ticketmaster Discovery, independent venues' own websites, festival lineup files, hand-added shows, and setlist.fm (older shows, live)
- Texting: Prelude for sign-in codes; review texts are sent by hand from an admin's phone

## Other docs

- [docs/show-data.md](docs/show-data.md): shows, venues, artists, photos and the sync jobs
- [docs/texts-and-qr.md](docs/texts-and-qr.md): review texts, the `/t/` link, QR codes, `/nimino`
- [docs/show-coverage-audit.md](docs/show-coverage-audit.md): what may still be missing from the catalogue
- [docs/photo-select-all.md](docs/photo-select-all.md): what each phone platform can do about "select all" photos
- [DESIGN.md](DESIGN.md): the design system

## Commands

- `npm run dev`, `npm run build`
- `npx tsc --noEmit` to type-check (there is no test suite or lint script)

## Shipping changes

- Each change goes on its own branch and reaches `main` through a pull request, squash-merged. The owner checks it on the PR's Vercel preview (the `gigl-app` deployment).
- **Once the owner has approved the preview, opening the PR and merging it are one step:** merge as soon as they approve, without asking again, then check that the `gigl-app` production deploy succeeded. Don't merge before they've approved the preview.

## Deploys and addresses

- Vercel project `gigl-app` deploys production from `main`, served at www.gigl.space. The bare gigl.space isn't redirected in `next.config.js`; that is a domain setting in Vercel.
- **Gigl is moving to gigl.show** (bought Dec 2026). Sign-ins are kept per address, so everyone arrives signed out: the forward from gigl.space is to add `?moved=1`, which puts a "Gigl moved" card on the Feed ahead of the tour (`lib/moved.ts`). Until that forward ships, nothing adds it and www.gigl.space is still home.
- Judge a PR by `gigl-app`'s checks, not those of any other Vercel project on the repo (such as one named `gigl`).
- gigl-review.vercel.app is printed on existing QR codes, so `next.config.js` must keep forwarding it (see the texts and QR doc).
- Scheduled jobs are in `vercel.json`, in UTC.

## Traps that apply everywhere

- **Local dev and preview deployments use the production Supabase project.** Anything you do there writes real rows, `/admin` switches included.
- **Next 14 caches `fetch` indefinitely, including supabase-js requests.** A GET route handler that reads Supabase needs `export const fetchCache = 'default-no-store'` (see `app/api/shows/search/route.ts`), or it keeps serving its first result forever.
- The same goes for a server page, **even with `dynamic = 'force-dynamic'`**: in 14.2.3 that only re-renders the page and leaves its reads cached. Rankings (now Leaders) and a show's review page once went on listing deleted logs for weeks.
- **SQL is run by hand, so code must cope before it has.** Naming a missing column fails the whole request. See `lib/shows/ticketColumn.ts` for the check-first pattern.
- **Supabase returns at most 1,000 rows a request.** An unpaged read silently samples.
- **Uploads, and writes that mustn't be sent twice, take `SEND_ONCE_HEADER`** (`lib/supabaseFetch.ts`). Without it, `resilientFetch`, which the app's Supabase clients use, cuts any request except auth's off after 4s and sends it again, up to three tries. A slower upload never gets through, and a timed-out insert may already have been stored. With the header there is one try, and its value is that try's limit in ms: `.setHeader(SEND_ONCE_HEADER, '20000')` on a query, `headers: { [SEND_ONCE_HEADER]: '30000' }` on a storage upload. An insert that a unique key protects can keep the retries if it treats the 23505 a repeat gets as done. Send show photos, videos and avatars through `uploadFile` (`lib/mediaUpload.ts`): it sets the header with a limit to suit the file's size, and tries up to three times, writing over the same path so a repeat is safe.
- **iOS zooms into any text field under 16px when it's tapped, and doesn't zoom back out.** Give every `input` and `textarea` `text-base` or larger (use `fieldInput` from `components/ui.tsx` where it fits).
- The viewport, with `maximum-scale=1` as a backstop, is `export const viewport` in `app/layout.tsx`. A hand-written viewport `<meta>` in `<head>` does nothing: Next's own tag comes after it and wins.
- **The body is the scroll container** (`app/globals.css`), not the window.

## Accounts and sign-up

- **Sign-up is by phone** through Supabase phone auth: `signInWithOtp` then `verifyOtp` in `components/PhoneCodeForm.tsx`, used by `/auth` and the sign-up sheet.
- Supabase delivers the codes through its Send SMS hook (Authentication → Hooks), pointed at Prelude. That is set up in the dashboard, not in code.
- `/auth` also offers **Google** and **email and password** (a Sign up / Sign in toggle), under the phone card. The sheet (`components/SignUpSheet.tsx`) has only the phone steps and "Sign in with email" for older accounts. **Don't just add Google to it:** Google leaves the page, which loses the save, follow or invite reply that opened the sheet, and attached photos.
- Google (`components/GoogleSignInButton.tsx`) comes back through `/auth/callback`. It needs the provider switched on in the Supabase dashboard, with the site's address and preview deployments in the redirect URLs. Until then the button says Google sign-in isn't switched on. A Google account whose email belongs to a retired email account (banned by `retire_email_accounts`) is refused, and `/auth/callback` says to use a phone number. The email forms say the same (`lib/emailRefusal.ts`), except on the fallback screens, which have no phone sign-in.
- **The `/admin` sign-up switch** (`app_settings.signup_method`, `phone` or `email`, `lib/signupMethod.ts`) needs no deploy: the sign-up screens read it each time they open. `email` puts back the pre-phone screens (`EmailSignUpSheet`, `EmailAuthPage`), the fallback for when texts stop getting through. `EmailAuthPage` has Google too.
- Signed-out people can browse and write a whole log; the account is asked for when they post, react, comment or follow. The sheet opens in place because leaving the log screen would drop attached photos.
- **Finding friends from contacts is switched off until the iOS app** (the owner's call, 2026-12-20): `/find-friends` redirects to `/log` (`next.config.js`) and the match route refuses (`CONTACT_MATCHING_ON`). Don't build a web stand-in; look at the route's limit again before switching it on.
- `/find-friends` uses the Contact Picker (Chrome on Android only). Contacts are other people's data: numbers are hashed on the phone, only hashes are sent to `/api/friends/match`, and nothing is stored. Keep it that way.
- **Find friends matches contacts against the auth users' confirmed numbers** (through `admin_users()`), since phone sign-up stores a number nowhere else. Auth keeps it without the `+`; the phone hashes E.164, with it. The route drops blocks both ways, accounts with no profile and anyone with `discoverable_by_phone` false, and takes 10 checks per person per 10 minutes. There is no in-app switch for that flag: the privacy page offers opting out by email, so set `profiles.discoverable_by_phone = false` by hand (the column is in the "Find friends" SQL block, run by hand). Don't copy phone numbers onto `profiles`.
- **Name the columns when reading `profiles`; never `select('*')` for someone else's row.** Its read policy is row-level.
- **A profile read that failed is not a new account.** Show a retry, never the username step, or a returning user gets renamed.

## Admin

- `/admin` is the owner's control room, for the accounts listed in `lib/adminAuth.ts`: QR scans today and by day, whether texted codes are being entered, latest logs with Remove, open reports, review texts to send, feedback, and the app's switches.
- `/admin/history` keeps a copy for every Pacific day. `/api/cron/admin-snapshot` (08:10 UTC: just after midnight Pacific in winter, just after 1am in summer) runs the live page's `buildAdminStats()` (`lib/adminStatsBuild.ts`) for the day just ended and saves it to `admin_snapshots` (its own block in `supabase-schema.sql`, run by hand).
- A saved copy holds ids, never a username or a review: `lib/adminSnapshots.ts` looks those up as they are now, so a deleted account or log comes back as "Deleted". Don't save anyone's words or name in one. Copies from before Dec 30 2026 hold them until the update at the end of `supabase-schema.sql` is run.
- A day's numbers cover the whole day; totals and latest lists are as of the save. An admin can save or redo a day by calling `/api/cron/admin-snapshot?day=YYYY-MM-DD` with their access token (`/admin/history?day=` only views it), but its lists are then as of the redo, and returning phone sign-ins undercount.

## Show data

Read [docs/show-data.md](docs/show-data.md) before touching search, the sync jobs, setlist.fm, venues or artists. The rules that matter most:

- **The catalogue is a capture.** Ticketmaster has no past events, so a missed sync is a permanent hole. Pruning must never delete hand-added or festival rows (`source = 'user'`), logged shows or future shows.
- **Bulk Ticketmaster queries truncate silently at 1,000 results**, and each metro needs both the name query and the radius query. Re-time a sync before adding to it.
- The sweep's three-night rotation is tied to how saved shows detect cancellations. Don't slow it.
- **setlist.fm is non-commercial use only**, needs a followable "via setlist.fm" credit, and its results are never written to `shows`. Its daily quota is small and shared by the whole app.
- The search routes still return `elsewhere` (matches outside the radius), but no screen shows it now.

## Texts and QR codes

Read [docs/texts-and-qr.md](docs/texts-and-qr.md) before touching review texts, saves, `/t/`, `/qr*` or `/nimino`.

- **Every Save button either shows `TextReminderNote` or passes `textOptIn` as `false`.** `false` also clears consent already recorded for that show.
- **Review texts are sent by hand.** `/admin/texts` lists who is due and opens Messages filled in (`lib/reviewTexts.ts`); no code sends one. The tap on Text is what marks someone texted.
- A STOP reply reaches the sender's phone, not Gigl: they tap "Don't text again". There is no in-app switch for the person.
- `/t/<code>` answers with a page, not a redirect, or the text loses its preview card.
- QR forwards stay temporary (307), and the old host stays in `COUNTED_HOSTS` (`lib/visitor.ts`).
- **`/nimino` was the QR landing page for one show (Dec 18 2026).** Its override in `lib/qrScan.ts` and its review texts are over (codes now go to `/feed`), but the page is still reachable. It asks for two star ratings, then sign-up, and saves the show for a text that won't be sent. Rating there again replaces your log's two star ratings and keeps its words and photos. Your own stars-only log of that show still gets a "Finish rating" prompt on the Feed (`FinishNiminoPrompt`).

## Logging a show

`/log` picks the show, `/log-start` hands it on, `/log-show` is the form. `/select-festival` redirects to `/log`; keep that for old links. `lib/useStartLogging.ts` starts a log from any list; "+ Log this show" on a Feed card links straight to `/log-show` instead (`logThisShowHref` in `lib/editLog.ts`), so festival sets work too, with `with=<handle>` to offer the poster under "Went with" (never tagged unasked). A card says "Logged" when you have a log of that show id, or of the same act on the same date under another id. `returnTo` is followed only to the paths `/log-show` lists.

### Saving

- **A rating is written to localStorage before any network call** (`lib/pendingLogs.ts`), so a dropped connection can't lose it. It syncs by upsert on user and show.
- **A save that never saw the stored log leaves blank fields out.** The upsert only changes the columns sent, so `unseenLogWrite()` (`lib/pendingLogs.ts`) omits an empty review, tags, photos, stage or day for the photo finder, the quick log sheet and drafts from before sign-up, and the log screen does the same until it has loaded that account's log. Photos and tagged people in such a save join the stored ones (`addsPhotos`, `addsPeople` on the queue entry, which stick when a later save is merged over it). Sending `null` removes, and only a screen that showed the stored value may do that; a queued save from one stands in when the log can't be loaded.
- **What's typed on the log screen is kept** (`lib/formDraft.ts`: ratings and notes, 7 days) until it's saved or discarded. Photos and "Went with" picks aren't kept.
- **Tags of who you went with go through that queue, not straight to `show_tags`.** A new log has no id until the flush, so tagged ids sit beside the payload (`taggedUserIds`), never inside it: the payload is written to `logged_shows` as it stands.
- `taggedUserIds` undefined means "leave this log's tags alone". If a log's tags haven't finished loading, a save only adds to them (`unseenPeople`).
- A tag made by writing `@username` in the review lasts only as long as the @ does (`lib/tags.ts`). A "with" line naming two or more opens "Who went" (`WentSheet`).
- A signed-out draft is one log at a time, without photos, but with everyone tagged on it.
- **Nothing written before signing up posts until `profiles.username_set` is true** (`lib/usernameSet.ts`, used by `PendingLogsSync` and `WrappedStashSync`), or it goes up under a name made from the email address. A new screen that sets the username without a page change has to fire `USERNAME_SET_EVENT`. The log screen checks before saving over a draft, and reopens the sheet at the username step.
- **Delete through `lib/deleteLog.ts`.** It drops the queued save and waits for a running flush first, or the log comes back. It goes through `/api/logs/delete` (service role) because battle matchups block a delete from the browser.
- That route removes files only from the owner's own storage folder, and ends the saved-show reminder.

### Photos and video

- Up to 2 photos and 1 video of 30 seconds, 50 MB each (Supabase's default upload limit).
- Uploads start when the file is picked (or once a signed-out person makes an account), and Save waits for them (`lib/mediaUpload.ts`, three tries). A file removed meanwhile is deleted when it lands.
- A picked video is copied into memory at once: iOS can hand over a temporary export that is gone by upload time.
- `lib/compressVideo.ts` shrinks videos to 720p on the phone, loading `mediabunny` only then. It must never make things worse: any failure, timeout or bigger output returns the original file.

### Photo framing

- Picking a photo opens `components/PhotoFramer.tsx` (drag, pinch or slide). **The file is never cut and there is no column:** position and zoom ride on the stored URL as `?pos=x-y-zoom` (`lib/media.ts`). Centred is the bare URL.
- Any new box that crops a photo must apply `framingStyle(readFraming(url))`. Full screen (`MediaViewer`) shows the whole picture. Link preview cards don't apply it.
- Feed cards pass `framed` to `MediaGrid` for a fixed shape, 2:1 alone and 8:5 in a row, which is the shape the framer shows. Change `MediaGrid` and `cardAspect` in both `app/log-show/page.tsx` and `app/profile/page.tsx` together. Other screens crop at a fixed height.
- Code that reads a media URL's extension or storage path must strip the query first.
- The editor on You (Ranked list) shows only the first item. Replacing, removing or reframing it changes that one URL: it re-reads the log first, so it can't drop the others, and leaves the photos alone if the read fails.

### Where a show was

- `logged_shows.city`/`lat`/`lng` are filled after sync from the show's id (`lib/shows/locate.ts`), for the Feed's "Closest to me". `lib/pendingLogs.ts` saves them best-effort, outside the log payload.
- These are venue or city coordinates, never anyone's own location.

## Photo finder (`/photos`)

It finds shows from where and when someone's photos were taken (`components/photos/PhotoFinder.tsx`, linked from the Log screen's Past view).

- **No picture is uploaded, nothing is stored, and no Claude call is made.** EXIF date and GPS are read in the browser (`lib/photos/exif.ts`); only each night's date, rounded place and count go to `/api/photos/match`. Photos are grouped into nights within 1.5 miles (`components/photos/cluster.ts`).
- Read only what's needed: 64 KB of a JPEG, and for HEIC the Exif item its `meta` box points to. Reading megabytes per photo was the slow part. Eight reads run at once, each cut off after 12s so a stalled file can't hang the batch.
- A photo taken before 5am counts as the night before, and the server matches only that date: also matching the day before crowded out the right show.
- **A browser gets photos without location** unless the person allows it: the iPhone picker's Options → Location, or Android's Browse/Files instead of the photo picker. Those are counted and ignored, and the screens say how to fix it.
- Matching, including the setlist.fm fallback for older nights and its limits, is in [docs/show-data.md](docs/show-data.md). Platform research is in [docs/photo-select-all.md](docs/photo-select-all.md).
- `?timing=1` shows timings on screen, and `&accept=any|heic` swaps the picker's `accept` list for on-device tests. Check changes on real phones: the code can't show what a phone will hand over.
- Logging reuses the Wrapped log sheet and guest stash, so it works signed out. The wording after sign-up still says "Wrapped".
- **Android share-to-Gigl** (installed PWA only; iOS Safari has no equivalent): `share_target` in `public/manifest.json` POSTs to `/photos/share`, and `public/sw.js` (production only) answers **on the phone**, keeping the first 2 MB of each in the Cache API and redirecting to `/photos?shared=<n>`, where `lib/photos/sharedPhotos.ts` hands them to the same path as picked photos.
- `components/ServiceWorkerRegister.tsx` registers the worker.
- The worker handles nothing else. `app/photos/share/route.ts`, reached only if the worker isn't in control yet, discards the body unread.

## Saved shows, crews and reminders

- `saved_shows` (`lib/savedShows.ts`) is owner-only under RLS, but **upcoming saves are public by design**: `/u/<name>` lists them as "Going to" (`components/PublicSavedShows.tsx`) with no switch (chosen over an opt-in; You says so under its heading).
- Visitors never read the table. `get_public_saved_shows()` (security definer, run by hand) returns only upcoming, not dismissed, not logged shows, with the catalogue's date where it has the show. Until it runs the section is empty.
- The profile shows the soonest three (`PREVIEW`) and a "Show all N" button.
- **Don't loosen RLS on `saved_shows`,** and keep the functions' column lists to what the page draws (`text_opt_in_at` and the like stay private).
- A show's **crew** is who else is going who follows, and is followed by, the profile's owner: `get_show_crews()` (run by hand, up to 8, honours the viewer's blocks), `lib/crews.ts`. Nothing is stored. `components/CrewLine.tsx` draws it on profiles and You: tappable photos with first names, "+N" past four.
- **Joining is saving the show to your own list** (with text consent), offered as "I'm going too" only to a mutual follow. Members can then "Invite friends" (the same `InviteSheet` and `/i/<token>` link as on You), which is how a crew grows past people who can see the profile. Nobody is ever written into someone else's list; leaving is removing the show on You.
- You's crew line also lists everyone who said "I'm in" through an invite link, whoever they follow (`loadInviteRsvps`), so there are no separate RSVP chips. Crew photos don't overlap, so a tap can't hit the wrong one.
- A reminder has no stored state: the Feed asks "How was it?" (`ReviewReminders`) until the show is logged or dismissed.
- Loading the list reads the catalogue too, which is how a rescheduled date moves the saved row. A Ticketmaster row not seen for more than 3 days before its date counts as cancelled and isn't prompted.

## Upcoming tab (`/upcoming`)

- It reads the catalogue through `/api/shows/search?when=upcoming`, with `from`/`until` worked out on the phone so "Tonight" is local (`lib/upcomingRange.ts`, which also holds a picked day). Its search sends `from` too, or a US evening's search would skip tonight.
- The Log screen has no Upcoming view now: `app/log/page.tsx` fixes the view to past, and its upcoming list code is dormant.
- It shows the consent line under the list and under search results.
- **Follows** are `artist_venue_follows` (`lib/followedNames.ts`), names rather than ids, because there is no artist or venue table. Owner-only under RLS. Run its SQL by hand, or Follow shows "Couldn't update that" and Following is empty.
- Sharing a row reuses the invite flow (`lib/useShowSharing.tsx`); the show needn't be saved.
- The catalogue is music only (`lib/shows/nonMusic.ts`); a new write path must filter with `isNotMusic`.
- The genre filter needs the `shows.genre` column and answers empty without it. Every show gets a genre when it's written (`lib/shows/guessGenre.ts` guesses where nothing says), so a new write path must set one.
- "Get tickets" (`components/TicketPill.tsx`, wherever an upcoming show is listed) shows when a show has a `ticket_url` (hand-added column, check with `hasTicketColumn()`). Taps are `site_events` of kind `ticket`, which needs the constraint change in the same SQL.
- Ticket links are plain, not affiliate. Changing that runs into setlist.fm's non-commercial term.

## Feed

- **The tab reads "Discovery"** (Dec 2026); the address, the code and these notes keep `feed`. In the app, say Discovery for the place and "the feed" only for the stream of reviews on it.
- **Six sorts** behind the Sort button (`components/FeedSort.tsx`, `readLogs()` in `app/feed/page.tsx`). Each reads its own logs (up to 200; 100 for tagged), except "Closest to me", which re-orders the newest 200 in the browser; a log with no place goes last.
- "Highest/Lowest rated" order by `show_score`, a SQL function PostgREST can sort on. It is a function, not a column, because `retire_email_accounts()` copies rows with `select l.*` and would break on a new column. Without it the sort falls back to Performance then Venue, which is close, not exact.
- "Shows I'm tagged in" reads `show_tags` for your id, then those logs. There is no Near me filter on the Feed.
- Only the default sort is cached (`gigl_feed_cache`) for the next visit.
- **Location** is one answer in localStorage (`lib/useNearby.ts`) shared by the pages that use it. The Feed prompts on arrival, except while the first-run tour can run. `passive: true` never prompts (Log screen, artist pages).
- Round coordinates to 2 decimals in any URL, and don't store them on the server (the phone keeps its last fix in localStorage).
- **Pull to refresh** (`components/PullToRefresh.tsx`) fires `gigl:refresh`. A screen that pushes a promise onto `detail.waits` reloads itself (the Feed does); otherwise the page reloads. A screen with a form marks its root `data-no-pull-refresh`, so a pull can't reload it away.

## Openers

- **An opener has a log of their own** (`lib/openers.ts`). The catalogue keeps one row per night, under the headliner, so an opener's `artist_id` is that row's id plus `.opener-<slug>`. There is no `shows` row for it: anything that looks a show up by a log's id must use `nightId()`, and only that file builds or splits these ids.
- The marker is not arbitrary: storage paths refuse `~`, `/artist/<id>` loses `:`, `..` breaks file cleanup, and `-` and `_` are already in ids.
- An opener's log copies the venue stars from the person's log of another act that night (shown as "From your Strokes log"), so every score still has both ratings. Changing them on the headliner's log updates the openers'. A room must therefore be averaged through `oneLogPerNight()`.
- **A night counts once**: Gigs, the Timeline's yearly count and Reviewers use `nightId()`. Festival sets have ids of their own and count one each. The Battle Mode trigger still counts logs.
- Ways in: "Who else did you see?" on the "Logged." sheet, searching the opener's name, "+ Log" on their own page, and Add a show, which hands back the opener when the listing has them as support. Saves, invites and texts stay on the headliner's id.
- A setlist.fm set by an act the catalogue has as support is swapped for the opener's id in `/api/shows/past`, or the same set would have two pages.

## Search, artist and venue pages, setlists

- **Two artist routes, on purpose.** `/artist/<id>` is one show's page of reviews (the id is the show's, from `logged_shows.artist_id`). `/artists?name=…` is every show Gigl has for an artist, and `/venues?name=…&city=…&state=…` the same for a venue (`lib/shows/history.ts`).
- The Feed's search (`/api/search`, `components/FeedSearch.tsx`) opens both and lists shows to log or save, so the Log button isn't the only way in. Rated shows come first, read from `logged_shows`, so setlist.fm logs and festival sets count. Each opens `/artist/<id>`, with "See the setlist" and "Log it" side by side above the reviews.
- Names match exactly, ignoring case, so a respelled artist is a different page. Venue pages put tonight's and last night's shows first.
- An artist is judged on Performance stars and a venue on Venue stars: that's the average under an artist's name and the list behind each page's Ratings count. A show's own score (its page and its rows) averages the two. A headliner's ratings are never counted on an opener's page; the opener's own logs are.
- These pages ask setlist.fm straight away only with fewer than five past shows; otherwise it waits for a tap, because each visit can spend several requests of the daily quota.
- A logged show's setlist is fetched only on "See the setlist" (`components/SetlistPanel.tsx`), never on page view, or every artist page would spend quota.

## Sharing and link previews

- A review is `/r/<handle>/<show id>` (`components/ReviewLanding.tsx`), keyed on the pair a log is unique on, so the link exists before the queued log reaches the server. `?b=1` hides the stars until the viewer has rated too. "Were you there? Rate it" opens `/log-show` with a `returnTo` back to the review.
- On a Feed card the text icon is the only send button. Your own review opens "Text your take" (`ShareReviewSheet`, texts the `/r/` link); anyone else's texts `/feed/<log id>`, which has the same link preview as `/r/` and opens that review over the Feed (`?review=<log id>`, `ReviewPopup`), as a card's time does.
- A saved upcoming show is shared as an invite, `/i/<token>` (`lib/invites.ts`). It copies the one show so `saved_shows` stays private, and others reach it only by token, through security definer functions (`get_show_invite()`, `get_invite_going()`, `join_show_invite()`).
- Invite previews show who's going: the owner (unless anonymous), then those who said they're in, 8 people at most (`get_invite_going()`, run by hand). The card says who once, in its heading ("Alex, Maya and Theo are going", cut to one line by `whoIsGoing()`), over up to 4 photos. Anyone holding the link sees them.
- An anonymous invite is sent out without `owner_id`, so `/i/<token>` recognises its sender by reading the row, which only they can (`ownsInvite`). The sender is never an RSVP: the page doesn't record it, and both invite functions ignore it.
- Previews are drawn by `/api/og/invite` and `/api/og/review` (`lib/ogCard.tsx`, `next/og`) with fonts from `lib/og-fonts/`, which `next.config.js` must ship with those routes. They use the look `/admin` has set; `?theme=light|dark` draws the other one.
- A review's preview, image and description, closes with who they went with (`taggedUsernames`, `withLineText` in `lib/tags.ts`).
- `next/og` ignores EXIF rotation, so a review's photo is fetched through `/_next/image`, which turns it upright.
- **`next/og` can't render on Windows in `next dev`** (a font path bug): check those images on a preview deployment.

## Notifications

- **No table of their own.** `lib/notifications.ts` works the list out on each load from follows, likes (on logs and comments, grouped), comments, @mentions, tags and saved shows (the day before and the day of), over 30 days. Comment likes need the `comment_likes` SQL.
- The only stored state is `profiles.notifications_seen_at`, set when the bell on You's card is opened (`NotificationsBell`); the dock's badge counts what is newer. Without the column the time is kept in localStorage, and the later of the two wins.
- **Settings** (`/settings`, the gear on You) turns kinds off: `lib/notificationSettings.ts`, table `notification_settings` (run by hand; until then the choice stays in the browser). Off means out of the bell's list and the dock's count, and push must read the same row. The "How was it?" switch is `profiles.review_texts_off_at`, the same column a STOP reply sets. Only add a switch for something Gigl really sends.
- The dock's count is cached on `globalThis` for two minutes and updated by a window event, because each route gets its own copy of the module.
- Blocks are filtered in code with your own `blocks` rows (comments are already filtered by their read policy). In-app only: push would need a record of what was already sent.

## "Talk to Gigl." (feedback chat)

- **A script, not AI.** Signed-in people get a bubble above the dock on Feed, Upcoming and You (`components/FeedbackChat.tsx`, mounted by `BottomNav`, not `DockBar`), not on Leaders, where it would cover the scores. Threads are a bug, an idea or some love, with an optional screenshot and star rating. Its SQL is the "Feedback chat" block of `supabase-schema.sql`, run by hand.
- Until the SQL has run, the chat says feedback isn't switched on yet, `/admin/feedback` says to run it, and the dot stays off.
- **Signed out there is no bubble, and no sign-up from the chat,** on purpose: feedback we can't answer isn't worth much, and resuming a draft after a mid-chat sign-up (holding back the Feed's `/choose-username` redirect, changing `SignUpSheet`) was too risky.
- Signing out closes an open chat, and a held draft is dropped when someone else signs in.
- Tables are `feedback` (first message) and `feedback_messages`. Screenshots are shrunk to a 1600px JPEG and go in the **private** `feedback-shots` bucket under `<user id>/`, shown only by signed URL.
- Column grants as well as RLS limit what people can write (a new thread's fields, its rating, a follow-up's text), so a team reply can't be forged.
- The `feedback_message_added` trigger (security definer) stamps `updated_at`, which the inbox sorts on, and sets `status` to `replied` for a team message or back to `new` for theirs, done threads included.
- The team answers at `/admin/feedback` (service role, linked from `/admin` with its New count). Replies are signed with the admin's first name.
- Mark done and Reopen are refused with a 409 if a message came in after the card was drawn. The page reloads before its hour-long screenshot links run out.
- The unread dot compares the newest team reply with a localStorage time, so it clears on that phone only. That time is set once an opened chat's history has loaded: a failed load leaves the dot on.
- The draft, screenshot and in-flight send are held on `globalThis` (`HeldChat`), because each tab has its own `BottomNav` and switching tabs unmounts the chat. History is one timeline by send time (`historyLines`), so date labels only run forward.
- Closing the chat clears it, deleting nothing: the next opening shows only threads that have moved since (`threadsSince`, a localStorage time).
- New threads, replies and uploads send `SEND_ONCE_HEADER` (see the traps above).
- **Keep `lib/feedback.ts` free of React.** `/api/admin/feedback` imports it, and Next won't build a route handler that imports a module using hooks. The dot's hook is in `lib/feedbackUnread.ts`.
- Account deletion empties the person's screenshot folder, and their rows cascade with the auth user.

## Moderation and account deletion

- **Reporting, blocking and in-app account deletion are App Store requirements** (Apple guidelines 1.2 and 5.1.1(v)). Don't remove them.
- The ••• menu (`components/ContentMenu.tsx`) on feed cards, comments, artist-page reviews, `/r/`, the ratings sheet and profiles files `reports` and `blocks`; `/admin` shows open reports. Any new place that shows someone's words needs it. Blocked people on `/settings` (`components/BlockedPeople.tsx`) lists them with Unblock.
- A block hides logs and comments through the read policies on `logged_shows` and `show_comments` (`private.is_blocked_with`), so it applies only to reads made with the viewer's session. Server pages without one (`/u/<name>`, `/artist/<id>`) still show everything.
- **Blocked words** (`lib/blockedWords.ts`, with a copy in the "Blocked words" SQL block, run by hand: change both). Whole words only. A slur in a review or comment is starred out and the rest posts, because a refused log would sit in the pending queue for good; a name or username is refused. Artist and venue names are never checked.
- `/delete-account` → `lib/accountDeletion.ts` deletes only files in the user's own storage folders, never paths taken from `media_urls`, which a log's owner can point at anyone's file.

## Screens and features

### The dock

- The root layout draws it (`components/AppDock.tsx`), so a new page gets it without asking. Some pages render `BottomNav` themselves (`OWN_DOCK`); `/nimino`, the sign-up steps, the log screen and the style guide have none (`NO_DOCK`).

### First-run tour

- `lib/firstRun.ts` walks a signed-out newcomer from the Feed through a first log; copy is in `lib/firstRunCopy.ts`, anchors are `data-tour` attributes. It is the only welcome: don't add a second first-visit tip.
- It lives in localStorage because it starts before there is an account. `?tour=1` restarts it (even signed in), `?tour=0` ends it, `&guide=` picks the speaker.
- Someone who signs in part way through ends it on their next Feed visit, or the Feed would never ask for location. Not on `/log-show`: the sheet there signs them in just before their first log posts.

### Event nights

- `lib/eventPrompts.ts`, written by hand per venue: on the event's date and the day after, the venue page asks about that night and lists the acts with stars. A tap opens the log with that rating filled in and saving returns there.
- The dock is hidden until an act is rated, then "See your Gigl feed" replaces it (`lib/eventDock.ts`, `EventFeedBar`). The page also hides the server-rendered dock with CSS, so tabs can't be tapped before scripts load.

### Profile song

- One song per profile, on You and `/u/<name>` (`components/ProfileSong.tsx`, `profiles.song` jsonb, run by hand). Without the column it just doesn't show.
- Search is Deezer's keyless API. **Only the track id is kept for playback**, because preview links expire: `/api/songs/preview?id=` redirects to a fresh 30-second one on each tap. Never autoplay. Check Deezer's terms for showing previews before building more on them.

### Leaders (`/leaders`)

- Took Rankings' place in the dock. **Reviewers** (`components/ReviewerBoard.tsx`, `lib/leaders.ts`) ranks people by shows reviewed in words, all-time, everywhere, in a city or at a venue. **Artists & venues** (`components/RatedBoard.tsx`, `lib/rankings.ts`) is artists ranked on performance stars, or venues on venue stars, with 2 or more ratings. `/rankings` redirects to it.
- Reviewer ties share a rank; hearts from other people, then who got there first, only set the order.
- Cities are grouped to a big city within 30 miles (`lib/boardCity.ts`), so Inglewood counts as Los Angeles. Venue pages use the same grouping to pick up shows people logged there that the catalogue doesn't have (setlist.fm).
- The page is rendered without a viewer, then read again with their session, which is what hides blocked people.
- The top three stand on a photo (`components/Stage.tsx`, `public/leaders/stage.jpg`, Unsplash photo-1470229722913-7c0e2dbbafd3). Its `--stage-*` colours are the same in both looks.

### Ratings

- **Stars out of 5.** Each log has performance and venue (1–5), and `lib/rating.ts` averages them (`computeShowScore`, `isRated`). Never display or store a 10-point scale.
- **Crowd is gone** from the log screen and from every score, old logs included, so scores mean the same thing. Older logs still carry `crowd_rating`; nothing reads it into a score.

### Battle Mode

- Behind an `/admin` switch (`app_settings.battle_mode`; a missing row means off), read by `useBattleMode()` (`lib/battleMode.ts`). Off hides the cards and win-loss badges and sends `/battle` to the Feed. Nothing is deleted (`battle_records`, `profiles.battle_mode_unlocked`), so switching it on brings it all back with no deploy.
- Anything new that shows Battle Mode must check `useBattleMode()` too.

## Gigl Wrapped (built, not mounted)

`components/wrapped/` and `lib/wrapped/` turn Spotify Wrapped or Apple Music Replay screenshots into shows. **No screen renders `WrappedFlow` or `WrappedCard` now,** so `?wrapped=` on the Feed does nothing and `/admin`'s "Wrapped popup" switch has no effect.

Still live: the log sheet and guest stash (photo finder), `WrappedStashSync`, `WrappedWelcome` on You, and the `/api/wrapped/*` routes. `/api/wrapped/read` uses Claude, needs `ANTHROPIC_API_KEY` (503 without it) and is open to signed-out callers, so it is rate-limited per address.

Before mounting it again:

- The popup (`app_settings.wrapped_popup`) is meant to be switched on by hand the day Spotify releases Wrapped, and switches itself off after December 31 of that year.
- It reappears each visit until finished (Share or Done, not dismissing or leaving partway); `?wrapped=1` forces it open, and finishing that counts.
- "Shown this visit" is `sessionStorage` keyed by season and user id or `guest`, so signing in shows it again. "Finished" is `gigl_wrapped_done` in localStorage plus `wrapped_done` in auth metadata, so it holds across phones with no SQL.
- Steps: screenshots (or typed names), permission to send screenshots to Anthropic (`AiPermission.tsx`, asked once per browser, required by Apple's guideline 5.1.2(i)), the reading, then one results screen (Coming up and Were you there?).
- Its admin funnel is `site_events` of kind `wrapped`, which needs the constraint in `supabase-schema.sql`.
- **A Top Songs playlist link can't be read, so it's screenshots** (tried and reverted). Spotify's API won't open its own playlists, anyone but the owner sees it empty, and a site can't borrow their sign-in. Sign in with Spotify caps new apps at five users.
- Up to four screenshots are read in one request, so a title on one can take its artist from another. `/api/wrapped/match` matches names to the catalogue, correcting spellings (`editDistance`). The example images have their blur baked in, because iPhones draw CSS `blur()` at low resolution.
- Song titles without artists are looked up (`lib/wrapped/songs.ts`): MusicBrainz for the full credit (one request a second, 503 when pushed), preferring one naming Claude's guess or a top artist, then Deezer popularity as a tie-break.
- Signed-out people do the whole flow; choices, several logs included, wait in localStorage (`lib/wrapped/stash.ts`) until `flushStash()` writes them after sign-up, and those saves get no text consent.
- Kept artists live in auth metadata (`wrapped_artists`). The "Your Wrapped" card counts those artists logged, saved and followed; it reads them with `getUser()`, since the session's copy can be an hour old. Its "Open" (`/feed?wrapped=open`) goes straight to results. `scripts/backfill-wrapped-artists.mjs` is dry by default (`--apply` writes).

## Design system

**Mojave design, in two palettes.** Every colour is a CSS variable (`app/globals.css`, read by `tailwind.config.js`), and `<html data-theme="light|dark">` is the whole switch. Light is tan paper and burnt sienna; dark is brown-black, bone text and earthy clay.

Shapes are the same in both: Fraunces headlines, Instrument Sans body, Alfa Slab big numbers, Courier Prime labels; pill buttons and chips in sentence case; marker-tab `Segmented`; tan-tape `DateTag`; soft shadows, not hard offset ones; hairline borders; film grain.

- **Read [DESIGN.md](DESIGN.md) before creating or changing any UI,** then check `components/ui.tsx` for the current recipes. Where the doc and the code differ, the code wins.
- `/admin`'s "Look of the app" sets `app_settings.theme` for everyone (light when the row is missing; a new phone paints dark until it is read). `ThemeSync` applies it, and a script in `app/layout.tsx` sets the last-seen look before first paint.
- **Never hard-code a colour in a component.** Use the tokens (`paper`, `cream`, `ink`, `accent`, `terra`, `danger`, `tape`, `scrim`), or it will be wrong in one palette. Text on an accent button is `text-cream`; an overlay on a photo is `bg-black/70` with `text-white`.
- `/design` (`app/design/DesignPreview.tsx`) renders the patterns with sample data, in local dev and previews only.

### How to apply it

- **Build from the shared pieces, not raw classes:** `components/ui.tsx` (`Card`, `Label`, `Chip`, `Stars`, `ArtistPhoto`, `PersonPhoto`, `Place`, `DateTag`, `Segmented`, `BackHeader`, the `btn*` recipes), `AppHeader`, `BottomNav`, `Logo`. `DESIGN.md` section 4 maps patterns to components.
- Raw classes use the Tailwind tokens: colours `paper`, `cream`, `cream-alt`, `ink`, `ink-muted`, `ink-faint`, `accent`, `accent-hover`, `accent-light`, `terra`, `terra-light`, `star`, `tape`, `tape-ink`, `danger`, `scrim`.
- Also `font-display` / `font-sans` / `font-slab` / `font-mono`, `rounded-card`, `shadow-riso` / `shadow-riso-lg`. Tint with opacity modifiers (`bg-accent/10`), not new hex values.
- **Don't pass a conflicting class to a component that already sets it** (a text colour to `Label`, a size to `Logo`). Tailwind doesn't let the later class win reliably. Use the prop (`tone`, `size`), or add one.
- Icons come from `lucide-react`.
- **A rating is only ever shown as stars.** Use `Stars`. No numeric scores or tier words. Two exceptions: Leaders' Artists & venues lists show one star and a number (★ 4.7), since averages a tenth apart decide the order; and while someone taps stars, a tape sticker names that star (`RATING_WORDS`, `StarRatingRow`), never next to a saved rating. The unlinked legacy `/rank` page still shows Elo numbers.
- **Photos:** artist photos go to `ArtistPhoto` from `useArtistImages` (client) or `getArtistImages` (server), profile photos to `PersonPhoto` from `profiles.avatar_url`. Anything without one shows the placeholder. "Where the photos come from" in `DESIGN.md` explains the sources.
- Features marked *(mockup)* in `DESIGN.md` (some filter chips, the gig map, streaks, goals, milestone callouts) exist only in the style guide. Don't build them without asking.
- Highlight tags are off the log screen, but a log keeps the ones it has: they show on Feed cards and can be edited from the pencil in You's Ranked view.
- **Festival theming is not carried forward.** Ignore festival-specific screens and themes when designing. No screen uses `lib/theme.ts`: `FestivalThemeProvider` in `app/layout.tsx` is the only thing left touching those themes.
