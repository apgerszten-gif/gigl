# Texts and QR codes

## Review texts

The day after a saved show, its owner can get one text asking them to rate it. It goes through Prelude Notify (`lib/prelude.ts`), the same provider as sign-up codes. The logic is in `lib/reviewTexts.ts`, run by `/api/cron/review-texts`.

### When

`vercel.json` runs the job at `0 20 * * *`: 20:00 UTC, which is 12:00 Pacific in standard time and 13:00 in daylight time. Vercel Cron runs on UTC only. The consent line says "the morning after", but the send is around midday.

The route sends when `/admin` says Live and the call has no `?dry=1`, whether Vercel Cron (`CRON_SECRET`) or a signed-in admin makes it.

### Who gets one

A saved show (`saved_shows`) qualifies when all of these hold:

- its date is yesterday or the day before (UTC dates), so one missed run still catches up
- it was saved with consent (`text_opt_in_at`)
- it has not been texted, dismissed or logged
- its owner has no `profiles.review_texts_off_at`
- it was not probably cancelled: a Ticketmaster row last seen more than 3 days before its date

The account also needs a phone number. Email and Google accounts without one are counted as "no number", but only on a sending run. Someone with several due shows gets one text, naming the most recent and "+N more".

One exception: the nimino show of Dec 18 2026 is texted even if already logged, because its landing page takes a rating before sign-up, and that rating is a log. It links to `/nimino`. This only affects runs on Dec 19 and 20.

Two gaps to know about:

- The job goes by the date on the saved row, not the catalogue's. A rescheduled show's row only moves when its owner's saved shows load (`loadSavedShows`), so someone who hasn't opened them can be asked about the old date.
- The logged-show, catalogue and profile lookups don't check for errors. If one fails, its filter is silently skipped.

### Consent

`saveShow(userId, show, textOptIn)` in `lib/savedShows.ts` records consent per save. The line that tells people is `components/TextReminderNote.tsx`: a save means a text, rates may apply, reply STOP to opt out. It is hidden for signed-in accounts with no phone. It is shown:

- on the Upcoming tab, under the list and under search results
- under "Coming up" in the Feed's search
- on artist and venue pages
- on an invite page (`/i/<token>`)
- on a public profile's "Going to" list, when joining is offered
- under both buttons on `/nimino` (see the show-night exception below)

Saves made in the Wrapped flow pass `false`, show no line and aren't texted. Because the save is an upsert, `false` also clears consent already recorded for that show. Any new Save button must either show the line or pass `false`.

### The message

The wording is a template in Prelude's dashboard, not in code. It takes exactly two variables, no more and no fewer:

- `artist`: the artist, or "Artist (+N more)"
- `link`: the `/t/<code>` link (`/nimino` for that show; `/feed` if no code can be made)

The template is meant to fit one SMS segment, which is why the link is short.

### The /admin switch

"Review texts" on `/admin` sets `review_texts_mode` in `app_settings`:

- **Off** (also when the row is missing): nothing sends. The job still works out who is due and saves a report.
- **Live**: sends, but only if `PRELUDE_API_KEY` and `PRELUDE_REVIEW_TEMPLATE_ID` are both set.

"Check now (sends nothing)" does a dry run. It overwrites the saved report (`review_texts_report`), including the numbers from the last real send.

The switch and report are in the database that local dev and previews share with production, so changing them there changes the real ones.

### What stops a second text

- `review_texted_at` is stamped on every show the text covered, and stamped shows are skipped.
- A person gets at most one text per run.
- A send Prelude refuses is not stamped, so the next run retries while the show is still in the two-day window.
- A network error from the Prelude call isn't caught: the run stops there, the rest aren't texted that run and no report is saved.
- The stamp is written after the send and its error is not checked. If it fails, the next run can send again. Don't rely on the `correlation_id` sent to Prelude to prevent that; the code only uses `review_texted_at`.

### Stopping them

A STOP reply is learned on the next send: Prelude answers `unsubscribed`, and the job sets `review_texts_off_at`.

