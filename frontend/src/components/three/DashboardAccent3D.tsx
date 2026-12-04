import { useEffect, useRef, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useReducedMotion, useWebGLSupport } from '../../hooks/useEnvironment'
import { MonochromeLighting } from './MonochromeLighting'
import { AiOrbFallback } from './WebGLFallback'

function CompactGeometricRig() {
  const groupRef = useRef<THREE.Group>(null)

  useFrame((_, delta) => {
    if (groupRef.current) {
      groupRef.current.rotation.y += delta * 0.45
      groupRef.current.rotation.x += delta * 0.2
    }
  })

  return (
    <group ref={groupRef}>
      <mesh>
        <octahedronGeometry args={[0.92, 0]} />
        <meshPhysicalMaterial
          color="#050505"
          metalness={0.86}
          roughness={0.14}
          clearcoat={1}
          envMapIntensity={1.9}
        />
      </mesh>
      <mesh rotation={[Math.PI / 4, 0.3, 0]}>
        <torusGeometry args={[1.28, 0.032, 12, 64]} />
        <meshStandardMaterial color="#F2F2ED" metalness={0.95} roughness={0.1} envMapIntensity={2} />
      </mesh>
    </group>
  )
}

/**
 * Subtle rotating chrome & black geometric accent for executive dashboard sections.
 */
export function DashboardAccent3D({ size = 56 }: { size?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [inView, setInView] = useState(true)
  const reducedMotion = useReducedMotion()
  const webgl = useWebGLSupport()

  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), {
      threshold: 0.05,
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  if (reducedMotion || !webgl) {
    return <AiOrbFallback size={size} active={false} />
  }

  return (
    <div ref={ref} style={{ width: size, height: size }} className="relative shrink-0" aria-hidden="true">
      <Canvas
        frameloop={inView ? 'always' : 'never'}
        dpr={[1, 1.5]}
        camera={{ position: [0, 0, 3.6], fov: 40 }}
        gl={{ antialias: true, alpha: true }}
      >
        <MonochromeLighting intensity={1.05} />
        <CompactGeometricRig />
      </Canvas>
    </div>
  )
}

export default DashboardAccent3D
