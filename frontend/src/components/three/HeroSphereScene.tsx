import { useEffect, useRef, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Float } from '@react-three/drei'
import * as THREE from 'three'
import { useReducedMotion, useWebGLSupport } from '../../hooks/useEnvironment'
import { MonochromeLighting } from './MonochromeLighting'
import { OrbitalSphere } from './OrbitalSphere'
import { ParticleField } from './ParticleField'
import { HeroOrbFallback } from './WebGLFallback'

function SculpturalCoreRig({
  scrollProgress = 0,
  stageIndex = 0,
}: {
  scrollProgress?: number
  stageIndex?: number
}) {
  const rootRef = useRef<THREE.Group>(null)
  const coreRef = useRef<THREE.Mesh>(null)
  const chromeSculptRef = useRef<THREE.Mesh>(null)
  const ringPrimaryRef = useRef<THREE.Mesh>(null)
  const ringSecondaryRef = useRef<THREE.Mesh>(null)
  const haloRef = useRef<THREE.Mesh>(null)

  useFrame((state, delta) => {
    const stageYaw = stageIndex * 0.45
    const stageTilt = Math.sin(stageIndex * 0.7) * 0.14

    if (rootRef.current) {
      const targetRotX = state.pointer.y * 0.18 + scrollProgress * 0.34 + stageTilt
      const targetRotY = state.pointer.x * 0.28 + scrollProgress * 0.62 + stageYaw
      rootRef.current.rotation.x = THREE.MathUtils.lerp(rootRef.current.rotation.x, targetRotX, delta * 2.2)
      rootRef.current.rotation.y = THREE.MathUtils.lerp(rootRef.current.rotation.y, targetRotY, delta * 2.2)
    }

    if (coreRef.current) {
      coreRef.current.rotation.y += delta * 0.12
    }

    if (chromeSculptRef.current) {
      chromeSculptRef.current.rotation.x += delta * 0.18
      chromeSculptRef.current.rotation.y -= delta * 0.14
    }

    if (ringPrimaryRef.current) ringPrimaryRef.current.rotation.z += delta * 0.22
    if (ringSecondaryRef.current) ringSecondaryRef.current.rotation.z -= delta * 0.16
    if (haloRef.current) {
      haloRef.current.rotation.z += delta * 0.08
      haloRef.current.rotation.x += delta * 0.05
    }

    const targetCamZ = 6.1 - scrollProgress * 0.45
    state.camera.position.x = THREE.MathUtils.lerp(state.camera.position.x, state.pointer.x * 0.38, delta * 2)
    state.camera.position.y = THREE.MathUtils.lerp(state.camera.position.y, state.pointer.y * 0.24 + 0.08, delta * 2)
    state.camera.position.z = THREE.MathUtils.lerp(state.camera.position.z, targetCamZ, delta * 2)
    state.camera.lookAt(0, 0, 0)
  })

  const orbitExpansion = 1 + stageIndex * 0.035

  return (
    <group ref={rootRef}>
      <Float speed={1.0} rotationIntensity={0.14} floatIntensity={0.22}>
        {/* Deep Metallic Black Central Sphere */}
        <mesh ref={coreRef}>
          <sphereGeometry args={[1.08, 64, 64]} />
          <meshPhysicalMaterial
            color="#050505"
            metalness={0.86}
            roughness={0.12}
            clearcoat={1.0}
            clearcoatRoughness={0.07}
            envMapIntensity={1.9}
          />
        </mesh>

        {/* Reflective Chrome Sculptural Torus-Knot Belt */}
        <mesh ref={chromeSculptRef} scale={0.78}>
          <torusKnotGeometry args={[1.64, 0.034, 180, 24, 2, 3]} />
          <meshStandardMaterial
            color="#E4E4DE"
            metalness={0.97}
            roughness={0.08}
            envMapIntensity={2.1}
          />
        </mesh>

        {/* Architectural Off-White Polyhedral Lattice */}
        <mesh rotation={[0.45, 0.25, 0]}>
          <icosahedronGeometry args={[1.28, 1]} />
          <meshStandardMaterial color="#B8B8B0" wireframe transparent opacity={0.18} />
        </mesh>

        {/* Translucent Refractive Glass Outer Envelope */}
        <mesh>
          <sphereGeometry args={[1.38, 48, 48]} />
          <meshPhysicalMaterial
            color="#F2F2ED"
            transparent
            opacity={0.09}
            roughness={0.06}
            metalness={0.05}
            clearcoat={1.0}
            ior={1.5}
          />
        </mesh>
      </Float>

      {/* Precision Chrome & Off-White Orbital Rings */}
      <mesh ref={ringPrimaryRef} rotation={[Math.PI / 2.75, 0.32, 0]}>
        <torusGeometry args={[1.86 * orbitExpansion, 0.011, 14, 140]} />
        <meshStandardMaterial color="#F2F2ED" metalness={0.9} roughness={0.14} envMapIntensity={1.8} />
      </mesh>

      <mesh ref={ringSecondaryRef} rotation={[-Math.PI / 3.1, -0.45, 0.3]}>
        <torusGeometry args={[2.24 * orbitExpansion, 0.007, 12, 140]} />
        <meshStandardMaterial color="#898989" metalness={0.85} roughness={0.22} />
      </mesh>

      <mesh ref={haloRef} rotation={[0.9, -0.5, 0.4]}>
        <torusGeometry args={[2.56 * orbitExpansion, 0.0045, 10, 140]} />
        <meshBasicMaterial color="#B8B8B0" transparent opacity={0.34} />
      </mesh>

      {/* Diverse Orbiting Monochrome Geometric Sculptures */}
      <OrbitalSphere
        radius={0.19}
        orbitRadius={1.94 * orbitExpansion}
        orbitTilt={[0.42, 0.15, 0.24]}
        speed={0.28}
        phase={0.2}
        material="chrome"
        shape="octahedron"
        showTrack
      />
      <OrbitalSphere
        radius={0.17}
        orbitRadius={2.32 * orbitExpansion}
        orbitTilt={[-0.55, 0.28, -0.18]}
        speed={-0.23}
        phase={2.1}
        material="matte-black"
        shape="sphere"
        showTrack
      />
      <OrbitalSphere
        radius={0.15}
        orbitRadius={1.72 * orbitExpansion}
        orbitTilt={[-0.28, -0.34, 0.12]}
        speed={0.35}
        phase={1.1}
        material="off-white"
        shape="dodecahedron"
      />
      <OrbitalSphere
        radius={0.16}
        orbitRadius={2.14 * orbitExpansion}
        orbitTilt={[-0.78, 0.12, 0.44]}
        speed={0.32}
        phase={3.4}
        material="chrome"
        shape="torus"
      />
      <OrbitalSphere
        radius={0.2}
        orbitRadius={2.58 * orbitExpansion}
        orbitTilt={[0.18, -0.48, 0.52]}
        speed={0.18}
        phase={4.0}
        material="glass"
        shape="icosahedron"
      />

      {/* Crisp Off-White Particle Field */}
      <ParticleField count={130} radius={3.5} speed={0.09} color="#F2F2ED" size={0.025} />
    </group>
  )
}

export function HeroSphereScene({
  scrollProgress = 0,
  stageIndex = 0,
  heightClass = 'h-[400px] sm:h-[520px] lg:h-[640px]',
}: {
  scrollProgress?: number
  stageIndex?: number
  heightClass?: string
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
    return <HeroOrbFallback />
  }

  return (
    <div ref={containerRef} className={`relative w-full ${heightClass}`} aria-hidden="true">
      <Canvas
        frameloop={inView ? 'always' : 'never'}
        dpr={[1, 1.75]}
        camera={{ position: [0, 0.08, 6.1], fov: 40 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      >
        <MonochromeLighting intensity={1.1} />
        <SculpturalCoreRig scrollProgress={scrollProgress} stageIndex={stageIndex} />
      </Canvas>
    </div>
  )
}

export default HeroSphereScene
