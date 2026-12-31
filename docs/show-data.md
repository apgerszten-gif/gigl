# Show data

Where shows, venues, artists and artist photos come from, how the nightly jobs work, and what has gone wrong before.

What may still be missing from the catalogue is ranked in [show-coverage-audit.md](show-coverage-audit.md). Measured numbers below are snapshots, not limits.

## Sources

| Source | Kept in `shows`? | `source` | Id |
|---|---|---|---|
| Ticketmaster Discovery | yes | `ticketmaster` | `tm-<event id>` |
| Venues' own websites | yes, when switched live | `venue` | `venue-<venue id>-<date>-<act>` |
| Festival lineup files | yes, never pruned | `user` | `<file id>-<artist slug>`, plus `-<date>` if the act plays two days |
| Hand-added (`/add-show`) | yes, never pruned | `user` | `user-<uuid>` |
| setlist.fm | **never** | none | `setlistfm-<artist>-<venue id>-<date>` |

There is no artist table and no venue table. Both are names on show rows and logs.

## Scheduled jobs

Times are UTC, set in `vercel.json`. Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. `sync-venues` also accepts a signed-in admin.

| Time | Route under `/api/cron/` | Does |
|---|---|---|
| 09:00 | `sync-shows` | Ticketmaster music events for the main metros, then pruning and artist photos |
| 09:30 | `sync-unclassified` | Concerts Ticketmaster filed under no category |
| 10:00 | `sync-venues` | Venues' own websites |
| 10:30 | `sync-sweep` | Extra cities, and whole states and provinces |

The other cron there (admin snapshot) isn't about show data.

