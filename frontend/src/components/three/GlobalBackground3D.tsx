import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Environment, Float, Lightformer } from '@react-three/drei'
import * as THREE from 'three'
import { useReducedMotion, useWebGLSupport } from '../../hooks/useEnvironment'
import { ParticleField } from './ParticleField'

export type BackgroundMood = 'landing' | 'auth' | 'chat' | 'operations'

interface MoodConfig {
  camZ: number
  camXOffset: number
  camYOffset: number
  ringTilt: number
  spreadScale: number
  driftSpeed: number
  lightIntensity: number
}

const MOOD_CONFIGS: Record<BackgroundMood, MoodConfig> = {
  landing: {
    camZ: 10.2,
    camXOffset: 0.4,
    camYOffset: 0.15,
    ringTilt: 0.35,
    spreadScale: 1.0,
    driftSpeed: 1.0,
    lightIntensity: 1.2,
  },
  auth: {
    camZ: 9.6,
    camXOffset: 0,
    camYOffset: 0.05,
    ringTilt: 0.6,
    spreadScale: 0.9,
    driftSpeed: 0.8,
    lightIntensity: 1.05,
  },
  chat: {
    camZ: 11.4,
    camXOffset: -0.35,
    camYOffset: -0.1,
    ringTilt: 0.2,
    spreadScale: 1.12,
    driftSpeed: 0.72,
    lightIntensity: 0.85,
  },
  operations: {
    camZ: 11.8,
    camXOffset: 0.25,
    camYOffset: 0.2,
    ringTilt: 0.48,
    spreadScale: 1.18,
    driftSpeed: 0.58,
    lightIntensity: 0.8,
  },
}

export function resolveBackgroundMood(pathname: string): BackgroundMood {
  if (pathname === '/login' || pathname.startsWith('/register') || pathname.includes('password')) {
    return 'auth'
  }
  if (pathname.startsWith('/chat')) {
    return 'chat'
  }
  if (
    pathname.startsWith('/enquiries') ||
    pathname.startsWith('/quotations') ||
    pathname.startsWith('/catalogue') ||
    pathname.startsWith('/inventory') ||
    pathname.startsWith('/customers') ||
    pathname.startsWith('/follow-ups') ||
    pathname.startsWith('/activity') ||
    pathname.startsWith('/settings') ||
    pathname.startsWith('/shops') ||
    pathname.startsWith('/orders') ||
    pathname.startsWith('/profile')
  ) {
    return 'operations'
  }
  return 'landing'
}

