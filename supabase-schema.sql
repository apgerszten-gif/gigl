-- Run this in your Supabase SQL editor

-- Users table (extends Supabase auth)
create table public.profiles (
  id uuid references auth.users on delete cascade primary key,
  username text unique not null,
  display_name text,
  city text default 'Coachella',
  created_at timestamp with time zone default now()
);

-- Shows logged by users
create table public.logged_shows (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  artist_id text not null,
  artist_name text not null,
  stage text not null,
  day text not null,
  genre text not null,
  emoji text not null,
  review text,
  tags text[],
  elo integer default 1500,
  created_at timestamp with time zone default now(),
  unique(user_id, artist_id)
);

-- Head-to-head matchup results
create table public.matchups (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  winner_id uuid references public.logged_shows(id) not null,
  loser_id uuid references public.logged_shows(id) not null,
  winner_delta integer not null,
  created_at timestamp with time zone default now()
);

-- Friend connections
create table public.follows (
  follower_id uuid references public.profiles(id) on delete cascade,
  following_id uuid references public.profiles(id) on delete cascade,
  created_at timestamp with time zone default now(),
  primary key(follower_id, following_id)
);

-- Row level security
alter table public.profiles enable row level security;
alter table public.logged_shows enable row level security;
alter table public.matchups enable row level security;
alter table public.follows enable row level security;

-- Profiles: anyone can read, only owner can write
create policy "profiles_read" on public.profiles for select using (true);
create policy "profiles_write" on public.profiles for insert with check (auth.uid() = id);
create policy "profiles_update" on public.profiles for update using (auth.uid() = id);

-- Shows: anyone can read, only owner can write
create policy "shows_read" on public.logged_shows for select using (true);
create policy "shows_insert" on public.logged_shows for insert with check (auth.uid() = user_id);
create policy "shows_update" on public.logged_shows for update using (auth.uid() = user_id);
create policy "shows_delete" on public.logged_shows for delete using (auth.uid() = user_id);

-- Matchups: owner only
create policy "matchups_read" on public.matchups for select using (auth.uid() = user_id);
create policy "matchups_insert" on public.matchups for insert with check (auth.uid() = user_id);

-- Follows: anyone can read, owner can write
create policy "follows_read" on public.follows for select using (true);
create policy "follows_insert" on public.follows for insert with check (auth.uid() = follower_id);
create policy "follows_delete" on public.follows for delete using (auth.uid() = follower_id);

-- Auto-create profile on signup
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, username, display_name, username_set)
  values (
    new.id,
    split_part(new.email, '@', 1),
    split_part(new.email, '@', 1),
    false
  );
  return new;
end;
$$ language plpgsql security definer;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Tracks whether a user has confirmed/chosen their own username, vs still
-- carrying the placeholder the trigger above auto-fills from their email
-- prefix. Defaults to true so existing rows aren't retroactively forced
-- through the username step; handle_new_user() explicitly sets it false
-- for every new signup going forward. Email/password signup flips it to
-- true immediately (username is typed before submit); Google sign-in
-- flips it to true only after the user passes through /choose-username.
alter table public.profiles add column username_set boolean not null default true;

-- Replaces the emoji-reaction + head-to-head ELO battle system with three
-- direct 1-5 star sub-ratings per show, averaged into the display score
-- (see lib/rating.ts). Nullable since existing rows predate this and the
-- old system (app/battle, app/rank, lib/elo.ts) is left in the codebase
-- rather than deleted, in case it's ever needed again.
alter table public.logged_shows add column performance_rating smallint;
alter table public.logged_shows add column venue_rating smallint;
alter table public.logged_shows add column vibe_rating smallint;

-- Supports attaching multiple media items per log (max 1 video + 2 photos,
-- enforced client-side in app/log-show). photo_url is kept in sync as
-- media_urls[0] for any old code path that still reads the single column;
-- reads should prefer media_urls via lib/media.ts's resolveMediaUrls().
alter table public.logged_shows add column media_urls text[];

-- Tracks whether this account has ever been shown the first-visit tooltip
-- pointing at the Log button on the feed page. Keyed to the account (not a
-- browser-local flag) so it stays "seen" across devices/browsers once shown.
alter table public.profiles add column has_seen_log_tip boolean not null default false;

