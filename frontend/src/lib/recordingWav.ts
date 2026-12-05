const SAMPLE_RATE = 16_000

export async function recordingWav(clip: Blob): Promise<Blob> {
  // Decoding through an offline context also resamples the recording.
  const context = new OfflineAudioContext(1, 1, SAMPLE_RATE)
  const audio = await context.decodeAudioData(await clip.arrayBuffer())
  if (audio.length === 0) throw new Error('The recording contained no audio frames.')

  const dataSize = audio.length * 2
  const buffer = new ArrayBuffer(44 + dataSize)
  const header = new DataView(buffer)
  const bytes = new Uint8Array(buffer)
  const encoder = new TextEncoder()
  bytes.set(encoder.encode('RIFF'), 0)
  header.setUint32(4, 36 + dataSize, true)
  bytes.set(encoder.encode('WAVEfmt '), 8)
  header.setUint32(16, 16, true)
  header.setUint16(20, 1, true)
  header.setUint16(22, 1, true)
  header.setUint32(24, audio.sampleRate, true)
  header.setUint32(28, audio.sampleRate * 2, true)
  header.setUint16(32, 2, true)
  header.setUint16(34, 16, true)
  bytes.set(encoder.encode('data'), 36)
  header.setUint32(40, dataSize, true)

  const channels = Array.from({ length: audio.numberOfChannels }, (_, index) => audio.getChannelData(index))
  for (let frame = 0; frame < audio.length; frame += 1) {
    let sample = 0
    for (const channel of channels) sample += channel[frame]
    const mono = Math.max(-1, Math.min(1, sample / channels.length))
    header.setInt16(44 + frame * 2, mono < 0 ? mono * 32768 : mono * 32767, true)
  }

  return new Blob([buffer], { type: 'audio/wav' })
}