There is no in-app switch, so turning texts back on means clearing that column by hand (and checking Prelude's own opt-out list). The comment in `TextReminderNote.tsx` and the schema comment still mention a switch on You; it was removed.

### Switching texts on

1. In the Supabase SQL editor, run the "Review texts" block of `supabase-schema.sql`. The `saved_shows`, `app_settings` and `profiles` tables must already exist.
2. In Prelude, set up the template with the variables `artist` and `link`, and get it registered with carriers.
3. In Vercel, set `PRELUDE_API_KEY` and `PRELUDE_REVIEW_TEMPLATE_ID`, and check `CRON_SECRET` (without it the cron call is refused) and `SUPABASE_SERVICE_ROLE_KEY` are set. Redeploy so the running site has them.
4. On `/admin`, press "Check now" and read the Due count and any error. It never calls Prelude, and Due (people, not shows) still includes anyone with no number or an unrecorded STOP.
5. Switch to Live. The next 20:00 UTC run sends.

The switch saves even if step 1 was skipped; the run then reports a `saved_shows` error.

## The /t/ short link

`/t/<code>` (`app/t/[code]/route.ts`) opens the rating screen (`/log-show`) for one saved show. The code is that row's UUID packed into 22 characters (`lib/reviewLink.ts`). Anyone holding the link can see that show's artist, venue, date and picture. A bad code, a missing or dismissed show, or a failed lookup redirects to `/feed`.

**It answers with a page, not a redirect, so keep it that way.** Messages draws its preview card from the page the link opens. It follows server redirects but runs no script and follows no meta redirect, so a 307 would give the site's generic card. The page carries the card tags and a script moves the person on (`lib/reviewPreview.ts`).

The card reads "Rate the <artist> show", with venue and date, over the saved photo or else the artist's. Ticketmaster's small crop is swapped for the 2048px cut of the same picture, because Messages wants at least 900px.

## QR codes

| Route | Printed on | Tag |
|---|---|---|
| `/qr` | the original code (stickers, flyers) | `qr` |
| `/qr/tee` | T-shirts | `tee` |
| `/qr/car` | cards left on parked cars | `car` |

Each redirects to `/feed?src=<tag>` (`lib/qrScan.ts`). The dated overrides in that file (a venue page, then `/nimino`) ended by Dec 20 2026. The redirect stays on the host that answered, except from the old address, which goes to `www.gigl.space`.

The first codes encode the bare `gigl-review.vercel.app`, which can't be changed once printed. `next.config.js` rewrites that root to `/qr` and forwards its other pages to `www.gigl.space`. `/api` is left alone because a POST can't reliably follow a redirect (the config's comment cites a Twilio webhook, whose route has since been removed); `/_next` is left alone for old tabs.

Keep the forwards temporary (307) so phones don't cache them. Keep the old host in `COUNTED_HOSTS` (read by `isCountedHost`, `lib/visitor.ts`), or scans of the first codes stop counting.

### How scans are counted

- A scan is a `site_events` row (read by `/admin` through `lib/adminStatsBuild.ts`, and in the SQL editor through the `analytics` views in `supabase-schema.sql`) of kind `scan`, written on the server before any page loads, so it includes phones that gave up before the feed appeared.
- A random id in the `gigl_scanner` cookie tells a repeat scan from a new phone.
- Not counted: link-preview bots and `curl`/`wget` (by user agent), local dev and preview hosts (they share the production database), and any deployment without `SUPABASE_SERVICE_ROLE_KEY`.
- The redirect waits at most one second for the write.

A visit (`/api/visits`, once per tab) takes its source from `?src=`, otherwise `share` for a `/u/` page or `direct`. `?src=` is then removed from the address so a copied link isn't credited. The first source a browser arrives by is stored and put on the account at sign-up as `signup_source`. Google sign-in does not pass it. Scan ids and visit ids differ, so one scan can't be followed into a visit.

`/admin` shows scans, phones, visitors and sign-ups per code. The `analytics` SQL views count only `qr` as "from QR", not `tee` or `car`.

## The /nimino page

The landing page for the nimino show (Dec 18 2026). The show has passed: the page still works and still shows the consent line, but no text will follow, since the job only picks shows dated yesterday or the day before.

The visitor gives Performance and Venue stars, both required, then goes to `/auth`. The rating is kept as a guest draft that becomes a log once there is an account. The show is also stashed and saved with text consent if the account has a phone (`lib/pendingLogs.ts`). The feed cards on the page are samples.

On the Feed, your own nimino log that is still only the two stars carries a "Finish rating nimino" prompt (`components/FinishNiminoPrompt.tsx`).

**It can overwrite a log.** The draft is upserted on user and show, with no review or media. Someone who already logged the show and then rates it here, signed in or after signing in, loses that review and those photos or videos. Its review text (due Dec 19 or 20) links here even if they've logged it.

**Show night:** when the visitor's own date is Dec 18 2026, the consent line under each button is replaced by a "Click here if the show is still going on..." link offering a reminder text tomorrow. It saves the show with no rating and goes to sign-up.

The link preview for `/nimino` is set in `app/nimino/layout.tsx`, since the page is a client component.

## Other texting

- **Sign-in codes:** `components/PhoneCodeForm.tsx` calls Supabase phone auth. Supabase's Send SMS hook, set in its dashboard, delivers through Prelude. The form takes US and Canadian numbers only. `/admin` shows how many of today's new numbers entered their code. If codes stop arriving, it can switch sign-up to email; accounts made that way have no number, so get no review texts.
- **SMS show scoring (Twilio):** removed, and nothing imports `lib/twilio.ts` now. Don't build on what is left of it.
- **"Text this show", "Text your take" and invites** send nothing from Gigl; they hand a link to the person's own phone.
