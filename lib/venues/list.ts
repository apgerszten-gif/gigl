// The venues whose own websites the nightly venue sync reads
// (app/api/cron/sync-venues): ten independent rooms in each of the 20 most
// populous US cities (Census Bureau, July 2025 estimates), New York down to
// Nashville, which takes in Austin.
//
// The point is the shows Ticketmaster doesn't carry - rooms that sell
// through DICE, Eventbrite, their own box office or a door. Rooms that sell
// through Ticketmaster are fine to list too: the sync drops any show the
// catalogue already has (see dedupe in lib/venues/sync.ts).
//
// `url` can be the home page. When it has no events on it, the sync follows
// one same-site link that looks like the calendar ("Calendar", "Shows",
// "Events"), so a venue only needs an exact calendar URL when its menu calls
// the page something else.
//
// `city` on a venue is only for one outside its group's city proper -
// Brooklyn, Mesa, Solana Beach - so its shows file under the right place.
// The /admin venue report says which of these produced shows on the last
// run; one that never does is worth replacing.

import { SYNC_CITIES } from '../shows/cities'
import type { GenreId } from '../shows/genre'

export interface VenueSeed {
  name: string
  url:  string
  city?: string
  // A promoter's calendar rather than one room's: each listing keeps its
  // own venue and city. Electronic music especially is booked by promoters
  // across rooms that sell only on DICE (Framework runs Reframe Studios,
  // which Ticketmaster lists with no events), so the room has no feed of
  // its own and the promoter is the only source.
  promoter?: boolean
  // What the room books most: a venue site seldom says what a night sounds
  // like, so this is the guess for an act nothing else classifies.
  genre: GenreId
  // Nearly every night is that one kind, so it beats what the act is called
  // elsewhere.
  oneKind?: boolean
  // Its calendar has titles only and each event's own page names the openers
  // (lineupOf in lib/venues/parse.ts): one more request per upcoming show.
  lineups?: boolean
}

interface VenueCity {
  city:   string
  state:  string
  // IANA zone, for turning UTC timestamps into the local date of the show.
  tz:     string
  venues: VenueSeed[]
}

export interface Venue {
  id:    string
  name:  string
  url:   string
  city:  string
  state: string
  tz:    string
  // The group city as SYNC_CITIES labels it ("Los Angeles, CA"), matching the
  // Ticketmaster rows' metro column.
  metro: string
  // City centroid: the fallback position for a show whose listing carries no
  // coordinates, the same fallback the Ticketmaster sync uses.
  lat:   number | null
  lng:   number | null
  promoter: boolean
  genre: GenreId
  oneKind: boolean
  lineups: boolean
}

