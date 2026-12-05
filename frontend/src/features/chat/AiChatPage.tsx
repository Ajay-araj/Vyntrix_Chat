import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowDown,
  BookOpen,
  Check,
  ClipboardList,
  Copy,
  Eraser,
  Globe2,
  MessageSquarePlus,
  Mic,
  Pause,
  Paperclip,
  Play,
  Send,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { chatApi, customerChatApi } from '../../api/chat.api'
import type { ChatMessage, ChatStructuredBlock, ChatThread } from '../../api/chat.api'
import { ApiError } from '../../api/client'
import type { Account } from '../../api/client'
import type { AiOrbState } from '../../components/three/AiOrbCanvas'
import { AiOrbFallback } from '../../components/three/WebGLFallback'
import { ProductCard } from '../../components/domain/ProductCard'
import { ShopCard } from '../../components/domain/ShopCard'
import { Badge, StatusPill } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Select, Textarea } from '../../components/ui/Input'
import { ErrorNotice, LoadingState } from '../../components/ui/States'
import { useMediaRecorder } from '../../hooks/useMediaRecorder'
import { useToast } from '../../hooks/useToast'
import { formatDateTime, formatDuration, formatPrice } from '../../lib/format'
import { useReplyAudio } from './useReplyAudio'

const AiOrbCanvas = lazy(() => import('../../components/three/AiOrbCanvas'))

const LANGUAGES = [
  { code: 'en-IN', label: 'English' },
  { code: 'kn-IN', label: 'Kannada (ಕನ್ನಡ)' },
  { code: 'hi-IN', label: 'Hindi (हिन्दी)' },
  { code: 'ta-IN', label: 'Tamil (தமிழ்)' },
  { code: 'te-IN', label: 'Telugu (తెలుగు)' },
  { code: 'mr-IN', label: 'Marathi (मराठी)' },
  { code: 'ml-IN', label: 'Malayalam (മലയാളം)' },
]

type VoiceDraft = { text: string; original: string }
type MessageDraft = { text: string; language: string; rawTranscript?: string }

