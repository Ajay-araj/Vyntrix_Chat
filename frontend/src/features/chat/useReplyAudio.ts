import { useCallback, useEffect, useRef, useState } from 'react'

type Playback = { messageId: string; status: 'loading' | 'playing' | 'paused' }

export function useReplyAudio() {
  const [playback, setPlayback] = useState<Playback | null>(null)
  const [error, setError] = useState<unknown>()
  const requestRef = useRef<AbortController | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const releaseAudio = useCallback(() => {
    requestRef.current?.abort()
    requestRef.current = null
    const audio = audioRef.current
    audioRef.current = null
    if (audio) {
      audio.onended = null
      audio.onerror = null
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    }
  }, [])

  useEffect(() => releaseAudio, [releaseAudio])

  function stop() {
    releaseAudio()
    setPlayback(null)
  }

  async function play(messageId: string, loadUrl: (signal: AbortSignal) => Promise<string>) {
    stop()
    setError(undefined)
    const request = new AbortController()
    requestRef.current = request
    setPlayback({ messageId, status: 'loading' })
    try {
      const url = await loadUrl(request.signal)
      if (request.signal.aborted) return
      const audio = new Audio(url)
      audioRef.current = audio
      audio.onended = stop
      audio.onerror = () => {
        stop()
        setError('Could not play the assistant audio. Try Listen again.')
      }
      await audio.play()
      if (!request.signal.aborted) setPlayback({ messageId, status: 'playing' })
    } catch (err) {
      if (!request.signal.aborted) {
        stop()
        setError(err)
      }
    }
  }

  async function togglePause() {
    const audio = audioRef.current
    if (!audio || !playback || playback.status === 'loading') return
    if (playback.status === 'playing') {
      audio.pause()
      setPlayback({ ...playback, status: 'paused' })
      return
    }
    try {
      await audio.play()
      if (audioRef.current === audio) setPlayback({ ...playback, status: 'playing' })
    } catch (err) {
      if (audioRef.current === audio) {
        stop()
        setError(err)
      }
    }
  }

  return { playback, error, clearError: () => setError(undefined), play, stop, togglePause }
}
