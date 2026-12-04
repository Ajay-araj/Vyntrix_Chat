import { useEffect, useRef, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { AnimatePresence, motion } from 'framer-motion'
import * as THREE from 'three'
import { useReducedMotion, useWebGLSupport } from '../../hooks/useEnvironment'
import { MonochromeLighting } from './MonochromeLighting'
import { OrbitalSphere } from './OrbitalSphere'
import { ParticleField } from './ParticleField'

/**
 * Pure Jet-Black × Distressed Off-White 0%–100% Cinematic Loading Experience:
 * - 0–10%: Pure black screen, center off-white light halo & emerging geometric particles
 * - 10–30%: 3D black metallic sphere forms + small orbiting geometric objects begin motion
 * - 30–50%: Main sphere rotates, specular off-white reflections sweep, orbital rings emerge
 * - 50–70%: VYNTRIX branding & large italic reveal emerge as sculpture sharpens
 * - 70–90%: Central sphere approaches camera while geometric satellites expand outwards
 * - 90–100%: VYNTRIX CHAT wordmark + tagline "Intelligence in motion." + zoom transition into app
 */
function CinematicIntroRig({
  progress,
  onSceneReady,
}: {
  progress: number
  onSceneReady: () => void
}) {
  const rootRef = useRef<THREE.Group>(null)
  const sphereRef = useRef<THREE.Mesh>(null)
  const sphereMatRef = useRef<THREE.MeshPhysicalMaterial>(null)
  const ringAMatRef = useRef<THREE.MeshStandardMaterial>(null)
  const ringBMatRef = useRef<THREE.MeshBasicMaterial>(null)
  const sweepLightRef = useRef<THREE.PointLight>(null)
  const satellitesRef = useRef<THREE.Group>(null)
  const convergeRef = useRef(0)
  const signaledRef = useRef(false)

  useEffect(() => {
    if (!signaledRef.current) {
      signaledRef.current = true
      onSceneReady()
    }
  }, [onSceneReady])

  useFrame((state, delta) => {
    const p = progress / 100

    // Particle field convergence: diffuse at 0-10%, converge at 10-70%, expand outward at 70-100%
    const targetConverge =
      p < 0.1
        ? 0.04
        : p < 0.7
          ? THREE.MathUtils.clamp((p - 0.1) * 1.35, 0.04, 0.86)
          : THREE.MathUtils.clamp(0.86 - (p - 0.7) * 2.1, 0.15, 0.86)
    convergeRef.current = THREE.MathUtils.lerp(convergeRef.current, targetConverge, delta * 3.2)

    if (rootRef.current) {
      rootRef.current.rotation.y += delta * (p >= 0.3 ? 0.36 : 0.18)
      const baseScale = p < 0.1 ? 0.45 : p < 0.7 ? THREE.MathUtils.lerp(0.55, 1.0, (p - 0.1) / 0.6) : 1.0
      const zoomScale = p >= 0.9 ? 1.0 + (p - 0.9) * 14 : baseScale
      rootRef.current.scale.setScalar(THREE.MathUtils.lerp(rootRef.current.scale.x, zoomScale, delta * 3))
    }

    if (sphereRef.current) {
      sphereRef.current.rotation.y += delta * 0.42
      sphereRef.current.rotation.x += delta * 0.14
    }

    if (sphereMatRef.current) {
      const targetOp = p < 0.1 ? 0 : p >= 0.95 ? 0.15 : THREE.MathUtils.clamp((p - 0.08) * 4.5, 0, 1)
      sphereMatRef.current.opacity = THREE.MathUtils.lerp(sphereMatRef.current.opacity, targetOp, delta * 3.5)
    }

    if (ringAMatRef.current) {
      ringAMatRef.current.opacity = THREE.MathUtils.lerp(ringAMatRef.current.opacity, p >= 0.3 ? 0.8 : 0, delta * 3)
    }
    if (ringBMatRef.current) {
      ringBMatRef.current.opacity = THREE.MathUtils.lerp(ringBMatRef.current.opacity, p >= 0.36 ? 0.45 : 0, delta * 3)
    }

    // Reflective off-white highlight sweeping across sphere during 30–70%
    if (sweepLightRef.current) {
      const angle = state.clock.elapsedTime * 1.4
      sweepLightRef.current.position.set(Math.cos(angle) * 3.6, Math.sin(angle * 0.7) * 2.2, 3.2)
      sweepLightRef.current.intensity = p >= 0.25 && p <= 0.9 ? 3.2 : 1.4
    }

    // 70–90%: geometric elements expand outward smoothly
    if (satellitesRef.current) {
      const spread = p < 0.12 ? 0.5 : p >= 0.7 ? 1.0 + (p - 0.7) * 1.8 : 1.0
      satellitesRef.current.scale.setScalar(THREE.MathUtils.lerp(satellitesRef.current.scale.x, spread, delta * 2.6))
    }

    // Camera glides smoothly towards central object during 70–100%
    const targetCamZ = p < 0.7 ? 5.4 : p < 0.9 ? THREE.MathUtils.lerp(5.4, 4.1, (p - 0.7) / 0.2) : 2.1
    state.camera.position.z = THREE.MathUtils.lerp(state.camera.position.z, targetCamZ, delta * 2.8)
  })

  return (
    <group ref={rootRef} scale={0.5}>
      <pointLight ref={sweepLightRef} position={[3, 2, 3]} intensity={2.2} color="#F2F2ED" distance={14} decay={2} />

      {/* Central Black Metallic Sphere */}
      <mesh ref={sphereRef}>
        <sphereGeometry args={[1.05, 56, 56]} />
        <meshPhysicalMaterial
          ref={sphereMatRef}
          color="#050505"
          metalness={0.88}
          roughness={0.12}
          clearcoat={1.0}
          clearcoatRoughness={0.08}
          envMapIntensity={2.0}
          transparent
          opacity={0}
        />
      </mesh>

      {/* Orbital Rings (30–50%+) */}
      <mesh rotation={[Math.PI / 2.6, 0.34, 0]}>
        <torusGeometry args={[1.56, 0.009, 12, 128]} />
        <meshStandardMaterial ref={ringAMatRef} color="#F2F2ED" metalness={0.9} roughness={0.14} transparent opacity={0} />
      </mesh>

      <mesh rotation={[-Math.PI / 3.1, -0.4, 0.28]}>
        <torusGeometry args={[1.88, 0.005, 10, 128]} />
        <meshBasicMaterial ref={ringBMatRef} color="#B8B8B0" transparent opacity={0} />
      </mesh>

      {/* Orbiting Geometric Objects (10–30%+ & expanding outwards 70–90%) */}
      <group ref={satellitesRef}>
        {progress >= 10 && (
          <>
            <OrbitalSphere
              radius={0.12}
              orbitRadius={1.68}
              orbitTilt={[0.45, 0.2, 0.1]}
              speed={0.65}
              phase={0.3}
              material="chrome"
              shape="octahedron"
            />
            <OrbitalSphere
              radius={0.11}
              orbitRadius={1.96}
              orbitTilt={[-0.5, 0.35, -0.2]}
              speed={-0.52}
              phase={2.2}
              material="off-white"
              shape="dodecahedron"
            />
            <OrbitalSphere
              radius={0.13}
              orbitRadius={2.22}
              orbitTilt={[0.25, -0.45, 0.35]}
              speed={0.44}
              phase={4.1}
              material="glass"
              shape="icosahedron"
            />
          </>
        )}
      </group>

      {/* Geometric Particle Field (0–10%+) */}
      <ParticleField
        count={115}
        radius={3.4}
        speed={0.16}
        convergeRef={convergeRef}
        color="#F2F2ED"
        size={0.028}
      />
    </group>
  )
}

export function CinematicLoader({
  active,
  appReady = true,
  onComplete,
}: {
  active: boolean
  appReady?: boolean
  onComplete: () => void
}) {
  const reducedMotion = useReducedMotion()
  const webgl = useWebGLSupport()
  const [progress, setProgress] = useState(0)
  const [fontsReady, setFontsReady] = useState(false)
  const [sceneReady, setSceneReady] = useState(!webgl)

  useEffect(() => {
    if (!active) return
    let cancelled = false
    if (document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) setFontsReady(true)
      })
    } else {
      setFontsReady(true)
    }
    const fallbackTimer = window.setTimeout(() => {
      if (!cancelled) setFontsReady(true)
    }, 1500)
    return () => {
      cancelled = true
      window.clearTimeout(fallbackTimer)
    }
  }, [active])

  useEffect(() => {
    if (!active) return
    if (reducedMotion) {
      onComplete()
      return
    }

    const start = performance.now()
    const minDurationMs = 3400
    let rafId = 0

    const tick = (now: number) => {
      const elapsed = now - start
      const timeFraction = Math.min(1, elapsed / minDurationMs)
      const allReady = fontsReady && sceneReady && appReady
      const maxAllowed = allReady ? 100 : 92
      const next = Math.min(maxAllowed, Math.round(timeFraction * 100))
      setProgress(next)

      if (next >= 100 && allReady) {
        window.setTimeout(onComplete, 420)
        return
      }
      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [active, reducedMotion, fontsReady, sceneReady, appReady, onComplete])

  const phaseLabel =
    progress < 10
      ? 'Initializing space'
      : progress < 30
        ? 'Forming core geometry'
        : progress < 50
          ? 'Calibrating surface reflections'
          : progress < 70
            ? 'Revealing Vyntrix identity'
            : progress < 90
              ? 'Synchronizing intelligence'
              : 'Intelligence in motion'

  return (
    <AnimatePresence>
      {active && !reducedMotion && (
        <motion.div
          role="status"
          aria-label="Loading VYNTRIX CHAT"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.05, filter: 'blur(6px)' }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#000000]"
        >
          {/* Subtle Center Off-White Light (0–10%+) */}
          <div
            aria-hidden="true"
            style={{ opacity: Math.min(0.95, 0.25 + (progress / 100) * 0.7) }}
            className="pointer-events-none absolute left-1/2 top-1/2 h-80 w-80 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#F2F2ED]/[0.06] blur-[90px] transition-opacity duration-300"
          />

          {webgl && (
            <div className="pointer-events-none absolute inset-0">
              <Canvas
                dpr={[1, 1.75]}
                camera={{ position: [0, 0, 5.4], fov: 42 }}
                gl={{ antialias: true, alpha: true }}
              >
                <MonochromeLighting intensity={1.15} />
                <CinematicIntroRig progress={progress} onSceneReady={() => setSceneReady(true)} />
              </Canvas>
            </div>
          )}

          {/* Cinematic Branding & Italic Reveal (50–100%) */}
          <div className="relative z-10 flex flex-col items-center px-6 text-center">
            <div className="overflow-hidden">
              <motion.p
                initial={{ y: '110%', opacity: 0 }}
                animate={{
                  y: progress >= 50 ? '0%' : '110%',
                  opacity: progress >= 50 ? (progress >= 98 ? 0 : 1) : 0,
                }}
                transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                className="font-display text-2xl font-semibold tracking-[0.38em] text-[#F2F2ED] sm:text-4xl"
              >
                {progress >= 90 ? 'VYNTRIX CHAT' : 'VYNTRIX'}
              </motion.p>
            </div>

            <div className="mt-3 overflow-hidden">
              <motion.p
                initial={{ y: '110%', opacity: 0 }}
                animate={{
                  y: progress >= 60 ? '0%' : '110%',
                  opacity: progress >= 60 ? (progress >= 98 ? 0 : 1) : 0,
                }}
                transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
                className="font-serif-italic text-3xl text-[#F2F2ED]/90 sm:text-5xl"
              >
                {progress >= 90 ? 'Intelligence in motion.' : 'Commerce, Reimagined.'}
              </motion.p>
            </div>
          </div>

          {/* Large Percentage Counter & Minimal Progress Bar */}
          <div className="absolute inset-x-0 bottom-10 z-20 mx-auto flex w-[min(88vw,460px)] flex-col gap-3">
            <div className="flex items-end justify-between">
              <span className="font-serif-italic text-sm text-[#B8B8B0]">
                {phaseLabel}
              </span>
              <span className="font-mono-num text-3xl font-medium tracking-tight text-[#F2F2ED] sm:text-4xl">
                {progress}%
              </span>
            </div>
            <div className="h-[2px] w-full overflow-hidden rounded-full bg-[#202020]">
              <div
                style={{ width: `${progress}%` }}
                className="h-full rounded-full bg-[#F2F2ED] transition-[width] duration-75"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={onComplete}
            className="absolute right-6 top-6 z-20 rounded-full border border-[#202020] bg-[#111111]/90 px-4 py-1.5 font-mono-num text-[11px] uppercase tracking-wider text-[#B8B8B0] transition-colors hover:border-[#F2F2ED] hover:text-[#F2F2ED]"
          >
            Skip
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export default CinematicLoader