function FloatingMonochromeSculptures({
  mood,
  scrollRef,
}: {
  mood: BackgroundMood
  scrollRef: React.MutableRefObject<number>
}) {
  const worldRef = useRef<THREE.Group>(null)
  const ringARef = useRef<THREE.Mesh>(null)
  const ringBRef = useRef<THREE.Mesh>(null)
  const sweepLightRef = useRef<THREE.PointLight>(null)

  const currentCam = useRef({ x: 0, y: 0, z: 10.5 })
  const currentSpread = useRef(1)
  const currentSpeed = useRef(0.8)

  const forms = useMemo(
    () => [
      { pos: [-4.6, 2.2, -2.2] as [number, number, number], shape: 'icosahedron' as const, radius: 0.78, style: 'glass' as const, speed: 0.14 },
      { pos: [4.8, -1.9, -2.8] as [number, number, number], shape: 'octahedron' as const, radius: 0.68, style: 'graphite' as const, speed: -0.18 },
      { pos: [-5.2, -2.6, -4.4] as [number, number, number], shape: 'torus' as const, radius: 0.72, style: 'chrome' as const, speed: 0.12 },
      { pos: [5.4, 2.8, -5.0] as [number, number, number], shape: 'dodecahedron' as const, radius: 0.92, style: 'glass' as const, speed: -0.11 },
      { pos: [0.4, -3.5, -3.8] as [number, number, number], shape: 'sphere' as const, radius: 0.56, style: 'obsidian' as const, speed: 0.16 },
      { pos: [-1.2, 3.6, -5.6] as [number, number, number], shape: 'torusKnot' as const, radius: 0.52, style: 'chrome' as const, speed: 0.1 },
    ],
    [],
  )

  useFrame((state, delta) => {
    const cfg = MOOD_CONFIGS[mood]
    const scrollOffset = scrollRef.current

    currentSpread.current = THREE.MathUtils.lerp(currentSpread.current, cfg.spreadScale, delta * 1.4)
    currentSpeed.current = THREE.MathUtils.lerp(currentSpeed.current, cfg.driftSpeed, delta * 1.4)

    if (worldRef.current) {
      worldRef.current.scale.setScalar(currentSpread.current)
      worldRef.current.position.y = THREE.MathUtils.lerp(
        worldRef.current.position.y,
        scrollOffset * 1.35,
        delta * 2.2,
      )
      worldRef.current.rotation.y += delta * 0.025 * currentSpeed.current
    }

    if (ringARef.current) {
      ringARef.current.rotation.z += delta * 0.06 * currentSpeed.current
      ringARef.current.rotation.x = THREE.MathUtils.lerp(
        ringARef.current.rotation.x,
        Math.PI / 2.7 + cfg.ringTilt + scrollOffset * 0.25,
        delta * 1.5,
      )
    }

    if (ringBRef.current) {
      ringBRef.current.rotation.z -= delta * 0.045 * currentSpeed.current
      ringBRef.current.rotation.y = THREE.MathUtils.lerp(
        ringBRef.current.rotation.y,
        -0.35 + scrollOffset * 0.3,
        delta * 1.5,
      )
    }

    if (sweepLightRef.current) {
      const t = state.clock.elapsedTime * 0.35
      sweepLightRef.current.position.set(Math.cos(t) * 8, Math.sin(t * 0.7) * 5, 4)
      sweepLightRef.current.intensity = THREE.MathUtils.lerp(
        sweepLightRef.current.intensity,
        2.2 * cfg.lightIntensity,
        delta * 1.8,
      )
    }

    const targetX = cfg.camXOffset + state.pointer.x * 0.55
    const targetY = cfg.camYOffset + state.pointer.y * 0.35 - scrollOffset * 0.4
    const targetZ = cfg.camZ - scrollOffset * 0.65

    currentCam.current.x = THREE.MathUtils.lerp(currentCam.current.x, targetX, delta * 1.6)
    currentCam.current.y = THREE.MathUtils.lerp(currentCam.current.y, targetY, delta * 1.6)
    currentCam.current.z = THREE.MathUtils.lerp(currentCam.current.z, targetZ, delta * 1.6)

    state.camera.position.set(currentCam.current.x, currentCam.current.y, currentCam.current.z)
    state.camera.lookAt(0, 0, -2.5)
  })

  return (
    <group ref={worldRef}>
      <ambientLight intensity={0.22} color="#111111" />
      <directionalLight position={[6, 8, 6]} intensity={1.35} color="#F2F2ED" />
      <pointLight ref={sweepLightRef} position={[-6, 3, 4]} intensity={2.0} color="#F2F2ED" distance={28} decay={1.6} />

      <Environment resolution={128} frames={1}>
        <Lightformer form="rect" intensity={2.6} color="#F2F2ED" scale={[14, 2, 1]} position={[0, 7, -2]} />
        <Lightformer form="circle" intensity={1.8} color="#B8B8B0" scale={[6, 6, 1]} position={[-7, -2, 3]} />
        <Lightformer form="rect" intensity={1.2} color="#898989" scale={[10, 2, 1]} position={[6, 1, -4]} />
      </Environment>

      {/* Large Deep Orbital Rings */}
      <mesh ref={ringARef} position={[0, 0, -4.2]} rotation={[Math.PI / 2.7, 0.25, 0]}>
        <torusGeometry args={[5.4, 0.012, 12, 160]} />
        <meshStandardMaterial color="#B8B8B0" metalness={0.85} roughness={0.2} transparent opacity={0.32} />
      </mesh>

      <mesh ref={ringBRef} position={[0.4, -0.3, -5.2]} rotation={[-Math.PI / 3.2, -0.35, 0.2]}>
        <torusGeometry args={[6.8, 0.008, 12, 160]} />
        <meshBasicMaterial color="#898989" transparent opacity={0.22} />
      </mesh>

      {/* Slowly Floating Translucent & Metallic Geometric Sculptures */}
      {forms.map((item, idx) => (
        <Float
          key={idx}
          speed={0.6 + idx * 0.08}
          rotationIntensity={0.35}
          floatIntensity={0.45}
          position={item.pos}
        >
          <RotatingForm
            shape={item.shape}
            radius={item.radius}
            style={item.style}
            speed={item.speed}
          />
        </Float>
      ))}

      {/* Two Depth Layers of Monochrome Floating Particles */}
      <ParticleField count={120} radius={9.5} speed={0.05} color="#F2F2ED" size={0.032} />
      <ParticleField count={80} radius={6.5} speed={-0.035} color="#B8B8B0" size={0.022} />
    </group>
  )
}

