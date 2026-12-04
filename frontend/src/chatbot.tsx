import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  ArrowRight,
  Bot,
  Check,
  ClipboardList,
  MessageSquare,
  Mic,
  Send,
  Sparkles,
  Square,
  Volume2,
  Wrench,
  X,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { label, languageName, mutate, price, uploadForm, useQuery } from './api'
import type {
  AgentChatResponse,
  AgentEnquirySummary,
  AgentProductCard,
  AgentQuotationSummary,
  AgentToolTrace,
  Business,
  Customer,
  RagCitation,
  SttResponse,
  TtsResponse,
  VoiceLanguagesResponse,
} from './api'
import { ErrorNotice, Page } from './components'

const FALLBACK_LANGUAGES = [
  { code: 'en-IN', short_code: 'en', name: 'English', native_name: 'English', stt_model: 'saaras:v4', tts_model: 'bulbul:v4-flash', default_speaker: 'simran_en_customer' },
  { code: 'kn-IN', short_code: 'kn', name: 'Kannada', native_name: 'ಕನ್ನಡ', stt_model: 'saaras:v4', tts_model: 'bulbul:v4-flash', default_speaker: 'chaitra_kn_conversation' },
  { code: 'ml-IN', short_code: 'ml', name: 'Malayalam', native_name: 'മലയാളം', stt_model: 'saaras:v4', tts_model: 'bulbul:v3', default_speaker: 'pooja' },
  { code: 'hi-IN', short_code: 'hi', name: 'Hindi', native_name: 'हिन्दी', stt_model: 'saaras:v4', tts_model: 'bulbul:v4-flash', default_speaker: 'kavya_hi_conversational' },
  { code: 'ta-IN', short_code: 'ta', name: 'Tamil', native_name: 'தமிழ்', stt_model: 'saaras:v4', tts_model: 'bulbul:v4-flash', default_speaker: 'aravind_ta_ads' },
]

type ChatMessage = {
  id: string
  role: 'user' | 'assistant'
  text: string
  languageCode: string
  voiceTranscript?: boolean
  intent?: string
  provider?: 'gemini' | 'mock'
  products?: AgentProductCard[]
  citations?: RagCitation[]
  tools?: AgentToolTrace[]
  enquiry?: AgentEnquirySummary | null
  quotation?: AgentQuotationSummary | null
  audioUrl?: string
  ttsModel?: string | null
  ttsSpeaker?: string | null
  ttsError?: string | null
}

function base64ToAudioUrl(base64: string, mimeType: string): string {
  const raw = atob(base64)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i)
  return URL.createObjectURL(new Blob([bytes], { type: mimeType || 'audio/wav' }))
}

function preferredRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined') return ''
  for (const candidate of ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']) {
    if (MediaRecorder.isTypeSupported(candidate)) return candidate
  }
  return ''
}

