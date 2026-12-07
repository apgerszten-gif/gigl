// Shrinks a phone video before it is uploaded: 720p on the short side, H.264
// in an mp4, which takes a 30 MB clip to a few. It runs on the phone, through
// the hardware encoder (WebCodecs, by way of mediabunny), and is loaded only
// when someone attaches a video, so it costs everyone else nothing.
//
// It never makes things worse: a clip that is already small, a browser that
// can't encode, a conversion that fails or runs long, or an output that comes
// out no smaller all hand back the original file.

const SKIP_UNDER_BYTES = 3 * 1024 * 1024
const GIVE_UP_AFTER_MS = 60_000
const SHORT_SIDE = 720

export async function compressVideo(file: File): Promise<File> {
  if (file.size < SKIP_UNDER_BYTES) return file
  if (typeof VideoEncoder === 'undefined') return file

  try {
    const {
      Input, Output, Conversion, BlobSource, BufferTarget, Mp4OutputFormat, ALL_FORMATS, QUALITY_MEDIUM,
    } = await import('mediabunny')

    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
    const track = await input.getPrimaryVideoTrack()
    if (!track) return file

    const short = Math.min(track.displayWidth, track.displayHeight)
    const scale = short > SHORT_SIDE ? SHORT_SIDE / short : 1
    const width = Math.max(2, Math.round((track.displayWidth * scale) / 2) * 2)

    const target = new BufferTarget()
    const output = new Output({ format: new Mp4OutputFormat(), target })
    const conversion = await Conversion.init({
      input,
      output,
      video: { codec: 'avc', quality: QUALITY_MEDIUM, ...(scale < 1 ? { width } : {}) },
    })
    if (!conversion.isValid) return file

    // A hung encoder must not hold the upload up: stop waiting after a minute
    // whether or not the cancel is acknowledged.
    let timer: ReturnType<typeof setTimeout> | undefined
    const timedOut = new Promise<never>((_, reject) => {
      timer = setTimeout(() => { void conversion.cancel(); reject(new Error('took too long')) }, GIVE_UP_AFTER_MS)
    })
    try {
      await Promise.race([conversion.execute(), timedOut])
    } finally {
      clearTimeout(timer)
    }

    const buffer = target.buffer
    if (!buffer || buffer.byteLength === 0 || buffer.byteLength >= file.size) return file
    const name = file.name.replace(/\.[^.]+$/, '') + '.mp4'
    return new File([buffer], name, { type: 'video/mp4' })
  } catch (err) {
    console.error('compressVideo: using the original file:', err)
    return file
  }
}
