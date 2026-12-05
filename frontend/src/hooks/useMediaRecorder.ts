import { useCallback, useEffect, useRef, useState } from 'react'
import { recordingWav } from '../lib/recordingWav'

const MAX_RECORDING_MS = 29_000

type RecorderState = {
  status: 'idle' | 'starting' | 'recording' | 'paused' | 'finishing'
  durationSeconds: number
  audioBlob: Blob | null
  audioUrl: string | null
  errorMessage: string | null
}

const IDLE: RecorderState = {
  status: 'idle',
  durationSeconds: 0,
  audioBlob: null,
  audioUrl: null,
  errorMessage: null,
}

type Recording = {
  recorder: MediaRecorder
  stream: MediaStream
  activeSince: number | null
  activeMs: number
}

function activeDuration(recording: Recording) {
  return recording.activeMs + (recording.activeSince === null ? 0 : performance.now() - recording.activeSince)
}

function freezeDuration(recording: Recording) {
  recording.activeMs = activeDuration(recording)
  recording.activeSince = null
}

export function useMediaRecorder() {
  const [state, setState] = useState(IDLE)
  const captureRef = useRef<Recording | null>(null)
  const permissionRef = useRef<symbol | null>(null)
  const timerRef = useRef<number | undefined>(undefined)
  const stopTimerRef = useRef<number | undefined>(undefined)

  const clearTimers = useCallback(() => {
    window.clearInterval(timerRef.current)
    window.clearTimeout(stopTimerRef.current)
  }, [])

  const release = useCallback(() => {
    clearTimers()
    permissionRef.current = null
    const capture = captureRef.current
    captureRef.current = null
    if (!capture) return
    if (capture.recorder.state !== 'inactive') capture.recorder.stop()
    capture.stream.getTracks().forEach((track) => track.stop())
  }, [clearTimers])

  useEffect(() => release, [release])
  const { audioUrl } = state
  useEffect(() => () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl)
  }, [audioUrl])

  function reset() {
    release()
    setState(IDLE)
  }

  function stop() {
    const capture = captureRef.current
    if (!capture || capture.recorder.state === 'inactive') return
    clearTimers()
    freezeDuration(capture)
    setState((previous) => ({ ...previous, status: 'finishing', durationSeconds: Math.floor(capture.activeMs / 1000) }))
    capture.recorder.stop()
  }

  function startTimers(capture: Recording) {
    timerRef.current = window.setInterval(() => {
      const seconds = Math.floor(activeDuration(capture) / 1000)
      setState((previous) => ({ ...previous, durationSeconds: seconds }))
    }, 250)
    stopTimerRef.current = window.setTimeout(stop, Math.max(0, MAX_RECORDING_MS - activeDuration(capture)))
  }

  function pause() {
    const capture = captureRef.current
    if (capture?.recorder.state !== 'recording') return
    capture.recorder.pause()
    freezeDuration(capture)
    clearTimers()
    setState((previous) => ({ ...previous, status: 'paused', durationSeconds: Math.floor(capture.activeMs / 1000) }))
  }

  function resume() {
    const capture = captureRef.current
    if (capture?.recorder.state !== 'paused') return
    capture.recorder.resume()
    capture.activeSince = performance.now()
    setState((previous) => ({ ...previous, status: 'recording' }))
    startTimers(capture)
  }

  async function start() {
    if (permissionRef.current || captureRef.current) return
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setState({ ...IDLE, errorMessage: 'Microphone recording requires a supported browser and a secure connection.' })
      return
    }

    const candidates = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus']
    const mimeType = candidates.find((type) => MediaRecorder.isTypeSupported(type))
    const permission = Symbol()
    permissionRef.current = permission
    setState({ ...IDLE, status: 'starting' })
    let stream: MediaStream | undefined
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } })
      if (permissionRef.current !== permission) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }

      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      const capture: Recording = { recorder, stream, activeSince: null, activeMs: 0 }
      captureRef.current = capture
      const chunks: BlobPart[] = []

      recorder.ondataavailable = (event) => {
        if (captureRef.current === capture && event.data.size > 0) chunks.push(event.data)
      }
      recorder.onerror = () => {
        if (captureRef.current !== capture) return
        release()
        setState({ ...IDLE, errorMessage: 'Recording failed. Check your microphone and try again.' })
      }
      recorder.onstop = async () => {
        if (captureRef.current !== capture) return
        clearTimers()
        freezeDuration(capture)
        capture.stream.getTracks().forEach((track) => track.stop())
        const clip = new Blob(chunks, { type: recorder.mimeType || mimeType })
        if (clip.size === 0 || capture.activeMs < 300) {
          release()
          setState({ ...IDLE, errorMessage: 'No audio was captured. Check your microphone and record again.' })
          return
        }

        setState((previous) => ({ ...previous, status: 'finishing' }))
        // Keep the original format when the browser cannot decode its own recording.
        const audio = await recordingWav(clip).catch(() => clip)
        if (captureRef.current !== capture) return
        release()
        setState({
          ...IDLE,
          durationSeconds: Math.floor(capture.activeMs / 1000),
          audioBlob: audio,
          audioUrl: URL.createObjectURL(audio),
        })
      }

      recorder.start()
      permissionRef.current = null
      capture.activeSince = performance.now()
      startTimers(capture)
      setState({ ...IDLE, status: 'recording' })
    } catch (error) {
      if (permissionRef.current !== permission) return
      const denied = error instanceof DOMException && error.name === 'NotAllowedError'
      if (!captureRef.current) stream?.getTracks().forEach((track) => track.stop())
      release()
      setState({
        ...IDLE,
        errorMessage: denied
          ? 'Microphone permission was denied. Allow microphone access in your browser, then try again.'
          : 'Could not start recording. Check that your microphone is connected and selected in your browser.',
      })
    }
  }

  return { ...state, start, pause, resume, stop, reset }
}
