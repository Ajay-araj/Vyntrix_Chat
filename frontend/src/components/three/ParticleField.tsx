import { useMemo, useRef } from 'react'
import type { MutableRefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

export function ParticleField({
  count = 180,
  radius = 3.2,
  speed = 0.14,
  converge = 0,
  convergeRef,
  color = '#F2F2ED',
  size = 0.032,
}: {
  count?: number
  radius?: number
  speed?: number
  /** 0 = normal orbital cloud, 1 = converged toward center */
  converge?: number
  convergeRef?: MutableRefObject<number>
  color?: string
  size?: number
}) {
  const pointsRef = useRef<THREE.Points>(null)

  const { basePositions, phases } = useMemo(() => {
    const pos = new Float32Array(count * 3)
    const ph = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      // Deterministic golden-angle spherical distribution
      const u = (i + 0.5) / count
      const phi = Math.acos(1 - 2 * u)
      const theta = Math.PI * (1 + Math.sqrt(5)) * i
      const r = radius * (0.55 + ((i * 73) % 100) / 220)
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta)
      pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.72
      pos[i * 3 + 2] = r * Math.cos(phi)
      ph[i] = (i * 0.37) % (Math.PI * 2)
    }
    return { basePositions: pos, phases: ph }
  }, [count, radius])

  const dynamicPositions = useMemo(() => new Float32Array(basePositions), [basePositions])

  useFrame((state, delta) => {
    const pts = pointsRef.current
    if (!pts) return
    pts.rotation.y += delta * speed
    pts.rotation.x = Math.sin(state.clock.elapsedTime * 0.25) * 0.08

    const attr = pts.geometry.getAttribute('position') as THREE.BufferAttribute
    const effectiveConverge = convergeRef ? convergeRef.current : converge
    const scaleFactor = Math.max(0.06, 1 - effectiveConverge * 0.92)
    const t = state.clock.elapsedTime
    for (let i = 0; i < count; i++) {
      const ix = i * 3
      const wobble = Math.sin(t * 0.9 + phases[i]) * 0.05
      dynamicPositions[ix] = basePositions[ix] * scaleFactor + wobble
      dynamicPositions[ix + 1] = basePositions[ix + 1] * scaleFactor + wobble * 0.6
      dynamicPositions[ix + 2] = basePositions[ix + 2] * scaleFactor
    }
    attr.needsUpdate = true
  })

  return (
    <points ref={pointsRef}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[dynamicPositions, 3]} />
      </bufferGeometry>
      <pointsMaterial
        color={color}
        size={size}
        sizeAttenuation
        transparent
        opacity={0.78}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  )
}