export function Chatbot({ business }: { business?: Business }) {
  const voiceInfo = useQuery<VoiceLanguagesResponse>('/voice/languages')
  const customers = useQuery<Customer[]>('/customers?active=true')
  const languages = voiceInfo.data?.languages ?? FALLBACK_LANGUAGES
  const voiceReady = (voiceInfo.data?.voice_provider ?? business?.voice_provider) === 'sarvam'

  const [selectedLang, setSelectedLang] = useState('en-IN')
  const [autoDetectStt, setAutoDetectStt] = useState(false)
  const [sttMode, setSttMode] = useState<'transcribe' | 'codemix'>('transcribe')
  const [speakReplies, setSpeakReplies] = useState(true)
  const [logEnquiry, setLogEnquiry] = useState(false)
  const [customerId, setCustomerId] = useState('')

  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const [transcriptMeta, setTranscriptMeta] = useState<{ languageCode: string; model: string; edited: boolean } | null>(null)

  const [recording, setRecording] = useState(false)
  const [recordSeconds, setRecordSeconds] = useState(0)
  const [transcribing, setTranscribing] = useState(false)
  const [sending, setSending] = useState(false)
  const [speakingId, setSpeakingId] = useState<string | null>(null)
  const [error, setError] = useState<unknown>()

  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const timerRef = useRef<number | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const audioUrlsRef = useRef<string[]>([])
  const threadEndRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, sending])

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current)
      streamRef.current?.getTracks().forEach((track) => track.stop())
      audioRef.current?.pause()
      audioUrlsRef.current.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [])

  function playAudioUrl(url: string) {
    audioRef.current?.pause()
    const audio = new Audio(url)
    audioRef.current = audio
    void audio.play().catch(() => {})
  }

  async function startRecording() {
    setError(undefined)
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError(new Error('Voice recording is not supported in this browser. Type your enquiry below instead.'))
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const mimeType = preferredRecorderMime()
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
      chunksRef.current = []
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data)
      }
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop())
        streamRef.current = null
        if (timerRef.current) {
          window.clearInterval(timerRef.current)
          timerRef.current = null
        }
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        void transcribeAudio(blob)
      }
      recorderRef.current = recorder
      recorder.start()
      setRecording(true)
      setRecordSeconds(0)
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((seconds) => {
          if (seconds >= 28) {
            recorderRef.current?.stop()
            setRecording(false)
            return 29
          }
          return seconds + 1
        })
      }, 1000)
    } catch {
      setError(new Error('Microphone access was blocked. Allow microphone permissions or type your enquiry.'))
    }
  }

  function stopRecording() {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
    }
    setRecording(false)
  }

  async function transcribeAudio(blob: Blob) {
    if (!blob.size) return
    setTranscribing(true)
    setError(undefined)
    try {
      const ext = blob.type.includes('ogg') ? 'ogg' : blob.type.includes('mp4') ? 'm4a' : 'webm'
      const form = new FormData()
      form.append('file', blob, `enquiry.${ext}`)
      form.append('language_code', autoDetectStt ? 'unknown' : selectedLang)
      form.append('mode', sttMode)
      const stt = await uploadForm<SttResponse>('/voice/stt', form)
      if (!stt.transcript) {
        setError(new Error('No speech was detected in the recording. Please try speaking again.'))
        return
      }
      setDraft(stt.transcript)
      setTranscriptMeta({ languageCode: stt.language_code, model: stt.model, edited: false })
      if (autoDetectStt && languages.some((lang) => lang.code === stt.language_code)) {
        setSelectedLang(stt.language_code)
      }
    } catch (failure) {
      setError(failure)
    } finally {
      setTranscribing(false)
    }
  }

  async function sendToGemini(event?: FormEvent) {
    event?.preventDefault()
    const text = draft.trim()
    if (!text || sending) return
    setError(undefined)
    setSending(true)

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text,
      languageCode: selectedLang,
      voiceTranscript: Boolean(transcriptMeta),
    }
    const history = messages.slice(-8).map((item) => ({ role: item.role, text: item.text }))
    setMessages((prev) => [...prev, userMsg])
    setDraft('')
    setTranscriptMeta(null)

    try {
      const response = await mutate<AgentChatResponse>('/chat', 'POST', {
        message: text,
        preferred_language: selectedLang,
        history,
        customer_id: customerId ? Number(customerId) : null,
        create_enquiry: logEnquiry,
        speak_response: speakReplies && voiceReady,
      })

      let audioUrl: string | undefined
      if (response.audio_base64) {
        audioUrl = base64ToAudioUrl(response.audio_base64, response.audio_mime_type ?? 'audio/wav')
        audioUrlsRef.current.push(audioUrl)
        playAudioUrl(audioUrl)
      }

      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: response.reply,
        languageCode: response.language_code,
        intent: response.intent,
        provider: response.provider,
        products: response.matched_products,
        citations: response.citations,
        tools: response.tool_calls,
        enquiry: response.enquiry,
        quotation: response.quotation,
        audioUrl,
        ttsModel: response.tts_model,
        ttsSpeaker: response.tts_speaker,
        ttsError: response.tts_error,
      }
      setMessages((prev) => [...prev, assistantMsg])
    } catch (failure) {
      setError(failure)
      setDraft(text)
    } finally {
      setSending(false)
    }
  }

  async function speakMessage(msg: ChatMessage) {
    if (msg.audioUrl) {
      playAudioUrl(msg.audioUrl)
      return
    }
    setSpeakingId(msg.id)
    setError(undefined)
    try {
      const tts = await mutate<TtsResponse>('/voice/tts', 'POST', {
        text: msg.text,
        language_code: msg.languageCode || selectedLang,
      })
      const url = base64ToAudioUrl(tts.audio_base64, tts.mime_type)
      audioUrlsRef.current.push(url)
      setMessages((prev) =>
        prev.map((entry) =>
          entry.id === msg.id ? { ...entry, audioUrl: url, ttsModel: tts.model, ttsSpeaker: tts.speaker } : entry
        )
      )
      playAudioUrl(url)
    } catch (failure) {
      setError(failure)
    } finally {
      setSpeakingId(null)
    }
  }

  const activeLang = languages.find((item) => item.code === selectedLang) ?? languages[0]

  return (
    <Page
      title="VYNTRIX CHAT Assistant"
      description="Speak or type enquiries in English, Kannada, Malayalam, Hindi, or Tamil. Sarvam AI handles voice; Gemini coordinates catalogue, inventory, and quotations."
    >
      <ErrorNotice error={error ?? voiceInfo.error} />

      <div className="chat-layout">
        <aside className="panel chat-sidebar">
          <header className="panel-head">
            <div>
              <h2>Voice & AI controls</h2>
              <p>{activeLang.name} ({activeLang.native_name})</p>
            </div>
            <Sparkles size={19} />
          </header>
          <div className="padded form-stack">
            <label>
              Preferred language
              <select
                aria-label="Preferred language"
                value={selectedLang}
                onChange={(event) => setSelectedLang(event.target.value)}
              >
                {languages.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.name} · {lang.native_name} ({lang.code})
                  </option>
                ))}
              </select>
            </label>

            <label className="check-label">
              <input
                type="checkbox"
                checked={autoDetectStt}
                onChange={(event) => setAutoDetectStt(event.target.checked)}
              />
              Auto-detect spoken language (STT)
            </label>

            <label>
              Speech recognition mode
              <select value={sttMode} onChange={(event) => setSttMode(event.target.value as 'transcribe' | 'codemix')}>
                <option value="transcribe">Native script (transcribe)</option>
                <option value="codemix">Code-mixed with English terms (codemix)</option>
              </select>
            </label>

            <label className="check-label">
              <input
                type="checkbox"
                checked={speakReplies}
                onChange={(event) => setSpeakReplies(event.target.checked)}
                disabled={!voiceReady}
              />
              Auto-speak Gemini replies (Sarvam TTS)
            </label>

            <label className="check-label">
              <input
                type="checkbox"
                checked={logEnquiry}
                onChange={(event) => setLogEnquiry(event.target.checked)}
              />
              Log enquiry & draft quote when items match
            </label>

            {Boolean(customers.data?.length) && (
              <label>
                Customer context <span className="muted">(optional)</span>
                <select value={customerId} onChange={(event) => setCustomerId(event.target.value)}>
                  <option value="">Walk-in / detect from message</option>
                  {customers.data?.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <dl className="engine-meta">
              <div>
                <dt>Main AI Brain</dt>
                <dd>{business?.analysis_provider === 'gemini' ? 'Gemini AI' : label(business?.analysis_provider ?? 'pending')}</dd>
              </div>
              <div>
                <dt>Voice Engine</dt>
                <dd>{voiceReady ? `Sarvam (${activeLang.stt_model} / ${activeLang.tts_model})` : 'Unavailable'}</dd>
              </div>
            </dl>
          </div>
        </aside>

        <section className="panel chat-main">
          <header className="panel-head">
            <div>
              <h2>Voice & Agentic RAG conversation</h2>
              <p>1. Select language · 2. Speak or type · 3. Review & edit transcript · 4. Send to Gemini</p>
            </div>
            <Bot size={20} />
          </header>

          <div className="chat-thread">
            {messages.length === 0 && (
              <div className="chat-welcome">
                <strong>Ready for customer enquiries in {activeLang.name}</strong>
                <p>
                  Click the microphone button to speak, review the Sarvam AI transcription, and send it to Gemini to
                  check live PostgreSQL stock, prices, and draft quotations.
                </p>
                <div className="quick-prompts">
                  {[
                    'Do you have 20 bags of cement and 10 PVC pipes 15mm?',
                    'Check stock and price for wall fans',
                    'ನನಗೆ 10 ಸಿಮೆಂಟ್ ಬ್ಯಾಗ್ ಬೇಕು, ಬೆಲೆ ಎಷ್ಟು?',
                  ].map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      className="button subtle compact"
                      onClick={() => {
                        setDraft(sample)
                        setTranscriptMeta(null)
                      }}
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg) => (
              <article key={msg.id} className={`chat-bubble ${msg.role}`}>
                <div className="chat-bubble-head">
                  <strong>{msg.role === 'user' ? 'Customer' : 'VYNTRIX Gemini AI'}</strong>
                  <div className="chat-badges">
                    <span className="pill">{languageName(msg.languageCode)}</span>
                    {msg.voiceTranscript && <span className="pill good">Voice transcript</span>}
                    {msg.intent && <span className="pill">{label(msg.intent)}</span>}
                    {msg.provider && <span className="pill">{msg.provider === 'gemini' ? 'Gemini' : 'Mock'}</span>}
                  </div>
                </div>
                <p className="chat-text">{msg.text}</p>

                {msg.role === 'assistant' && (
                  <div className="chat-assistant-meta">
                    <div className="actions">
                      <button
                        type="button"
                        className="button subtle compact"
                        disabled={!voiceReady || speakingId === msg.id}
                        onClick={() => void speakMessage(msg)}
                      >
                        <Volume2 size={15} />
                        {speakingId === msg.id ? 'Synthesizing…' : msg.audioUrl ? 'Replay voice' : 'Speak reply'}
                      </button>
                      {msg.ttsModel && (
                        <small className="muted">
                          {msg.ttsModel} · {msg.ttsSpeaker}
                        </small>
                      )}
                      {msg.enquiry && (
                        <Link className="button subtle compact" to={'/enquiries/' + msg.enquiry.id}>
                          <MessageSquare size={15} /> {msg.enquiry.reference} ({label(msg.enquiry.state)}) <ArrowRight size={14} />
                        </Link>
                      )}
                      {msg.quotation && (
                        <Link className="button primary compact" to={'/quotations/' + msg.quotation.id}>
                          <ClipboardList size={15} /> {msg.quotation.number} ({msg.quotation.currency} {msg.quotation.total}) <ArrowRight size={14} />
                        </Link>
                      )}
                    </div>
                    {msg.ttsError && <small className="muted">{msg.ttsError}</small>}

                    {Boolean(msg.products?.length) && (
                      <div className="chat-products">
                        {msg.products?.map((product) => (
                          <div key={product.product_id} className="chat-product-card">
                            <div>
                              <strong>{product.name}</strong>
                              <small>{product.sku} · {product.category}</small>
                            </div>
                            <div className="chat-product-right">
                              <strong>{price(product.unit_price, business?.currency)} / {product.unit}</strong>
                              <small>{product.available} available (tax {product.tax_percent}%)</small>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {Boolean(msg.citations?.length) && (
                      <div className="chat-products">
                        {msg.citations?.map((cite) => (
                          <div key={`${cite.document_id}:${cite.chunk_index}`} className="chat-product-card">
                            <div>
                              <strong>{cite.title}</strong>
                              <small>{cite.category} · {cite.excerpt}</small>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {Boolean(msg.tools?.length) && (
                      <details className="tool-trace">
                        <summary><Wrench size={14} /> {msg.tools?.length} backend tool call(s)</summary>
                        <ul>
                          {msg.tools?.map((tool, idx) => (
                            <li key={tool.name + idx}>
                              <code>{tool.name}</code> — {tool.summary}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                )}
              </article>
            ))}

            {sending && (
              <div className="chat-bubble assistant">
                <div className="chat-bubble-head"><strong>VYNTRIX Gemini AI</strong></div>
                <p className="muted">Coordinating backend tools and PostgreSQL inventory…</p>
              </div>
            )}
            <div ref={threadEndRef} />
          </div>

          <form className="chat-composer" onSubmit={sendToGemini}>
            {transcriptMeta && (
              <div className="transcript-review">
                <span>
                  <Check size={15} /> Recognised by Sarvam ({transcriptMeta.model} · {languageName(transcriptMeta.languageCode)}).
                  Review or edit before sending to Gemini.
                </span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Clear transcript"
                  onClick={() => {
                    setDraft('')
                    setTranscriptMeta(null)
                  }}
                >
                  <X size={16} />
                </button>
              </div>
            )}

            <div className="composer-row">
              <button
                type="button"
                className={`button ${recording ? 'danger' : 'subtle'}`}
                onClick={recording ? stopRecording : () => void startRecording()}
                disabled={transcribing || sending || (!voiceReady && !recording)}
                title={voiceReady ? 'Speak enquiry using Sarvam STT' : 'Configure SARVAM_API_KEY to enable voice'}
              >
                {recording ? <Square size={16} /> : <Mic size={17} />}
                {recording ? `Stop (${recordSeconds}s / 30s)` : transcribing ? 'Transcribing…' : 'Speak'}
              </button>

              <textarea
                aria-label="Enquiry message for Gemini"
                rows={2}
                maxLength={2000}
                value={draft}
                placeholder={`Speak or type in ${activeLang.name}…`}
                onChange={(event) => {
                  setDraft(event.target.value)
                  if (transcriptMeta && !transcriptMeta.edited) {
                    setTranscriptMeta({ ...transcriptMeta, edited: true })
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault()
                    void sendToGemini()
                  }
                }}
              />

              <button className="button primary" disabled={sending || transcribing || !draft.trim()}>
                <Send size={16} /> {sending ? 'Sending…' : 'Send to Gemini'}
              </button>
            </div>
          </form>
        </section>
      </div>
    </Page>
  )
}
