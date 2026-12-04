import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

export function GlassSphere({
  radius = 1.24,
  frosted = false,
  tint = '#F2F2ED',
  opacity = 0.22,
  spin = 0.08,
}: {
  radius?: number
  frosted?: boolean
  tint?: string
  opacity?: number
  spin?: number
}) {
  const meshRef = useRef<THREE.Mesh>(null)

  useFrame((_, delta) => {
    if (meshRef.current && spin !== 0) {
      meshRef.current.rotation.y += delta * spin
    }
  })

  return (
    <mesh ref={meshRef}>
      <sphereGeometry args={[radius, 48, 48]} />
      <meshPhysicalMaterial
        color={tint}
        transparent
        opacity={opacity}
        roughness={frosted ? 0.34 : 0.05}
        metalness={0.08}
        clearcoat={1}
        clearcoatRoughness={frosted ? 0.25 : 0.04}
        ior={1.48}
        reflectivity={0.95}
      />
    </mesh>
  )
}
