import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

export type OrbitalMaterialKind =
  | 'matte-black'
  | 'satin-graphite'
  | 'chrome'
  | 'off-white'
  | 'glass'
  | 'frosted'

export type OrbitalShape = 'sphere' | 'octahedron' | 'dodecahedron' | 'icosahedron' | 'torus'

export interface OrbitalSphereProps {
  radius?: number
  orbitRadius: number
  orbitTilt?: [number, number, number]
  speed?: number
  phase?: number
  eccentricity?: number
  material?: OrbitalMaterialKind
  shape?: OrbitalShape
  showTrack?: boolean
}

export function OrbitalSphere({
  radius = 0.2,
  orbitRadius,
  orbitTilt = [0.3, 0.1, 0.2],
  speed = 0.3,
  phase = 0,
  eccentricity = 0.85,
  material = 'satin-graphite',
  shape = 'sphere',
  showTrack = false,
}: OrbitalSphereProps) {
  const meshRef = useRef<THREE.Mesh>(null)

  useFrame((state, delta) => {
    if (!meshRef.current) return
    const angle = state.clock.elapsedTime * speed + phase
    meshRef.current.position.set(
      Math.cos(angle) * orbitRadius,
      Math.sin(angle * 1.25) * 0.16,
      Math.sin(angle) * orbitRadius * eccentricity,
    )
    meshRef.current.rotation.y += delta * 0.55
    meshRef.current.rotation.x += delta * 0.28
  })

  return (
    <group rotation={orbitTilt}>
      {showTrack && (
        <mesh rotation={[Math.PI / 2, 0, 0]} scale={[1, eccentricity, 1]}>
          <torusGeometry args={[orbitRadius, 0.0032, 8, 128]} />
          <meshBasicMaterial color="#898989" transparent opacity={0.24} />
        </mesh>
      )}

      <mesh ref={meshRef}>
        {shape === 'sphere' && <sphereGeometry args={[radius, 32, 32]} />}
        {shape === 'octahedron' && <octahedronGeometry args={[radius * 1.15, 0]} />}
        {shape === 'dodecahedron' && <dodecahedronGeometry args={[radius * 1.08, 0]} />}
        {shape === 'icosahedron' && <icosahedronGeometry args={[radius * 1.1, 0]} />}
        {shape === 'torus' && <torusGeometry args={[radius * 0.92, radius * 0.26, 16, 48]} />}

        {material === 'matte-black' && (
          <meshPhysicalMaterial
            color="#060606"
            metalness={0.78}
            roughness={0.18}
            clearcoat={0.9}
            clearcoatRoughness={0.12}
          />
        )}
        {material === 'satin-graphite' && (
          <meshStandardMaterial color="#202020" metalness={0.75} roughness={0.22} envMapIntensity={1.6} />
        )}
        {material === 'chrome' && (
          <meshStandardMaterial color="#E6E6E0" metalness={0.96} roughness={0.08} envMapIntensity={2.1} />
        )}
        {material === 'off-white' && (
          <meshStandardMaterial color="#F2F2ED" metalness={0.25} roughness={0.32} envMapIntensity={1.2} />
        )}
        {material === 'glass' && (
          <meshPhysicalMaterial
            color="#F2F2ED"
            transparent
            opacity={0.24}
            roughness={0.05}
            metalness={0.06}
            clearcoat={1}
            ior={1.45}
          />
        )}
        {material === 'frosted' && (
          <meshPhysicalMaterial
            color="#B8B8B0"
            transparent
            opacity={0.36}
            roughness={0.38}
            metalness={0.15}
          />
        )}
      </mesh>
    </group>
  )
}
