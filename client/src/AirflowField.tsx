
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

type AirflowFieldProps = {
  mode: "wing" | "car";
  angle: number;
  speed: number;
  carBounds?: {
    length: number;
    height: number;
    width: number;
  } | null;
};

type FlowLine = {
  curve: THREE.CatmullRomCurve3;
  geometry: THREE.TubeGeometry;
};

export default function AirflowField({
  mode,
  angle,
  speed,
  carBounds,
}: AirflowFieldProps) {
  const particlesRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const { lines, curves } = useMemo(() => {
    const isCar = mode === "car";

    const centerY = isCar
      ? -0.72 + (carBounds?.height ?? 0.45) / 2
      : 0;

    const a = isCar
      ? Math.max(0.8, (carBounds?.length ?? 1.9) / 2 + 0.12)
      : 1.0;

    const b = isCar
      ? Math.max(0.22, (carBounds?.height ?? 0.45) / 2 + 0.10)
      : 0.105;

    const c = isCar
      ? Math.max(0.30, (carBounds?.width ?? 0.85) / 2 + 0.12)
      : 0.42;

    const wingAngle = THREE.MathUtils.degToRad(angle);
    const result: FlowLine[] = [];

    // Seed airflow throughout the complete tunnel cross-section.
    const rows = 11;
    const columns = 11;
    const samples = 78;

    for (let iy = 0; iy < rows; iy++) {
      for (let iz = 0; iz < columns; iz++) {
        const seedY = -0.78 + (iy / (rows - 1)) * 1.56;
        const seedZ = -0.78 + (iz / (columns - 1)) * 1.56;

        const dy = seedY - centerY;
        const dz = seedZ;
        let radial = Math.sqrt(
          (dy / b) ** 2 + (dz / c) ** 2
        );

        // Give the centreline a consistent escape direction.
        let dirY = radial > 0.001 ? dy / (radial * b) : 1;
        let dirZ = radial > 0.001 ? dz / (radial * c) : 0;

        const points: THREE.Vector3[] = [];

        for (let i = 0; i < samples; i++) {
          const x = -3 + (i / (samples - 1)) * 6;

          const xInfluence = Math.exp(
            -Math.pow(x / a, 4) * 1.15
          );

          // Push air around the model's approximate 3D envelope.
          const requiredRadius = 1.13;
          const push = Math.max(0, requiredRadius - radial);
          const expansion = push * xInfluence;

          let y = centerY + dirY * (radial + expansion) * b;
          let z = dirZ * (radial + expansion) * c;

          // Angle-dependent deflection for the wing.
          if (!isCar) {
            y += Math.sin(wingAngle) * 0.22 * xInfluence;
          }

          // Disturbed wake after the model.
          const wake = Math.max(0, x - a * 0.65);
          const wakeStrength =
            Math.exp(-wake * 0.48) *
            Math.min(wake / 1.5, 1);

          y += Math.sin(wake * 5 + seedZ * 8) *
            wakeStrength * 0.075;

          z += Math.sin(wake * 4 + seedY * 7) *
            wakeStrength * 0.065;

          // Keep the visual flow inside the tunnel.
          y = THREE.MathUtils.clamp(y, -0.86, 0.86);
          z = THREE.MathUtils.clamp(z, -0.86, 0.86);

          points.push(new THREE.Vector3(x, y, z));
        }

        const curve = new THREE.CatmullRomCurve3(points);
        const geometry = new THREE.TubeGeometry(
          curve,
          samples,
          0.0038,
          5,
          false
        );

        result.push({ curve, geometry });
      }
    }

    return {
      lines: result,
      curves: result.map((line) => line.curve),
    };
  }, [mode, angle, carBounds]);

  useEffect(() => {
    return () => {
      lines.forEach((line) => line.geometry.dispose());
    };
  }, [lines]);

  const particleCount = curves.length * 2;

  useFrame((state) => {
    const mesh = particlesRef.current;
    if (!mesh) return;

    const velocity = 0.12 + THREE.MathUtils.clamp(speed, 1, 20) * 0.018;

    for (let i = 0; i < particleCount; i++) {
      const curve = curves[i % curves.length];

      const progress =
        (state.clock.elapsedTime * velocity + i * 0.618) % 1;

      const position = curve.getPointAt(progress);

      dummy.position.copy(position);
      dummy.scale.setScalar(0.65 + (speed / 20) * 0.55);
      dummy.updateMatrix();

      mesh.setMatrixAt(i, dummy.matrix);
    }

    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      {lines.map((line, index) => (
        <mesh
          key={index}
          geometry={line.geometry}
          frustumCulled={false}
        >
          <meshBasicMaterial
            color="#36bdf8"
            transparent
            opacity={0.42}
          />
        </mesh>
      ))}

      <instancedMesh
        ref={particlesRef}
        args={[undefined, undefined, particleCount]}
        frustumCulled={false}
      >
        <sphereGeometry args={[0.012, 6, 6]} />
        <meshBasicMaterial
          color="#b9efff"
          transparent
          opacity={0.9}
        />
      </instancedMesh>
    </group>
  );
}
