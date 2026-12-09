import { columnCheck } from './optionalColumn'

// Whether `shows.genre` exists yet (end of supabase-schema.sql, run by hand).
// Until it does the syncs leave genre out of what they write, and the
// Upcoming tab's genre filter answers with nothing rather than a list that
// pretends to be filtered. See optionalColumn.ts.
export const hasGenreColumn = columnCheck('genre')
