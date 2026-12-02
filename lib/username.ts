// Kept deliberately narrow (matches common handle conventions elsewhere -
// Twitter/Instagram/etc) since the username is embedded directly into
// /u/[username] URLs throughout the app.
export const USERNAME_PATTERN     = /^[a-z0-9_]+$/
export const USERNAME_RULES_TEXT  = 'Usernames can only contain letters, numbers, and underscores.'

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, '_')
}

export function isValidUsername(username: string): boolean {
  return USERNAME_PATTERN.test(username)
}

// The full name people type next to their username at sign-up, saved as
// profiles.display_name. Every people search (Feed search, tagging friends,
// find friends) already matches it, so this is how friends find someone
// whose handle they don't know. Free text: spaces tidied, nothing else.
export const FULL_NAME_MAX = 60

export function normalizeFullName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, FULL_NAME_MAX)
}
