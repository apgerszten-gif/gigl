// The words Gigl doesn't show, for the App Store's rule that an app with user
// posts filters them (guideline 1.2). Deliberately short: slurs in reviews and
// comments, plus swearing and the like in names. Swearing in a review is fine,
// and people write a lot of it about a good show.
//
// Only whole words count, so an artist or a room that merely contains one
// (Scunthorpe, Van Dyke Parks, Matsushita) is left alone. Words that are also
// ordinary names or places are left off for the same reason; reports catch
// what this doesn't. Artist and venue names themselves are never checked.
//
// In a review or a comment the word is starred out and the rest posts, so
// nobody loses a log over one. A name is refused.
//
// The database does the same to anything that skips the app: "Blocked words"
// at the end of supabase-schema.sql holds a copy of both lists. Change them
// together.

const SLURS = [
  'n[i1!]gg+(?:a|ah|az|as|er|ers|uh)',
  'f[a4@]gg[o0]ts?', 'f[a4@]gs?',
  'k[i1]kes', 'ch[i1]nks?', 'sp[i1]cs', 'g[o0][o0]ks?', 'pakis', 'jigaboos?',
  'wetbacks?', 'ragheads?', 'towelheads?',
  'trann(?:y|ies)', 'shemales?', 'retards?', 'retarded',
  'kys',
]

const NOT_IN_NAMES = [
  '(?:mother)?fuck(?:er|ers|ing|ed|s)?', 'shit', 'bitch(?:es)?', 'cunts?', 'whores?', 'sluts?',
  'porn', 'rape', 'rapists?', 'pedos?', 'pedophiles?', 'nazis?', 'hitler', 'kkk', 'penis', 'vagina', 'pussy', 'dildos?',
]

// A letter, digit or underscore either side means it's part of another word.
// No lookbehind: older iPhones can't read a page's script with one in it.
const wholeWord = (words: string[]) =>
  new RegExp(`(^|[^\\p{L}\\p{N}_])(?:${words.join('|')})(?![\\p{L}\\p{N}_])`, 'giu')

const IN_TEXT = wholeWord(SLURS)
const IN_NAMES = wholeWord([...SLURS, ...NOT_IN_NAMES])

function finds(pattern: RegExp, text: string): boolean {
  pattern.lastIndex = 0
  return pattern.test(text)
}

export function hasBlockedWord(text: string): boolean {
  return finds(IN_TEXT, text)
}

export function starOut(text: string): string {
  return text.replace(IN_TEXT, '$1***')
}

// A full name, or a username: there, underscores and digits stand between
// words (bad_word99), and spelling one out with underscores doesn't hide it.
export function isAllowedName(name: string): boolean {
  return ![name, name.replace(/[_0-9]+/g, ' '), name.replace(/_/g, ' '), name.replace(/_/g, '')].some(n => finds(IN_NAMES, n))
}

// Usernames that would read as Gigl itself, or as nobody. Underscores don't
// make a different one (gigl_support). An account that already has one keeps it.
const RESERVED = new Set([
  'gigl', 'giglapp', 'giglhq', 'giglofficial', 'officialgigl', 'giglsupport', 'giglteam', 'gigladmin', 'giglhelp', 'giglmusic',
  'admin', 'administrator', 'support', 'help', 'helpdesk', 'staff', 'team', 'official', 'moderator', 'mod', 'mods',
  'security', 'safety', 'trust', 'contact', 'info', 'billing', 'legal', 'privacy', 'terms', 'root', 'system',
  'anonymous', 'deleted', 'unknown', 'null', 'undefined', 'everyone', 'you',
])

export function isReservedUsername(username: string): boolean {
  return RESERVED.has(username.toLowerCase().replace(/_/g, ''))
}

// "Gigl Support" as someone's full name.
export function isReservedName(name: string): boolean {
  const letters = name.toLowerCase().replace(/[^a-z]/g, '')
  return letters.startsWith('gigl') && RESERVED.has(letters)
}
