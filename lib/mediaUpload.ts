// Puts one attached photo or video in the show-photos bucket. Used by the log
// screen, which starts it the moment a file is picked so it is usually done
// by the time Save is tapped.

import type { SupabaseClient } from '@supabase/supabase-js'
import { compressVideo } from './compressVideo'

export type MediaStage = 'preparing' | 'uploading'
export type MediaResult = { url: string; path: string } | { error: string }

export async function uploadShowMedia(
  supabase: SupabaseClient,
  userId: string,
  artistId: string,
  original: File,
  isVideo: boolean,
  onStage?: (stage: MediaStage) => void,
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

  // A phone connection drops mid-upload more often than it refuses one.
  let message = ''
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise(r => setTimeout(r, 1500 * attempt))
    try {
      const { error } = await supabase.storage.from('show-photos').upload(path, file, { upsert: true, contentType })
      if (!error) return { url: supabase.storage.from('show-photos').getPublicUrl(path).data.publicUrl, path }
      message = error.message
    } catch (e) {
      message = (e as Error)?.message || 'the upload was interrupted'
    }
  }
  return { error: message }
}
