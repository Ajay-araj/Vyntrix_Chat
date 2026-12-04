import { useCallback, useEffect, useRef, useState } from 'react'

const MAX_RECORDING_MS = 29_000

export type RecorderErrorKind =
  | 'permission_denied'
  | 'unsupported'
  | 'no_audio'
  | 'recording_failed'

export interface RecorderState {
  recording: boolean
  durationSeconds: number
  audioBlob: Blob | null
  audioUrl: string | null
  errorKind: RecorderErrorKind | null
  errorMessage: string | null
}

function pickSupportedMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']
  return candidates.find((type) => MediaRecorder.isTypeSupported(type))
}

export function useMediaRecorder() {
  const [state, setState] = useState<RecorderState>({
    recording: false,
    durationSeconds: 0,
    audioBlob: null,
    audioUrl: null,
    errorKind: null,
    errorMessage: null,
  })

  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const timerRef = useRef<number | null>(null)
  const stopTimerRef = useRef<number | null>(null)
  const requestRef = useRef<symbol | null>(null)

  const cleanupMedia = useCallback(() => {
    requestRef.current = null
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
    if (stopTimerRef.current !== null) {
      window.clearTimeout(stopTimerRef.current)
      stopTimerRef.current = null
    }
    const recorder = recorderRef.current
    recorderRef.current = null
    if (recorder && recorder.state !== 'inactive') recorder.stop()
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop()
      streamRef.current = null
    }
  }, [])

  useEffect(() => cleanupMedia, [cleanupMedia])
  const { audioUrl } = state
  useEffect(() => () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl)
  }, [audioUrl])

  const reset = useCallback(() => {
    cleanupMedia()
    setState({
      recording: false,
      durationSeconds: 0,
      audioBlob: null,
      audioUrl: null,
      errorKind: null,
      errorMessage: null,
    })
  }, [cleanupMedia])

  const start = useCallback(async () => {
    if (requestRef.current || recorderRef.current) return
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setState((prev) => ({
        ...prev,
        errorKind: 'unsupported',
        errorMessage: 'Audio recording is not supported in this browser.',
      }))
      return
    }

    const mimeType = pickSupportedMimeType()
    if (!mimeType) {
      setState((prev) => ({
        ...prev,
        errorKind: 'unsupported',
        errorMessage: 'No supported audio recording format is available on this device.',
      }))
      return
    }

    const request = Symbol()
    requestRef.current = request
    setState((prev) => ({ ...prev, audioBlob: null, audioUrl: null, errorKind: null, errorMessage: null }))
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (requestRef.current !== request) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      streamRef.current = stream

      const recorder = new MediaRecorder(stream, { mimeType })
      recorderRef.current = recorder
      const chunks: BlobPart[] = []
      const startedAt = performance.now()

      recorder.ondataavailable = (event) => {
        if (recorderRef.current === recorder && event.data.size > 0) chunks.push(event.data)
      }

      recorder.onerror = () => {
        if (recorderRef.current !== recorder) return
        cleanupMedia()
        setState((prev) => ({
          ...prev,
          recording: false,
          errorKind: 'recording_failed',
          errorMessage: 'Recording failed unexpectedly. Please check your microphone and retry.',
        }))
      }

      recorder.onstop = () => {
        if (recorderRef.current !== recorder) return
        const blob = new Blob(chunks, { type: recorder.mimeType || mimeType })
        const elapsed = Math.floor((performance.now() - startedAt) / 1000)
        cleanupMedia()

        if (blob.size < 256 || elapsed < 1) {
          setState((prev) => ({
            ...prev,
            recording: false,
            audioBlob: null,
            errorKind: 'no_audio',
            errorMessage: 'No audio was captured. Speak clearly for at least one second and try again.',
          }))
          return
        }

        const url = URL.createObjectURL(blob)
        setState({
          recording: false,
          durationSeconds: elapsed,
          audioBlob: blob,
          audioUrl: url,
          errorKind: null,
          errorMessage: null,
        })
      }

      recorder.start(250)
      requestRef.current = null
      timerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((performance.now() - startedAt) / 1000)
        setState((prev) => ({ ...prev, durationSeconds: elapsed }))
      }, 1000)
      stopTimerRef.current = window.setTimeout(() => {
        if (recorder.state !== 'inactive') recorder.stop()
      }, MAX_RECORDING_MS)

      setState({
        recording: true,
        durationSeconds: 0,
        audioBlob: null,
        audioUrl: null,
        errorKind: null,
        errorMessage: null,
      })
    } catch (err) {
      if (requestRef.current !== request) return
      cleanupMedia()
      const domError = err as DOMException | undefined
      const denied = domError?.name === 'NotAllowedError' || domError?.name === 'PermissionDeniedError'
      setState((prev) => ({
        ...prev,
        recording: false,
        errorKind: denied ? 'permission_denied' : 'recording_failed',
        errorMessage: denied
          ? 'Microphone permission was denied. Enable microphone access in your browser settings to record voice enquiries.'
          : 'Could not access microphone hardware. Ensure an input device is connected.',
      }))
    }
  }, [cleanupMedia])

  const stop = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
    }
  }, [])

  return { ...state, start, stop, reset }
}
