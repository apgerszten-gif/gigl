# Texts and QR codes

## Review texts

The day after a saved show, its owner can get one text asking them to rate it. **A person sends it, from their own phone:** Gigl works out who is due and writes the message, and an admin goes down the list on `/admin/texts` tapping Text, which opens Messages filled in. Nothing in the code sends one. The logic is in `lib/reviewTexts.ts`, served by `/api/admin/review-texts`.

Prelude Notify used to send these from a daily job (removed Dec 2026, in the git history before then). It never went live: a template needs registering with carriers, which wasn't worth it for a few texts a week.

### Who is on the list

A saved show (`saved_shows`) qualifies when all of these hold:

- its date is one of the last three nights, in Pacific time, so a missed day still catches up
- it was saved with consent (`text_opt_in_at`)
- it has not been texted, skipped, dismissed or logged
- its owner has a phone number and no `profiles.review_texts_off_at`
- the catalogue has the same date for it. A rescheduled show isn't asked about until its owner opens the app, which is what moves the saved row (`loadSavedShows`) and the date its link logs
- it was not cancelled: a Ticketmaster show whose catalogue row is gone (the syncs delete ones marked cancelled), or was last seen more than 3 days before its date

Numbers come from `admin_users()`, since auth is the only place they are kept. If any of these lookups fails the page shows an error, never a list with a check missing.

Someone with several due shows is on the list once. Their text is about the most recent, and sending it settles them all.

### Consent

`saveShow(userId, show, textOptIn)` in `lib/savedShows.ts` records consent per save. The line that tells people is `components/TextReminderNote.tsx`: a save means a text after the show, rates may apply, reply STOP to opt out. It is hidden for signed-in accounts with no phone. It is shown:

- on the Upcoming tab, under the list and under search results
- under "Coming up" in the Feed's search
- on artist and venue pages
- on an invite page (`/i/<token>`)
- on a public profile's "Going to" list, when joining is offered
- under both buttons on `/nimino` (see the show-night exception below)

Saves made in the Wrapped flow pass `false`, show no line and aren't texted. Because the save is an upsert, `false` also clears consent already recorded for that show. Any new Save button must either show the line or pass `false`.

### The message

"Hey Sam, it's Alex from Gigl. How was Geese last night? Rate it here: <link>"

- The link is the show's `/t/<code>`.
- The sender is the first name on the signed-in admin's profile.
- The greeting drops the name when the profile doesn't give one (none set, the same as the username, or not letters).
- An older night is named by its day: "on Thursday".

### Marking them texted

- The page can't see whether the message was sent, so tapping Text is what stamps `review_texted_at`, on every show the text covers. Undo clears it.
- Who was texted is also kept in the phone's localStorage until it's saved, so a page iOS reloads doesn't offer them again.
- A list over ten minutes old is hidden until it reloads, so nobody is sent yesterday's "last night".
- The save goes out inside the tap, with `keepalive`, because Messages then takes over and the page sleeps. Don't put an `await` in front of it.
- **Skip this show** sets `review_texted_at` to 1970-01-01, which means settled without a text. Only that show is settled.
- Texted lists the last seven days, so a late STOP can be acted on.

### Stopping them

A STOP reply lands on the phone of whoever sent the text. They tap ••• beside the person, then **Don't text again**, which sets `review_texts_off_at`. Nothing does this automatically. People can also turn the texts off, or back on, themselves with "How was it?" on `/settings`, which sets or clears the same column.

There is no in-app switch, so turning texts back on means clearing that column by hand.

### The database is shared

Local dev and previews use the production database, so marking someone there takes them off the real list.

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

The landing page for the nimino show (Dec 18 2026). The show has passed: the page still works and still shows the consent line, but no text will follow, since the list only has the last three nights.

The visitor gives Performance and Venue stars, both required, then goes to `/auth`. The rating is kept as a guest draft that becomes a log once there is an account. The show is also stashed and saved with text consent if the account has a phone (`lib/pendingLogs.ts`). The feed cards on the page are samples.

On the Feed, your own nimino log that is still only the two stars carries a "Finish rating nimino" prompt (`components/FinishNiminoPrompt.tsx`).

**It replaces the stars on an existing log.** The draft is upserted on user and show with no review or media, and blank fields are left out, so someone who already logged the show keeps their words and photos.

**Show night:** when the visitor's own date is Dec 18 2026, the consent line under each button is replaced by a "Click here if the show is still going on..." link offering a reminder text tomorrow. It saves the show with no rating and goes to sign-up.

The link preview for `/nimino` is set in `app/nimino/layout.tsx`, since the page is a client component.

## Other texting

- **Sign-in codes:** `components/PhoneCodeForm.tsx` calls Supabase phone auth. Supabase's Send SMS hook, set in its dashboard, delivers through Prelude. The form takes US and Canadian numbers only. `/admin` shows how many of today's new numbers entered their code. If codes stop arriving, it can switch sign-up to email; accounts made that way have no number, so get no review texts.
- **SMS show scoring (Twilio):** removed, and nothing imports `lib/twilio.ts` now. Don't build on what is left of it.
- **"Text this show", "Text your take" and invites** send nothing from Gigl; they hand a link to the person's own phone.