const VENUE_CITIES: VenueCity[] = [
  {
    city: 'New York', state: 'NY', tz: 'America/New_York',
    venues: [
      { name: 'Baby\'s All Right', url: 'https://babysallright.com', city: 'Brooklyn', genre: 'indie-alt' },
      { name: 'Union Pool', url: 'https://union-pool.com', city: 'Brooklyn', genre: 'indie-alt' },
      { name: 'Elsewhere', url: 'https://www.elsewhere.club', city: 'Brooklyn', genre: 'indie-alt' },
      { name: 'Market Hotel', url: 'https://www.markethotel.org', city: 'Brooklyn', genre: 'indie-alt' },
      { name: 'Saint Vitus', url: 'https://saintvitusbar.com', city: 'Brooklyn', genre: 'rock', oneKind: true },
      { name: 'Pianos', url: 'https://www.pianosnyc.com', genre: 'indie-alt' },
      { name: 'Le Poisson Rouge', url: 'https://lpr.com', genre: 'indie-alt' },
      { name: 'Public Records', url: 'https://publicrecords.nyc', city: 'Brooklyn', genre: 'electronic' },
      { name: 'Rockwood Music Hall', url: 'https://www.rockwoodmusichall.com', genre: 'indie-alt' },
      { name: 'Barbès', url: 'https://www.barbesbrooklyn.com', city: 'Brooklyn', genre: 'jazz-blues' },
      // Dance clubs, largest rooms first (by capacity). Most sell through
      // Tixr, DICE or Resident Advisor, which the reader can't see, so the
      // /admin venue report says which of these actually produce shows.
      { name: 'Avant Gardner', url: 'https://avant-gardner.com', city: 'Brooklyn', genre: 'electronic' },
      { name: 'Knockdown Center', url: 'https://knockdown.center', city: 'Maspeth', genre: 'electronic' },
      { name: 'Brooklyn Storehouse', url: 'https://www.brooklynstorehouse.com', city: 'Brooklyn', genre: 'electronic' },
      { name: 'Webster Hall', url: 'https://www.websterhall.com', genre: 'indie-alt' },
      { name: 'Stage48', url: 'https://www.stage48.com', genre: 'electronic' },
      { name: 'Good Room', url: 'https://goodroombk.com', city: 'Brooklyn', genre: 'electronic', oneKind: true },
      { name: 'Nowadays', url: 'https://nowadays.nyc', city: 'Ridgewood', genre: 'electronic', oneKind: true },
      { name: 'Schimanski', url: 'https://www.schimanskinyc.com', city: 'Brooklyn', genre: 'electronic' },
      { name: 'Basement', url: 'https://www.basementny.net', city: 'Queens', genre: 'electronic', oneKind: true },
      { name: 'Le Bain', url: 'https://www.lebainnewyork.com', genre: 'electronic', oneKind: true },
    ],
  },
  {
    city: 'Los Angeles', state: 'CA', tz: 'America/Los_Angeles',
    venues: [
      { name: 'Brownies & Lemonade', url: 'https://www.browniesandlemonade.com', promoter: true, genre: 'electronic', oneKind: true },
      { name: 'The Echo', url: 'https://www.theecho.com', genre: 'indie-alt' },
      { name: 'Zebulon', url: 'https://zebulon.la', genre: 'indie-alt' },
      { name: 'The Smell', url: 'https://www.thesmell.org', genre: 'rock' },
      { name: 'Moroccan Lounge', url: 'https://themoroccan.com', genre: 'indie-alt' },
      { name: 'Lodge Room', url: 'https://www.lodgeroomhlp.com', genre: 'indie-alt' },
      { name: 'Troubadour', url: 'https://www.troubadour.com', genre: 'indie-alt' },
      { name: 'Gold-Diggers', url: 'https://gold-diggers.com', genre: 'indie-alt' },
      { name: 'Hotel Cafe', url: 'https://www.hotelcafe.com', genre: 'indie-alt' },
      { name: 'The Mint', url: 'https://www.themintla.com', genre: 'indie-alt' },
      { name: 'Sam First', url: 'https://www.samfirstbar.com/upcoming-shows', genre: 'jazz-blues', oneKind: true },
      { name: 'Whisky a Go Go', url: 'https://www.whiskyagogo.com', city: 'West Hollywood', genre: 'rock' },
      // Promoters. Framework books Reframe Studios (several thousand, DICE
      // only) and other rooms; its site runs The Events Calendar.
      { name: 'Framework', url: 'https://thisisframework.com', promoter: true, genre: 'electronic', oneKind: true, lineups: true },
      // Dance clubs, largest rooms first (by capacity).
      { name: 'Exchange LA', url: 'https://www.exchangela.com', genre: 'electronic' },
      { name: 'Academy LA', url: 'https://academyla.com', genre: 'electronic', oneKind: true },
      { name: 'Avalon Hollywood', url: 'https://www.avalonhollywood.com', genre: 'electronic' },
      { name: 'Sound Nightclub', url: 'https://www.soundnightclub.com', genre: 'electronic', oneKind: true },
      { name: 'The Belasco', url: 'https://thebelasco.com', genre: 'rock' },
      { name: 'Create Nightclub', url: 'https://www.createnightclub.com', genre: 'electronic' },
      { name: 'Los Globos', url: 'https://www.clublosglobos.com', genre: 'latin' },
      { name: 'Level', url: 'https://www.levelnightclub.com', genre: 'electronic' },
    ],
  },
  {
    city: 'Chicago', state: 'IL', tz: 'America/Chicago',
    venues: [
      { name: 'Empty Bottle', url: 'https://www.emptybottle.com', genre: 'indie-alt' },
      { name: 'Lincoln Hall', url: 'https://lh-st.com', genre: 'indie-alt' },
      { name: 'Hideout', url: 'https://hideoutchicago.com', genre: 'indie-alt' },
      { name: 'Thalia Hall', url: 'https://www.thaliahallchicago.com', genre: 'indie-alt' },
      { name: 'Sleeping Village', url: 'https://www.sleeping-village.com', genre: 'indie-alt' },
      { name: 'Subterranean', url: 'https://subt.net', genre: 'indie-alt' },
      { name: 'Beat Kitchen', url: 'https://www.beatkitchen.com', genre: 'indie-alt' },
      { name: 'Reggies', url: 'https://www.reggieslive.com', genre: 'rock' },
      { name: 'The Whistler', url: 'https://www.whistlerchicago.com', genre: 'jazz-blues' },
      { name: 'Constellation', url: 'https://www.constellation-chicago.com', genre: 'jazz-blues' },
      // Dance clubs, largest rooms first (by capacity).
      { name: 'Radius', url: 'https://www.radiuschicago.com', genre: 'electronic' },
      { name: 'Sound-Bar', url: 'https://www.soundbarchicago.com', genre: 'electronic' },
      { name: 'Prysm', url: 'https://www.prysmchicago.com', genre: 'electronic', oneKind: true },
      { name: 'Studio Paris', url: 'https://www.studioparischicago.com', genre: 'electronic' },
      { name: 'Spybar', url: 'https://www.spybarchicago.com', genre: 'electronic', oneKind: true },
      { name: 'Smartbar', url: 'https://smartbarchicago.com', genre: 'electronic', oneKind: true },
      { name: 'Joy District', url: 'https://www.joydistrictchicago.com', genre: 'electronic' },
      { name: 'Bottled Blonde', url: 'https://www.bottledblondechicago.com', genre: 'electronic' },
    ],
  },
  {
    city: 'Houston', state: 'TX', tz: 'America/Chicago',
    venues: [
      { name: 'White Oak Music Hall', url: 'https://whiteoakmusichall.com', genre: 'indie-alt' },
      { name: 'McGonigel\'s Mucky Duck', url: 'https://www.mcgonigels.com', genre: 'country-folk' },
      { name: 'The Continental Club', url: 'https://continentalclub.com/houston', genre: 'country-folk' },
      { name: 'Shoeshine Charley\'s Big Top Lounge', url: 'https://continentalclub.com/bigtop', genre: 'country-folk' },
      { name: 'Last Concert Cafe', url: 'https://lastconcert.com', genre: 'rock' },
      { name: 'Axelrad Beer Garden', url: 'https://www.axelradhouston.com', genre: 'indie-alt' },
      { name: 'Dan Electro\'s', url: 'https://www.danelectrosheights.com', genre: 'rock' },
      { name: 'Notsuoh', url: 'https://notsuoh.com', genre: 'indie-alt' },
      { name: 'The Secret Group', url: 'https://www.thesecretgrouphtx.com', genre: 'indie-alt' },
      { name: 'The Heights Theater', url: 'https://theheightstheater.com', genre: 'country-folk' },
      // Dance clubs, largest rooms first (by capacity).
      { name: 'Stereo Live', url: 'https://www.stereolivehouston.com', genre: 'electronic' },
      { name: 'Bayou Music Center', url: 'https://www.bayoumusiccenter.com', genre: 'rock' },
      { name: 'Warehouse Live', url: 'https://www.warehouselive.com', genre: 'rock' },
      { name: 'Spire', url: 'https://www.spirehouston.com', genre: 'electronic' },
      { name: 'Rebar', url: 'https://www.rebarhouston.com', genre: 'electronic' },
      { name: 'Cle', url: 'https://www.clehouston.com', genre: 'electronic' },
    ],
  },
  {
    city: 'Phoenix', state: 'AZ', tz: 'America/Phoenix',
    venues: [
      { name: 'The Rebel Lounge', url: 'https://therebellounge.com', genre: 'indie-alt' },
      { name: 'Valley Bar', url: 'https://valleybarphx.com', genre: 'indie-alt' },
      { name: 'Crescent Ballroom', url: 'https://crescentphx.com', genre: 'indie-alt' },
      { name: 'Last Exit Live', url: 'https://lastexitlive.com', genre: 'indie-alt' },
      { name: 'The Nile Theater', url: 'https://www.theniletheater.com', city: 'Mesa', genre: 'rock' },
      { name: 'The Van Buren', url: 'https://www.thevanburenphx.com', genre: 'rock' },
      { name: 'The Trunk Space', url: 'https://www.thetrunkspace.com', genre: 'indie-alt' },
      { name: 'Linger Longer Lounge', url: 'https://www.lingerlongerlounge.com', genre: 'indie-alt' },
      { name: 'The Nash', url: 'https://thenash.org', genre: 'jazz-blues' },
      { name: 'Char\'s Has the Blues', url: 'https://www.charshastheblues.com', genre: 'jazz-blues' },
      // Dance clubs, largest rooms first (by capacity).
      { name: 'Monarch Theatre', url: 'https://www.monarchtheatre.com', genre: 'electronic' },
      { name: 'Walter Where?House', url: 'https://walterwherehouse.com', genre: 'electronic', oneKind: true },
      { name: 'Shady Park', url: 'https://www.shadyparkaz.com', city: 'Tempe', genre: 'electronic' },
      { name: 'Sky Lounge', url: 'https://www.skyloungeaz.com', city: 'Tempe', genre: 'latin' },
    ],
  },
  {
    city: 'Philadelphia', state: 'PA', tz: 'America/New_York',
    venues: [
      { name: 'Johnny Brenda\'s', url: 'https://www.johnnybrendas.com', genre: 'indie-alt' },
      { name: 'Union Transfer', url: 'https://utphilly.com', genre: 'indie-alt' },
      { name: 'World Cafe Live', url: 'https://www.worldcafelive.org', genre: 'indie-alt' },
      { name: 'PhilaMOCA', url: 'https://www.philamoca.org', genre: 'indie-alt' },
      { name: 'Kung Fu Necktie', url: 'https://www.kungfunecktie.com', genre: 'rock' },
      { name: 'Ortlieb\'s', url: 'https://www.ortliebsphilly.com', genre: 'indie-alt' },
      { name: 'MilkBoy Philly', url: 'https://www.milkboyphilly.com', genre: 'indie-alt' },
      { name: 'Underground Arts', url: 'https://www.undergroundarts.org', genre: 'rock' },
      { name: 'Solar Myth', url: 'https://www.solarmyth.org', genre: 'jazz-blues' },
      { name: 'Chris\' Jazz Cafe', url: 'https://www.chrisjazzcafe.com', genre: 'jazz-blues' },
    ],
  },
  {
    city: 'San Antonio', state: 'TX', tz: 'America/Chicago',
    venues: [
      { name: 'Paper Tiger', url: 'https://www.papertigersatx.com', genre: 'indie-alt' },
      { name: 'Sam\'s Burger Joint', url: 'https://www.samsburgerjoint.com', genre: 'rock' },
      { name: 'The Lonesome Rose', url: 'https://www.lonesomerosesa.com', genre: 'country-folk' },
      { name: 'Jazz, TX', url: 'https://www.jazztx.com', genre: 'jazz-blues' },
      { name: 'The Limelight', url: 'https://www.limelightsa.com', genre: 'rock' },
      { name: '502 Bar', url: 'https://www.502bar.com', genre: 'indie-alt' },
      { name: 'The Aztec Theatre', url: 'https://www.theaztectheater.com', genre: 'rock' },
      { name: 'Hi-Tones', url: 'https://www.hitonessa.com', genre: 'indie-alt' },
      { name: 'The Ten Eleven', url: 'https://www.thetenelevensa.com', genre: 'rock' },
      { name: 'Fitzgerald\'s', url: 'https://www.fitzgeraldssa.com', genre: 'rock' },
    ],
  },
  {
    city: 'San Diego', state: 'CA', tz: 'America/Los_Angeles',
    venues: [
      { name: 'The Casbah', url: 'https://www.casbahmusic.com', genre: 'indie-alt' },
      { name: 'Soda Bar', url: 'https://www.sodabarmusic.com', genre: 'indie-alt' },
      { name: 'Belly Up', url: 'https://bellyup.com', city: 'Solana Beach', genre: 'rock' },
      { name: 'The Irenic', url: 'https://www.theirenic.com', genre: 'indie-alt' },
      { name: 'Music Box', url: 'https://www.musicboxsd.com', genre: 'rock' },
      { name: 'The Observatory North Park', url: 'https://www.observatorysd.com', genre: 'rock' },
      { name: 'Lestat\'s on Park', url: 'https://www.lestats.com', genre: 'country-folk' },
      { name: 'Winston\'s', url: 'https://www.winstonsob.com', genre: 'rock' },
      { name: 'Til-Two Club', url: 'https://www.tiltwoclub.com', genre: 'rock' },
      { name: 'Black Cat Bar', url: 'https://www.blackcatbarsd.com', genre: 'rock' },
    ],
  },
  {
    city: 'Dallas', state: 'TX', tz: 'America/Chicago',
    venues: [
      { name: 'Club Dada', url: 'https://www.dadadallas.com', genre: 'indie-alt' },
      { name: 'Three Links', url: 'https://www.threelinksdeepellum.com', genre: 'rock' },
      { name: 'Trees', url: 'https://www.treesdallas.com', genre: 'rock' },
      { name: 'The Prophet Bar', url: 'https://www.theprophetbar.com', genre: 'hip-hop' },
      { name: 'Sons of Hermann Hall', url: 'https://www.sonsofhermann.com', genre: 'country-folk' },
      { name: 'Granada Theater', url: 'https://www.granadatheater.com', genre: 'rock' },
      { name: 'Double Wide', url: 'https://www.double-wide.com', genre: 'rock' },
      { name: 'Adair\'s Saloon', url: 'https://www.adairssaloon.com', genre: 'country-folk' },
      { name: 'Ruins', url: 'https://www.ruinsdallas.com', genre: 'latin' },
      { name: 'Deep Ellum Art Co.', url: 'https://www.deepellumart.co', genre: 'indie-alt' },
    ],
  },
  {
    city: 'Fort Worth', state: 'TX', tz: 'America/Chicago',
    venues: [
      { name: 'Tulips FTW', url: 'https://www.tulipsftw.com', genre: 'indie-alt' },
      { name: 'Lola\'s', url: 'https://www.lolasfortworth.com', genre: 'rock' },
      { name: 'MASS', url: 'https://www.massftw.com', genre: 'indie-alt' },
      { name: 'Magnolia Motor Lounge', url: 'https://www.magnoliamotorlounge.com', genre: 'country-folk' },
      { name: 'Scat Jazz Lounge', url: 'https://www.scatjazzlounge.com', genre: 'jazz-blues' },
      { name: 'Tannahill\'s Tavern & Music Hall', url: 'https://www.tannahills.com', genre: 'country-folk' },
      { name: 'Billy Bob\'s Texas', url: 'https://www.billybobstexas.com', genre: 'country-folk' },
      { name: 'Ridglea Theater', url: 'https://www.ridgleatheater.com', genre: 'rock' },
      { name: 'Capital Bar', url: 'https://www.capitalbarfw.com', genre: 'country-folk' },
      { name: 'The Post at River East', url: 'https://www.thepostfw.com', genre: 'country-folk' },
    ],
  },
  {
    city: 'Jacksonville', state: 'FL', tz: 'America/New_York',
    venues: [
      { name: 'Friday Musicale', url: 'https://www.fridaymusicale.com', promoter: true, genre: 'classical' },
      { name: 'Jack Rabbits', url: 'https://www.jackrabbitsonline.com', genre: 'rock' },
      { name: 'Underbelly', url: 'https://www.underbellylive.com', genre: 'rock' },
      { name: 'Murray Hill Theatre', url: 'https://www.murrayhilltheatre.com', genre: 'rock' },
      { name: 'Blue Jay Listening Room', url: 'https://www.bluejaylisteningroom.com', city: 'Jacksonville Beach', genre: 'country-folk' },
      { name: 'The Stout Snug', url: 'https://www.thestoutsnug.com', genre: 'country-folk' },
      { name: 'Intuition Bier Hall', url: 'https://intuitionaleworks.com/live-music/', genre: 'indie-alt' },
      { name: 'Monkey\'s Uncle', url: 'https://monkeysunclemandarin.com', genre: 'rock' },
      { name: 'Florida Theatre', url: 'https://www.floridatheatre.com', genre: 'rock' },
      { name: 'Ponte Vedra Concert Hall', url: 'https://www.pvconcerthall.com', city: 'Ponte Vedra Beach', genre: 'rock' },
      { name: 'Surfer the Bar', url: 'https://www.surferthebar.com', city: 'Jacksonville Beach', genre: 'rock' },
    ],
  },
  {
    city: 'Austin', state: 'TX', tz: 'America/Chicago',
    venues: [
      { name: 'Mohawk', url: 'https://mohawkaustin.com', genre: 'indie-alt' },
      { name: 'Cheer Up Charlies', url: 'https://www.cheerupcharlies.com', genre: 'indie-alt' },
      { name: 'Hotel Vegas', url: 'https://texashotelvegas.com', genre: 'rock' },
      { name: 'Hole in the Wall', url: 'https://www.holeinthewallaustin.com', genre: 'rock' },
      { name: 'The Continental Club', url: 'https://continentalclub.com/austin', genre: 'country-folk' },
      { name: 'Antone\'s', url: 'https://antonesnightclub.com', genre: 'jazz-blues' },
      { name: 'Empire Control Room', url: 'https://www.empireatx.com', genre: 'electronic' },
      { name: 'Sahara Lounge', url: 'https://www.saharalounge.com', genre: 'rnb-soul' },
      { name: 'The Saxon Pub', url: 'https://www.thesaxonpub.com', genre: 'country-folk' },
      { name: 'Scoot Inn', url: 'https://www.scootinnaustin.com', genre: 'indie-alt' },
    ],
  },
  {
    city: 'San Jose', state: 'CA', tz: 'America/Los_Angeles',
    venues: [
      { name: 'The Ritz', url: 'https://www.theritzsanjose.com', genre: 'rock' },
      { name: 'Café Stritch', url: 'https://www.cafestritch.com', genre: 'jazz-blues' },
      { name: 'SLG Art Boutiki', url: 'https://www.artboutiki.com', genre: 'jazz-blues' },
      { name: 'SJZ Break Room', url: 'https://sanjosejazz.org', genre: 'jazz-blues' },
      { name: 'San Jose Civic', url: 'https://www.sanjosecivic.com', genre: 'latin' },
      { name: 'Hammer Theatre Center', url: 'https://hammertheatre.com', genre: 'classical' },
      { name: 'San Pedro Square Market', url: 'https://sanpedrosquare.com', genre: 'pop' },
      { name: 'Caravan Lounge', url: 'https://www.caravanlounge.com', genre: 'rock' },
      { name: 'The Back Bar SoFA', url: 'https://www.backbarsofa.com', genre: 'rock' },
      { name: 'The Continental Bar', url: 'https://www.thecontinentalbar.com', genre: 'electronic' },
    ],
  },
  {
    city: 'Charlotte', state: 'NC', tz: 'America/New_York',
    venues: [
      { name: 'Goodyear Arts', url: 'https://www.goodyeararts.com', promoter: true, genre: 'indie-alt' },
      { name: 'The Evening Muse', url: 'https://www.eveningmuse.com', genre: 'indie-alt' },
      { name: 'Snug Harbor', url: 'https://www.snugrock.com', genre: 'rock' },
      { name: 'Petra\'s', url: 'https://www.petrasbar.com', genre: 'indie-alt' },
      { name: 'Smokey Joe\'s Café', url: 'https://www.smokeyjoescafe.com', genre: 'rock' },
      { name: 'The Milestone Club', url: 'https://www.themilestoneclub.com', genre: 'rock' },
      { name: 'Middle C Jazz', url: 'https://www.middlecjazz.com', genre: 'jazz-blues' },
      { name: 'Visulite Theatre', url: 'https://www.visulite.com', genre: 'rock' },
      { name: 'Neighborhood Theatre', url: 'https://www.neighborhoodtheatre.com', genre: 'rock' },
      { name: 'Comet Grill', url: 'https://www.cometgrillcharlotte.com', genre: 'rock' },
      { name: 'The Rabbit Hole', url: 'https://www.therabbitholeclt.com', genre: 'electronic' },
    ],
  },
  {
    city: 'Columbus', state: 'OH', tz: 'America/New_York',
    venues: [
      { name: 'Jazz Arts Group', url: 'https://www.jazzartsgroup.org', promoter: true, genre: 'jazz-blues' },
      { name: 'Ace of Cups', url: 'https://aceofcupsbar.com', genre: 'rock' },
      { name: 'Rumba Cafe', url: 'https://columbusrumbacafe.com', genre: 'indie-alt' },
      { name: 'Big Room Bar', url: 'https://www.bigroombar.com', genre: 'indie-alt' },
      { name: 'Skully\'s Music-Diner', url: 'https://skullys.org', genre: 'rock' },
      { name: 'Spacebar', url: 'https://www.spacebarcolumbus.com', genre: 'indie-alt' },
      { name: 'Woodlands Tavern', url: 'https://woodlandstavern.com', genre: 'rock' },
      { name: 'Kafe Kerouac', url: 'https://kafekerouac.com', genre: 'indie-alt' },
      { name: 'Rambling House', url: 'https://www.ramblinghousemusic.com', genre: 'country-folk' },
      { name: 'The Bluestone', url: 'https://liveatthebluestone.com', genre: 'country-folk' },
      { name: 'Brothers Drake Meadery', url: 'https://www.brothersdrake.com/music.html', genre: 'country-folk' },
    ],
  },
  {
    city: 'Indianapolis', state: 'IN', tz: 'America/Indiana/Indianapolis',
    venues: [
      { name: 'MOKB Presents', url: 'https://www.mokbpresents.com', promoter: true, genre: 'indie-alt' },
      { name: 'Indianapolis Chamber Orchestra', url: 'https://www.icomusic.org', promoter: true, genre: 'classical' },
      { name: 'HI-FI', url: 'https://hifiindy.com', genre: 'indie-alt' },
      { name: 'Melody Inn', url: 'https://melodyindy.com', genre: 'rock' },
      { name: 'The Jazz Kitchen', url: 'https://www.thejazzkitchen.com', genre: 'jazz-blues' },
      { name: 'Chatterbox Jazz Club', url: 'https://www.chatterboxjazz.com', genre: 'jazz-blues' },
      { name: 'Hoosier Dome', url: 'https://indyhoosierdome.com', genre: 'rock' },
      { name: 'Black Circle Brewing', url: 'https://www.blackcirclebrewing.com', genre: 'rock' },
      { name: 'Square Cat Vinyl', url: 'https://www.squarecatvinyl.com', genre: 'indie-alt' },
      { name: 'Mousetrap', url: 'https://trapindy.com', genre: 'rock' },
      { name: 'The Vogue', url: 'https://www.thevogue.com', genre: 'rock' },
    ],
  },
  {
    city: 'San Francisco', state: 'CA', tz: 'America/Los_Angeles',
    venues: [
      { name: 'Noise Pop', url: 'https://www.noisepop.com', promoter: true, genre: 'indie-alt' },
      { name: 'Bottom of the Hill', url: 'https://www.bottomofthehill.com', genre: 'indie-alt' },
      { name: 'The Independent', url: 'https://www.theindependentsf.com', genre: 'indie-alt' },
      { name: 'Rickshaw Stop', url: 'https://rickshawstop.com', genre: 'indie-alt' },
      { name: 'Brick & Mortar Music Hall', url: 'https://www.brickandmortarmusic.com', genre: 'indie-alt' },
      { name: 'Café du Nord', url: 'https://cafedunord.com', genre: 'indie-alt' },
      { name: 'The Chapel', url: 'https://www.thechapelsf.com', genre: 'indie-alt' },
      { name: 'Great American Music Hall', url: 'https://gamh.com', genre: 'indie-alt' },
      { name: 'Thee Parkside', url: 'https://www.theeparkside.com', genre: 'rock' },
      { name: 'Hotel Utah', url: 'https://www.hotelutah.com', genre: 'indie-alt' },
      { name: 'Make-Out Room', url: 'https://www.makeoutroom.com', genre: 'indie-alt' },
    ],
  },
  {
    city: 'Seattle', state: 'WA', tz: 'America/Los_Angeles',
    venues: [
      { name: 'Neumos', url: 'https://www.neumos.com', genre: 'indie-alt' },
      { name: 'Barboza', url: 'https://www.thebarboza.com', genre: 'indie-alt' },
      { name: 'The Crocodile', url: 'https://www.thecrocodile.com', genre: 'indie-alt' },
      { name: 'Tractor Tavern', url: 'https://tractortavern.com', genre: 'country-folk' },
      { name: 'Sunset Tavern', url: 'https://sunsettavern.com', genre: 'indie-alt' },
      { name: 'Chop Suey', url: 'https://chopsuey.com', genre: 'electronic' },
      { name: 'Clock-Out Lounge', url: 'https://clockoutlounge.com', genre: 'rock' },
      { name: 'High Dive', url: 'https://www.highdiveseattle.com', genre: 'rock' },
      { name: 'Nectar Lounge', url: 'https://nectarlounge.com', genre: 'electronic' },
      { name: 'The Royal Room', url: 'https://theroyalroomseattle.com', genre: 'jazz-blues' },
    ],
  },
  {
    city: 'Denver', state: 'CO', tz: 'America/Denver',
    venues: [
      { name: 'Larimer Lounge', url: 'https://larimerlounge.com', genre: 'indie-alt' },
      { name: 'Lost Lake', url: 'https://lost-lake.com', genre: 'indie-alt' },
      { name: 'Hi-Dive', url: 'https://hi-dive.com', genre: 'indie-alt' },
      { name: 'Globe Hall', url: 'https://globehall.com', genre: 'indie-alt' },
      { name: 'Bluebird Theater', url: 'https://www.bluebirdtheater.net', genre: 'indie-alt' },
      { name: 'Herman\'s Hideaway', url: 'https://www.hermanshideaway.com', genre: 'rock' },
      { name: 'Cervantes\' Masterpiece', url: 'https://www.cervantesmasterpiece.com', genre: 'electronic' },
      { name: 'Ophelia\'s Electric Soapbox', url: 'https://www.opheliasdenver.com', genre: 'rock' },
      { name: 'Dazzle', url: 'https://www.dazzledenver.com', genre: 'jazz-blues' },
      { name: 'Seventh Circle Music Collective', url: 'https://www.seventhcirclemusic.com', genre: 'rock' },
    ],
  },
  {
    city: 'Nashville', state: 'TN', tz: 'America/Chicago',
    venues: [
      { name: 'The 5 Spot', url: 'https://www.the5spotlive.com', genre: 'country-folk' },
      { name: 'The Basement', url: 'https://www.thebasementnashville.com', genre: 'indie-alt' },
      { name: 'The Basement East', url: 'https://www.thebasementeast.com', genre: 'indie-alt' },
      { name: 'Exit/In', url: 'https://www.exitin.com', genre: 'indie-alt' },
      { name: 'The Bluebird Cafe', url: 'https://bluebirdcafe.com', genre: 'country-folk' },
      { name: 'Station Inn', url: 'https://stationinn.com', genre: 'country-folk' },
      { name: 'Robert\'s Western World', url: 'https://robertswesternworld.com', genre: 'country-folk' },
      { name: '3rd & Lindsley', url: 'https://www.3rdandlindsley.com', genre: 'country-folk' },
      { name: 'Springwater Supper Club', url: 'https://www.springwatersupperclub.com', genre: 'rock' },
      { name: 'Eastside Bowl', url: 'https://www.eastsidebowl.com', genre: 'rock' },
    ],
  },
]

function slug(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

function centroid(city: string, state: string): { lat: number; lng: number } | null {
  const match = SYNC_CITIES.find(c => c.city === city && c.stateCode === state)
  return match ? { lat: match.lat, lng: match.lng } : null
}

export const VENUES: Venue[] = VENUE_CITIES.flatMap(group =>
  group.venues.map(seed => {
    const city = seed.city ?? group.city
    const point = centroid(city, group.state) ?? centroid(group.city, group.state)
    return {
      // Stable as long as the name and city are: it is part of every show id
      // this venue produces.
      id:    `${slug(seed.name)}-${slug(city)}`,
      name:  seed.name,
      url:   seed.url,
      city,
      state: group.state,
      tz:    group.tz,
      metro: `${group.city}, ${group.state}`,
      lat:   point?.lat ?? null,
      lng:   point?.lng ?? null,
      promoter: !!seed.promoter,
      genre:    seed.genre,
      oneKind:  !!seed.oneKind,
      lineups:  !!seed.lineups,
    }
  }),
)

export const VENUE_CITY_COUNT = VENUE_CITIES.length