Variables: `CRON_SECRET`, `TICKETMASTER_API_KEY`, `SETLISTFM_API_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.

## The catalogue is a capture

**Ticketmaster has no past events.** A past date range returns nothing. The syncs bank shows while they are upcoming, and the rows age in place.

So a missed run is a permanent hole, not a stale day: a show that wasn't captured before it happened can't be fetched from Ticketmaster afterwards. Search has no live Ticketmaster fallback, because it could only return shows that haven't happened.

### Windows (`lib/dates.ts`, `lib/shows/repository.ts`)

- The Log screen (`/log`) lists nothing until something is typed. `/api/shows/search` still has a blank-query browse mode (past 7 days, `PAST_WINDOW_DAYS`, newest first, 20 rows), which the Log screen no longer calls.
- Typed search: back as far as the catalogue keeps, 366 days, newest first, at most 20 rows.
- Upcoming (`/api/shows/search?when=upcoming`): up to 365 days ahead, soonest first, 50 a page. `next` counts database rows, not shows returned, because Near me and word matching trim rows after the read.
- Following view: unpaged, at most 40 artists and 40 venues. Exact names: two reads per artist (headliner and support), one per venue, 200 rows each. Follows are names, not ids (`artist_venue_follows`, SQL in `supabase-schema.sql`, run by hand).

The server's "today" is UTC, which on a US evening is already tomorrow. The Log screen sends the phone's `today` (clamped to UTC today or yesterday) so tonight's shows aren't buried under tomorrow's. Upcoming's `from` may likewise sit one day behind.

### Pruning (`prunePastShows`, run by `sync-shows`)

- A row is deleted only when its date is more than 366 days old (`RETAIN_DAYS`), never the morning after: people come back to look up older shows, and these rows are the only history there is.
- Never `source = 'user'`: a hand-typed show can't be re-fetched.
- Never a row someone has logged. Otherwise a late logger finds the same show under another id and its reviews split. If the logs can't be read, nothing is deleted.
- Never a future row. It is the advance capture of a show about to happen.

## Ticketmaster: the main sync

Code: `app/api/cron/sync-shows`, `lib/ticketmaster.ts`, `lib/shows/cities.ts`.

### Cities

- `SYNC_CITIES` has 148 metros. Canadian ones need `countryCode: 'CA'`: under the default US code they return nothing.
- The later entries were picked by event count, and their `lat`/`lng` are the median of real venue coordinates. The first group uses city-centre points.
- A venue with no coordinates gets its metro's point. Parse coordinates explicitly: an empty string becomes 0 with `Number()`, a valid-looking place off Africa.

### Every city is asked twice

By name (`city` + `stateCode`) and by 25-mile radius. Neither contains the other: measured, the radius pass found 5,848 events the name pass missed (surrounding towns), and the name pass 1,223 the radius pass missed (venues listed without coordinates). Ids remove the overlap.

### The 1,000-result cap

Ticketmaster will not page past 1,000 results for one query and says nothing when it truncates. Measured, one query per city lost 2,951 events in three metros alone.

- When page 0 reports more than 1,000, the sync re-asks in 12 month windows plus a tail to five years out.
- A window still over the cap is halved by days (`splitWindow`). A single day over it is counted as `cappedSlices`; watch that number.
- Anything new that queries in bulk needs the same treatment. The symptom is a suspiciously round result count.

### Timing

- `maxDuration` is 300 s. Run serially, 148 cities measured 292 s, because Ticketmaster takes about 850 ms to answer.
- So 6 requests run at once behind one gate that starts them 300 ms apart (250 ms still drew a 429). Concurrency overlaps the waiting without raising the rate.
- A measured fetch was 217 s and 716 requests. Fetching stops at 240 s so the upsert still runs: a function killed first writes nothing.
- The starting city rotates nightly, so a short run doesn't drop the same cities every time.
- Re-time before adding cities, windows or another provider. The daily quota (5,000) is not the constraint: an extra city costs at least four requests a night across this job and `sync-unclassified`.

### Failures and cancellations

- 429, 5xx and no answer are retried up to three times. Each event request times out at 20 s.
- A query returning zero events is logged in `emptyProbes`: a city name Ticketmaster spells differently fails silently.
- Events marked cancelled are not stored, and an earlier Ticketmaster row is deleted. Postponed and rescheduled events are kept.
- The syncs never delete an event just for missing from a night's results. Saved-show reminders and review texts do read staleness (see the sweep).
- Attraction order is not a billing order: the first is taken as headliner, the rest as support.

## Ticketmaster: uncategorised concerts

`classificationName=music` never returns events in the "Undefined" segment, and real concerts sit there, often from partner ticketing. `sync-unclassified` asks for that segment in every `SYNC_CITIES` entry, by name and radius. It is a separate run because `sync-shows` has no time to spare.

It reads only two pages (400 events, soonest first) per query and doesn't split by month, so a very large city reaches only a few months ahead.

An event is kept only when:

- its venue (name, city, state) already has Ticketmaster rows,
- its title doesn't read as something else (`NOT_A_SHOW`),
- and the room's name doesn't either (`NOT_A_ROOM`).

Comedy clubs are the trap: they list the odd music night, so they pass the venue test. Before `NOT_A_ROOM`, two of them were nearly half of what two large metros kept. A music room whose name trips the rule goes in `MUSIC_ROOM_EXCEPTIONS`.

## Ticketmaster: the sweep

`sync-sweep` reaches what the metros can't:

- `EXTRA_CITIES` (46 markets and destinations), by name and radius every night.
- A third of `SWEEP_REGIONS` (US states and Canadian provinces) each night, by `stateCode` alone. This also catches venues listed without coordinates.

Why it is built this way:

- The extra cities are not in `SYNC_CITIES` because they would push `sync-shows` past its fetch deadline.
- **Keep the rotation at three nights.** Saved-show reminders and review texts treat a `tm-` row not seen for more than 3 days before its date as cancelled (`CANCELLED_AFTER_DAYS`, set separately in `lib/savedShows.ts` and `lib/reviewTexts.ts`), so a slower rotation would flag real shows.
- It never overwrites a row another job stored. Those may carry a metro point the sweep would null until the next 09:00 run.
- State-query rows get no fallback coordinates and a `metro` of `State sweep XX`.
- The extra cities' centres are civic centres and their spellings unchecked against Ticketmaster's: watch `emptyProbes`.

It writes (and removes cancelled rows) only when `app_settings.state_sweep_mode` is `"live"` (dry when missing; the SQL is in `lib/shows/sweepSettings.ts`). Every run saves `state_sweep_report`: how many new events it would add or added (`newToCatalogue`, by state in `newByRegion`), how many it left out as not music (`newNotMusic`) or already read off the venue's own site (`newFromVenues`), and a sample. A dry run on 2026-12-30 took 60 s; check `durationMs` and `deadlineHit` before adding to it. Fetching stops at 200 s, and the extra cities are queued last, so they are what a slow night drops.

## Run records and health

`sync-shows`, `sync-unclassified` and `sync-sweep` write `app_settings['sync_status_<job>']` (`lib/shows/syncStatus.ts`): `startedAt` before any work, then `finishedAt` and a summary. A start with no finish is a run killed at `maxDuration`.

`/api/health/sync` answers 503 when any of the three has no finished run in the last 36 hours, for a free uptime monitor. It has no grace period, so it also answers 503 while a job is running.

`sync-shows` records `fetchMs` and `upsertMs`; read the 300 s margin from those. The venue sync saves a report at the end but no start record, and isn't in the health check.

`scripts/measure-coverage.mjs` (read-only) measures catalogue gaps.

## Venue websites

Code: `lib/venues/`. The list (`list.ts`) covers independent rooms and promoters, at least ten per city, in the 20 most populous US cities.

- Reads The Events Calendar's WordPress API, Squarespace event collections, schema.org Event JSON-LD and linked `.ics` feeds. Two more come from page markup: Squarespace's event list (its robots.txt now closes the `?format=json` address) and the `tessera-show-card` ticketing plugin (Lodge Room).
- With under four events on the listed page, it tries up to two same-site "Calendar" or "Shows" links, one hop, and keeps the fullest page.
- Still under four, it opens the event pages the calendar links to and reads each one's JSON-LD: at most 30 a night per site (the 12 soonest, then a stretch of the rest that moves on daily), giving up after three with nothing in them or 75 s on one site.
- **Openers.** A venue marked `lineups: true` (Framework, which books Reframe) has only titles in its calendar, so each upcoming event's page is opened for its lineup. If that page fails, the event is left out for the night, so stored openers aren't blanked. Framework takes pages down after the night, so past shows can't be filled in.
- A calendar page that fails to load is reported as an error, not "No events". A listed address that doesn't answer is retried with or without `www`.
- A WordPress site is tried at `/wp-json/tribe/events/v1/` even with no plugin markup, since custom themes can hide it.
- It can't read calendars a ticketing widget draws in the browser (DICE, See Tickets, Eventbrite embeds). Those venues report "No events".
- WordPress and Squarespace also answer for the past, so those venues arrive with up to a year of history.
- **Promoters can stand in for rooms** (`promoter: true`). Some rooms sell only on DICE and have no site, so the promoter's calendar is the only source. Each listing keeps its own venue and city, and is de-duplicated room by room.
- It obeys robots.txt, names itself `GiglBot`, and makes one request at a time per site, 1 s apart or the site's `Crawl-delay` if longer (10 s at most).
- A cancelled or postponed listing is skipped, but a row already stored for it is not deleted.

It writes only when `/admin` says Live (`app_settings.venue_sync_mode`, dry when missing). Every run saves a per-venue report, shown at `/admin/venues`. "Run now" on `/admin` runs it on demand. It is a separate job so a slow venue site can't cost the Ticketmaster catalogue a night.

## setlist.fm: older shows

Code: `lib/setlistfm.ts`. It covers the past five years, live.

### Terms that shape the code

- Non-commercial use only. Commercial use needs a licence from setlist.fm first.
- A followable "via setlist.fm" credit wherever its data appears.
- No copies beyond short-term caching. Results are never written to `shows`. A show reaches the database only inside someone's own log, which carries its own artist, venue and date.

### Search (`/api/shows/past`)

- The exact artist is settled first, because setlist.fm's name matching is loose enough to return unrelated acts ahead of the one typed.
- A query naming no artist is tried as artist + venue. A handful of results (under 10, nothing more to page) also tries the query as a venue, since a band's name can also be a famous room.
- Each load reads up to five pages (`PAGES_PER_LOAD`, also used by the photo finder's city-night lookup) per matching artist (two acts can share a name) and returns a cursor (`a:<page>` or `v:<page>`) for "Show earlier shows". Five is deliberate: a touring act's newest pages are mostly shows the catalogue already has, and at two the one wanted stayed out of sight. So the day holds at most about 280 full loads.
- A year typed in the search uses setlist.fm's own year filter. Month and day words only narrow what has already been loaded.

### Setlists

Fetched only when someone taps "See the setlist" (`/api/setlist`), never on page view, since every artist page would otherwise spend quota. Searched by artist and date, with the bare headliner as a fallback; only acts named like the log's are kept, and venue, then city, breaks ties.

Nothing is stored. Answers, "none" included, are cached 6 hours in memory (1 hour for a show from the last 3 days, while fans are still adding it) and 1 hour at the CDN. The panel credits and links that setlist's page.

### Quota

The key allows 2 requests a second and 1,440 a day, shared by the whole app. Requests are spaced 550 ms per server instance, with one retry after a 429. Reading five years up front would burn the quota on one busy act. Search answers are kept 6 hours in memory, ahead of the request gate, and Next's Data Cache shares successful ones across instances.

Also spending it:

- Artist and venue pages (`/artists`, `/venues`): on arrival when they have fewer than five past shows, and on a tap of "Look for older shows" or "Show earlier shows".
- Wrapped (`/api/wrapped/earlier`): up to 8 artists, 3 loads each.
- The photo finder (below).
- Placing a logged setlist.fm show (below).

If "More shows" goes quiet, look for `[setlistfm] ... HTTP 429` in the logs. Test searches fired back to back from a script will earn 429s.

## Where a logged show was

`locateShow()` in `lib/shows/locate.ts` (`/api/shows/locate`) works out `logged_shows.city`/`lat`/`lng` from the show's id, at venue or city level, for the Feed's "Closest to me" sort. The columns are added by SQL in `supabase-schema.sql`.

- A catalogue row gives its own coordinates, or its city's; a `lib/festivals.ts` set gives the festival's city.
- A setlist.fm show costs one `/venue/<id>` request. That city and point are saved on that log only.
- `lib/pendingLogs.ts` saves it after a log syncs, best-effort and outside the log payload. `scripts/backfill-log-places.mjs` fills older logs; it only touches logs with no `lat`, so it can be re-run.

## Festival lineups

No feed has the sets. Ticketmaster lists a festival as one event named after itself, under a category the syncs don't ask for. setlist.fm has only sets a fan logged (5 of 36 at one sampled festival).

- One JSON file per edition (per weekend if played twice) in `scripts/festivals/`.
- Import with `node scripts/import-festival.mjs <files>`; add `--dry-run` first. Rows are `source = 'user'`, so never pruned.
- Re-running corrects in place but does not delete an artist removed from the file.
- Set `lat`/`lng`, or the sets are invisible to Near me. Check spellings, since search matches the text as stored.
- `scripts/build-festival-lineups.mjs` rebuilds the Coachella, Lollapalooza and Outside Lands files (Coachella from Wikipedia's day tables, the other two from `lib/festivals.ts`); other lineups are typed from published set times. A lineup with no day split (ACL on Wikipedia) isn't imported: a set on the wrong day is worse than none.

`/api/shows/festival` serves whole lineups, future days included, from a whitelist that is currently empty.

## Hand-added shows

`/api/shows/submit` needs a signed-in user and `SUPABASE_SERVICE_ROLE_KEY` (503 without it). `shows` has no client insert policy on purpose, so the checks can't be skipped through PostgREST. In local dev it doesn't work unless you add the key.

- Artist and venue spellings are matched to existing ones (differences of case and spacing only; an accent difference isn't matched, and a name with a comma or brackets may not be). A city's spelling is generally not corrected.
- Future dates are refused.
- A show on the same date (and state, if given) with the same headliner or support act is refused as already listed.
- Coordinates come from another show at that venue, else from the first city match (a name prefix, so it can be the wrong city), else none.
- Deleting the submitter's account keeps the show (`on delete set null`).

## Matching and de-duplication

Rows are unique by id only. Nothing stops the same show existing under two ids.

- Ticketmaster: the same event from overlapping metros collapses by id.
- Venue sync: drops a show another source already has (same state, a distinctive word of the venue name, date and act), so one show isn't split across two ids. Across venue sites, one act per date and state is kept. Nothing retires a venue row if Ticketmaster lists the show later.
- setlist.fm results: hidden when the catalogue's matches for the same search have the same act on that date. Letters and digits only, and one name may be the start of the other. Artist and venue pages also drop any date they already list.
- Wrapped results: rows with the same act, venue and date are collapsed. Catalogue search lists don't do this.
- `/artists` and `/venues` match names exactly, ignoring case, so a respelled artist is a different page. Support acts match by exact array value, and names with commas, braces, double quotes or backslashes match only as headliner. (`/artist/<id>` is something else: one show's reviews.)
- Typed search: each word must match artist, venue, city, state or date, then `nameTermsMatch` tightens it and ignores tribute acts. It tries missing apostrophes. It is not accent-insensitive. "LA", "NYC" and "SF" (`CITY_NICKNAMES`) mean those cities, and "New Year's Eve" and "NYE" mean December 31.
- Support-act search needs `support_text` (SQL in `supabase-schema.sql`, run by hand). Only past search uses it, matching the whole phrase; Upcoming's word search does not.

## Near me, typed cities and "Elsewhere"

- A bounding box on `lat`/`lng`, then a real distance check (`lib/geo.ts`). Not PostGIS.
- Rows without coordinates never appear, and there is no Ticketmaster fallback.
- The Log and Upcoming screens round the browser's position to 2 decimals in the search URL; the unmounted Wrapped flow posts it unrounded. The search routes don't store it.
- `lib/useNearby.ts` remembers the position in localStorage, one answer shared by the pages that use it. `passive: true` never prompts; the Log screen uses it, so Near me is on there if a position was already shared.
- A typed city (`components/CityPicker.tsx`, `/api/shows/cities`; picked on Upcoming, and artist and venue pages use the remembered city too) is resolved by `lib/shows/towns.ts` (no geocoder), then filtered the same way: places with shows first, then `townList.json`, every US and Canadian town of over 5,000 people (GeoNames, CC BY 4.0, credited in the Terms; `scripts/build-town-list.mjs` rebuilds it). It is server only, and only centres a search. Placing a log or a hand-added show stays with `findCities`, because a loose match there would be saved.
- An upcoming search that finds nothing but names a town answers with the shows around it (`around` in `/api/shows/search`), the one nearest the searcher when several share the name.
- The search routes also return matches outside the radius as `elsewhere` (at most 8 from the catalogue, plus setlist.fm's from pages already read). **No screen shows them now**, so with Near me on, the Log screen hides an out-of-town show.

## Music only

The catalogue holds live music. Ticketmaster's music search and venues' own calendars also carry comedy, theatre, dance, sport, attractions and ticket add-ons, which are kept out (`lib/shows/nonMusic.ts`).

- `nonMusicTitles.json` is a list of titles read one by one in December 2026, grouped by why. A `title|venue|city` entry is for a name that is something else elsewhere (a ballet and a band can share one). Matching is exact, ignoring case and spacing. When in doubt a title was left in.
- A row whose support acts include a musician named in `MUSIC_GUESTS` is kept: listings are filed under the headliner, and some are mixed bills.
- A live `sync-venues` run deletes catalogue rows on that list (`removeListedNonMusic()`), never rows added by hand. **Adding a title to the list deletes its rows the next night**, past ones too.
- New listings are not written if they are on the list, match a short rule for comedy, bingo and seat add-ons, or if Ticketmaster files the headliner as comedy, magic or sport and no act on the bill as music. A row already stored is still refreshed unless its title is listed. Anything else new gets in until someone adds it to the list.
- Hand-added shows are not checked.

## Genre and ticket links

Both are columns on `shows` added by hand (SQL in `supabase-schema.sql`). Rows fill in as syncs next see them.

- `genre`: one of eleven ids (`electronic`, `hip-hop`, `rock`, `indie-alt`, `pop`, `latin`, `rnb-soul`, `country-folk`, `jazz-blues`, `classical`, `other`; `lib/shows/genre.ts`). Every show has one. The Filters sheet offers seven chips over them (`GENRE_CHIPS`); `other` has no chip, so those shows appear only with no genre picked. `lib/shows/genreColumn.ts` checks the column exists before naming it; until it does, a genre filter returns nothing.
  - Ticketmaster rows: its genre and sub-genre, else a guess (`lib/shows/guessGenre.ts`: the act in `genreGuesses.json`, words in the title, the venue's commonest genre, `other`).
  - Venue-website rows: the room's genre if `lib/venues/list.ts` marks it `oneKind`, else what Ticketmaster has for an act of exactly that name (unless it has two), else the same guess with the room's `genre` as the venue's.
  - Anything still blank (old past rows, imported lineups) is filled by `fillBlankGenres()` at the end of a live `sync-venues` run.
  - `genreGuesses.json` was made once, in December 2026, by having Claude guess the acts nothing classified. Many are guesses from a name and a room. To correct one, move the name to another list; rows already stored keep the old genre until a sync sees them again.
- The genre SQL also backfills the three genres an existing row's emoji identifies. Crons run on production only; to fill the rest without waiting for the nightly run, call `sync-shows` by hand.
- `ticket_url`: Ticketmaster's event page, or the venue listing's own link. Catalogue reads and upserts (`lib/shows/repository.ts`) and the show page ask `hasTicketColumn()` first; `lib/ticketLinks.ts` names the column directly and treats an error as no links. Taps (`/api/tickets/click`, shown on `/admin`) are counted as `site_events` of kind `ticket`, which needs the constraint change in the same SQL.

## Artists and photos

### Artists with no show

Gigl only knows an artist through a show, so a big act with nothing on sale had no page. `lib/shows/knownArtists.ts` makes the 1,000 most-streamed artists (`topArtists.ts`, from chartmasters.org's Spotify list) and the Coachella, ACL, Lollapalooza and Outside Lands lineups searchable, touring or not.

It is a list in code (no SQL), plus `ADDED_BY_HAND`. Artist search adds names the catalogue and logs lack, with 0 shows, and the Wrapped matcher uses it too.

`scripts/build-festival-artists.mjs` rebuilds the festival list (`festivalArtists.ts`) from Wikipedia and a CSV; re-run it when a lineup is announced, after updating its page names. It expects `outside_lands_2026_schedule.csv` at the repo root, which is not committed.

### Photos

- A show row carries its listing's image. Ticketmaster's generic fallback art is never used.
- `artist_images` (keyed by normalised name) covers everything else: filled by the syncs from headliners, by up to 40 lookups a night for logged artists, and by a few lookups while a search is answered.
- A lookup accepts only a whole-name match, since a wrong photo is worse than a placeholder. Misses are retried after 30 days.
- Festival imports can copy press photos into the `artist-photos` bucket.

## Photo finder matching

`/api/photos/match` receives only date, rounded place and count; the pictures stay on the phone.

- Catalogue shows on that exact date within 3 miles, nearest first, five per night. The phone has already moved pre-5am photos to the night before; matching the previous day as well crowded out the right show.
- Festival acts share one point, so ties are kept, up to 12.
- The catalogue only reaches back a year, so with nothing within 1 mile it asks setlist.fm by city and date (`showsOnDateInCity`): at most 5 nights a request, and 15 per address per 10 minutes, because it spends the shared quota. The cities are the nearest three the catalogue knows within 8 miles.
- A setlist.fm result is kept when its venue (located from any catalogue row for that room) is within 2 miles of the photos, or, for an unknown room, when its city is within 5. Those rows carry `viaSetlistFm` and the screen credits setlist.fm.
- Rows carrying a city's point instead of a venue's make distances only that good.

## Sources not used

- **Bandsintown:** its terms limit the API to artists and their representatives unless it approves the app, allow only session caching, and forbid unlabelled mixing with other sources. So its events aren't written to `shows`. Artist-based tour dates would need that written approval, or another provider such as JamBase with its own key.
- **Per-artist Ticketmaster queries:** measured (`scripts/measure-artist-coverage.mjs`), querying about 1,400 known artists would have added only about 320 US and Canada shows, so it isn't done. The script writes nothing, but spends the shared Ticketmaster and setlist.fm quotas.

## Traps when changing show code

- **Local dev and preview deployments use the production database.** A sync or import run from one writes real rows.
- **Next 14 caches `fetch` indefinitely, supabase-js included.** A GET route or server page reading Supabase needs `export const fetchCache = 'default-no-store'`. `dynamic = 'force-dynamic'` alone did not prevent stale reads. The `sync-shows`, `sync-unclassified` and `sync-sweep` routes set only `dynamic`; whether their reads are cached hasn't been checked.
- **Naming a missing column fails the whole request.** That would empty search and make the syncs store nothing. A hand-added `shows` column needs a check like `lib/shows/ticketColumn.ts`.
- **Supabase returns at most 1,000 rows a request.** An unpaged read silently samples. This once made the uncategorised sync drop real venues.
