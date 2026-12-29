'use client'

import { createClient } from '@/lib/supabase/client'

// A new account starts out with a placeholder username, made from the email
// address if there is one (handle_new_user() in supabase-schema.sql), until
// they pick their own. Anything written before signing up waits for that, or it
// would go up in public under the placeholder.

// The sign-up sheet picks the username without leaving the page, so it says
// when that's done. Everywhere else a screen change follows.
export const USERNAME_SET_EVENT = 'gigl:username-set'

// False when it couldn't be read, too: whatever is waiting stays put for the
// next try.
export async function hasPickedUsername(userId: string): Promise<boolean> {
  try {
    const { data } = await createClient().from('profiles').select('username_set').eq('id', userId).maybeSingle()
    return data?.username_set === true
  } catch {
    return false
  }
}
