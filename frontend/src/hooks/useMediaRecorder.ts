import { useCallback, useEffect, useRef, useState } from 'react'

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
  const chunksRef = useRef<BlobPart[]>([])
  const timerRef = useRef<number | null>(null)
  const durationRef = useRef(0)

  const cleanupMedia = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop()
      streamRef.current = null
    }
    recorderRef.current = null
  }, [])

  useEffect(() => {
    return () => {
      cleanupMedia()
      if (state.audioUrl) URL.revokeObjectURL(state.audioUrl)
    }
  }, [cleanupMedia, state.audioUrl])

  const reset = useCallback(() => {
    setState((prev) => {
      if (prev.audioUrl) URL.revokeObjectURL(prev.audioUrl)
      return {
        recording: false,
        durationSeconds: 0,
        audioBlob: null,
        audioUrl: null,
        errorKind: null,
        errorMessage: null,
      }
    })
  }, [])

  const start = useCallback(async () => {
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

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      chunksRef.current = []
      durationRef.current = 0

      const recorder = new MediaRecorder(stream, { mimeType })
      recorderRef.current = recorder

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunksRef.current.push(event.data)
      }

      recorder.onerror = () => {
        cleanupMedia()
        setState((prev) => ({
          ...prev,
          recording: false,
          errorKind: 'recording_failed',
          errorMessage: 'Recording failed unexpectedly. Please check your microphone and retry.',
        }))
      }

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeType })
        const elapsed = durationRef.current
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
        setState((prev) => {
          if (prev.audioUrl) URL.revokeObjectURL(prev.audioUrl)
          return {
            recording: false,
            durationSeconds: elapsed,
            audioBlob: blob,
            audioUrl: url,
            errorKind: null,
            errorMessage: null,
          }
        })
      }

      recorder.start(250)
      timerRef.current = window.setInterval(() => {
        durationRef.current += 1
        setState((prev) => ({ ...prev, durationSeconds: durationRef.current }))
      }, 1000)

      setState((prev) => {
        if (prev.audioUrl) URL.revokeObjectURL(prev.audioUrl)
        return {
          recording: true,
          durationSeconds: 0,
          audioBlob: null,
          audioUrl: null,
          errorKind: null,
          errorMessage: null,
        }
      })
    } catch (err) {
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
