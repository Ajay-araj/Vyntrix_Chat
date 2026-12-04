import { useEffect, useRef, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useReducedMotion, useWebGLSupport } from '../../hooks/useEnvironment'
import { MonochromeLighting } from './MonochromeLighting'
import { ParticleField } from './ParticleField'
import { AiOrbFallback } from './WebGLFallback'

export type AiOrbState = 'idle' | 'processing' | 'responding' | 'error'

function SculpturalAIOrb({ state }: { state: AiOrbState }) {
  const coreRef = useRef<THREE.Mesh>(null)
  const knotRef = useRef<THREE.Mesh>(null)
  const ringARef = useRef<THREE.Mesh>(null)
  const ringBRef = useRef<THREE.Mesh>(null)

  const isProcessing = state === 'processing'
  const isResponding = state === 'responding'
  const isError = state === 'error'
  const ringSpeed = isProcessing ? 2.1 : isResponding ? 1.2 : isError ? 0.15 : 0.35

  useFrame((clockState, delta) => {
    if (coreRef.current) {
      coreRef.current.rotation.y += delta * (isProcessing ? 1.15 : 0.32)
      const pulse = isProcessing ? 1 + Math.sin(clockState.clock.elapsedTime * 4.5) * 0.045 : 1
      coreRef.current.scale.setScalar(pulse)
    }
    if (knotRef.current) {
      knotRef.current.rotation.x += delta * (isProcessing ? 0.9 : 0.25)
      knotRef.current.rotation.y -= delta * (isProcessing ? 0.7 : 0.2)
    }
    if (ringARef.current) {
      ringARef.current.rotation.z += delta * ringSpeed
      ringARef.current.rotation.x += delta * 0.18
    }
    if (ringBRef.current) {
      ringBRef.current.rotation.z -= delta * ringSpeed * 0.75
    }
  })

  return (
    <group>
      {/* Polished Metallic Black Core */}
      <mesh ref={coreRef}>
        <sphereGeometry args={[0.84, 48, 48]} />
        <meshPhysicalMaterial
          color={isError ? '#202020' : '#050505'}
          metalness={0.86}
          roughness={0.14}
          clearcoat={1}
          clearcoatRoughness={0.08}
          envMapIntensity={1.9}
        />
      </mesh>

      {/* Reflective Chrome Torus-Knot Core Accent */}
      <mesh ref={knotRef} scale={0.62}>
        <torusKnotGeometry args={[1.65, 0.045, 128, 16, 2, 3]} />
        <meshStandardMaterial
          color={isError ? '#898989' : '#F2F2ED'}
          metalness={0.96}
          roughness={0.08}
          envMapIntensity={2.0}
        />
      </mesh>

      {/* Glass Envelope */}
      <mesh>
        <sphereGeometry args={[1.08, 36, 36]} />
        <meshPhysicalMaterial
          color="#F2F2ED"
          transparent
          opacity={0.08}
          roughness={0.06}
          clearcoat={1}
        />
      </mesh>

      {/* Fine Off-White & Grey Orbital Rings */}
      <mesh ref={ringARef} rotation={[Math.PI / 2.6, 0.3, 0]}>
        <torusGeometry args={[1.38, 0.02, 12, 88]} />
        <meshStandardMaterial
          color={isError ? '#898989' : '#F2F2ED'}
          metalness={0.88}
          roughness={0.16}
          transparent
          opacity={isProcessing ? 0.95 : 0.7}
        />
      </mesh>

      <mesh ref={ringBRef} rotation={[-Math.PI / 3, -0.45, 0]}>
        <torusGeometry args={[1.58, 0.011, 12, 88]} />
        <meshBasicMaterial color="#B8B8B0" transparent opacity={0.42} />
      </mesh>

      <ParticleField
        count={42}
        radius={1.9}
        speed={isProcessing ? 0.5 : 0.12}
        color={isError ? '#898989' : '#F2F2ED'}
        size={0.045}
      />
    </group>
  )
}

export function AIOrb({
  size = 48,
  state = 'idle',
}: {
  size?: number
  state?: AiOrbState
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [inView, setInView] = useState(true)
  const reducedMotion = useReducedMotion()
  const webgl = useWebGLSupport()

  useEffect(() => {
    const el = containerRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), {
      threshold: 0.05,
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  if (reducedMotion || !webgl) {
    return <AiOrbFallback size={size} active={state !== 'idle'} />
  }

  return (
    <div ref={containerRef} style={{ width: size, height: size }} className="relative shrink-0" aria-hidden="true">
      <Canvas
        frameloop={inView ? 'always' : 'never'}
        dpr={[1, 1.5]}
        camera={{ position: [0, 0, 4.35], fov: 40 }}
        gl={{ antialias: true, alpha: true }}
      >
        <MonochromeLighting intensity={1.1} />
        <SculpturalAIOrb state={state} />
      </Canvas>
    </div>
  )
}

export default AIOrb