-- SMS-based show scoring (see /api/sms/*). Lets a user link a phone number
-- to their account for SMS-based show scoring. Unique so a phone number
-- can only ever be linked to one account, since the inbound webhook looks
-- up the sender's account by this number alone. Store in E.164 format
-- (e.g. +15551234567) to match Twilio's `From` field exactly.
--
-- profiles.phone_number/phone_verified are readable by anyone via the
-- existing "profiles_read ... using (true)" policy, same as
-- username/display_name already are - RLS is row-level, not column-level,
-- so restricting just these two columns would need a view or a second
-- policy layer. Decided against that for now; app code must never
-- select('*') on profiles for another user's row, only explicit column
-- lists, to avoid leaking these two fields through the client.
alter table public.profiles add column phone_number text unique;
alter table public.profiles add column phone_verified boolean not null default false;

-- Persists which festival a user has selected server-side. localStorage
-- (LOCAL_STORAGE_KEY in lib/festivals) stays the source of truth for the
-- in-app UI, but the SMS webhook runs server-side with no access to a
-- browser's localStorage, so it reads this column instead to know which
-- festival's lineup to match an incoming artist name against. Written
-- alongside localStorage wherever festival selection happens
-- (app/select-festival/page.tsx).
alter table public.profiles add column active_festival_id text;

-- Distinguishes ratings logged via SMS from the normal in-app flow, for any
-- future UI treatment (e.g. a small SMS badge on the feed).
alter table public.logged_shows add column sms_logged boolean not null default false;

-- Short-lived phone verification codes. No RLS policies at all (RLS stays
-- enabled with zero grants) - this table is only ever touched by
-- server-side API routes using the Supabase service role key
-- (SUPABASE_SERVICE_ROLE_KEY env var), never the client-side anon key,
-- since it briefly links a raw phone number to a code before that number
-- is confirmed to belong to any account.
create table public.sms_verification_codes (
  id uuid default gen_random_uuid() primary key,
  phone_number text not null,
  code text not null,
  expires_at timestamp with time zone not null,
  created_at timestamp with time zone default now()
);
alter table public.sms_verification_codes enable row level security;

-- Battle Mode: an optional, purely additive gamified layer. Nothing here
-- ever reads from or writes to performance_rating/venue_rating/crowd_rating
-- or anything computeShowScore() touches.

alter table public.profiles add column shows_logged_count integer not null default 0;

-- Only ever flips false -> true, once, permanently (see the trigger below).
-- Does not re-lock if shows_logged_count later drops below 10 (e.g. after
-- a deletion) since the trigger only ever sets it, never clears it.
alter table public.profiles add column battle_mode_unlocked boolean not null default false;

-- Independent of battle_mode_unlocked - only controls whether the Battle
-- Mode promo card shows on the feed. Sticky once dismissed; never affects
-- unlock status or the entry point on the rankings page.
alter table public.profiles add column battle_card_dismissed boolean not null default false;

-- One row per (user, artist) that's ever been battled - a show accumulates
-- many battle outcomes over time, this is a running tally, not a single
-- field on logged_shows. Completely separate from performance_rating/
-- venue_rating/crowd_rating and everything computeShowScore() touches.
--
-- Publicly readable (like logged_shows/profiles already are) so the Feed
-- can show an artist's all-time battle record aggregated across every
-- user, not just the viewer's own - consistent with how star ratings
-- already aggregate into a public consensus elsewhere in the app.
create table public.battle_records (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references auth.users on delete cascade not null,
  artist_id text not null,
  wins integer not null default 0,
  losses integer not null default 0,
  updated_at timestamp with time zone default now(),
  unique(user_id, artist_id)
);
alter table public.battle_records enable row level security;
create policy "battle_records_read"   on public.battle_records for select using (true);
create policy "battle_records_insert" on public.battle_records for insert with check (auth.uid() = user_id);
create policy "battle_records_update" on public.battle_records for update using (auth.uid() = user_id);

-- Fires on every genuine new logged_shows row (not on re-rates, which go
-- through the upsert's UPDATE path instead, since this is an AFTER INSERT
-- trigger - see chat history for full rationale). security definer to
-- match the existing handle_new_user() trigger's convention, so this isn't
-- dependent on profiles' RLS policies staying exactly as they are today.
create or replace function public.handle_logged_show_insert()
returns trigger as $$
begin
  update public.profiles
  set shows_logged_count = shows_logged_count + 1
  where id = new.user_id;

  update public.profiles
  set battle_mode_unlocked = true
  where id = new.user_id
    and shows_logged_count >= 10
    and battle_mode_unlocked = false;

  return new;
end;
$$ language plpgsql security definer;

create trigger on_logged_show_insert
  after insert on public.logged_shows
  for each row execute procedure public.handle_logged_show_insert();

-- Tag friends who were at a show with you. tagged_user_id is null for a
-- friend who isn't on Gigl yet (pending_invite = true, invite_contact holds
-- the phone/email they were invited through); otherwise it points at their
-- profile directly. unique() allows any number of pending invites per show
-- (NULLs are never considered equal by a unique constraint) while still
-- preventing the same confirmed friend being tagged twice on one show.
--
-- public.follows already exists above (see "Friend connections") with the
-- exact shape/RLS this feature's follow system needs - anyone can read the
-- graph, only the follower can insert/delete their own edge. No changes
-- needed there.
create table public.show_tags (
  id uuid default gen_random_uuid() primary key,
  logged_show_id uuid references public.logged_shows(id) on delete cascade not null,
  tagged_user_id uuid references public.profiles(id) on delete cascade,
  pending_invite boolean not null default false,
  invite_contact text,
  created_at timestamp with time zone default now(),
  unique(logged_show_id, tagged_user_id)
);
alter table public.show_tags enable row level security;

-- Readable by anyone (matches logged_shows/profiles' public-read model);
-- writes are gated on owning the parent show, not a direct user_id column,
-- since show_tags itself doesn't record who's doing the tagging.
create policy "show_tags_read" on public.show_tags for select using (true);
create policy "show_tags_insert" on public.show_tags for insert with check (
  exists (select 1 from public.logged_shows where id = show_tags.logged_show_id and user_id = auth.uid())
);
create policy "show_tags_delete" on public.show_tags for delete using (
  exists (select 1 from public.logged_shows where id = show_tags.logged_show_id and user_id = auth.uid())
);

-- Usernames are embedded directly into /u/[username] URLs, so any
-- character outside a safe set can end up broken there. This was never
-- enforced anywhere before now - manual signup only substituted whitespace
-- (app/auth, app/choose-username), and the Google OAuth auto-username
-- below used the raw email local-part completely unsanitized (email local-
-- parts are allowed to contain characters like $ + ! that a username
-- shouldn't) - so a profile could end up with e.g. "big$money" and 404 on
-- its own profile link. lib/username.ts now enforces the same [a-z0-9_]
-- pattern client-side before either page ever writes a username.
--
-- Existing rows are normalized first so the constraint below can actually
-- be added. Safe to rerun. If two existing usernames happen to normalize
-- to the same string this update will fail on the unique constraint -
-- resolve that collision by hand (pick a different username for one of
-- them) and rerun.
update public.profiles
set username = regexp_replace(lower(username), '[^a-z0-9_]', '_', 'g')
where username ~ '[^a-z0-9_]';

alter table public.profiles
  add constraint username_format check (username ~ '^[a-z0-9_]+$');

create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, username, display_name, username_set)
  values (
    new.id,
    regexp_replace(lower(split_part(new.email, '@', 1)), '[^a-z0-9_]', '_', 'g'),
    split_part(new.email, '@', 1),
    false
  );
  return new;
end;
$$ language plpgsql security definer;

-- `genre` was part of the very first version of this table and has been
-- dead ever since the star-rating rewrite (58f36e0) - no code anywhere
-- writes it, but it's still `not null` with no default, so every insert
-- (log-show, SMS webhook, pending-log sync) has been failing outright.
-- This is why Rankings/Feed render empty even after people log shows.
alter table public.logged_shows alter column genre drop not null;

-- Rankings now subscribes to postgres_changes on logged_shows so the
-- leaderboard updates live as ratings come in - requires the table to be
-- in the realtime publication (off by default for tables created before
-- Realtime was enabled on the project).
alter publication supabase_realtime add table public.logged_shows;

-- Social interactions on a logged show: like, emoji reaction, and comment.
-- Unrelated to the performance/venue/crowd star ratings and to the legacy
-- `emoji` sentiment column above - this is a plain social layer, one row
-- per interaction. show_likes is one row per (user, show); show_reactions
-- allows a user to react with more than one distinct emoji on the same
-- show but not the same emoji twice; show_comments is a flat list (no
-- threading), oldest first, and comments can only be deleted by their
-- author, never edited.
create table if not exists public.show_likes (
  id uuid default gen_random_uuid() primary key,
  logged_show_id uuid references public.logged_shows(id) on delete cascade not null,
  user_id uuid references public.profiles(id) on delete cascade not null,
  created_at timestamp with time zone default now(),
  unique(logged_show_id, user_id)
);

create table if not exists public.show_reactions (
  id uuid default gen_random_uuid() primary key,
  logged_show_id uuid references public.logged_shows(id) on delete cascade not null,
  user_id uuid references public.profiles(id) on delete cascade not null,
  emoji text not null,
  created_at timestamp with time zone default now(),
  unique(logged_show_id, user_id, emoji)
);

create table if not exists public.show_comments (
  id uuid default gen_random_uuid() primary key,
  logged_show_id uuid references public.logged_shows(id) on delete cascade not null,
  user_id uuid references public.profiles(id) on delete cascade not null,
  body text not null,
  created_at timestamp with time zone default now()
);

alter table public.show_likes enable row level security;
alter table public.show_reactions enable row level security;
alter table public.show_comments enable row level security;

-- Public read (matches logged_shows/follows), owner-only write - same
-- pattern as follows/show_tags above. drop-then-create (rather than plain
-- create) so this whole block is safe to rerun after a partial failure
-- (see chat history - a paste corruption mid-run left this half-applied
-- more than once).
drop policy if exists "show_likes_read" on public.show_likes;
drop policy if exists "show_likes_insert" on public.show_likes;
drop policy if exists "show_likes_delete" on public.show_likes;
create policy "show_likes_read" on public.show_likes for select using (true);
create policy "show_likes_insert" on public.show_likes for insert with check (auth.uid() = user_id);
create policy "show_likes_delete" on public.show_likes for delete using (auth.uid() = user_id);

drop policy if exists "show_reactions_read" on public.show_reactions;
drop policy if exists "show_reactions_insert" on public.show_reactions;
drop policy if exists "show_reactions_delete" on public.show_reactions;
create policy "show_reactions_read" on public.show_reactions for select using (true);
create policy "show_reactions_insert" on public.show_reactions for insert with check (auth.uid() = user_id);
create policy "show_reactions_delete" on public.show_reactions for delete using (auth.uid() = user_id);

drop policy if exists "show_comments_read" on public.show_comments;
drop policy if exists "show_comments_insert" on public.show_comments;
drop policy if exists "show_comments_delete" on public.show_comments;
create policy "show_comments_read" on public.show_comments for select using (true);
create policy "show_comments_insert" on public.show_comments for insert with check (auth.uid() = user_id);
create policy "show_comments_delete" on public.show_comments for delete using (auth.uid() = user_id);

-- Phone-based sign-in (Twilio Verify via Supabase's Phone auth provider,
-- see app/auth/page.tsx) creates auth.users rows with email = null. The
-- handle_new_user() trigger derived username/display_name from
-- split_part(new.email, '@', 1), which is null for these rows - and
-- profiles.username is `not null unique`, so every phone sign-up would
-- fail this trigger and, since it runs on the same insert as the
-- auth.users row, take the whole sign-up down with it. Fall back to the
-- phone number (digits only, so it still matches the ^[a-z0-9_]+$ format
-- constraint) when there's no email.
create or replace function public.handle_new_user()
returns trigger as $$
declare
  base_handle text;
begin
  base_handle := coalesce(
    nullif(regexp_replace(lower(split_part(new.email, '@', 1)), '[^a-z0-9_]', '_', 'g'), ''),
    nullif(regexp_replace(new.phone, '[^a-z0-9]', '', 'g'), '')
  );

  insert into public.profiles (id, username, display_name, username_set)
  values (
    new.id,
    -- Extremely unlikely fallback (neither email nor phone present) so the
    -- insert never fails outright; username_set stays false either way and
    -- /choose-username makes them pick a real one before they can do
    -- anything with the account.
    coalesce(base_handle, 'user_' || replace(new.id::text, '-', '')),
    split_part(new.email, '@', 1),
    false
  );
  return new;
end;
$$ language plpgsql security definer;

-- Renamed from vibe_rating: the third star category is "how was the crowd",
-- not a vague "vibe" catch-all. Existing values carry over unchanged - this
-- is a rename, not a new column.
alter table public.logged_shows rename column vibe_rating to crowd_rating;

-- Show search (app/select-festival) now sources from Ticketmaster in
-- addition to the two hardcoded festival lineups in lib/festivals.ts. A
-- Ticketmaster-sourced show has a specific venue and calendar date, not a
-- festival `stage`/`day` - those two columns predate this and are still
-- required in practice for a festival-lineup log, but can no longer be
-- enforced not-null at the table level since a Ticketmaster-sourced row
-- populates venue/show_date instead. See lib/rankings.ts, app/log-show,
-- app/select-festival, and every reader listed in that PR for how both
-- shapes now coexist.
--
-- Not adding a CHECK constraint enforcing "(stage and day) or (venue and
-- show_date)" - flagging that as worth considering rather than adding it
-- unasked; happy to add it if you want the DB to guarantee that invariant
-- rather than just the application code.
alter table public.logged_shows alter column stage drop not null;
alter table public.logged_shows alter column day drop not null;
alter table public.logged_shows add column venue text;
alter table public.logged_shows add column show_date date;

-- Cached show listings, populated by the nightly sync at
-- app/api/cron/sync-shows rather than by users. Show search
-- (app/select-festival -> /api/shows/search) reads this table instead of
-- proxying Ticketmaster on every keystroke, which is what previously made
-- every visitor cost an upstream API call against a 5000/day free-tier cap.
-- Now the cost is fixed per night regardless of traffic, search can be
-- fuzzy and fast, and rows can be corrected or added by hand.
--
-- Distinct from logged_shows: this is the catalogue of shows that exist,
-- logged_shows is what users attended and rated. They're joined only by
-- logged_shows.artist_id carrying this table's id for a search-sourced log.
--
-- id is text, not uuid, and carries a source prefix ('tm-<eventid>') so a
-- row's origin is legible in the id itself and so re-syncing is a plain
-- upsert on the same primary key rather than a match-and-merge. This is the
-- same 'tm-' convention lib/ticketmaster.ts already stamped onto search
-- results before any of them were persisted.
create extension if not exists pg_trgm;

create table if not exists public.shows (
  id           text primary key,
  -- 'ticketmaster' today; 'user' once manual submissions land, which is how
  -- the DIY/small-venue shows no aggregator carries are meant to get in.
  source       text not null default 'ticketmaster',
  artist       text not null,
  support      text[],
  venue        text not null,
  city         text not null,
  state        text not null,
  show_date    date,
  -- Venue coordinates where Ticketmaster provides them, metro centroid
  -- otherwise (see lib/shows/cities.ts). Nullable because a user-submitted
  -- row may have neither.
  lat          double precision,
  lng          double precision,
  emoji        text not null default '🎵',
  -- Which SYNC_CITIES entry pulled this row in; not necessarily the venue's
  -- own city, since a metro query returns surrounding towns too.
  metro        text,
  -- Bumped on every sync that still sees this event. A future-dated row
  -- whose last_seen_at has gone stale has most likely been cancelled or
  -- pulled from Ticketmaster - see the pruning note below.
  last_seen_at timestamp with time zone not null default now(),
  created_at   timestamp with time zone not null default now()
);

-- Search is "type a few characters and see matches", so trigram indexes
-- (which ILIKE '%foo%' can actually use) rather than full-text search,
-- which handles whole-word queries well but partial ones poorly.
create index if not exists shows_artist_trgm_idx on public.shows using gin (artist gin_trgm_ops);
create index if not exists shows_venue_trgm_idx  on public.shows using gin (venue  gin_trgm_ops);
create index if not exists shows_show_date_idx   on public.shows (show_date);
create index if not exists shows_city_idx        on public.shows (city);

-- Public read, no write policies at all: every write goes through the cron
-- route using the service role key, which bypasses RLS. Same pattern as
-- sms_verification_codes above - RLS stays on with zero grants so the
-- anon/client key can never write here even by accident.
alter table public.shows enable row level security;
drop policy if exists "shows_read" on public.shows;
create policy "shows_read" on public.shows for select using (true);

-- Pruning is left to the sync job rather than a DB-side job: it deletes
-- rows whose show_date has already passed. Deliberately NOT deleting
-- future-dated rows that stopped appearing in Ticketmaster's responses -
-- an event vanishing from one night's API results is at least as likely to
-- be a partial upstream failure as a real cancellation, and dropping a
-- valid show is worse than briefly keeping a cancelled one. Revisit with a
-- "missing from N consecutive syncs" rule if stale rows become a problem.

-- Artist and profile photos.
--
-- shows.image_url is the event image Ticketmaster returns with each listing,
-- saved by the nightly sync (app/api/cron/sync-shows) and shown in search.
alter table public.shows add column if not exists image_url text;

-- One photo per artist name, for everywhere a logged show appears. Logged
-- shows outlive the shows catalogue (past-dated rows are pruned nightly), so
-- they can't borrow shows.image_url. The nightly sync fills this table from
-- the headliners of the events it already fetched, then looks up logged
-- artists that are still missing through Ticketmaster's attraction search, a
-- capped number per run. artist_key is the normalised name (see
-- lib/artistImages.ts). A null image_url means "looked, found nothing
-- usable"; checked_at lets those misses be retried after a while.
create table if not exists public.artist_images (
  artist_key  text primary key,
  artist_name text not null,
  image_url   text,
  source      text not null default 'ticketmaster',
  checked_at  timestamp with time zone not null default now()
);

-- Public read, service-role-only writes (the sync), same as public.shows.
alter table public.artist_images enable row level security;
drop policy if exists "artist_images_read" on public.artist_images;
create policy "artist_images_read" on public.artist_images for select using (true);

-- Profile photos, uploaded from the You screen into the show-photos storage
-- bucket under the user's own folder (where log media already goes). The
-- existing profiles_update policy already limits writes to your own row.
alter table public.profiles add column if not exists avatar_url text;

-- "Near me" show search (the Near me control on /select-festival).
--
-- No PostGIS and no new columns: shows.lat/lng already hold the venue
-- coordinates, or the metro centroid where Ticketmaster gave none, and the
-- search filters with a plain lat/lng bounding box (lib/geo.ts) which is then
-- trimmed to a real circle in JS. A composite btree serves the latitude range
-- and keeps longitude on the same index tuple, so the box lookup never falls
-- back to a sequential scan; it is not a spatial index and doesn't pretend to
-- be one. Move to PostGIS + GIST only if coverage grows past a few hundred
-- thousand rows or the radius has to be sorted on rather than filtered by.
--
-- Rows with a null lat or lng are simply never returned by a nearby search:
-- they can't be placed, and inventing a location for them would be worse
-- than leaving them out of a local list.
create index if not exists shows_lat_lng_idx on public.shows (lat, lng);

-- The catalogue is a record of shows that HAPPENED, not a what's-on listing.
--
-- Gigl is a log of gigs you went to, so a row you couldn't have attended yet
-- is nothing anyone can rate, and it buries the one they opened the app to
-- log. Show search therefore returns only the past week: PAST_WINDOW_DAYS in
-- lib/dates.ts defines the window, and the query filters show_date to it at
-- both ends, newest first.
--
-- The table itself holds more than that window, and has to. Ticketmaster's
-- Discovery API has no past events - an explicit past date range returns
-- nothing, while the same query without one returns hundreds of upcoming
-- listings - so there is no archive to sync a past week from. Instead the
-- nightly job keeps capturing upcoming listings, and a row ages in place:
-- upcoming, then inside the search window, then deleted.
--
-- This changes the pruning rule described further up in one respect only.
-- The cutoff moves from "show_date < today" to "show_date < today minus
-- PAST_WINDOW_DAYS": a row now survives its own show date by a week, because
-- for that week it is the only evidence the show ever existed and nothing
-- can fetch it back once deleted. The rest of that rule is unchanged and now
-- matters more than before - future-dated rows are still never deleted, both
-- because an event missing from one night's results is as likely to be a
-- partial upstream failure as a cancellation, and because every future row
-- is the advance capture of a show about to enter the search window.
--
-- Rows with a null show_date are matched by neither the window filter nor the
-- prune, so they linger while staying invisible to search. Ticketmaster
-- rarely omits a date; worth a sweep of its own if user-submitted rows ever
-- land without one.
--
-- shows_show_date_idx already serves the range scan, and a btree reads in
-- either direction, so newest-first needs no new index.

-- User-submitted shows: "Can't find your show? Add it yourself."
--
-- shows.source has distinguished these since the table was created
-- ('ticketmaster' today; 'user' once manual submissions land). This is that.
-- It exists because the gap is permanent rather than a coverage problem to
-- throw more APIs at: house shows, local bills and DIY spaces are in no
-- aggregator at any price, and the person who was there is the only source
-- there will ever be.
--
-- No insert policy is added, deliberately. public.shows still has zero client
-- write grants, and submissions go through /api/shows/submit under the
-- service role, so the validation and duplicate checks there cannot be
-- skipped by talking to PostgREST directly with an anon key.
alter table public.shows add column if not exists submitted_by uuid references public.profiles(id) on delete set null;

-- Note "on delete set null" rather than a cascade. If somebody deletes their
-- account the show they contributed stays: other people may have logged it,
-- and it is very likely the only record anywhere that the gig happened. The
-- submitter is forgotten, the show is not.
--
-- For the same reason the nightly prune skips source = 'user' entirely. A
-- Ticketmaster row can always be re-fetched while it is still upcoming; a
-- hand-typed one cannot be recovered from anywhere. See prunePastShows() in
-- lib/shows/repository.ts.
create index if not exists shows_source_idx on public.shows (source);

-- Duplicate detection on submit looks up everything already on the submitted
-- date and compares artist names in JS, because a date is exact where names
-- are not. This is the index that keeps that lookup cheap.
create index if not exists shows_date_source_idx on public.shows (show_date, source);

-- Being findable by phone number is a separate question from having linked
-- one.
--
-- profiles.phone_number was collected for SMS show scoring (see /api/sms/*).
-- /api/friends/match uses it for something different: telling a new user
-- which of their contacts is already here. That is a purpose the original
-- consent didn't cover, so it gets its own flag rather than being assumed.
--
-- Defaults to true because the matching is one-directional and reveals
-- nothing a profile doesn't already show publicly - someone who has your
-- number learns only that the account exists. Set it false to disappear from
-- contact matching while keeping SMS scoring.
alter table public.profiles add column if not exists discoverable_by_phone boolean not null default true;

-- Contacts themselves are never stored. /api/friends/match takes SHA-256
-- hashes of E.164 numbers, computed on the device, and intersects them with
-- hashes of its own users' numbers in memory. There is no contacts table and
-- no edge is recorded for a phone number that doesn't belong to an account:
-- people who never signed up leave no trace of having been in someone's
-- address book.

-- The QR funnel: how many people scanned a code, how many of them opened the
-- site, and how many signed up. Written only by app/qr (kind 'scan') and
-- app/api/visits (kind 'visit'), both with the service role. RLS is on with
-- no policies, so neither the anon key nor a signed-in user can read or
-- write it.
--
-- visitor_id is a random id: from a cookie on the phone for a scan, from
-- localStorage for a visit. The two aren't the same id, so a scan can't be
-- followed into the visit it became - only counted beside it. Nothing else
-- about the phone or the person is kept.
create table if not exists public.site_events (
  id         bigint generated always as identity primary key,
  created_at timestamp with time zone not null default now(),
  kind       text not null check (kind in ('scan', 'visit')),
  visitor_id uuid not null,
  source     text not null
);
alter table public.site_events enable row level security;
create index if not exists site_events_kind_created_idx on public.site_events (kind, created_at);

-- Sign-ups aren't events: auth.users is already an exact count of them, and
-- each account made from here on carries raw_user_meta_data->>'signup_source'
-- ('qr', 'share' or 'direct') - the first door that browser came in by. See
-- lib/visitor.ts.
--
-- The numbers live in their own schema rather than `public`, because
-- PostgREST serves everything in `public` and these read auth.users. Read
-- them in the SQL editor:
--
--   select * from analytics.funnel_by_day;
--   select * from analytics.funnel_total;
create schema if not exists analytics;

-- One row per day, San Diego time. "phones" and "visitors" are distinct ids
-- within that day, so they can't be summed across days - funnel_total
-- counts them across the whole run instead.
create or replace view analytics.funnel_by_day as
with events as (
  select (created_at at time zone 'America/Los_Angeles')::date as day,
         count(*)                   filter (where kind = 'scan')                     as scans,
         count(distinct visitor_id) filter (where kind = 'scan')                     as phones_scanned,
         count(*)                   filter (where kind = 'visit')                    as opens,
         count(distinct visitor_id) filter (where kind = 'visit')                    as visitors,
         count(distinct visitor_id) filter (where kind = 'visit' and source = 'qr') as visitors_from_qr
  from public.site_events
  group by 1
), signups as (
  select (created_at at time zone 'America/Los_Angeles')::date as day,
         count(*)                                                              as signups,
         count(*) filter (where raw_user_meta_data->>'signup_source' = 'qr') as signups_from_qr
  from auth.users
  group by 1
)
select coalesce(e.day, s.day)            as day,
       coalesce(e.scans, 0)              as scans,
       coalesce(e.phones_scanned, 0)     as phones_scanned,
       coalesce(e.opens, 0)              as opens,
       coalesce(e.visitors, 0)           as visitors,
       coalesce(e.visitors_from_qr, 0)   as visitors_from_qr,
       coalesce(s.signups, 0)            as signups,
       coalesce(s.signups_from_qr, 0)    as signups_from_qr
from events e
full join signups s on s.day = e.day
order by 1 desc;

-- Everything since counting began (the first site_events row), so accounts
-- from before tracking don't pad the sign-ups.
create or replace view analytics.funnel_total as
with since as (
  select min(created_at) as t from public.site_events
)
select (select count(*)                   from public.site_events where kind = 'scan')                     as scans,
       (select count(distinct visitor_id) from public.site_events where kind = 'scan')                     as phones_scanned,
       (select count(*)                   from public.site_events where kind = 'visit')                    as opens,
       (select count(distinct visitor_id) from public.site_events where kind = 'visit')                    as visitors,
       (select count(distinct visitor_id) from public.site_events where kind = 'visit' and source = 'qr') as visitors_from_qr,
       (select count(*) from auth.users, since where created_at >= since.t)                                as signups,
       (select count(*) from auth.users, since
         where created_at >= since.t and raw_user_meta_data->>'signup_source' = 'qr')                     as signups_from_qr;

-- profiles.city defaulted to 'Coachella' from when Gigl was a Coachella app,
-- so every account has it, whatever city its owner is in. Nothing reads the
-- column (the city line on a profile is still a mockup), so clear the stale
-- value rather than let a future feature show it as fact.
alter table public.profiles alter column city drop default;
update public.profiles set city = null where city = 'Coachella';

-- Phone number is now the way to sign up (/auth and the sign-up sheet), so a new
-- account's placeholder username can no longer be its phone number:
-- profiles are public, which would show the number at /u/<number> until the
-- user picked a name. Sign-ups without an email get user_<first 8 hex
-- characters of their id> instead. An email prefix that's already taken
-- gets the same suffix, rather than failing the whole sign-up on the unique
-- constraint. /choose-username replaces the placeholder either way.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  suffix text;
  handle text;
begin
  suffix := substr(replace(new.id::text, '-', ''), 1, 8);
  handle := coalesce(
    nullif(regexp_replace(lower(split_part(coalesce(new.email, ''), '@', 1)), '[^a-z0-9_]', '_', 'g'), ''),
    'user_' || suffix
  );
  if exists (select 1 from public.profiles where username = handle) then
    handle := handle || '_' || suffix;
  end if;

  insert into public.profiles (id, username, display_name, username_set)
  values (new.id, handle, nullif(split_part(coalesce(new.email, ''), '@', 1), ''), false);
  return new;
end;
$$;

-- Switches the admin page (/admin) can flip without a deploy. Today there's
-- one: signup_method, 'phone' (texted codes, the default) or 'email' (the
-- pre-phone email and password screens), for when texts stop getting
-- through. Anyone can read it, since the sign-up screens need to
-- (lib/signupMethod.ts). No write policy: /api/admin/settings writes it
-- under the service role, after checking the caller is an admin.
create table if not exists public.app_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamp with time zone not null default now()
);
alter table public.app_settings enable row level security;
drop policy if exists "app_settings_read" on public.app_settings;
create policy "app_settings_read" on public.app_settings for select using (true);
insert into public.app_settings (key, value) values ('signup_method', '"phone"')
on conflict (key) do nothing;

-- Upcoming shows someone plans to go to (lib/savedShows.ts). Once one has
-- passed, the Feed asks them to review it. Carries its own artist/venue/date
-- like logged_shows does, and show_id has no foreign key, because catalogue
-- rows get pruned and this shouldn't go with them. Owner-only, unlike
-- logged_shows: where someone is going to be is theirs to share.
-- text_opt_in_at records when they agreed to be texted about this one.
create table if not exists public.saved_shows (
  id             uuid default gen_random_uuid() primary key,
  user_id        uuid references public.profiles(id) on delete cascade not null,
  show_id        text not null,
  artist         text not null,
  venue          text not null,
  city           text not null default '',
  state          text not null default '',
  show_date      date not null,
  image_url      text,
  text_opt_in_at timestamp with time zone,
  dismissed_at   timestamp with time zone,
  created_at     timestamp with time zone not null default now(),
  unique (user_id, show_id)
);
create index if not exists saved_shows_user_date_idx on public.saved_shows (user_id, show_date);
alter table public.saved_shows enable row level security;
drop policy if exists "saved_shows_read" on public.saved_shows;
create policy "saved_shows_read" on public.saved_shows for select using (auth.uid() = user_id);
drop policy if exists "saved_shows_insert" on public.saved_shows;
create policy "saved_shows_insert" on public.saved_shows for insert with check (auth.uid() = user_id);
drop policy if exists "saved_shows_update" on public.saved_shows;
create policy "saved_shows_update" on public.saved_shows for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "saved_shows_delete" on public.saved_shows;
create policy "saved_shows_delete" on public.saved_shows for delete using (auth.uid() = user_id);

-- ── Reporting and blocking (App Store guideline 1.2) ─────────────────────────
-- Apple only lists an app with user posts if people can report what they see
-- and block whoever posted it. Both live in the ••• menu on feed cards,
-- comments, artist-page reviews and profiles (components/ContentMenu.tsx).
--
-- Functions the policies below call live in their own `private` schema
-- rather than `public`, which PostgREST serves: is_blocked_with() can see
-- blocks other people made, and shouldn't be callable as an RPC that tells
-- you who blocked you.
create schema if not exists private;
grant usage on schema private to anon, authenticated;

-- One row per block. Blocking is mutual for what you see: once either person
-- blocks the other, neither sees the other's logs or comments while signed
-- in, and neither can follow the other. Server-rendered pages read Supabase
-- without a session (/u/<name>, /artist/<id>), so they still show everything,
-- as they do to anyone signed out.
create table if not exists public.blocks (
  blocker_id uuid references public.profiles(id) on delete cascade not null,
  blocked_id uuid references public.profiles(id) on delete cascade not null,
  created_at timestamp with time zone not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index if not exists blocks_blocked_idx on public.blocks (blocked_id);
alter table public.blocks enable row level security;
-- Your own blocks only: nobody can read who has blocked them.
drop policy if exists "blocks_read" on public.blocks;
create policy "blocks_read" on public.blocks for select using (auth.uid() = blocker_id);
drop policy if exists "blocks_insert" on public.blocks;
create policy "blocks_insert" on public.blocks for insert with check (auth.uid() = blocker_id);
drop policy if exists "blocks_delete" on public.blocks;
create policy "blocks_delete" on public.blocks for delete using (auth.uid() = blocker_id);

-- Whether the signed-in user and `other` have blocked each other, either way
-- round. Security definer so it sees the block the other person made, which
-- blocks_read hides. Always false when signed out (auth.uid() is null).
create or replace function private.is_blocked_with(other uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.blocks
    where (blocker_id = auth.uid() and blocked_id = other)
       or (blocker_id = other and blocked_id = auth.uid())
  )
$$;
grant execute on function private.is_blocked_with(uuid) to anon, authenticated;

-- A block ends any follow between the two, in both directions. The person
-- blocking can only delete their own follow under follows_delete, so this
-- runs as the table owner.
create or replace function private.unfollow_on_block()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  delete from public.follows
  where (follower_id = new.blocker_id and following_id = new.blocked_id)
     or (follower_id = new.blocked_id and following_id = new.blocker_id);
  return new;
end;
$$;
drop trigger if exists blocks_unfollow on public.blocks;
create trigger blocks_unfollow after insert on public.blocks
  for each row execute function private.unfollow_on_block();

-- Replaces the read policies at the top of this file (both were `using
-- (true)`) and the follow insert policy.
drop policy if exists "shows_read" on public.logged_shows;
create policy "shows_read" on public.logged_shows for select using (not private.is_blocked_with(user_id));
drop policy if exists "show_comments_read" on public.show_comments;
create policy "show_comments_read" on public.show_comments for select using (not private.is_blocked_with(user_id));
drop policy if exists "follows_insert" on public.follows;
create policy "follows_insert" on public.follows for insert with check (auth.uid() = follower_id and not private.is_blocked_with(following_id));

-- Reports of a log, a comment or a whole profile, for /admin to act on.
-- target_id is that row's id. There's no foreign key, since it points at
-- one of three tables; when the content is removed the report stays, marked
-- resolved, as the record of what was done. Anyone signed in can file one;
-- nobody can read them back except through the service role (/api/admin).
-- Reporting the same thing twice is refused by reports_once_idx, which the
-- app treats as success.
create table if not exists public.reports (
  id          uuid default gen_random_uuid() primary key,
  created_at  timestamp with time zone not null default now(),
  reporter_id uuid references public.profiles(id) on delete set null,
  kind        text not null check (kind in ('log', 'comment', 'profile')),
  target_id   uuid not null,
  reason      text not null check (reason in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'other')),
  details     text check (char_length(details) <= 500),
  resolved_at timestamp with time zone,
  resolution  text check (resolution in ('removed', 'dismissed'))
);
create unique index if not exists reports_once_idx on public.reports (reporter_id, kind, target_id);
create index if not exists reports_open_idx on public.reports (created_at desc) where resolved_at is null;
alter table public.reports enable row level security;
drop policy if exists "reports_insert" on public.reports;
create policy "reports_insert" on public.reports for insert
  with check (auth.uid() = reporter_id and resolved_at is null and resolution is null);

-- ── Tagging who you went with, back on the log screen ────────────────────────
-- show_tags (above) holds the tags. They're made by writing @username in a
-- review or from the "Did you go with another Gigl user?" bar, and show on
-- feed cards and under "Tagged in" on profiles (lib/tags.ts). Needs the
-- reporting-and-blocking SQL above first, for private.is_blocked_with.
--
-- Insert: only on your own log, only a real account (the old invite flow's
-- placeholder rows aren't made any more), never yourself, and never someone
-- either of you has blocked.
drop policy if exists "show_tags_insert" on public.show_tags;
create policy "show_tags_insert" on public.show_tags for insert with check (
  exists (select 1 from public.logged_shows where id = show_tags.logged_show_id and user_id = auth.uid())
  and tagged_user_id is not null
  and tagged_user_id <> auth.uid()
  and not private.is_blocked_with(tagged_user_id)
);
-- Delete: the log's owner, or the person tagged, who can untag themselves
-- from "Tagged in" on their own profile.
drop policy if exists "show_tags_delete" on public.show_tags;
create policy "show_tags_delete" on public.show_tags for delete using (
  tagged_user_id = auth.uid()
  or exists (select 1 from public.logged_shows where id = show_tags.logged_show_id and user_id = auth.uid())
);
-- "Tagged in" reads by the person tagged.
create index if not exists show_tags_tagged_user_idx on public.show_tags (tagged_user_id, created_at desc);

-- ── Show invites ("Alex is going, you in?") ─────────────────────────────────
-- Sharing a show you've saved makes a link, /i/<token>, that tells friends
-- you're going and lets them say they're in (lib/invites.ts). The invite
-- copies the one show it's for and never reads saved_shows, which stay
-- private: the link shows that show and your first name, nothing else.
-- It stops working the day after the show, or when you turn it off.
create table if not exists public.show_invites (
  token      text primary key,
  owner_id   uuid references public.profiles(id) on delete cascade not null,
  show_id    text not null,
  artist     text not null,
  venue      text not null,
  city       text not null default '',
  state      text not null default '',
  show_date  date not null,
  image_url  text,
  -- "A friend is going" instead of your name.
  anonymous  boolean not null default false,
  created_at timestamp with time zone not null default now(),
  revoked_at timestamp with time zone
);
create index if not exists show_invites_owner_show_idx on public.show_invites (owner_id, show_id);
alter table public.show_invites enable row level security;
-- Only the owner reads or changes their invites directly; everyone else
-- reaches one only by its token, through get_show_invite() below.
drop policy if exists "show_invites_owner" on public.show_invites;
create policy "show_invites_owner" on public.show_invites for all
  using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

-- Who said "I'm going too". Readable by the person who said it and by the
-- invite's owner, who sees "Richard's in" on their saved show.
create table if not exists public.invite_rsvps (
  token      text references public.show_invites(token) on delete cascade not null,
  user_id    uuid references public.profiles(id) on delete cascade not null,
  created_at timestamp with time zone not null default now(),
  primary key (token, user_id)
);
alter table public.invite_rsvps enable row level security;
drop policy if exists "invite_rsvps_read" on public.invite_rsvps;
create policy "invite_rsvps_read" on public.invite_rsvps for select using (
  auth.uid() = user_id
  or exists (select 1 from public.show_invites i where i.token = invite_rsvps.token and i.owner_id = auth.uid())
);
drop policy if exists "invite_rsvps_insert" on public.invite_rsvps;
create policy "invite_rsvps_insert" on public.invite_rsvps for insert with check (
  auth.uid() = user_id
  and exists (
    select 1 from public.show_invites i
    where i.token = invite_rsvps.token and i.revoked_at is null and i.show_date >= current_date - 1
  )
);

-- One invite by its token, while it's live: not turned off, and not past the
-- day after the show. The owner's first name comes with it unless they chose
-- to stay anonymous. Security definer so a link works for anyone holding it
-- without making the table readable.
create or replace function public.get_show_invite(invite_token text)
returns table (
  token text, owner_id uuid, owner_name text, owner_username text, owner_avatar text,
  show_id text, artist text, venue text, city text, state text, show_date date, image_url text
)
language sql stable security definer set search_path = public as $$
  select i.token,
         case when i.anonymous then null else i.owner_id end,
         case when i.anonymous then null
              else split_part(coalesce(nullif(trim(p.display_name), ''), p.username), ' ', 1) end,
         case when i.anonymous then null else p.username end,
         case when i.anonymous then null else p.avatar_url end,
         i.show_id, i.artist, i.venue, i.city, i.state, i.show_date, i.image_url
  from public.show_invites i
  join public.profiles p on p.id = i.owner_id
  where i.token = invite_token
    and i.revoked_at is null
    and i.show_date >= current_date - 1
$$;
grant execute on function public.get_show_invite(text) to anon, authenticated;

-- Saying "I'm in" to an invite. The insert policy on invite_rsvps checks the
-- invite is live, but the person saying yes can't read someone else's
-- show_invites row, so that check always failed. This function does the same
-- check with the owner's rights and records the yes for whoever is signed in.
create or replace function public.join_show_invite(invite_token text)
returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return false; end if;
  if not exists (
    select 1 from public.show_invites
    where token = invite_token and revoked_at is null and show_date >= current_date - 1
  ) then return false; end if;
  insert into public.invite_rsvps (token, user_id) values (invite_token, auth.uid())
  on conflict do nothing;
  return true;
end
$$;
revoke all on function public.join_show_invite(text) from public;
grant execute on function public.join_show_invite(text) to authenticated;

-- Where each logged show happened, at city level, for Near me on the Feed.
-- A log used to keep only the venue's name. lib/shows/locate.ts works out
-- the city and its coordinates from the show's id (catalogue row, festival
-- lineup or setlist.fm venue), and lib/pendingLogs.ts saves them once a log
-- syncs; scripts/backfill-log-places.mjs fills in logs made before this.
-- These are a venue's or a city's coordinates, never anyone's own location.
alter table public.logged_shows
  add column if not exists city text,
  add column if not exists lat  double precision,
  add column if not exists lng  double precision;

-- Artists and venues someone follows, for the Upcoming tab's Following view
-- (app/upcoming, lib/followedNames.ts). Run by hand in the SQL editor, like
-- everything else in this file; until it has run, Follow buttons fail with a
-- note and Following shows nothing.
--
-- A follow is a name, not an id: the catalogue has no artist or venue table,
-- and /artists?name= and /venues?name=&city=&state= are matched on names
-- ignoring case, so a follow is too. A venue is its name and its city, the
-- way the venue pages count rooms. Owner-only, like saved_shows: what you
-- follow says where you'll likely be.
create table if not exists public.artist_venue_follows (
  id         uuid default gen_random_uuid() primary key,
  user_id    uuid references public.profiles(id) on delete cascade not null,
  kind       text not null check (kind in ('artist', 'venue')),
  name       text not null,
  city       text not null default '',
  state      text not null default '',
  created_at timestamp with time zone not null default now()
);
create unique index if not exists artist_venue_follows_unique
  on public.artist_venue_follows (user_id, kind, lower(name), lower(city), state);
alter table public.artist_venue_follows enable row level security;
drop policy if exists "artist_venue_follows_read" on public.artist_venue_follows;
create policy "artist_venue_follows_read" on public.artist_venue_follows for select using (auth.uid() = user_id);
drop policy if exists "artist_venue_follows_insert" on public.artist_venue_follows;
create policy "artist_venue_follows_insert" on public.artist_venue_follows for insert with check (auth.uid() = user_id);
drop policy if exists "artist_venue_follows_delete" on public.artist_venue_follows;
create policy "artist_venue_follows_delete" on public.artist_venue_follows for delete using (auth.uid() = user_id);

-- Notifications (components/NotificationsSection.tsx, lib/notifications.ts).
-- There is no notifications table: the list is worked out on each load from
-- follows, show_likes, show_comments, show_tags and saved_shows, the way
-- saved-show reminders are. This is the one thing it stores: when you last
-- opened the list on You. The dock's badge counts what's newer than it. The
-- existing profiles_update policy already limits the write to your own row.
-- Until this has run, the app keeps the time in the browser instead.
alter table public.profiles add column if not exists notifications_seen_at timestamp with time zone;

-- The Wrapped popup (components/wrapped/, lib/wrapped/).
--
-- Its switch is the wrapped_popup row in app_settings, written by /admin
-- ({ "on": true, "since": "<when it was switched on>" }), so no table of
-- its own. It runs to the end of that December (lib/wrapped/popup.ts).
--
-- The admin page's funnel for it (saw it, added screenshots, logged a show,
-- signed up) is site_events rows of a third kind, 'wrapped', with the step
-- in `source` (app/api/wrapped/event). Until this has run, those inserts
-- fail and are only logged, and the funnel reads zero.
alter table public.site_events drop constraint if exists site_events_kind_check;
alter table public.site_events add constraint site_events_kind_check
  check (kind in ('scan', 'visit', 'wrapped'));
create index if not exists site_events_wrapped_idx on public.site_events (created_at) where kind = 'wrapped';

-- Support-act search (lib/shows/repository.ts searchStoredShows; docs/show-coverage-audit.md, gap 9).
--
-- The Log screen's search matched only a show's headliner and venue, so a
-- name further down the bill (a support act, or any festival act but the
-- first) found nothing even though the show was stored. `support` is a
-- text[], which a trigram index can't search, so this keeps a plain-text copy
-- of it, maintained by a trigger because array_to_string isn't immutable
-- enough for a generated column.
--
-- Until this has run, the app works exactly as before: the support query
-- fails once per server instance, is logged, and the search carries on
-- without it. Safe to re-run. The backfill touches every row that has a
-- support list once, and the index build can take a little while on a large
-- table; run it outside peak hours.
alter table public.shows add column if not exists support_text text;

create or replace function public.shows_set_support_text() returns trigger
language plpgsql as $$
begin
  new.support_text := array_to_string(new.support, ' | ');
  return new;
end;
$$;

drop trigger if exists shows_support_text on public.shows;
create trigger shows_support_text
  before insert or update of support on public.shows
  for each row execute function public.shows_set_support_text();

update public.shows
   set support_text = array_to_string(support, ' | ')
 where support is not null and support_text is null;

create index if not exists shows_support_text_trgm_idx on public.shows using gin (support_text gin_trgm_ops);

-- Retiring email accounts after the move to phone sign-up.
--
-- An old email account keeps its profile, and so its username. Someone who
-- comes back and signs up by phone is a brand-new auth user, picks the same
-- name at "Who's at the show?", and hits "That username is taken" because the
-- old profile still holds it. This retires those accounts so the person
-- starts fresh: the profile (and, by cascade, their logs, saved shows,
-- follows and the rest) is deleted, which frees the username. The auth.users
-- row stays, so their email is still in Supabase for you, and it is banned so
-- the old email login can't be used by mistake.
--
-- Before anything is deleted, the profile and every log are copied to
-- retired_profiles / retired_logged_shows (no RLS policies, so only the
-- dashboard and service role can read them). Nothing else is snapshotted.
--
-- Run it by hand, dry first:
--   select * from public.retire_email_accounts('2026-11-11', true);   -- lists who
--   select * from public.retire_email_accounts('2026-11-11', false);  -- does it
-- The date is the day phone sign-up went live: only email accounts created
-- BEFORE it are touched, so anyone who signed up by email through the /admin
-- "email" fallback since then is left alone. Accounts with a phone number
-- are never touched. One person can be retired by passing their email as the
-- third argument.
create table if not exists public.retired_profiles (
  like public.profiles including defaults,
  email text,
  retired_at timestamptz not null default now()
);
create table if not exists public.retired_logged_shows (
  like public.logged_shows including defaults,
  retired_at timestamptz not null default now()
);
alter table public.retired_profiles enable row level security;
alter table public.retired_logged_shows enable row level security;

create or replace function public.retire_email_accounts(
  created_before date,
  dry_run boolean default true,
  only_email text default null
)
returns table (user_id uuid, email text, username text, logs bigint, action text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  create temporary table _targets on commit drop as
    select u.id, u.email::text as email, p.username,
           (select count(*) from public.logged_shows l where l.user_id = u.id) as logs
      from auth.users u
      join public.profiles p on p.id = u.id
     where u.email is not null and u.email <> ''
       and coalesce(u.phone, '') = ''
       and u.created_at < created_before
       and (only_email is null or lower(u.email) = lower(only_email));

  if not dry_run then
    insert into public.retired_profiles
      select p.*, t.email, now() from public.profiles p join _targets t on t.id = p.id;
    insert into public.retired_logged_shows
      select l.*, now() from public.logged_shows l join _targets t on t.id = l.user_id;
    update auth.users set banned_until = 'infinity' where id in (select id from _targets);
    delete from public.profiles where id in (select id from _targets);
  end if;

  return query
    select t.id, t.email, t.username, t.logs,
           case when dry_run then 'would retire' else 'retired' end
      from _targets t order by t.email;
end;
$$;
revoke all on function public.retire_email_accounts(date, boolean, text) from public, anon, authenticated;

-- The admin page's account list (app/api/admin/stats). It used to ask auth's
-- own list-users endpoint, which answered 500 when the database was short of
-- memory; this reads the same columns straight from auth.users. Service role
-- only: it returns every account's phone number.
create or replace function public.admin_users()
returns table (
  id uuid,
  phone text,
  created_at timestamptz,
  phone_confirmed_at timestamptz,
  last_sign_in_at timestamptz,
  signup_source text
)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.phone::text, u.created_at, u.phone_confirmed_at, u.last_sign_in_at,
         u.raw_user_meta_data ->> 'signup_source'
  from auth.users u
  order by u.created_at, u.id
$$;
revoke all on function public.admin_users() from public, anon, authenticated;
grant execute on function public.admin_users() to service_role;

-- Comments can be edited by their author (delete was already allowed by
-- "show_comments_delete"). Only the body may change, so a comment can't be
-- moved to another log or handed to another user.
revoke update on public.show_comments from anon, authenticated;
grant update (body) on public.show_comments to authenticated;
drop policy if exists "show_comments_update" on public.show_comments;
create policy "show_comments_update" on public.show_comments for update
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Ticket links for upcoming shows. ticket_url is the event's Ticketmaster
-- page, or the venue's own page for a show read from its website; the nightly
-- syncs fill it in as they next see each show. The app checks for the column
-- before naming it (lib/shows/ticketColumn.ts), so nothing breaks before this
-- runs, and links appear within five minutes after.
alter table public.shows add column if not exists ticket_url text;

-- Taps on "Get tickets" are site_events of a fourth kind, 'ticket', with the
-- show's id in `source` (app/api/tickets/click). Until this runs those inserts
-- fail and are only logged, and /admin counts zero.
alter table public.site_events drop constraint if exists site_events_kind_check;
alter table public.site_events add constraint site_events_kind_check
  check (kind in ('scan', 'visit', 'wrapped', 'ticket'));

-- A copy of /admin as each Pacific day ended, for /admin/history. Written
-- just after midnight Pacific by /api/cron/admin-snapshot with the service
-- role. RLS is on with no policies, so nobody else can read it: it holds
-- usernames, reviews and sign-up numbers. Until this runs, the nightly job
-- fails (and logs why) and /admin/history says to run it.
create table if not exists public.admin_snapshots (
  day      date primary key,
  taken_at timestamptz not null default now(),
  snapshot jsonb not null
);
alter table public.admin_snapshots enable row level security;
revoke all on public.admin_snapshots from anon, authenticated;

-- ── Review texts ─────────────────────────────────────────────────────────────
-- After a saved show, one of the team texts its owner to review it, by hand
-- from /admin/texts (lib/reviewTexts.ts). Saving a show with a phone account
-- records consent in saved_shows.text_opt_in_at (the line under Save says so).
-- review_texted_at stops a second text; 1970-01-01 in it means skipped, not
-- texted. profiles.review_texts_off_at stops them all: an admin sets it with
-- "Don't text again" when someone replies STOP. review_texts_mode is unused
-- now: it switched the automatic texts this replaced.
alter table public.saved_shows add column if not exists review_texted_at timestamp with time zone;
alter table public.profiles add column if not exists review_texts_off_at timestamp with time zone;
insert into public.app_settings (key, value) values ('review_texts_mode', '"off"')
on conflict (key) do nothing;

-- ── Saved shows on a public profile ──────────────────────────────────────────
-- A person's upcoming saved shows appear on their public profile (/u/<name>,
-- components/PublicSavedShows.tsx) for anyone who opens it. saved_shows itself
-- stays owner-only under RLS: visitors don't read the table, they call this,
-- which is security definer like get_show_invite() and returns only the
-- columns the page draws, only shows still to come (a day of slack, since the
-- server's date is UTC and the page trims to the visitor's own today), not
-- dismissed, and not already logged. The date comes from the catalogue when it
-- has the show, so one that has been rescheduled shows its new day before its
-- owner has opened You. At most 30, soonest first. "Get tickets" links aren't
-- returned here: the page reads them from the catalogue itself, so this
-- doesn't depend on shows.ticket_url having been added.
create or replace function public.get_public_saved_shows(profile_id uuid)
returns table (
  id uuid, show_id text, artist text, venue text, city text, state text, show_date date, image_url text
)
language sql stable security definer set search_path = public as $$
  select s.id, s.show_id, s.artist, s.venue, s.city, s.state,
         coalesce(c.show_date, s.show_date) as show_date, s.image_url
  from public.saved_shows s
  left join public.shows c on c.id = s.show_id
  where s.user_id = profile_id
    and s.dismissed_at is null
    and coalesce(c.show_date, s.show_date) >= current_date - 1
    and not exists (
      select 1 from public.logged_shows l where l.user_id = s.user_id and l.artist_id = s.show_id
    )
  order by coalesce(c.show_date, s.show_date), s.created_at
  limit 30
$$;
grant execute on function public.get_public_saved_shows(uuid) to anon, authenticated;

-- ── Crews on a public profile ────────────────────────────────────────────────
-- A "crew" is who else is going to a show someone has listed under "Going to"
-- on their profile (components/PublicSavedShows.tsx): the people who have that
-- show saved AND follow, and are followed by, the profile's owner. Nothing is
-- stored for it. Joining is just saving the show to your own list (the same
-- "I'm going too" as an invite link), and leaving is removing it, so a crew
-- grows when someone you follow back taps join on your profile, or opens an
-- invite link (/i/<token>) one of you shared, and can't be out of step with
-- saved_shows. saved_shows stays owner-only under RLS: this is security
-- definer like get_public_saved_shows() and returns only the columns the page
-- draws. It covers the same upcoming shows that function returns, at most 8
-- people each, in the order they joined, skips anyone who has logged the show,
-- and hides anyone the signed-in viewer has blocked or been blocked by
-- (auth.uid() is the caller's even inside a security definer function).
create or replace function public.get_show_crews(profile_id uuid)
returns table (
  show_id text, user_id uuid, username text, display_name text, avatar_url text
)
language sql stable security definer set search_path = public as $$
  select g.show_id, crew.user_id, crew.username, crew.display_name, crew.avatar_url
  from public.get_public_saved_shows(profile_id) g
  cross join lateral (
    select s.user_id, p.username, p.display_name, p.avatar_url, s.created_at
    from public.saved_shows s
    join public.profiles p on p.id = s.user_id
    where s.show_id = g.show_id
      and s.user_id <> profile_id
      and s.dismissed_at is null
      and exists (select 1 from public.follows f where f.follower_id = profile_id and f.following_id = s.user_id)
      and exists (select 1 from public.follows f where f.follower_id = s.user_id and f.following_id = profile_id)
      and not exists (
        select 1 from public.logged_shows l where l.user_id = s.user_id and l.artist_id = s.show_id
      )
      and not private.is_blocked_with(s.user_id)
    order by s.created_at
    limit 8
  ) crew
  order by g.show_date, g.show_id, crew.created_at
$$;
grant execute on function public.get_show_crews(uuid) to anon, authenticated;

-- ── Who's going, on an invite's link preview ─────────────────────────────────
-- The preview a group chat draws for /i/<token> (/api/og/invite) shows photos
-- and first names of everyone going: the owner (unless the invite is
-- anonymous) then the people who said "I'm in", in the order they did, at most
-- 8. Only for a live invite, like get_show_invite(), and only the columns the
-- card draws. Anyone holding the link sees them, so it is what the people who
-- tapped "I'm going too" are agreeing to.
create or replace function public.get_invite_going(invite_token text)
returns table (username text, display_name text, avatar_url text)
language sql stable security definer set search_path = public as $$
  select p.username, p.display_name, p.avatar_url
  from (
    select i.owner_id as uid, 0 as ord, i.created_at as at
    from public.show_invites i
    where i.token = invite_token and not i.anonymous and i.revoked_at is null and i.show_date >= current_date - 1
    union all
    select r.user_id, 1, r.created_at
    from public.invite_rsvps r
    join public.show_invites i on i.token = r.token
    where r.token = invite_token and i.revoked_at is null and i.show_date >= current_date - 1
  ) g
  join public.profiles p on p.id = g.uid
  order by g.ord, g.at
  limit 8
$$;
grant execute on function public.get_invite_going(text) to anon, authenticated;

-- ── Genre filter on Upcoming, and sort by rating on the Feed ─────────────────
-- Run by hand in the Supabase SQL editor, like the rest of this file. Both
-- pieces are safe to run before the app that uses them is live, and the app is
-- safe without them (it checks for the genre column before naming it, and the
-- Feed falls back to a close ordering if show_score isn't there).

-- 1. shows.genre: one of the ids in lib/shows/genre.ts. Every show gets one:
-- Ticketmaster's classification where it says something, else a best guess
-- (lib/shows/guessGenre.ts). The Upcoming tab's genre chips filter on it
-- (/api/shows/search?genre=...). The app fills blank rows itself
-- (fillBlankGenres), so nothing here needs re-running when genres change.
alter table public.shows add column if not exists genre text;

-- A head start for tonight, from what's already stored: the sync picked each
-- show's emoji from the same Ticketmaster genre (lib/ticketmaster.ts), and
-- three of those emoji name exactly one of the seven buckets. The rest
-- (rock, indie, pop, hip-hop) share an emoji with each other, so they wait for
-- the sync. Safe to re-run; only touches upcoming Ticketmaster rows with no
-- genre yet.
update public.shows
   set genre = case emoji when '🎧' then 'electronic' when '💃' then 'latin' when '🎶' then 'rnb-soul' end
 where genre is null
   and source = 'ticketmaster'
   and emoji in ('🎧', '💃', '🎶')
   and show_date >= current_date - 1;

-- 2. A log's score, for "Highest rated" and "Lowest rated" on the Feed. It's
-- the two ratings averaged, as lib/rating.ts computes it (computeShowScore),
-- and a log missing either rating has none. A function over the row, not a
-- column: PostgREST lets a request order by it (order=show_score.desc), and
-- logged_shows itself stays as it is, which matters because
-- retire_email_accounts() copies whole rows with `select l.*`.
create or replace function public.show_score(public.logged_shows)
returns numeric
language sql stable as $$
  select ($1.performance_rating + $1.venue_rating) / 2.0
$$;

-- ============================================================
-- Profile song: one track on a profile, {id, title, artist, cover}
-- (id is Deezer's; the 30-second preview is looked up at play time).
-- Run by hand. Until it has run, the strip simply doesn't show.
-- ============================================================
alter table public.profiles add column if not exists song jsonb;

-- ── Feedback chat ────────────────────────────────────────────────────────────
-- "Talk to Gigl." (components/FeedbackChat.tsx, lib/feedback.ts): the small
-- bubble on Feed, Upcoming, Rankings and You opens a scripted chat (no AI)
-- where someone sends a bug, an idea or some love, with an optional
-- screenshot and an optional star rating. The team answers from
-- /admin/feedback (app/api/admin/feedback), which writes with the service
-- role, and the answer appears in the same chat.
--
-- feedback is each thread's first message; feedback_messages is the
-- conversation after it, team replies and the person's follow-ups alike.
-- People read only their own threads. What they can write is held down by
-- column grants as well as RLS, because Supabase grants anon and
-- authenticated everything on a new public table and a policy can't say which
-- columns a write names. So all of it is revoked and only this is handed
-- back: a new thread's own fields (status, created_at and updated_at take
-- their defaults), its rating afterwards, and a follow-up's thread and text.
-- A team reply can't be forged (from_team and author_name aren't granted, and
-- the insert policy checks them as well), and nothing can be deleted except
-- by the account going, when the rows cascade with the auth user.
--
-- A new message moves its thread: the trigger stamps updated_at, which the
-- inbox sorts on, and sets status to 'replied' for a team reply or back to
-- 'new' for the person's follow-up, a 'done' thread included. Security
-- definer, because people can't write either column themselves.
--
-- Screenshots go in the private feedback-shots bucket, in the sender's own
-- folder (<user id>/<name>.jpg). People can upload there and read their own
-- through signed URLs; /admin/feedback signs its URLs with the service role,
-- and lib/accountDeletion.ts empties the folder.
--
-- Until this has run, the chat says feedback isn't switched on yet and
-- /admin/feedback says to run it. Safe to re-run.
create table if not exists public.feedback (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  kind        text not null check (kind in ('bug', 'idea', 'love')),
  body        text not null check (char_length(btrim(body)) between 1 and 2000),
  shot_path   text check (shot_path is null or char_length(shot_path) <= 200),  -- object in feedback-shots: <user id>/<name>.jpg
  page        text check (page is null or char_length(page) <= 200),            -- pathname the chat was opened on
  user_agent  text check (user_agent is null or char_length(user_agent) <= 400),
  rating      smallint check (rating between 1 and 5),                           -- "How's Gigl so far?", optional, set after sending
  status      text not null default 'new' check (status in ('new', 'replied', 'done')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()                                 -- last message either way; the inbox sorts on it
);
create table if not exists public.feedback_messages (
  id           uuid primary key default gen_random_uuid(),
  feedback_id  uuid not null references public.feedback(id) on delete cascade,
  from_team    boolean not null default false,
  author_name  text check (author_name is null or char_length(author_name) <= 40),  -- team replies are signed ("— Alex")
  body         text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at   timestamptz not null default now()
);
create index if not exists feedback_user_created_idx on public.feedback (user_id, created_at);
create index if not exists feedback_status_updated_idx on public.feedback (status, updated_at desc);
create index if not exists feedback_messages_thread_idx on public.feedback_messages (feedback_id, created_at);

-- Revoking all also takes back any column grants, so a re-run starts clean.
revoke all on public.feedback, public.feedback_messages from anon, authenticated;
grant select on public.feedback, public.feedback_messages to authenticated;
grant insert (user_id, kind, body, shot_path, page, user_agent, rating) on public.feedback to authenticated;
grant update (rating) on public.feedback to authenticated;
grant insert (feedback_id, body) on public.feedback_messages to authenticated;
grant all on public.feedback, public.feedback_messages to service_role;

alter table public.feedback enable row level security;
drop policy if exists "feedback_read" on public.feedback;
create policy "feedback_read" on public.feedback for select to authenticated
  using (auth.uid() = user_id);
drop policy if exists "feedback_insert" on public.feedback;
create policy "feedback_insert" on public.feedback for insert to authenticated
  with check (
    auth.uid() = user_id
    and status = 'new'
    -- A screenshot can only be one in the sender's own folder, so a thread
    -- can't point /admin/feedback at someone else's file.
    and (shot_path is null or split_part(shot_path, '/', 1) = auth.uid()::text)
  );
drop policy if exists "feedback_update" on public.feedback;
create policy "feedback_update" on public.feedback for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table public.feedback_messages enable row level security;
drop policy if exists "feedback_messages_read" on public.feedback_messages;
create policy "feedback_messages_read" on public.feedback_messages for select to authenticated
  using (exists (
    select 1 from public.feedback f
    where f.id = feedback_messages.feedback_id and f.user_id = auth.uid()
  ));
drop policy if exists "feedback_messages_insert" on public.feedback_messages;
create policy "feedback_messages_insert" on public.feedback_messages for insert to authenticated
  with check (
    from_team = false
    and author_name is null
    and exists (
      select 1 from public.feedback f
      where f.id = feedback_messages.feedback_id and f.user_id = auth.uid()
    )
  );

create or replace function public.feedback_message_added()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.feedback
     set updated_at = now(),
         status = case when new.from_team then 'replied' else 'new' end
   where id = new.feedback_id;
  return new;
end;
$$;
revoke all on function public.feedback_message_added() from public, anon, authenticated;
drop trigger if exists feedback_message_added on public.feedback_messages;
create trigger feedback_message_added
  after insert on public.feedback_messages
  for each row execute function public.feedback_message_added();

-- The screenshots' bucket: private, 5 MB, images only. A re-run puts those
-- settings back if they were changed by hand.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('feedback-shots', 'feedback-shots', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "feedback_shots_insert" on storage.objects;
create policy "feedback_shots_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'feedback-shots' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "feedback_shots_read" on storage.objects;
create policy "feedback_shots_read" on storage.objects for select to authenticated
  using (bucket_id = 'feedback-shots' and (storage.foldername(name))[1] = auth.uid()::text);

-- Likes on a comment (the heart under each comment in components/CommentsModal.tsx).
-- One row per (comment, person), like show_likes: read by everyone except
-- people you've blocked or who've blocked you (private.is_blocked_with, above;
-- so a blocked person's likes leave the count and the "Liked by" list), written
-- only as yourself, and deleted with the comment or the account. Until this
-- runs the app can't read the table and simply shows no hearts on comments.
create table if not exists public.comment_likes (
  id uuid default gen_random_uuid() primary key,
  comment_id uuid references public.show_comments(id) on delete cascade not null,
  user_id uuid references public.profiles(id) on delete cascade not null,
  created_at timestamp with time zone default now(),
  unique(comment_id, user_id)
);

alter table public.comment_likes enable row level security;

drop policy if exists "comment_likes_read" on public.comment_likes;
drop policy if exists "comment_likes_insert" on public.comment_likes;
drop policy if exists "comment_likes_delete" on public.comment_likes;
create policy "comment_likes_read" on public.comment_likes for select using (not private.is_blocked_with(user_id));
create policy "comment_likes_insert" on public.comment_likes for insert with check (auth.uid() = user_id);
create policy "comment_likes_delete" on public.comment_likes for delete using (auth.uid() = user_id);

-- ── Find friends ─────────────────────────────────────────────────────────────
-- Phone sign-up keeps each number on auth.users, and /api/friends/match reads it
-- there through public.admin_users() above, so the two copies on profiles are no
-- longer used. Run this once that change is live in production, not before.
-- The first line is the opt-out flag from further up, which was never run.
alter table public.profiles add column if not exists discoverable_by_phone boolean not null default true;
alter table public.profiles drop column if exists phone_number;
alter table public.profiles drop column if exists phone_verified;

-- ── The sender's own "I'm in" ────────────────────────────────────────────────
-- An anonymous invite doesn't say whose it is, so its sender could tap "I'm
-- going too" on it and be listed as someone going, by name. These two replace
-- the definitions further up.

-- 1. join_show_invite(): the sender's yes is accepted and records nothing.
create or replace function public.join_show_invite(invite_token text)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  sender uuid;
begin
  if auth.uid() is null then return false; end if;
  select owner_id into sender from public.show_invites
   where token = invite_token and revoked_at is null and show_date >= current_date - 1;
  if not found then return false; end if;
  if sender = auth.uid() then return true; end if;
  insert into public.invite_rsvps (token, user_id) values (invite_token, auth.uid())
  on conflict do nothing;
  return true;
end
$$;

-- 2. get_invite_going(): a sender's earlier yes is left out. It had never been
-- run by 2026-12-29, so invite previews show nobody: running this one turns on
-- names and photos of everyone going. Deploy the app first, since lib/ogCard.tsx
-- failed on any preview with someone to draw until this same change.
create or replace function public.get_invite_going(invite_token text)
returns table (username text, display_name text, avatar_url text)
language sql stable security definer set search_path = public as $$
  select p.username, p.display_name, p.avatar_url
  from (
    select i.owner_id as uid, 0 as ord, i.created_at as at
    from public.show_invites i
    where i.token = invite_token and not i.anonymous and i.revoked_at is null and i.show_date >= current_date - 1
    union all
    select r.user_id, 1, r.created_at
    from public.invite_rsvps r
    join public.show_invites i on i.token = r.token
    where r.token = invite_token and r.user_id <> i.owner_id
      and i.revoked_at is null and i.show_date >= current_date - 1
  ) g
  join public.profiles p on p.id = g.uid
  order by g.ord, g.at
  limit 8
$$;
grant execute on function public.get_invite_going(text) to anon, authenticated;

-- ── Names in the saved copies of /admin ──────────────────────────────────────
-- Deleting an account or a log says it's gone straight away, but each night's
-- copy in admin_snapshots kept the usernames and reviews in its latest lists.
-- New copies hold only ids (lib/adminSnapshots.ts), and the app never shows
-- what older ones hold; this takes the words out of those. Run it once the
-- change is live in production, not before, or the next night's copy has them
-- again. Safe to run twice.
update public.admin_snapshots a
set snapshot = jsonb_set(
  jsonb_set(a.snapshot, '{stats,latestLogs}', (
    select coalesce(jsonb_agg(l.item || '{"username": null, "review": null}'::jsonb order by l.n), '[]'::jsonb)
    from jsonb_array_elements(a.snapshot #> '{stats,latestLogs}') with ordinality as l(item, n)
  )),
  '{stats,latestSignups}', (
    select coalesce(jsonb_agg(s.item || '{"username": null}'::jsonb order by s.n), '[]'::jsonb)
    from jsonb_array_elements(a.snapshot #> '{stats,latestSignups}') with ordinality as s(item, n)
  ))
where jsonb_typeof(a.snapshot #> '{stats,latestLogs}') = 'array'
  and jsonb_typeof(a.snapshot #> '{stats,latestSignups}') = 'array';

-- ── Blocked words and reserved usernames ─────────────────────────────────────
-- The same check as lib/blockedWords.ts, for anything that reaches the
-- database without going through the app. Change the two lists together; the
-- reasons for what is and isn't on them are in that file.
--
--   - a review or a comment has the word starred out and is saved, so nobody
--     loses a log over one (a refused log would sit in the phone's queue,
--     trying again forever)
--   - a name or username someone picks is refused, with a message the app shows
--   - the placeholder username a new account starts with (made from an email
--     address by handle_new_user) is swapped for user_<id>, so signing up
--     never fails over one
--
-- Only what's written from now on is checked: names and posts already there
-- are left as they are. A change made here in the SQL editor isn't checked
-- either, so the team can still give an account the username "gigl".
--
-- Until this runs the app's own check is the only one. All of it is one
-- transaction that ends by trying itself out on temporary tables, so if any
-- part is wrong it stops with an error and changes nothing.
begin;

create or replace function private.blocked_words(in_names boolean)
returns text
language sql immutable set search_path = '' as $$
  select 'n[i1!]gg+(?:a|ah|az|as|er|ers|uh)|f[a4@]gg[o0]ts?|f[a4@]gs?'
      || '|k[i1]kes|ch[i1]nks?|sp[i1]cs|g[o0][o0]ks?|pakis|jigaboos?'
      || '|wetbacks?|ragheads?|towelheads?|trann(?:y|ies)|shemales?|retards?|retarded|kys'
      || case when in_names then
         '|(?:mother)?fuck(?:er|ers|ing|ed|s)?|shit|bitch(?:es)?|cunts?|whores?|sluts?'
      || '|porn|rape|rapists?|pedos?|pedophiles?|nazis?|hitler|kkk|penis|vagina|pussy|dildos?'
         else '' end
$$;

create or replace function private.star_out(t text)
returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(t, '\m(?:' || private.blocked_words(false) || ')\M', '***', 'gi')
$$;

create or replace function private.name_allowed(t text)
returns boolean
language sql immutable set search_path = '' as $$
  select not exists (
    select 1
    from unnest(array[t, regexp_replace(t, '[_0-9]+', ' ', 'g'), replace(t, '_', ' '), replace(t, '_', '')]) as v(reading)
    where v.reading ~* ('\m(?:' || private.blocked_words(true) || ')\M')
  )
$$;

create or replace function private.name_reserved(t text)
returns boolean
language sql immutable set search_path = '' as $$
  select lower(replace(t, '_', '')) = any (array[
    'gigl', 'giglapp', 'giglhq', 'giglofficial', 'officialgigl', 'giglsupport', 'giglteam', 'gigladmin', 'giglhelp', 'giglmusic',
    'admin', 'administrator', 'support', 'help', 'helpdesk', 'staff', 'team', 'official', 'moderator', 'mod', 'mods',
    'security', 'safety', 'trust', 'contact', 'info', 'billing', 'legal', 'privacy', 'terms', 'root', 'system',
    'anonymous', 'deleted', 'unknown', 'null', 'undefined', 'everyone', 'you'
  ])
$$;

create or replace function private.star_out_review()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.review is not null then new.review := private.star_out(new.review); end if;
  return new;
end;
$$;

create or replace function private.star_out_comment()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.body := private.star_out(new.body);
  return new;
end;
$$;

create or replace function private.check_names()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  letters text := regexp_replace(lower(coalesce(new.display_name, '')), '[^a-z]', '', 'g');
  had_username text;
  had_name text;
begin
  -- handle_new_user's placeholder.
  if tg_op = 'INSERT' and new.username_set is false then
    if private.name_reserved(new.username) or not private.name_allowed(new.username) then
      new.username := 'user_' || substr(replace(new.id::text, '-', ''), 1, 8);
    end if;
    if not private.name_allowed(coalesce(new.display_name, '')) then new.display_name := null; end if;
    return new;
  end if;

  -- The SQL editor and the service role.
  if auth.uid() is null then return new; end if;

  -- What they already have stays theirs. The app's upserts arrive as an
  -- insert first, so the stored row is read rather than taken from `old`.
  select p.username, p.display_name into had_username, had_name
  from public.profiles p where p.id = new.id;

  if new.username is distinct from had_username
     and (private.name_reserved(new.username) or not private.name_allowed(new.username)) then
    raise exception 'That username can''t be used. Try another.' using errcode = '23514';
  end if;
  if new.display_name is distinct from had_name
     and (not private.name_allowed(coalesce(new.display_name, ''))
          or (letters like 'gigl%' and private.name_reserved(letters))) then
    raise exception 'That name can''t be used on Gigl. Try another.' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists logged_shows_star_out on public.logged_shows;
create trigger logged_shows_star_out before insert or update of review on public.logged_shows
  for each row execute function private.star_out_review();
drop trigger if exists show_comments_star_out on public.show_comments;
create trigger show_comments_star_out before insert or update of body on public.show_comments
  for each row execute function private.star_out_comment();
drop trigger if exists profiles_check_names on public.profiles;
create trigger profiles_check_names before insert or update of username, display_name on public.profiles
  for each row execute function private.check_names();

-- The try-out. Temporary tables with the same triggers: no real row is touched.
create temporary table try_reviews (review text) on commit drop;
create trigger t before insert or update of review on try_reviews for each row execute function private.star_out_review();
create temporary table try_comments (body text) on commit drop;
create trigger t before insert or update of body on try_comments for each row execute function private.star_out_comment();
create temporary table try_profiles (id uuid, username text, display_name text, username_set boolean) on commit drop;
create trigger t before insert or update of username, display_name on try_profiles for each row execute function private.check_names();

do $$
declare
  someone constant uuid := '00000000-0000-4000-8000-000000000001';
  refused boolean;
  try_name text;
begin
  insert into try_reviews values ('what a f4ggot show'), ('Fucking great. Van Dyke Parks in Scunthorpe, chinking glasses'), (null);
  if (select count(*) from try_reviews where review = 'what a *** show') <> 1
     or (select count(*) from try_reviews where review = 'Fucking great. Van Dyke Parks in Scunthorpe, chinking glasses') <> 1
     or (select count(*) from try_reviews where review is null) <> 1 then
    raise exception 'blocked words: the review check is wrong';
  end if;
  insert into try_comments values ('Retarded, honestly'), ('loved it');
  if (select count(*) from try_comments where body in ('***, honestly', 'loved it')) <> 2 then
    raise exception 'blocked words: the comment check is wrong';
  end if;

  insert into try_profiles values (someone, 'admin', 'admin', false);
  if (select username from try_profiles) <> 'user_00000000' then
    raise exception 'blocked words: the placeholder username is wrong';
  end if;

  perform set_config('request.jwt.claim.sub', someone::text, true);
  update try_profiles set username = 'dick_dale_fan', display_name = 'Cassandra Dyke', username_set = true;
  foreach try_name in array array['admin', 'gigl_support', 'shit_99', 's_h_i_t'] loop
    refused := false;
    begin
      update try_profiles set username = try_name;
    exception when check_violation then refused := true;
    end;
    if not refused then raise exception 'blocked words: the username % was let through', try_name; end if;
  end loop;
  refused := false;
  begin
    update try_profiles set display_name = 'Gigl Support';
  exception when check_violation then refused := true;
  end;
  if not refused then raise exception 'blocked words: the name Gigl Support was let through'; end if;
  perform set_config('request.jwt.claim.sub', '', true);
end;
$$;

commit;

-- ── Notification settings ────────────────────────────────────────────────────
-- The switches on /settings (lib/notificationSettings.ts). No row means
-- everything is on. A table of its own because anyone can read profiles, and
-- nobody else needs to know what you've turned off. Safe to run any time, and
-- twice: until it has, the choice is kept in the browser.
create table if not exists public.notification_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  people boolean not null default true,
  reactions boolean not null default true,
  shows boolean not null default true,
  updated_at timestamp with time zone not null default now()
);
alter table public.notification_settings enable row level security;
revoke all on public.notification_settings from anon;
grant select, insert, update on public.notification_settings to authenticated;
drop policy if exists "notification_settings_read" on public.notification_settings;
create policy "notification_settings_read" on public.notification_settings for select using (auth.uid() = user_id);
drop policy if exists "notification_settings_insert" on public.notification_settings;
create policy "notification_settings_insert" on public.notification_settings for insert with check (auth.uid() = user_id);
drop policy if exists "notification_settings_update" on public.notification_settings;
create policy "notification_settings_update" on public.notification_settings for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
