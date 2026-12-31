import type { AuthError } from '@supabase/supabase-js'

// What to say when an email address is refused. Accounts from before phone
// sign-up are banned (retire_email_accounts in supabase-schema.sql), so
// Supabase's own words ("User is banned", "User already registered") are the
// ones most people with an old account would meet.

export const RETIRED_ACCOUNT =
  'That goes with an older Gigl account, from before phone sign-up. Sign in with your phone number instead.'

// `phone` is false on the screens /admin switches to when texts aren't getting
// through (lib/signupMethod.ts): there's no phone sign-in to send anyone to.
export function emailRefusal(
  error: AuthError | null, fallback: string, { phone = true }: { phone?: boolean } = {},
): string {
  switch (error?.code) {
    case 'user_banned':
      return phone ? RETIRED_ACCOUNT : 'That goes with an older Gigl account that has closed. Sign up with a different email.'
    case 'user_already_exists':
    case 'email_exists':
      return phone
        ? 'That email already has an account. Sign in with it, or with your phone number if the account is an older one.'
        : 'That email already has an account. Sign in, or use a different email.'
    case 'invalid_credentials':
      return phone
        ? "That email and password don't match. If it's an older account, sign in with your phone number instead."
        : "That email and password don't match."
    default:
      return error?.message ?? fallback
  }
}
