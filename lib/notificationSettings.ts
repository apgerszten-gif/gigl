import { createClient } from './supabase/client'

// Which notifications you want: the switches on /settings. One off keeps that
// kind out of the list under the bell and out of the dock's count
// (lib/notifications.ts), and whatever sends push notifications later must
// read the same row.
//
// A row in public.notification_settings only exists once a switch has been
// touched; without one everything is on. Until that table exists (end of
// supabase-schema.sql) the choice is kept in this browser instead.
//
// The fourth switch, the text after a show you saved, isn't here: it's
// profiles.review_texts_off_at, which a STOP reply sets too.

export interface NotificationSettings {
  people:    boolean   // follows and tags
  reactions: boolean   // likes, comments and mentions
  shows:     boolean   // shows you saved, the day before and the day of
}

export const ALL_ON: NotificationSettings = { people: true, reactions: true, shows: true }

const LOCAL_KEY = 'gigl:notification-settings:'

// What PostgREST, then Postgres, say about a table that isn't there.
const noTable = (code: string | undefined) => code === 'PGRST205' || code === '42P01'

function readLocal(userId: string): NotificationSettings {
  try { return { ...ALL_ON, ...JSON.parse(window.localStorage.getItem(LOCAL_KEY + userId) ?? '{}') } } catch { return ALL_ON }
}

export async function loadNotificationSettings(userId: string): Promise<NotificationSettings> {
  const { data, error } = await createClient()
    .from('notification_settings').select('people, reactions, shows').eq('user_id', userId).maybeSingle()
  if (error && noTable(error.code)) return readLocal(userId)
  if (error) throw new Error(error.message)
  return { ...ALL_ON, ...data }
}

export async function saveNotificationSetting(userId: string, key: keyof NotificationSettings, on: boolean): Promise<void> {
  // Only the switch that moved, so two phones can't undo each other's.
  const { error } = await createClient()
    .from('notification_settings').upsert({ user_id: userId, [key]: on, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
  if (error && noTable(error.code)) {
    window.localStorage.setItem(LOCAL_KEY + userId, JSON.stringify({ ...readLocal(userId), [key]: on }))
    return
  }
  if (error) throw new Error(error.message)
}
