import { nameKey } from './nameKey'

// Venue photos, picked by hand: nothing syncs these. Linked from the venue's
// own site, not copied. Keyed by name and city, so a room of the same name in
// another town doesn't borrow one.
const PHOTOS: Record<string, string> = {
  'lodge room|highland park': 'https://www.lodgeroomhlp.com/wp-content/uploads/2021/07/008-1024x683.jpeg',
}

export function venuePhoto(name: string, city: string): string | null {
  return PHOTOS[`${nameKey(name)}|${nameKey(city)}`] ?? null
}
