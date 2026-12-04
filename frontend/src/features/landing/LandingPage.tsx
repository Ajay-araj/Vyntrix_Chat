import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import {
  ArrowRight,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  Globe2,
  Mic,
  Play,
  ShieldCheck,
  Sparkles,
  Store,
  Users,
} from 'lucide-react'
import { authApi } from '../../api/auth.api'
import type { Account } from '../../api/client'
import { ScrollReveal } from '../../components/motion/ScrollReveal'
import { HeroOrbFallback } from '../../components/three/WebGLFallback'
import { Badge } from '../../components/ui/Badge'
import { Brand } from '../../components/ui/Brand'
import { Button } from '../../components/ui/Button'
import { InteractiveCard } from '../../components/ui/InteractiveCard'
import { ErrorNotice } from '../../components/ui/States'
import { useReducedMotion } from '../../hooks/useEnvironment'

gsap.registerPlugin(ScrollTrigger)

const HeroSphereScene = lazy(() => import('../../components/three/HeroSphereScene'))

const STORY_STAGES = [
  {
    num: '01',
    verb: 'Discover',
    title: 'Customers express what they need.',
    body: 'Buyers type or speak naturally—describing products, quantities, and specifications in everyday phrasing without wrestling rigid forms.',
    tag: 'Natural Enquiries & Voice',
  },
  {
    num: '02',
    verb: 'Understand',
    title: 'AI understands multilingual requests.',
    body: 'Structured language intelligence extracts product intents across English, Kannada, Hindi, and regional trade terminology.',
    tag: 'Multilingual Extraction',
  },
  {
    num: '03',
    verb: 'Connect',
    title: 'Customers find relevant local businesses.',
    body: 'Exact SKU lookups, aliases, trigram matching, and embeddings connect customer demand directly with verified businesses.',
    tag: 'Intelligent Discovery',
  },
  {
    num: '04',
    verb: 'Verify',
    title: 'Shopkeepers verify actual inventory and pricing.',
    body: 'Live stock quantities, reorder thresholds, unit rates, and tax percentages are retrieved straight from the authoritative ledger.',
    tag: 'Real-Time Stock & Tax',
  },
  {
    num: '05',
    verb: 'Approve',
    title: 'Quotations are reviewed and approved.',
    body: 'Owners inspect line items, adjust permitted discounts, and confirm approval with atomic stock reservations and audit logging.',
    tag: 'Owner Authority',
  },
  {
    num: '06',
    verb: 'Complete',
    title: 'Orders and business workflows are completed.',
    body: 'Generate official PDFs, track payment verification readiness, and schedule customer follow-ups from one editorial workspace.',
    tag: 'Full Execution Loop',
  },
]

