import { isAllowedName, isReservedName, isReservedUsername } from './blockedWords'

// Kept deliberately narrow (matches common handle conventions elsewhere -
// Twitter/Instagram/etc) since the username is embedded directly into
// /u/[username] URLs throughout the app.
export const USERNAME_PATTERN     = /^[a-z0-9_]+$/
export const USERNAME_RULES_TEXT  = "That username can't be used. Try another, with only letters, numbers and underscores."
export const NAME_RULES_TEXT      = "That name can't be used on Gigl. Try another."

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, '_')
}

export function isValidUsername(username: string): boolean {
  return USERNAME_PATTERN.test(username) && !isReservedUsername(username) && isAllowedName(username)
}

export function isValidFullName(name: string): boolean {
  return isAllowedName(name) && !isReservedName(name)
}

// The full name people type next to their username at sign-up, saved as
// profiles.display_name. Every people search (Feed search, tagging friends,
// find friends) already matches it, so this is how friends find someone
// whose handle they don't know. Free text: spaces tidied, nothing else.
export const FULL_NAME_MAX = 60

export function normalizeFullName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, FULL_NAME_MAX)
}