function RotatingForm({
  shape,
  radius,
  style,
  speed,
}: {
  shape: 'icosahedron' | 'octahedron' | 'torus' | 'dodecahedron' | 'sphere' | 'torusKnot'
  radius: number
  style: 'glass' | 'graphite' | 'chrome' | 'obsidian'
  speed: number
}) {
  const ref = useRef<THREE.Mesh>(null)

  useFrame((_, delta) => {
    if (!ref.current) return
    ref.current.rotation.y += delta * speed
    ref.current.rotation.x += delta * speed * 0.55
  })

  return (
    <mesh ref={ref}>
      {shape === 'icosahedron' && <icosahedronGeometry args={[radius, 0]} />}
      {shape === 'octahedron' && <octahedronGeometry args={[radius, 0]} />}
      {shape === 'dodecahedron' && <dodecahedronGeometry args={[radius, 0]} />}
      {shape === 'sphere' && <sphereGeometry args={[radius, 36, 36]} />}
      {shape === 'torus' && <torusGeometry args={[radius, radius * 0.22, 16, 48]} />}
      {shape === 'torusKnot' && <torusKnotGeometry args={[radius, radius * 0.14, 100, 16, 2, 3]} />}

      {style === 'glass' && (
        <meshPhysicalMaterial
          color="#F2F2ED"
          transparent
          opacity={0.14}
          roughness={0.08}
          metalness={0.05}
          clearcoat={0.9}
          ior={1.45}
        />
      )}
      {style === 'graphite' && (
        <meshStandardMaterial color="#181818" metalness={0.78} roughness={0.22} envMapIntensity={1.5} />
      )}
      {style === 'obsidian' && (
        <meshPhysicalMaterial
          color="#050505"
          metalness={0.85}
          roughness={0.14}
          clearcoat={1}
          envMapIntensity={1.8}
        />
      )}
      {style === 'chrome' && (
        <meshStandardMaterial
          color="#B8B8B0"
          metalness={0.92}
          roughness={0.12}
          transparent
          opacity={0.42}
          envMapIntensity={1.8}
        />
      )}
    </mesh>
  )
}

/**
 * Persistent full-application monochrome 3D animated background.
 * Mounts once at router root and smoothly adapts across all routes without resetting.
 */
export function GlobalBackground3D({ pathname }: { pathname: string }) {
  const reducedMotion = useReducedMotion()
  const webgl = useWebGLSupport()
  const [hidden, setHidden] = useState(
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false,
  )
  const scrollRef = useRef(0)

  const mood = resolveBackgroundMood(pathname)

  useEffect(() => {
    function handleVisibility() {
      setHidden(document.visibilityState === 'hidden')
    }
    function handleScroll() {
      const doc = document.documentElement
      const maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight)
      scrollRef.current = Math.min(1, Math.max(0, window.scrollY / maxScroll))
    }

    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('scroll', handleScroll, { passive: true })
    handleScroll()

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('scroll', handleScroll)
    }
  }, [])

  const canvasOpacity =
    mood === 'landing'
      ? 'opacity-85'
      : mood === 'auth'
        ? 'opacity-70'
        : mood === 'chat'
          ? 'opacity-50'
          : 'opacity-45'

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#000000]"
    >
      {/* Subtle monochrome depth veil */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_75%_55%_at_50%_0%,rgba(242,242,237,0.04),transparent_70%)]" />

      {!reducedMotion && webgl ? (
        <div className={`h-full w-full transition-opacity duration-700 ${canvasOpacity}`}>
          <Canvas
            frameloop={hidden ? 'never' : 'always'}
            dpr={[1, 1.5]}
            camera={{ position: [0, 0.1, 10.5], fov: 42 }}
            gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
          >
            <FloatingMonochromeSculptures mood={mood} scrollRef={scrollRef} />
          </Canvas>
        </div>
      ) : (
        /* Lightweight fallback for non-WebGL or reduced-motion devices */
        <div className="absolute inset-0">
          <div className="absolute left-1/4 top-1/4 h-72 w-72 rounded-full border border-[#202020]/70 bg-[#050505]/40" />
          <div className="absolute bottom-1/4 right-1/4 h-96 w-96 rounded-full border border-[#202020]/50" />
        </div>
      )}
    </div>
  )
}

export default GlobalBackground3D
