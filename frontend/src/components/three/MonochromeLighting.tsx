import { Environment, Lightformer } from '@react-three/drei'

/**
 * High-contrast monochrome studio lighting for metallic black, chrome, and glass 3D forms.
 */
export function MonochromeLighting({ intensity = 1 }: { intensity?: number }) {
  return (
    <>
      <ambientLight intensity={0.28 * intensity} color="#111111" />
      <directionalLight position={[5, 6, 5]} intensity={2.1 * intensity} color="#F2F2ED" />
      <pointLight position={[-5, -2.5, 4]} intensity={1.8 * intensity} color="#B8B8B0" distance={18} decay={2} />
      <spotLight
        position={[0, 7, 4]}
        angle={0.42}
        penumbra={0.8}
        intensity={2.0 * intensity}
        color="#F2F2ED"
      />

      <Environment resolution={256} frames={1}>
        <group rotation={[-Math.PI / 5, 0, 0]}>
          <Lightformer
            form="rect"
            intensity={3.6}
            color="#F2F2ED"
            scale={[14, 1.8, 1]}
            position={[0, 6, -1.5]}
          />
          <Lightformer
            form="rect"
            intensity={1.8}
            color="#B8B8B0"
            scale={[16, 1.4, 1]}
            position={[0, 1.5, -6]}
          />
          <Lightformer
            form="circle"
            intensity={2.4}
            color="#F2F2ED"
            scale={[5, 5, 1]}
            position={[-6, 1.5, 2.5]}
          />
          <Lightformer
            form="rect"
            intensity={1.5}
            color="#898989"
            scale={[6, 2.5, 1]}
            position={[6, -1.5, 3]}
          />
          <Lightformer
            form="ring"
            intensity={2.0}
            color="#F2F2ED"
            scale={[3.5, 3.5, 1]}
            position={[3.5, 4.5, 4]}
          />
        </group>
      </Environment>
    </>
  )
}