export function AiChatPage({ account }: { account: Account }) {
  const queryClient = useQueryClient()
  const { push } = useToast()
  const recorder = useMediaRecorder()
  const recordingActive = recorder.status === 'recording' || recorder.status === 'paused'
  const recorderBusy = recorder.status !== 'idle'
  const replyAudio = useReplyAudio()
  const isCustomer = account.role === 'customer'
  const assistantApi = isCustomer ? customerChatApi : chatApi

  const [activeThreadId, setActiveThreadId] = useState<string | null>(null)
  const [localMessages, setLocalMessages] = useState<ChatMessage[]>([])
  const [inputText, setInputText] = useState('')
  const languageKey = `vyntrix.chat-language.${account.id}`
  const [language, setLanguage] = useState(() => {
    const saved = window.localStorage.getItem(languageKey)
    return LANGUAGES.find(({ code }) => code === saved)?.code ?? 'en-IN'
  })
  const [sending, setSending] = useState(false)
  const pendingReply = useRef<{ controller: AbortController; draft: MessageDraft } | null>(null)
  const [pendingMessage, setPendingMessage] = useState<ChatMessage | null>(null)
  const [replyStopped, setReplyStopped] = useState(false)
  const [sendError, setSendError] = useState<unknown>()
  const [failedMessage, setFailedMessage] = useState<MessageDraft | null>(null)

  // Sarvam Voice Transcript Verification State
  const [transcribing, setTranscribing] = useState(false)
  const [voiceError, setVoiceError] = useState<unknown>()
  const [voiceDraft, setVoiceDraft] = useState<VoiceDraft | null>(null)
  const [transcriptionAttempt, setTranscriptionAttempt] = useState(0)
  const transcriptionRequest = useRef<AbortController | null>(null)

  const scrollRef = useRef<HTMLDivElement>(null)
  const [showScrollBottom, setShowScrollBottom] = useState(false)

  const threadsQuery = useQuery({
    queryKey: ['chat-threads', account.id],
    queryFn: ({ signal }) => assistantApi.listThreads(signal),
    retry: false,
  })

  const activeThreadQuery = useQuery({
    queryKey: ['chat-thread', account.id, activeThreadId],
    queryFn: ({ signal }) => assistantApi.getThread(activeThreadId!, signal),
    enabled: Boolean(activeThreadId),
    retry: false,
  })

  const chatBackendUnavailable =
    threadsQuery.error instanceof ApiError && threadsQuery.error.code === 'endpoint_not_available'

  const savedMessages = activeThreadId
    ? activeThreadQuery.data?.messages ?? localMessages
    : localMessages
  const displayedMessages = pendingMessage ? [...savedMessages, pendingMessage] : savedMessages

  const orbState: AiOrbState =
    sendError || voiceError || replyAudio.error || recorder.errorMessage
      ? 'error'
      : recorderBusy || sending || transcribing || replyAudio.playback?.status === 'loading'
        ? 'processing'
        : replyAudio.playback?.status === 'playing'
          ? 'responding'
          : 'idle'

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [displayedMessages.length, sending])

  useEffect(() => () => pendingReply.current?.controller.abort(), [])

  function handleScroll() {
    const el = scrollRef.current
    if (!el) return
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight
    setShowScrollBottom(distance > 160)
  }

  async function startNewThread() {
    if (sending) return
    setActiveThreadId(null)
    setLocalMessages([])
    setSendError(undefined)
    setFailedMessage(null)
    setReplyStopped(false)
    replyAudio.stop()
    replyAudio.clearError()
    discardVoiceDraft()
  }

  function openThread(threadId: string) {
    if (sending || threadId === activeThreadId) return
    setActiveThreadId(threadId)
    setLocalMessages([])
    setSendError(undefined)
    setFailedMessage(null)
    setReplyStopped(false)
    replyAudio.stop()
    replyAudio.clearError()
    discardVoiceDraft()
  }

  async function deleteThread(threadId: string) {
    try {
      await assistantApi.deleteThread(threadId)
      if (activeThreadId === threadId) await startNewThread()
      await queryClient.invalidateQueries({ queryKey: ['chat-threads', account.id] })
      push({ variant: 'info', title: 'Conversation deleted' })
    } catch (err) {
      setSendError(err)
    }
  }

  function discardVoiceDraft() {
    transcriptionRequest.current?.abort()
    setTranscribing(false)
    setVoiceDraft(null)
    setVoiceError(undefined)
    recorder.reset()
  }

  function changeLanguage(nextLanguage: string) {
    transcriptionRequest.current?.abort()
    setVoiceDraft(null)
    setVoiceError(undefined)
    replyAudio.stop()
    replyAudio.clearError()
    if (failedMessage?.rawTranscript !== undefined) {
      setFailedMessage(null)
      setSendError(undefined)
    }
    setLanguage(nextLanguage)
    window.localStorage.setItem(languageKey, nextLanguage)
  }

  function stopReply() {
    const request = pendingReply.current
    if (!request) return
    pendingReply.current = null
    request.controller.abort()
    setPendingMessage(null)
    setSending(false)
    setReplyStopped(true)
    if (request.draft.rawTranscript === undefined) {
      setInputText((current) => current || request.draft.text)
    }
  }

  async function submitMessage({ text, language, rawTranscript }: MessageDraft) {
    const trimmed = text.trim()
    if (!trimmed || pendingReply.current || recorderBusy) return

    const controller = new AbortController()
    pendingReply.current = { controller, draft: { text, language, rawTranscript } }
    setSending(true)
    setReplyStopped(false)
    setSendError(undefined)
    setFailedMessage(null)

    setPendingMessage({
      id: `pending-${Date.now()}`,
      role: 'user',
      content: trimmed,
      created_at: new Date().toISOString(),
      language,
    })
    if (rawTranscript === undefined) setInputText('')

    try {
      const response = await assistantApi.sendMessage({
        thread_id: activeThreadId,
        message: trimmed,
        language,
        raw_transcript: rawTranscript,
      }, controller.signal)
      if (controller.signal.aborted) return
      pendingReply.current = null
      setActiveThreadId(response.thread_id)
      setLocalMessages([...savedMessages, response.message, response.assistant_message])
      queryClient.setQueryData<ChatThread>(['chat-thread', account.id, response.thread_id], (thread) =>
        thread ? {
          ...thread,
          language,
          updated_at: response.assistant_message.created_at,
          messages: [...thread.messages, response.message, response.assistant_message],
        } : undefined,
      )
      setPendingMessage(null)
      if (rawTranscript !== undefined) discardVoiceDraft()
      const changedWorkspaceRecords = response.assistant_message.structured?.some(
        (block) => block.type === 'enquiry_summary' || block.type === 'quotation_preview',
      )
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ['chat-threads', account.id] }),
        queryClient.invalidateQueries({ queryKey: ['chat-thread', account.id, response.thread_id] }),
        ...(changedWorkspaceRecords ? [
          queryClient.invalidateQueries({ queryKey: ['enquiries'] }),
          queryClient.invalidateQueries({ queryKey: ['enquiry'] }),
          queryClient.invalidateQueries({ queryKey: ['quotations'] }),
          queryClient.invalidateQueries({ queryKey: ['customers'] }),
          queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        ] : []),
      ])
    } catch (err) {
      if (controller.signal.aborted) return
      setPendingMessage(null)
      setFailedMessage({ text: trimmed, language, rawTranscript })
      setSendError(err)
    } finally {
      if (!controller.signal.aborted) {
        pendingReply.current = null
        setSending(false)
      }
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault()
    void submitMessage({ text: inputText, language })
  }

  const { audioBlob } = recorder
  useEffect(() => {
    if (!audioBlob) {
      setTranscribing(false)
      return
    }
    const controller = new AbortController()
    transcriptionRequest.current = controller

    async function transcribe(blob: Blob) {
      setTranscribing(true)
      setVoiceError(undefined)
      try {
        const res = await assistantApi.transcribeVoice(blob, language, controller.signal)
        if (!controller.signal.aborted) {
          setVoiceDraft({ text: res.transcript, original: res.transcript })
        }
      } catch (err) {
        if (!controller.signal.aborted) setVoiceError(err)
      } finally {
        if (!controller.signal.aborted) setTranscribing(false)
      }
    }

    void transcribe(audioBlob)
    return () => controller.abort()
  }, [assistantApi, audioBlob, language, transcriptionAttempt])

  function playAssistantTts(msg: ChatMessage) {
    void replyAudio.play(msg.id, async (signal) =>
      msg.audio_url ?? (await assistantApi.synthesizeVoice(msg.content, msg.language ?? language, signal)).audio_url,
    )
  }

  async function copyReply(content: string) {
    try {
      await navigator.clipboard.writeText(content)
      push({ variant: 'success', title: 'Reply copied' })
    } catch {
      push({ variant: 'warning', title: 'Could not copy the reply. Select the text to copy it.' })
    }
  }

  return (
    <div className="grid h-[calc(100vh-8.5rem)] min-h-[580px] gap-4 lg:grid-cols-12">
      {/* Left Conversation History Sidebar */}
      <aside className="surface-card flex flex-col overflow-hidden rounded-2xl lg:col-span-3">
        <div className="flex items-center justify-between border-b border-[#202020] p-4">
          <h2 className="font-display text-sm font-semibold text-[#F2F2ED]">Conversations</h2>
          <Button variant="primary" size="sm" disabled={sending}
            icon={<MessageSquarePlus className="h-3.5 w-3.5" />} onClick={() => void startNewThread()}>
            New
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto p-2.5">
          {threadsQuery.isLoading && <LoadingState text="Loading history…" />}
          {chatBackendUnavailable && (
            <div className="rounded-xl border border-[#202020] bg-[#000000] p-3 text-xs leading-relaxed text-[#898989]">
              Conversations are unavailable on the connected server. Try refreshing the page.
            </div>
          )}
          {threadsQuery.data && threadsQuery.data.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-[#898989]">No conversations yet.</p>
          )}
          <ul className="space-y-1">
            {threadsQuery.data?.map((thread: ChatThread) => (
              <li key={thread.id} className="group flex items-center gap-1">
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => openThread(thread.id)}
                  className={`flex-1 truncate rounded-xl px-3 py-2.5 text-left text-xs transition-colors ${activeThreadId === thread.id
                    ? 'bg-[#202020] text-[#F2F2ED] ring-1 ring-[#202020]'
                    : 'text-[#898989] hover:bg-[#111111] hover:text-[#F2F2ED]'
                    }`}
                >
                  <span className="block truncate font-medium">{thread.title || 'Untitled conversation'}</span>
                </button>
                <button
                  type="button"
                  aria-label="Delete conversation"
                  disabled={sending}
                  onClick={() => void deleteThread(thread.id)}
                  className="rounded-lg p-1.5 text-[#898989] opacity-0 transition-opacity hover:bg-[#202020] hover:text-[#F2F2ED] group-hover:opacity-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      {/* Main AI Chat Workspace */}
      <section className="surface-card relative flex flex-col overflow-hidden rounded-2xl lg:col-span-9">
        {/* Header with Matte Monochrome 3D AI Sphere */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#202020] bg-[#000000] px-5 py-4">
          <div className="flex items-center gap-4">
            <div className="relative flex items-center justify-center rounded-2xl border border-[#202020] bg-[#050505] p-1.5">
              <Suspense fallback={<AiOrbFallback size={84} active={orbState !== 'idle'} />}>
                <AiOrbCanvas size={84} state={orbState} />
              </Suspense>
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-display text-lg font-semibold text-[#F2F2ED]">
                  Vyntrix <span className="font-serif-italic text-xl font-normal">{isCustomer ? 'Customer Assistant' : 'Intelligence'}</span>
                </h1>
                <Badge tone={orbState === 'error' ? 'bad' : orbState === 'idle' ? 'neutral' : 'accent'}>
                  {orbState === 'processing'
                    ? 'Processing'
                    : orbState === 'responding'
                      ? 'Responding'
                      : orbState === 'error'
                        ? 'Attention'
                        : 'Ready'}
                </Badge>
                <Badge tone="neutral">{account.role}</Badge>
              </div>
              <p className="mt-1 text-xs text-[#898989]">
                {orbState === 'error'
                  ? 'Attention required — review the error details below'
                  : recordingActive
                    ? `${recorder.status === 'paused' ? 'Recording paused' : 'Listening'} (${formatDuration(recorder.durationSeconds)})`
                    : recorder.status === 'finishing'
                      ? 'Preparing the recording…'
                    : transcribing
                      ? 'Transcribing voice via backend Sarvam pipeline…'
                      : sending
                        ? 'Preparing a reply…'
                        : orbState === 'responding'
                          ? 'Playing synthesized assistant response…'
                          : isCustomer
                            ? 'Get help with enquiries, quotations, and your account'
                            : 'Ask for stock or quotations, or record a voice enquiry'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {replyAudio.playback && (
              <>
                {replyAudio.playback.status !== 'loading' && (
                  <Button variant="secondary" size="sm" onClick={() => void replyAudio.togglePause()}
                    icon={replyAudio.playback.status === 'paused'
                      ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}>
                    {replyAudio.playback.status === 'paused' ? 'Resume audio' : 'Pause audio'}
                  </Button>
                )}
                <Button variant="secondary" size="sm" onClick={replyAudio.stop}
                  icon={<Square className="h-3.5 w-3.5" />}>
                  Stop audio
                </Button>
              </>
            )}
            <Button
              variant="ghost"
              size="sm"
              icon={<Eraser className="h-3.5 w-3.5" />}
              onClick={() => void startNewThread()}
              disabled={sending || !displayedMessages.length}
            >
              Clear chat
            </Button>
          </div>
        </header>

        {/* Scrollable Message Stream */}
        <div ref={scrollRef} onScroll={handleScroll} className="relative flex-1 space-y-5 overflow-y-auto p-5">
          {displayedMessages.length === 0 && !sending && (
            <div className="mx-auto flex max-w-xl flex-col items-center justify-center py-8 text-center">
              <div className="rounded-full border border-[#202020] bg-[#050505] p-3">
                <Suspense fallback={<AiOrbFallback size={128} />}>
                  <AiOrbCanvas size={128} state={orbState} />
                </Suspense>
              </div>
              <h2 className="mt-5 font-display text-2xl font-semibold text-[#F2F2ED]">
                How can Vyntrix <span className="font-serif-italic text-3xl font-normal">assist</span> today?
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-[#898989]">
                {isCustomer
                  ? 'Get help writing a product request or understanding a quotation. Choose a language, then type or tap the microphone.'
                  : 'Check your catalogue and stock, or draft a quotation. Choose a language, then type or tap the microphone.'}
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {(isCustomer ? [
                  'Help me write a product request for a shop',
                  'What should I check before accepting a quotation?',
                  'How do I update my contact details?',
                ] : [
                  'I need 20 bags of cement and 10 PVC pipes',
                  'Which items are currently low on stock?',
                  'Show pending quotations awaiting approval',
                ]).map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => setInputText(prompt)}
                    className="rounded-xl border border-[#202020] bg-[#000000] px-3 py-2 text-xs text-[#F2F2ED] transition-colors hover:border-[#898989] hover:bg-[#202020]"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          <AnimatePresence initial={false}>
            {displayedMessages.map((msg) => {
              const isUser = msg.role === 'user'
              return (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22 }}
                  className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  {!isUser && <AiOrbFallback size={32} active={false} />}
                  <div className="max-w-[85%] space-y-3 sm:max-w-[74%]">
                    <div
                      className={`rounded-2xl px-4 py-3 text-sm leading-relaxed ${isUser
                        ? 'border border-[#F2F2ED]/20 bg-[#202020] text-[#F2F2ED]'
                        : 'border border-[#202020] bg-[#000000] text-[#F2F2ED]'
                        }`}
                    >
                      <p lang={msg.language} className="whitespace-pre-wrap">{msg.content}</p>
                      <div className="mt-2 flex items-center justify-between gap-3 text-[11px] text-[#898989]">
                        <span>{formatDateTime(msg.created_at)}</span>
                        {!isUser && (
                          <span className="flex items-center gap-3">
                            {isCustomer && (
                              <button type="button" onClick={() => void copyReply(msg.content)}
                                className="inline-flex items-center gap-1 text-[#F2F2ED] hover:underline">
                                <Copy className="h-3.5 w-3.5" /> Copy
                              </button>
                            )}
                            <button type="button" onClick={() => playAssistantTts(msg)}
                              disabled={replyAudio.playback?.messageId === msg.id}
                              className="inline-flex items-center gap-1 text-[#F2F2ED] hover:underline">
                              <Volume2 className="h-3.5 w-3.5" />
                              {replyAudio.playback?.messageId === msg.id ? {
                                loading: 'Loading audio…', playing: 'Playing…', paused: 'Paused',
                              }[replyAudio.playback.status] : 'Listen'}
                            </button>
                          </span>
                        )}
                      </div>
                    </div>

                    {msg.citations && msg.citations.length > 0 && (
                      <div className="rounded-2xl border border-[#202020] bg-[#050505] p-3.5 text-xs">
                        <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#898989]">
                          <BookOpen className="h-3.5 w-3.5 text-[#F2F2ED]" />
                          Knowledge Citations ({msg.citations.length})
                        </p>
                        <ul className="space-y-2">
                          {msg.citations.map((cite) => (
                            <li
                              key={`${cite.document_id}-${cite.chunk_index}`}
                              className="rounded-xl border border-[#202020] bg-[#000000] p-2.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-medium text-[#F2F2ED]">{cite.title}</span>
                                <div className="flex items-center gap-1.5">
                                  <Badge tone="neutral">{cite.category}</Badge>
                                  <span className="font-mono-num text-[11px] text-[#898989]">
                                    {Math.round(cite.score * 100)}%
                                  </span>
                                </div>
                              </div>
                              <p className="mt-1 text-[#898989] leading-relaxed">{cite.excerpt}</p>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {msg.structured && msg.structured.length > 0 && (
                      <div className="space-y-3">
                        {msg.structured.map((block, idx) => (
                          <StructuredBlockRenderer key={idx} block={block} />
                        ))}
                      </div>
                    )}
                  </div>
                </motion.div>
              )
            })}
          </AnimatePresence>

          {sending && (
            <div className="flex items-center gap-3 text-xs text-[#898989]">
              <AiOrbFallback size={32} active />
              <div className="rounded-2xl border border-[#202020] bg-[#000000] px-4 py-3">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#F2F2ED]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#F2F2ED] [animation-delay:120ms]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#F2F2ED] [animation-delay:240ms]" />
                  <span className="ml-2">Waiting for backend response…</span>
                </span>
              </div>
            </div>
          )}

          {showScrollBottom && (
            <button
              type="button"
              onClick={() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })}
              aria-label="Scroll to latest message"
              className="sticky bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-[#202020] bg-[#111111] p-2 text-[#F2F2ED] shadow-lg hover:border-[#898989]"
            >
              <ArrowDown className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Error & Retry Banners */}
        {replyStopped && (
          <p role="status" className="border-t border-[#202020] px-5 py-2.5 text-xs text-[#F2F2ED]">
            Reply stopped. You can edit your message and send it again.
          </p>
        )}
        {Boolean(sendError || voiceError || replyAudio.error || recorder.errorMessage) && (
          <div className="space-y-2 border-t border-[#202020] bg-[#000000] px-5 py-3">
            {recorder.errorMessage && <ErrorNotice error={recorder.errorMessage} />}
            <ErrorNotice
              error={voiceError}
              retry={recorder.audioBlob && !transcribing ? () => setTranscriptionAttempt((count) => count + 1) : undefined}
            />
            <ErrorNotice error={replyAudio.error} />
            {Boolean(sendError) && (
              <ErrorNotice
                error={sendError}
                retry={failedMessage ? () => void submitMessage({ ...failedMessage, language }) : undefined}
              />
            )}
          </div>
        )}

        {/* Sarvam Voice Transcript Verification Bar */}
        {(recorder.audioUrl || voiceDraft || transcribing) && (
          <div className="border-t border-[#202020] bg-[#111111] px-5 py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#F2F2ED]">
                <Mic className="h-4 w-4" />
                <span>{transcribing ? 'Transcribing audio…' : voiceDraft ? 'Review & edit voice transcript' : 'Voice recording'}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {recorder.audioUrl && (
                  <audio controls src={recorder.audioUrl} className="h-8 max-w-[240px]">
                    Audio preview
                  </audio>
                )}
                <Button variant="secondary" size="sm" disabled={sending}
                  icon={<Trash2 className="h-3.5 w-3.5" />} onClick={discardVoiceDraft}>
                  Delete recording
                </Button>
              </div>
            </div>

            {voiceDraft && (
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <Textarea
                  value={voiceDraft.text}
                  onChange={(e) => setVoiceDraft({ ...voiceDraft, text: e.target.value })}
                  rows={2}
                  className="min-h-[60px] flex-1"
                  aria-label="Edit transcribed voice text"
                />
                <div className="flex shrink-0 flex-row gap-2 sm:flex-col">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={sending || !voiceDraft.text.trim()}
                    icon={<Check className="h-3.5 w-3.5" />}
                    onClick={() => {
                      void submitMessage({ text: voiceDraft.text, language, rawTranscript: voiceDraft.original })
                    }}
                  >
                    Confirm & send
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Input Composer */}
        <form onSubmit={handleFormSubmit} className="border-t border-[#202020] bg-[#000000] p-4">
          <div className="rounded-2xl border border-[#202020] bg-[#111111] p-3 transition-colors focus-within:border-[#898989]">
            <Textarea
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void submitMessage({ text: inputText, language })
                }
              }}
              placeholder={isCustomer ? 'Ask for help or describe what you need…' : 'Ask VYNTRIX AI or describe a customer enquiry…'}
              className="min-h-[52px] border-0 bg-transparent p-0 focus:ring-0"
            />
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#202020] pt-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#202020] bg-[#000000] px-2.5 py-1">
                  <Globe2 className="h-3.5 w-3.5 text-[#F2F2ED]" />
                  <Select
                    aria-label="Select voice and chat language"
                    value={language}
                    onChange={(e) => changeLanguage(e.target.value)}
                    className="border-0 bg-transparent p-0 text-xs focus:ring-0"
                  >
                    {LANGUAGES.map((lang) => (
                      <option key={lang.code} value={lang.code} className="bg-[#000000]">
                        {lang.label}
                      </option>
                    ))}
                  </Select>
                </div>

                <button
                  type="button"
                  disabled
                  title="File attachments activate when backend attachment endpoints are enabled"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#202020] px-2.5 py-1.5 text-xs text-[#898989] opacity-60"
                >
                  <Paperclip className="h-3.5 w-3.5" />
                  Attach
                </button>
              </div>

              <div className="flex items-center gap-2">
                {recordingActive ? (
                  <>
                    {recorder.status === 'paused' ? (
                      <Button variant="secondary" size="sm" icon={<Play className="h-3.5 w-3.5" />} onClick={recorder.resume}>
                        Continue recording
                      </Button>
                    ) : (
                      <Button variant="secondary" size="sm" icon={<Pause className="h-3.5 w-3.5" />} onClick={recorder.pause}>
                        Pause recording
                      </Button>
                    )}
                    <Button variant="danger" size="sm" icon={<Square className="h-3.5 w-3.5 fill-current" />} onClick={recorder.stop}>
                      Stop recording ({formatDuration(recorder.durationSeconds)})
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Mic className="h-4 w-4 text-[#F2F2ED]" />}
                    onClick={() => {
                      replyAudio.stop()
                      discardVoiceDraft()
                      void recorder.start()
                    }}
                    disabled={recorderBusy || transcribing || sending}
                  >
                    {recorder.status === 'starting' ? 'Opening microphone…' : 'Voice'}
                  </Button>
                )}

                {sending ? (
                  <Button variant="danger" size="sm"
                    onClick={(event) => { event.preventDefault(); stopReply() }}
                    icon={<Square className="h-3.5 w-3.5 fill-current" />}>
                    Stop reply
                  </Button>
                ) : (
                  <Button type="submit" variant="primary" size="sm"
                    disabled={!inputText.trim() || recorderBusy}
                    icon={<Send className="h-3.5 w-3.5" />}>
                    Send
                  </Button>
                )}
              </div>
            </div>
          </div>
        </form>
      </section>
    </div>
  )
}

function StructuredBlockRenderer({ block }: { block: ChatStructuredBlock }) {
  switch (block.type) {
    case 'products':
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          {block.items.map((p) => (
            <ProductCard key={p.id} product={p} to={`/catalogue/${p.id}`} />
          ))}
        </div>
      )
    case 'shops':
      return (
        <div className="grid gap-3 md:grid-cols-2">
          {block.shops.map((shop) => (
            <ShopCard key={shop.business_id} shop={shop} />
          ))}
        </div>
      )
    case 'inventory':
      return (
        <div className="rounded-2xl border border-[#202020] bg-[#000000] p-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#898989]">
            {block.title ?? 'Inventory Status'}
          </p>
          <ul className="divide-y divide-[#202020] text-xs">
            {block.items.map((item) => (
              <li key={item.sku} className="flex items-center justify-between py-2">
                <span className="font-medium text-[#F2F2ED]">
                  {item.name} <span className="text-[#898989]">({item.sku})</span>
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono-num text-[#F2F2ED]">{item.available} avail</span>
                  <StatusPill value={item.status} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )
    case 'enquiry_summary':
      return (
        <div className="rounded-2xl border border-[#202020] bg-[#000000] p-4 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#F2F2ED]">Enquiry {block.enquiry.reference}</span>
            <StatusPill value={block.enquiry.state} />
          </div>
          <p className="mt-1.5 text-[#898989]">{block.enquiry.message}</p>
          <Link to={`/enquiries/${block.enquiry.id}`} className="mt-2 inline-block font-medium text-[#F2F2ED] hover:underline">
            Open enquiry →
          </Link>
        </div>
      )
    case 'quotation_preview':
      return (
        <div className="rounded-2xl border border-[#202020] bg-[#111111] p-4 text-xs">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#F2F2ED]">
              <ClipboardList className="h-4 w-4 text-[#F2F2ED]" />
              {block.quotation.number}
            </span>
            <StatusPill value={block.quotation.status} />
          </div>
          <p className="font-mono-num mt-2 text-sm font-bold text-[#F2F2ED]">
            {formatPrice(block.quotation.total, block.quotation.currency)}
          </p>
          <Link to={`/quotations/${block.quotation.id}`} className="mt-2 inline-block font-medium text-[#F2F2ED] hover:underline">
            Review quotation →
          </Link>
        </div>
      )
    case 'workflow_status':
      return (
        <div className="flex items-center justify-between rounded-2xl border border-[#202020] bg-[#000000] p-3.5 text-xs">
          <div>
            <p className="font-semibold text-[#F2F2ED]">{block.title}</p>
            {block.detail && <p className="mt-0.5 text-[#898989]">{block.detail}</p>}
          </div>
          <StatusPill value={block.status} />
        </div>
      )
    case 'approval_request':
      return (
        <div className="rounded-2xl border border-[#898989]/60 bg-[#111111] p-4 text-xs">
          <p className="font-semibold text-[#F2F2ED]">Approval Required · {block.quote_number}</p>
          <p className="mt-1 text-[#898989]">{block.message}</p>
          <Link to={`/quotations/${block.quotation_id}`} className="mt-2 inline-flex items-center gap-1 font-semibold text-[#F2F2ED] hover:underline">
            <Play className="h-3 w-3" /> Review & approve
          </Link>
        </div>
      )
    case 'follow_up':
      return (
        <div className="flex items-center justify-between rounded-2xl border border-[#202020] bg-[#000000] p-3.5 text-xs">
          <div>
            <p className="font-semibold text-[#F2F2ED]">{block.title}</p>
            <p className="text-[#898989]">
              {block.customer_name} · Due {block.due_date}
            </p>
          </div>
          <StatusPill value={block.status} />
        </div>
      )
  }
}