export function LandingPage({
  onSuccess,
  onReplayIntro,
}: {
  onSuccess: (account: Account) => void
  onReplayIntro?: () => void
}) {
  const [demoBusy, setDemoBusy] = useState(false)
  const [demoError, setDemoError] = useState<unknown>()
  const [scrollProgress, setScrollProgress] = useState(0)
  const [activeStage, setActiveStage] = useState(0)

  const pageRef = useRef<HTMLDivElement>(null)
  const heroRef = useRef<HTMLElement>(null)
  const reducedMotion = useReducedMotion()

  const optionsQuery = useQuery({
    queryKey: ['auth-options'],
    queryFn: ({ signal }) => authApi.options(signal),
    retry: false,
  })

  useEffect(() => {
    if (reducedMotion || !pageRef.current) return

    const ctx = gsap.context(() => {
      if (heroRef.current) {
        ScrollTrigger.create({
          trigger: heroRef.current,
          start: 'top top',
          end: 'bottom top',
          scrub: true,
          onUpdate: (self) => setScrollProgress(self.progress),
        })
      }

      gsap.utils.toArray<HTMLElement>('.gsap-mask-reveal').forEach((el) => {
        gsap.fromTo(
          el,
          { yPercent: 110, opacity: 0 },
          {
            yPercent: 0,
            opacity: 1,
            duration: 0.9,
            ease: 'power3.out',
            scrollTrigger: {
              trigger: el,
              start: 'top 86%',
              once: true,
            },
          },
        )
      })

      const stages = gsap.utils.toArray<HTMLElement>('.vyntrix-story-stage')
      stages.forEach((el, idx) => {
        ScrollTrigger.create({
          trigger: el,
          start: 'top 58%',
          end: 'bottom 42%',
          onEnter: () => setActiveStage(idx),
          onEnterBack: () => setActiveStage(idx),
        })
      })
    }, pageRef)

    return () => ctx.revert()
  }, [reducedMotion])

  async function launchDemo() {
    setDemoBusy(true)
    setDemoError(undefined)
    try {
      const account = await authApi.loginDemo()
      onSuccess(account)
    } catch (err) {
      setDemoError(err)
    } finally {
      setDemoBusy(false)
    }
  }

  const demoAvailable = Boolean(optionsQuery.data?.demo_available)
  const currentStage = STORY_STAGES[activeStage] ?? STORY_STAGES[0]

  return (
    <div ref={pageRef} className="bg-obsidian-grid relative min-h-screen bg-transparent text-[#F2F2ED]">
      {/* Subtle Monochrome Studio Backlight */}
      <div
        aria-hidden="true"
        style={{
          transform: `translate3d(0, ${scrollProgress * 80}px, 0)`,
          opacity: 0.5 - scrollProgress * 0.2,
        }}
        className="pointer-events-none fixed left-[56%] top-[-180px] z-0 h-[560px] w-[820px] -translate-x-1/2 rounded-full bg-[#F2F2ED]/[0.035] blur-[180px]"
      />

      {/* Minimal Editorial Top Nav */}
      <header className="sticky top-0 z-40 border-b border-[#33332F] bg-[#0A0A0A]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <Brand />
          <nav
            aria-label="Landing navigation"
            className="hidden items-center gap-8 font-mono-num text-xs uppercase tracking-[0.18em] text-[#888880] md:flex"
          >
            <a href="#story" className="transition-colors hover:text-[#F2F2ED]">
              Architecture
            </a>
            <a href="#voice-ai" className="transition-colors hover:text-[#F2F2ED]">
              Intelligence
            </a>
            <a href="#roles" className="transition-colors hover:text-[#F2F2ED]">
              Workspaces
            </a>
            {onReplayIntro && (
              <button
                type="button"
                onClick={onReplayIntro}
                className="inline-flex items-center gap-1.5 text-[#F2F2ED] transition-colors hover:text-[#888880]"
              >
                <Play className="h-3 w-3" /> Intro
              </button>
            )}
          </nav>
          <div className="flex items-center gap-2.5">
            <Link to="/login">
              <Button variant="ghost" size="sm">
                Sign in
              </Button>
            </Link>
            <Link to="/register">
              <Button variant="primary" size="sm">
                Get Started
              </Button>
            </Link>
          </div>
        </div>
      </header>

      <main className="relative z-10">
        {/* Editorial Asymmetric Hero */}
        <section
          ref={heroRef}
          className="relative flex min-h-[calc(100vh-4.5rem)] items-center overflow-hidden border-b border-[#33332F]"
        >
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
            className="relative mx-auto w-full max-w-7xl px-5 py-14 sm:px-8 lg:py-12"
          >
            <div className="grid items-center gap-8 lg:grid-cols-12">
              <div className="relative z-20 space-y-8 lg:col-span-6">
                <div className="inline-flex items-center gap-3">
                  <span className="h-px w-8 bg-[#888880]" />
                  <span className="font-mono-num text-[11px] uppercase tracking-[0.22em] text-[#888880]">
                    Vyntrix Platform — Intelligent Commerce
                  </span>
                </div>

                <h1 className="leading-[0.88]">
                  <span className="block font-display text-5xl font-bold tracking-[-0.03em] text-[#F2F2ED] sm:text-7xl xl:text-[5.25rem]">
                    BUSINESS,
                  </span>
                  <span className="font-serif-italic text-distressed mt-1 block text-[3.8rem] font-normal tracking-[-0.02em] text-[#F2F2ED] sm:text-[5.5rem] xl:text-[6.4rem]">
                    Reimagined.
                  </span>
                </h1>

                <p className="max-w-md text-base leading-relaxed text-[#888880] sm:text-lg">
                  An intelligent platform connecting customers, local businesses, and everyday operations through calm, verifiable AI.
                </p>

                <div className="flex flex-wrap items-center gap-3.5 pt-1">
                  <Link to="/register">
                    <Button variant="primary" size="lg">
                      Get Started <ArrowRight className="h-4 w-4" />
                    </Button>
                  </Link>
                  <a href="#story">
                    <Button variant="secondary" size="lg">
                      Explore Platform
                    </Button>
                  </a>
                  {demoAvailable && (
                    <Button variant="outline" size="lg" onClick={launchDemo} loading={demoBusy}>
                      Local Demo
                    </Button>
                  )}
                </div>

                <ErrorNotice error={demoError} />

                <div className="grid grid-cols-3 gap-6 border-t border-[#33332F] pt-7">
                  <div>
                    <p className="font-mono-num text-[11px] font-medium uppercase tracking-wider text-[#F2F2ED]">
                      Authoritative Ledger
                    </p>
                    <p className="mt-1 text-xs text-[#888880]">Live stock & GST math</p>
                  </div>
                  <div>
                    <p className="font-mono-num text-[11px] font-medium uppercase tracking-wider text-[#F2F2ED]">
                      Multilingual Voice
                    </p>
                    <p className="mt-1 text-xs text-[#888880]">Kannada · Hindi · English</p>
                  </div>
                  <div>
                    <p className="font-mono-num text-[11px] font-medium uppercase tracking-wider text-[#F2F2ED]">
                      Three Workspaces
                    </p>
                    <p className="mt-1 text-xs text-[#888880]">Owner · Staff · Customer</p>
                  </div>
                </div>
              </div>

              {/* Restrained Matte Monochrome 3D Sphere */}
              <div className="relative z-10 lg:col-span-6 lg:-ml-6">
                <Suspense fallback={<HeroOrbFallback />}>
                  <HeroSphereScene
                    scrollProgress={scrollProgress}
                    stageIndex={0}
                    heightClass="h-[420px] sm:h-[520px] lg:h-[640px]"
                  />
                </Suspense>
              </div>
            </div>
          </motion.div>
        </section>

        {/* 6-Stage Sticky Editorial Storytelling */}
        <section id="story" className="mx-auto max-w-7xl px-5 py-28 sm:px-8">
          <div className="mb-16 max-w-3xl overflow-hidden">
            <p className="font-mono-num text-xs uppercase tracking-[0.22em] text-[#888880]">
              The Operating Sequence
            </p>
            <h2 className="gsap-mask-reveal mt-3 font-display text-3xl font-semibold leading-tight text-[#F2F2ED] sm:text-5xl">
              Six stages of{' '}
              <span className="font-serif-italic font-normal text-[#F2F2ED]">
                intelligent execution.
              </span>
            </h2>
          </div>

          <div className="grid gap-12 lg:grid-cols-12">
            {/* Sticky Sphere & Stage Controls */}
            <div className="lg:sticky lg:top-24 lg:col-span-6 lg:self-start">
              <div className="surface-card overflow-hidden rounded-2xl p-5 sm:p-6">
                <div className="flex items-center justify-between border-b border-[#33332F] pb-3.5">
                  <div className="flex items-baseline gap-2.5">
                    <span className="font-mono-num text-xs text-[#888880]">{currentStage.num}</span>
                    <span className="font-serif-italic text-3xl text-[#F2F2ED]">
                      {currentStage.verb}
                    </span>
                  </div>
                  <Badge tone="neutral">{currentStage.tag}</Badge>
                </div>

                <Suspense fallback={<HeroOrbFallback />}>
                  <HeroSphereScene
                    scrollProgress={activeStage / 5}
                    stageIndex={activeStage}
                    heightClass="h-[320px] sm:h-[380px]"
                  />
                </Suspense>

                <div className="mt-2 grid grid-cols-6 gap-1.5">
                  {STORY_STAGES.map((st, idx) => (
                    <button
                      key={st.num}
                      type="button"
                      onClick={() => setActiveStage(idx)}
                      className={`rounded-lg py-1.5 text-center font-mono-num text-[11px] font-medium transition-colors ${idx === activeStage
                        ? 'bg-[#F2F2ED] text-[#0A0A0A]'
                        : 'bg-[#0A0A0A] text-[#888880] hover:bg-[#252525] hover:text-[#F2F2ED]'
                        }`}
                    >
                      {st.num}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* 6 Scroll-Triggered Editorial Chapters */}
            <div className="space-y-6 lg:col-span-6">
              {STORY_STAGES.map((stage, idx) => {
                const isActive = idx === activeStage
                return (
                  <ScrollReveal key={stage.num} delay={0.04}>
                    <InteractiveCard
                      className={`vyntrix-story-stage p-7 transition-all duration-300 sm:p-9 ${isActive ? 'border-[#F2F2ED]/50' : ''
                        }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono-num text-xs tracking-[0.2em] text-[#888880]">
                          STAGE {stage.num}
                        </span>
                        <Badge tone={isActive ? 'accent' : 'neutral'}>{stage.tag}</Badge>
                      </div>
                      <h3 className="mt-4 font-serif-italic text-5xl font-normal text-[#F2F2ED]">
                        {stage.verb}.
                      </h3>
                      <p className="mt-3 font-display text-lg font-semibold text-[#F2F2ED]">
                        {stage.title}
                      </p>
                      <p className="mt-2 text-sm leading-relaxed text-[#888880]">{stage.body}</p>
                    </InteractiveCard>
                  </ScrollReveal>
                )
              })}
            </div>
          </div>
        </section>

        {/* Multimodal Voice & AI Orb Showcase */}
        <section id="voice-ai" className="border-y border-[#202020] bg-[#050505]/75 py-28 backdrop-blur-sm">
          <div className="mx-auto max-w-7xl px-5 sm:px-8">
            <div className="mb-14 max-w-2xl overflow-hidden">
              <p className="font-mono-num text-xs uppercase tracking-[0.22em] text-[#888880]">
                Multimodal Intelligence
              </p>
              <h2 className="gsap-mask-reveal mt-3 font-display text-3xl font-semibold text-[#F2F2ED] sm:text-5xl">
                Speak naturally.{' '}
                <span className="font-serif-italic font-normal">Execute precisely.</span>
              </h2>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <ScrollReveal delay={0.05}>
                <InteractiveCard className="h-full p-8">
                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#33332F] bg-[#252525] text-[#F2F2ED]">
                    <Mic className="h-5 w-5" />
                  </span>
                  <h3 className="mt-5 font-display text-2xl font-semibold text-[#F2F2ED]">
                    Regional <span className="font-serif-italic font-normal">Voice</span> Intelligence
                  </h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-[#888880]">
                    Record customer requests in Kannada, Hindi, English, or mixed phrasing. Transcripts are verified
                    and editable before structured matching and quotation pricing execute.
                  </p>
                  <div className="mt-6 flex flex-wrap gap-2">
                    {['English', 'ಕನ್ನಡ · Kannada', 'हिन्दी · Hindi', 'Editable Transcript', 'Audio Playback'].map(
                      (chip) => (
                        <Badge key={chip} tone="neutral">
                          <Globe2 className="h-3 w-3 text-[#F2F2ED]" />
                          {chip}
                        </Badge>
                      ),
                    )}
                  </div>
                </InteractiveCard>
              </ScrollReveal>

              <ScrollReveal delay={0.1}>
                <InteractiveCard className="h-full p-8">
                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#33332F] bg-[#252525] text-[#F2F2ED]">
                    <Sparkles className="h-5 w-5" />
                  </span>
                  <h3 className="mt-5 font-display text-2xl font-semibold text-[#F2F2ED]">
                    Editorial <span className="font-serif-italic font-normal">AI Studio</span>
                  </h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-[#888880]">
                    Anchored by an interactive 3D monochrome orb driven by real backend states, the assistant renders
                    structured product availability cards, shop recommendations, and quotation previews.
                  </p>
                  <div className="mt-6 grid grid-cols-2 gap-3 text-xs">
                    {[
                      'Product Availability Cards',
                      'Verified Shop Cards',
                      'Quotation Previews',
                      'Approval Prompts',
                    ].map((cardLabel) => (
                      <div
                        key={cardLabel}
                        className="rounded-xl border border-[#33332F] bg-[#0A0A0A] px-3.5 py-2.5 text-[#F2F2ED]"
                      >
                        {cardLabel}
                      </div>
                    ))}
                  </div>
                </InteractiveCard>
              </ScrollReveal>
            </div>
          </div>
        </section>

        {/* Three-Role Architecture */}
        <section id="roles" className="mx-auto max-w-7xl px-5 py-28 sm:px-8">
          <div className="mb-14 max-w-2xl overflow-hidden">
            <p className="font-mono-num text-xs uppercase tracking-[0.22em] text-[#888880]">
              Unified Architecture
            </p>
            <h2 className="gsap-mask-reveal mt-3 font-display text-3xl font-semibold text-[#F2F2ED] sm:text-5xl">
              Built for every <span className="font-serif-italic font-normal">operator.</span>
            </h2>
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            {[
              {
                icon: ShieldCheck,
                role: 'Business Owner',
                points: [
                  'Business overview, analytics charts & audit log',
                  'Approve or reject quotes & reserve stock atomically',
                  'Manage catalogue, GST rates & staff access',
                ],
              },
              {
                icon: Boxes,
                role: 'Operations Staff',
                points: [
                  'Triage incoming enquiries & resolve line items',
                  'Prepare draft quotations & price revisions',
                  'Coordinate follow-ups & stock availability checks',
                ],
              },
              {
                icon: Users,
                role: 'Customer Portal',
                points: [
                  'Natural-language & voice product search',
                  'Discover verified nearby businesses',
                  'Accept quotes, track orders & complete payment',
                ],
              },
            ].map((card, idx) => (
              <ScrollReveal key={card.role} delay={idx * 0.06}>
                <InteractiveCard className="h-full p-7">
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#33332F] bg-[#252525] text-[#F2F2ED]">
                    <card.icon className="h-5 w-5" />
                  </span>
                  <h3 className="mt-5 font-display text-xl font-semibold text-[#F2F2ED]">{card.role}</h3>
                  <ul className="mt-4 space-y-2.5 text-xs text-[#888880]">
                    {card.points.map((pt) => (
                      <li key={pt} className="flex items-start gap-2">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F2F2ED]" />
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </InteractiveCard>
              </ScrollReveal>
            ))}
          </div>
        </section>

        {/* Final Editorial CTA */}
        <section className="mx-auto max-w-7xl px-5 pb-28 sm:px-8">
          <ScrollReveal>
            <div className="surface-elevated relative overflow-hidden rounded-2xl border border-[#33332F] p-8 sm:p-14">
              <div className="relative z-10 flex flex-col items-start justify-between gap-8 lg:flex-row lg:items-center">
                <div className="max-w-xl">
                  <p className="font-mono-num text-xs uppercase tracking-[0.2em] text-[#888880]">
                    Begin Today
                  </p>
                  <h2 className="mt-3 font-display text-3xl font-semibold text-[#F2F2ED] sm:text-5xl">
                    Step into <span className="font-serif-italic font-normal">Vyntrix.</span>
                  </h2>
                  <p className="mt-3 text-sm text-[#888880]">
                    Register your business workspace, sign in to an existing tenant, or join as a customer to search local shops.
                  </p>
                </div>
                <div className="flex flex-wrap gap-3">
                  <Link to="/register">
                    <Button variant="primary" size="lg">
                      Create Workspace <ArrowRight className="h-4 w-4" />
                    </Button>
                  </Link>
                  <Link to="/register/customer">
                    <Button variant="secondary" size="lg">
                      <Store className="h-4 w-4" /> Customer Sign Up
                    </Button>
                  </Link>
                </div>
              </div>
            </div>
          </ScrollReveal>
        </section>
      </main>

      <footer className="border-t border-[#202020] bg-[#050505]/80 py-10 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-5 sm:flex-row sm:items-center sm:px-8">
          <div>
            <Brand />
            <p className="mt-2 font-serif-italic text-sm text-[#888880]">Intelligence in motion.</p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-[#888880]">
            <Link to="/login" className="inline-flex items-center gap-1.5 transition-colors hover:text-[#F2F2ED]">
              <Compass className="h-3.5 w-3.5" /> Business Login
            </Link>
            <Link to="/register" className="inline-flex items-center gap-1.5 transition-colors hover:text-[#F2F2ED]">
              <ClipboardCheck className="h-3.5 w-3.5" /> Create Workspace
            </Link>
            <Link to="/register/customer" className="transition-colors hover:text-[#F2F2ED]">
              Customer Portal
            </Link>
            {onReplayIntro && (
              <button
                type="button"
                onClick={onReplayIntro}
                className="font-mono-num text-xs uppercase text-[#F2F2ED] hover:underline"
              >
                Replay Intro
              </button>
            )}
          </div>
        </div>
      </footer>
    </div>
  )
}
