import { columnCheck } from './optionalColumn'

// Whether `shows.ticket_url` exists yet. The column is added by hand in the
// Supabase SQL editor (end of supabase-schema.sql); see optionalColumn.ts for
// why every read and write asks before naming it.
export const hasTicketColumn = columnCheck('ticket_url')
