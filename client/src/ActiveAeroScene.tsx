import { useCallback, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import CarModelGLB, { type CarModelId } from "./CarModelGLB";

const DASHES = 24;
const SPACING = 1.6;
const ROAD_Y = -0.73; // car wheels sit at y = -0.72 in CarModelGLB
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const WING_DIRECTION = 1; // flip to -1 if the McLaren wing tilts the wrong way

type Props = {
  model: CarModelId;
  speed: number; // km/h
  wingAngle: number; // degrees
  braking: boolean;
  steer: number; // -1 left, 0 straight, 1 right
  throttle: number; // 0-100
};

export default function ActiveAeroScene({
  model,
  speed,
  wingAngle,
  braking,
  steer,
  throttle,
}: Props) {
  const world = useRef<THREE.Group>(null);
  const car = useRef<THREE.Group>(null);
  const dashes = useRef<THREE.Group>(null);
  const conceptWing = useRef<THREE.Group>(null);

  const axle = useRef<THREE.Object3D | null>(null);
  const axleBase = useRef(new THREE.Quaternion());
  const tilt = useRef(new THREE.Quaternion());

  const wing = useRef(0);
  const scroll = useRef(0);
  const yaw = useRef(0);
  const roll = useRef(0);
  const pitch = useRef(0);

  const [bounds, setBounds] = useState({ length: 1.9, height: 0.5, width: 0.9 });

  // Only the McLaren file has a separate, movable wing part.
  const onReady = useCallback((object: THREE.Object3D) => {
    const node = object.getObjectByName("WINGAXLE") ?? null;
    if (node === axle.current) return;
    axle.current = node;
    if (node) axleBase.current.copy(node.quaternion);
  }, []);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const ease = (rate: number) => 1 - Math.exp(-rate * dt);

    // Wing follows the target angle smoothly.
    wing.current += (wingAngle - wing.current) * ease(5);
    const wingRad = THREE.MathUtils.degToRad(wing.current);

    if (axle.current) {
      tilt.current.setFromAxisAngle(Z_AXIS, WING_DIRECTION * wingRad);
      axle.current.quaternion.copy(axleBase.current).multiply(tilt.current);
    }
    if (conceptWing.current) conceptWing.current.rotation.z = wingRad;

    // The car's front points to -X (see CarModelGLB), so the road runs toward +X.
    scroll.current = (scroll.current + (speed / 3.6) * 0.1 * dt) % SPACING;
    if (dashes.current) dashes.current.position.x = scroll.current;

    // Steering: the road keeps swinging round the car while steering is held,
    // faster at speed. Positive yaw bends the road left, so right = negative.
    yaw.current -= steer * 0.6 * Math.min(speed / 150, 1.3) * dt;
    // The body leans toward the outside of the corner.
    roll.current += (steer * 0.05 - roll.current) * ease(3);
    // Braking dips the nose, hard throttle squats the rear.
    const pitchTarget = braking ? 0.035 : throttle > 60 ? -0.02 : 0;
    pitch.current += (pitchTarget - pitch.current) * ease(4);

    if (world.current) world.current.rotation.y = yaw.current;
    if (car.current) {
      car.current.rotation.x = roll.current;
      car.current.rotation.z = pitch.current;
    }
  });

  const dashPositions = Array.from(
    { length: DASHES },
    (_, i) => (i - DASHES / 2) * SPACING
  );

  return (
    <>
      <color attach="background" args={["#071321"]} />
      <fog attach="fog" args={["#071321", 8, 38]} />

      <group ref={world}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, ROAD_Y - 0.01, 0]}>
          <planeGeometry args={[300, 300]} />
          <meshStandardMaterial color="#0c1a28" roughness={1} />
        </mesh>

        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, ROAD_Y, 0]}>
          <planeGeometry args={[300, 3]} />
          <meshStandardMaterial color="#1c2a38" roughness={0.9} />
        </mesh>

        {[-1.35, 1.35].map((z) => (
          <mesh
            key={z}
            rotation={[-Math.PI / 2, 0, 0]}
            position={[0, ROAD_Y + 0.002, z]}
          >
            <planeGeometry args={[300, 0.05]} />
            <meshBasicMaterial color="#8fb7cc" />
          </mesh>
        ))}

        <group ref={dashes}>
          {dashPositions.map((x) => (
            <mesh
              key={x}
              rotation={[-Math.PI / 2, 0, 0]}
              position={[x, ROAD_Y + 0.002, 0]}
            >
              <planeGeometry args={[0.7, 0.07]} />
              <meshBasicMaterial color="#e6f7ff" />
            </mesh>
          ))}

          {/* Corner kerbs: red and white blocks along both road edges */}
          {dashPositions.flatMap((x) =>
            [-1.6, 1.6].flatMap((z) => [
              <mesh
                key={`r${x}${z}`}
                rotation={[-Math.PI / 2, 0, 0]}
                position={[x, ROAD_Y + 0.003, z]}
              >
                <planeGeometry args={[0.8, 0.2]} />
                <meshBasicMaterial color="#e8404a" />
              </mesh>,
              <mesh
                key={`w${x}${z}`}
                rotation={[-Math.PI / 2, 0, 0]}
                position={[x + 0.8, ROAD_Y + 0.003, z]}
              >
                <planeGeometry args={[0.8, 0.2]} />
                <meshBasicMaterial color="#f2f7fa" />
              </mesh>,
            ])
          )}
        </group>
      </group>

      <group ref={car}>
        <CarModelGLB model={model} onBounds={setBounds} onReady={onReady} />

        {model === "bugatti" && (
          // shortcut: placed by eye on the rear deck, tune x/y if it floats or clips
          <group
            position={[bounds.length * 0.42, bounds.height * 0.88 - 0.72, 0]}
          >
            <group ref={conceptWing}>
              <mesh>
                <boxGeometry args={[0.28, 0.025, bounds.width * 0.8]} />
                <meshStandardMaterial
                  color="#10151b"
                  metalness={0.6}
                  roughness={0.35}
                />
              </mesh>
            </group>
          </group>
        )}
      </group>
    </>
  );
}
