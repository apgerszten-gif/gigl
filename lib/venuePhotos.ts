import { nameKey } from './nameKey'

// Venue photos, picked by hand: nothing syncs these. Each is linked from the
// venue's own site, its operator's, or Wikimedia Commons, not copied, so one
// can go dead: components/Photo.tsx then shows the placeholder. Matched on
// name and city, so a room of the same name in another town doesn't borrow
// one; a venue the catalogue spells several ways lists them all.
interface VenuePhoto {
  names:   string[]
  cities:  string[]
  url:     string
  // Where the photo was found.
  page:    string
  // For a Creative Commons photo, whose licence asks for a credit: the
  // venue's page shows this, linked to `page`.
  credit?: string
}

const PHOTOS: VenuePhoto[] = [
  {
    names: ['Lodge Room'],
    cities: ['Highland Park'],
    url: 'https://www.lodgeroomhlp.com/wp-content/uploads/2021/07/008-1024x683.jpeg',
    page: 'https://www.lodgeroomhlp.com/',
  },
  {
    names: ['Troubadour'],
    cities: ['West Hollywood', 'Los Angeles'],
    url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/6/62/Alec_Reid_%40_Troubadour_12_21_2019_%2849311320102%29.jpg/960px-Alec_Reid_%40_Troubadour_12_21_2019_%2849311320102%29.jpg',
    page: 'https://commons.wikimedia.org/wiki/File:Alec_Reid_@_Troubadour_12_21_2019_%2849311320102%29.jpg',
    credit: 'Justin Higuchi, CC BY 2.0',
  },
  {
    names: ['Isaac Stern Auditorium', 'Stern Auditorium / Perelman Stage at Carnegie Hall', 'Carnegie Hall', 'Carnegie Hall - NY'],
    cities: ['New York'],
    url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/b/b9/Carnegie_Hall_Jan_2026_11.jpg/960px-Carnegie_Hall_Jan_2026_11.jpg',
    page: 'https://commons.wikimedia.org/wiki/File:Carnegie_Hall_Jan_2026_11.jpg',
    credit: 'Epicgenius, CC BY-SA 4.0',
  },
  {
    names: ['Brooklyn Paramount'],
    cities: ['Brooklyn'],
    url: 'https://mavenprodcontent.blob.core.windows.net/media/LNSpecialEvents/Event%20Photos/Brooklyn%20Paramount/RMM%20Gala/RMM-GALA3.jpg',
    page: 'https://specialevents.livenation.com/venues/brooklyn-paramount',
  },
  {
    names: ['Forest Hills Stadium'],
    cities: ['Forest Hills'],
    url: 'https://aegwebprod.blob.core.windows.net/content/photo_gallery_images/122/FZruxH9gov2a7p22POC5G62MlPRzedxV1AbMb7wk.jpeg',
    page: 'https://foresthillsstadium.com/season-tickets',
  },
  {
    names: ['Hollywood Bowl'],
    cities: ['Hollywood', 'Los Angeles'],
    url: 'https://images.baskercdn.com/hollywoodbowl/media/v/1780093574656/hb-orchestra-blue-shell.jpg?w=1000&h=666&f=cover&fx=50&fy=50',
    page: 'https://www.hollywoodbowl.com/',
  },
  {
    // Alexis Doine, CC0: no credit needed.
    names: ['Los Angeles Memorial Coliseum'],
    cities: ['Los Angeles'],
    url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/e/e8/LA_Coliseum_America250_July_4_%28The_Smashing_Pumpkins%29_II.jpg/960px-LA_Coliseum_America250_July_4_%28The_Smashing_Pumpkins%29_II.jpg',
    page: 'https://commons.wikimedia.org/wiki/File:LA_Coliseum_America250_July_4_%28The_Smashing_Pumpkins%29_II.jpg',
  },
  {
    names: ['Rio Theatre Santa Cruz', 'Rio Theatre'],
    cities: ['Santa Cruz'],
    url: 'https://images.squarespace-cdn.com/content/v1/550c8816e4b07f1da6705ffa/1427246701775-TMNYJ0DQVXXCGY8V1GDC/image-asset.jpeg?format=1000w',
    page: 'https://www.riotheatre.com/gallery',
  },
  {
    names: ['Greek Theatre', 'Greek Theatre-Los Angeles'],
    cities: ['Los Angeles'],
    url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/d/d9/The_Greek_Theatre.jpg/960px-The_Greek_Theatre.jpg',
    page: 'https://commons.wikimedia.org/wiki/File:The_Greek_Theatre.jpg',
    credit: 'Chris Hong / Amhernandez8754, CC BY-SA 4.0',
  },
  {
    names: ['Kia Forum'],
    cities: ['Inglewood'],
    url: 'https://thekiaforum.com/wp-content/uploads/2023/11/New-Forum-3-1024x769.jpg',
    page: 'https://thekiaforum.com/about-us/',
  },
  {
    names: ['Los Angeles State Historic Park', 'LA State Historic Park', 'Los Angeles State Historic Park: On The Promenade'],
    cities: ['Los Angeles'],
    url: 'https://d3vhc53cl8e8km.cloudfront.net/hello-staging/wp-content/uploads/sites/92/2026/01/06155926/LID2025_0711_222758-_SSH.webp',
    page: 'https://www.lostindreamsfestival.com/',
  },
  {
    names: ['The Bellwether'],
    cities: ['Los Angeles'],
    url: 'https://thebellwetherla.com/wp-content/uploads/sites/6/2024/01/Main-Room-Crowd-1_Credit-Brian-Rapaport.jpg',
    page: 'https://thebellwetherla.com/galleries/',
  },
  {
    names: ['MetLife Stadium'],
    cities: ['East Rutherford'],
    url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/d/da/Springsteen_and_E_Street_Band_at_MetLife_Stadium_New_Jersey.jpg/960px-Springsteen_and_E_Street_Band_at_MetLife_Stadium_New_Jersey.jpg',
    page: 'https://commons.wikimedia.org/wiki/File:Springsteen_and_E_Street_Band_at_MetLife_Stadium_New_Jersey.jpg',
    credit: 'Kenneth C. Zirkel, CC BY-SA 4.0',
  },
  {
    names: ['The Belasco'],
    cities: ['Los Angeles'],
    url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/d/d7/Men_I_Trust_%40_The_Belasco_10_16_2021_%2851784138914%29.jpg/960px-Men_I_Trust_%40_The_Belasco_10_16_2021_%2851784138914%29.jpg',
    page: 'https://commons.wikimedia.org/wiki/File:Men_I_Trust_@_The_Belasco_10_16_2021_%2851784138914%29.jpg',
    credit: 'Justin Higuchi, CC BY 2.0',
  },
  {
    names: ['Rose Bowl'],
    cities: ['Pasadena'],
    url: 'https://www.rosebowlstadium.com/_nuxt/img/rose-bowl-sunset2.97f18ce.jpg',
    page: 'https://www.rosebowlstadium.com/',
  },
  {
    // The hall beside the auditorium, not the auditorium.
    names: ['Shrine Expo Hall', 'Shrine Exposition Hall'],
    cities: ['Los Angeles'],
    url: 'https://aegwebprod.blob.core.windows.net/content/photo_gallery_images/112/RrsJTPcMxC0eKARLx4rbaJx73G5q9ETIajqyyWPK.jpg',
    page: 'https://www.shrineauditorium.com/gallery',
  },
  {
    names: ['Reframe Studios Indoors'],
    cities: ['Los Angeles'],
    url: 'https://thisisframework.com/wp-content/uploads/2026/03/franky-rizardo-reframe-@highaboveproductions-100-1024x682.jpg',
    page: 'https://thisisframework.com/photo-gallery/franky-rizardo-reframe/',
  },
  {
    names: ['Reframe Studios Outdoors'],
    cities: ['Los Angeles'],
    url: 'https://thisisframework.com/wp-content/uploads/2026/09/20260919_Framework_Francis-Mercier_@itskinderella-12-1024x682.jpg',
    page: 'https://thisisframework.com/photo-gallery/francis-mercier-reframe-studios-outdoors/',
  },
  {
    // The room now called ORIGIN, formerly Lot 613.
    names: ['Arts District, 613 Imperial Street, Los Angeles, CA 90012'],
    cities: ['Los Angeles'],
    url: 'https://images.squarespace-cdn.com/content/v1/6a3f0d68899a2a08de86e241/1797629296644-M8GONZA05QKTA92THX41/A65I6318.jpg?format=1000w',
    page: 'https://www.originlosangeles.com/',
  },
  {
    names: ['Golden Gate Park Polo Field'],
    cities: ['San Francisco'],
    url: 'https://sfoutsidelands.com/assets/landsendabout.jpg',
    page: 'https://sfoutsidelands.com/music/lands-end',
  },
  {
    // The second is Ticketmaster's spelling.
    names: ['Brooklyn Storehouse', 'Broolyn Storehouse'],
    cities: ['Brooklyn'],
    url: 'https://brooklynstorehouse.com/app/uploads/2024/12/timewarp-bsh-11232024-juliadrummond0o5a5444-2-1024x683.webp',
    page: 'https://brooklynstorehouse.com/about-us/',
  },
  {
    names: ['Topa Topa Brewing Company'],
    cities: ['Santa Barbara'],
    url: 'https://pagestudio.s3.theshoppad.net/topa-topa-brewing-company/7efe668661289ac66feddb1910e75504.jpg',
    page: 'https://topatopa.beer/pages/taprooms',
  },
  {
    names: ['Phi Beach'],
    cities: ['Sardinia, Italy'],
    url: 'https://phibeach.com/cdn/shop/files/After_Party_The_Rock_Club.jpg?v=1761752788&width=1000',
    page: 'https://phibeach.com/pages/the-rock-club',
  },
  {
    names: ['Coachella'],
    cities: ['Indio'],
    url: 'https://cdn.sanity.io/images/oxju3rl1/production/95f672bf26e699428a60404743d731017aa5806c-3600x2401.jpg?w=1000&fm=jpg&q=75',
    page: 'https://www.aeggp.com/festivals/coachella-music-and-arts-festival',
  },
  {
    names: ['Coachella Stage'],
    cities: ['Indio'],
    url: 'https://media.coachella.com/content/banner_images/830/iHFkqd8N960kHtJDdyO51fIrbaxY1djxTASMyAsm.jpg',
    page: 'https://coachella.com/festival-info',
  },
  {
    names: ['Quasar'],
    cities: ['Indio'],
    url: 'https://cdn.sanity.io/images/oxju3rl1/production/5d663c9898b5f38f6b3691fc6a92c19a141417bf-2399x3000.jpg?w=1000&fm=jpg&q=75',
    page: 'https://www.aeggp.com/festivals/coachella-music-and-arts-festival',
  },
  {
    // Head Trip was a one-off night on these grounds.
    names: ['Empire Polo Club', 'Head Trip'],
    cities: ['Indio'],
    url: 'https://aegwebprod.blob.core.windows.net/content/tile_images/430/OVxfPVUSfVVgs1H3WZSgeoB4ZBqsZzFiajDgczda.jpg',
    page: 'https://empirepoloclubevents.com/venue-spaces',
  },
  {
    names: ['CRSSD Festival'],
    cities: ['San Diego'],
    url: 'https://www.crssdfest.com/wp-content/uploads/CRSSD2026_0927_204420-8450_KNK-1024x683.jpg',
    page: 'https://www.crssdfest.com/photos/sunday-09-27/',
  },
  {
    names: ['Lollapalooza'],
    cities: ['Chicago'],
    url: 'https://cdn.prod.website-files.com/67c1632e86f99390b0516b6d/69a705ef09b5600acf5e59f3_Cabanas%20by%20Dusana%20Risovic%20for%20Lollapalooza%202025_DR206176_EDIT%20copy%201-p-1080.webp',
    page: 'https://www.lollapalooza.com/',
  },
  {
    names: ['M3F Fest'],
    cities: ['Phoenix'],
    url: 'https://images.squarespace-cdn.com/content/v1/6670836546aae66326824e5b/e151ec12-2ff8-4dae-8c44-7f07e7397ff7/M3F-DAY02-Justice-speyerphoto-250308-0030.jpg?format=1000w',
    page: 'https://www.m3ffest.com/lineup-by-day',
  },
]

const placeKey = (name: string, city: string) => `${nameKey(name)}|${nameKey(city)}`

const BY_PLACE = new Map(PHOTOS.flatMap(photo =>
  photo.names.flatMap(name => photo.cities.map(city => [placeKey(name, city), photo] as const))))

export function venuePhoto(name: string, city: string): string | null {
  return BY_PLACE.get(placeKey(name, city))?.url ?? null
}

export function venuePhotoCredit(name: string, city: string): { text: string; href: string } | null {
  const photo = BY_PLACE.get(placeKey(name, city))
  return photo?.credit ? { text: photo.credit, href: photo.page } : null
}
