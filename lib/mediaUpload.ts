// Photo and video uploads. uploadShowMedia() puts one attached file in the
// show-photos bucket: the log screen starts it the moment a file is picked and
// doesn't let Save through until it's done. You's photo editor and the profile
// photo (lib/avatar.ts) send theirs through uploadFile() too.

import type { SupabaseClient } from '@supabase/supabase-js'
import { compressVideo } from './compressVideo'
import { SEND_ONCE_HEADER } from './supabaseFetch'

export type MediaStage = 'preparing' | 'uploading'
export type MediaResult = { url: string; path: string } | { error: string }

// How long one try may take: half a minute, plus the file's time at 50 KB a
// second, so a 50 MB video on a weak signal gets about 18 minutes.
const uploadTimeoutMs = (bytes: number) => 30_000 + Math.ceil(bytes / 50)

// Sends one file to storage, trying three times, because a phone connection
// drops mid-upload more often than it refuses one. Each try is a single request
// with its own long limit (SEND_ONCE_HEADER), not resilientFetch's 4s ones,
// which cut off every upload slower than that. Writes over the same path, so a
// try that got through but whose answer was lost is safe to repeat. No further
// try is started once stillWanted() says no. Answers null, or the last error's
// message.
export async function uploadFile(
  supabase: SupabaseClient,
  bucket: string,
  path: string,
  file: Blob,
  contentType: string,
  stillWanted?: () => boolean,
): Promise<string | null> {
  const headers = { [SEND_ONCE_HEADER]: String(uploadTimeoutMs(file.size)) }
  let message = ''
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise(r => setTimeout(r, 1500 * attempt))
    if (attempt > 0 && stillWanted && !stillWanted()) break
    try {
      const { error } = await supabase.storage.from(bucket).upload(path, file, { upsert: true, contentType, headers })
      if (!error) return null
      message = error.message
    } catch (e) {
      message = (e as Error)?.message || 'the upload was interrupted'
    }
  }
  return message
}

export async function uploadShowMedia(
  supabase: SupabaseClient,
  userId: string,
  artistId: string,
  original: File,
  isVideo: boolean,
  onStage?: (stage: MediaStage) => void,
  stillWanted?: () => boolean,
): Promise<MediaResult> {
  let file = original
  if (isVideo) {
    onStage?.('preparing')
    file = await compressVideo(original)
  }
  onStage?.('uploading')

  const ext = (file.name.split('.').pop() || (isVideo ? 'mp4' : 'jpg')).toLowerCase()
  // An iPhone can hand over a file with no type; storage then guesses and
  // may refuse it, so say what it is.
  const contentType = file.type || (isVideo ? (ext === 'mov' ? 'video/quicktime' : 'video/mp4') : 'image/jpeg')
  const path = `${userId}/${artistId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.${ext}`

  const message = await uploadFile(supabase, 'show-photos', path, file, contentType, stillWanted)
  if (message !== null) return { error: message }
  return { url: supabase.storage.from('show-photos').getPublicUrl(path).data.publicUrl, path }
}
