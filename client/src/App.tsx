  import CarModelGLB, { type CarModelId } from "./CarModelGLB";
  import { useEffect, useMemo, useRef, useState } from "react";
  import { Canvas, useFrame, useThree } from "@react-three/fiber";
  import { OrbitControls } from "@react-three/drei";
  import * as THREE from "three";
  import {
    Activity, Wind, Gauge, Radio, Download, Save,
    RotateCcw, Wifi, WifiOff, CarFront, Plane,
    Box, FlaskConical, Zap, Maximize2, Minimize2
  } from "lucide-react";
  import AirflowField from "./AirflowField";
  import ActiveAeroScene from "./ActiveAeroScene";
  import { newSim } from "./carPhysics";

  type TestMode = "wing" | "car";

  type Telemetry = {
    type: "telemetry";
    force_N: number;
    angle_deg: number;
    fan_on?: boolean;
    calibrated?: boolean;
    rpm1?: number;
    rpm2?: number;
  };

  type Reading = {
    time: string;
    force_N: number;
    angle_deg: number;
    wind_speed_m_s: number;
    wind_source: "SIMULATED";
    calibrated: boolean | null; // false = force_N holds raw counts, not Newtons
  };

  type Experiment = {
    id: string;
    name: string;
    createdAt: string;
    readings: Reading[];
  };

  // ----------------------------------------------------
  // AIRFOIL GEOMETRY
  // NACA 2412-inspired profile, extruded across the span.
  // The profile is inverted to illustrate a downforce wing.
  // ----------------------------------------------------

  function createAirfoilGeometry(inverted = true) {
    const shape = new THREE.Shape();
    const points = 70;

    const thickness = 0.12;
    const camber = 0.02;
    const camberPosition = 0.4;

    const upper: THREE.Vector2[] = [];
    const lower: THREE.Vector2[] = [];

    for (let i = 0; i <= points; i++) {
      const x = i / points;

      const yt =
        5 * thickness *
        (
          0.2969 * Math.sqrt(Math.max(0, x)) -
          0.1260 * x -
          0.3516 * x * x +
          0.2843 * x * x * x -
          0.1015 * x * x * x * x
        );

      let yc = 0;
      let dyc = 0;

      if (x < camberPosition) {
        yc =
          (camber / (camberPosition * camberPosition)) *
          (2 * camberPosition * x - x * x);

        dyc =
          (2 * camber / (camberPosition * camberPosition)) *
          (camberPosition - x);
      } else {
        yc =
          (camber / ((1 - camberPosition) ** 2)) *
          ((1 - 2 * camberPosition) + 2 * camberPosition * x - x * x);

        dyc =
          (2 * camber / ((1 - camberPosition) ** 2)) *
          (camberPosition - x);
      }

      const theta = Math.atan(dyc);

      const xu = x - yt * Math.sin(theta);
      const yu = yc + yt * Math.cos(theta);

      const xl = x + yt * Math.sin(theta);
      const yl = yc - yt * Math.cos(theta);

      upper.push(new THREE.Vector2(
        (xu - 0.5) * 1.9,
        (inverted ? -yu : yu) * 1.9
      ));

      lower.push(new THREE.Vector2(
        (xl - 0.5) * 1.9,
        (inverted ? -yl : yl) * 1.9
      ));
    }

    shape.moveTo(upper[0].x, upper[0].y);

    for (let i = 1; i < upper.length; i++) {
      shape.lineTo(upper[i].x, upper[i].y);
    }

    for (let i = lower.length - 1; i >= 0; i--) {
      shape.lineTo(lower[i].x, lower[i].y);
    }

    shape.closePath();

    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: 0.72,
      bevelEnabled: true,
      bevelSegments: 3,
      bevelSize: 0.006,
      bevelThickness: 0.006,
      curveSegments: 24
    });

    geometry.translate(0, 0, -0.36);
    geometry.computeVertexNormals();

    return geometry;
  }

  // ----------------------------------------------------
  // AIRFLOW CURVES
  // Curves are illustrative, angle-responsive streamlines.
  // ----------------------------------------------------


  function makeAirflowCurves(
    mode: TestMode,
    angleDeg: number
  ): THREE.CatmullRomCurve3[] {
    const angle = THREE.MathUtils.clamp(angleDeg, -45, 45); // flow effect limit
    const curves: THREE.CatmullRomCurve3[] = [];
    const count = 17;
    const samples = 64;

    for (let i = 0; i < count; i++) {
      const startY = -0.88 + (i / (count - 1)) * 1.76;
      const startZ = -0.95 + (i / (count - 1)) * 1.9;
      const points: THREE.Vector3[] = [];

      for (let j = 0; j <= samples; j++) {
        const t = j / samples;
        const x = -3 + t * 6;

        const influence = Math.exp(-Math.pow(x / 0.82, 2));
        const wakeProgress = THREE.MathUtils.clamp(
          (x - 0.45) / 2.0,
          0,
          1
        );

        let y = startY;
        let z = startZ;

        if (mode === "wing") {
          const distanceFromSpan =
            Math.abs(startZ + 0.35);

          const spanInfluence = Math.exp(
            -Math.pow(distanceFromSpan / 0.58, 4)
          );

          const side = startY >= 0 ? 1 : -1;
          const proximity = Math.exp(-Math.abs(startY) / 0.62);

          // Air bends away from the wing.
          const deflection =
            side *
            (0.23 + Math.abs(angle) * 0.004) *
            influence *
            proximity *
            spanInfluence;

          y += deflection;

          // Angle-dependent illustrative wake deflection.
          y -= angle * 0.008 * wakeProgress * spanInfluence;

          // Turbulence-like disturbance at high incidence.
          if (Math.abs(angle) > 12 && x > 0.45) {
            const turbulence =
              Math.sin(x * 9 + i * 1.7) *
              Math.exp(-wakeProgress * 1.4) *
              ((Math.abs(angle) - 12) * 0.009);

            y += turbulence * spanInfluence;
          }

          // Three-dimensional warping around the wing tips.
          z +=
            Math.sin(x * 2.4 + i * 0.45) *
            influence *
            0.045 *
            spanInfluence;
        } else {
          const side = startY >= -0.45 ? 1 : -1;

          const bodyInfluence = Math.exp(
            -Math.pow(x / 1.05, 4)
          );

          const proximity = Math.exp(
            -Math.abs(startY + 0.05) / 0.75
          );

          // Flow rises over the body and is displaced underneath.
          y += side * 0.24 * bodyInfluence * proximity;

          // Wake behind the car.
          y -=
            0.15 *
            wakeProgress *
            Math.exp(-Math.pow(startY / 0.85, 2));

          // Disturbed rear wake.
          if (x > 0.85) {
            y +=
              Math.sin(x * 7 + i * 1.3) *
              0.035 *
              Math.exp(-wakeProgress * 1.2);
          }

          // Flow wraps around the sides of the car.
          z +=
            Math.sin(x * 2.1 + i * 0.5) *
            bodyInfluence *
            0.065;
        }

        points.push(new THREE.Vector3(x, y, z));
      }

      curves.push(
        new THREE.CatmullRomCurve3(
          points,
          false,
          "centripetal",
          0.5
        )
      );
    }

    return curves;
  }


  // ----------------------------------------------------
  // STREAMLINE RENDERER
  // ----------------------------------------------------

  function Streamlines({
    curves,
    speed
  }: {
    curves: THREE.CatmullRomCurve3[];
    speed: number;
  }) {
    const geometries = useMemo(
      () => curves.map((curve) => new THREE.TubeGeometry(curve, 60, 0.008, 5, false)),
      [curves]
    );

    useEffect(() => {
      return () => geometries.forEach((geometry) => geometry.dispose());
    }, [geometries]);

    return (
      <>
        {geometries.map((geometry, i) => (
          <mesh key={i} geometry={geometry}>
            <meshBasicMaterial
              color={i % 3 === 0 ? "#77eaff" : "#25b9ef"}
              transparent
              opacity={0.34 + Math.min(speed / 40, 0.25)}
            />
          </mesh>
        ))}
      </>
    );
  }

  // ----------------------------------------------------
  // ANIMATED PARTICLES FOLLOW THE STREAMLINES
  // ----------------------------------------------------

  function AirParticles({
    curves,
    speed
  }: {
    curves: THREE.CatmullRomCurve3[];
    speed: number;
  }) {
    const particles = useRef<THREE.Mesh[]>([]);

    useFrame((_, delta) => {
      const velocity = 0.025 + speed * 0.009;

      particles.current.forEach((particle, index) => {
        if (!particle || curves.length === 0) return;

        const curve = curves[index % curves.length];

        const current = particle.userData.progress as number;
        const next = (current + delta * velocity) % 1;

        particle.userData.progress = next;
        particle.position.copy(curve.getPointAt(next));
      });
    });

    return (
      <>
        {Array.from({ length: 39 }, (_, i) => (
          <mesh
            key={i}
            ref={(el) => {
              if (el) {
                particles.current[i] = el;

                if (el.userData.progress === undefined) {
                  el.userData.progress = (i * 0.173) % 1;
                }
              }
            }}
          >
            <sphereGeometry args={[0.018, 8, 8]} />
            <meshBasicMaterial
              color="#a8f1ff"
              transparent
              opacity={0.95}
            />
          </mesh>
        ))}
      </>
    );
  }

  // ----------------------------------------------------
  // PRESSURE VISUALIZATION
  // Decorative pressure zones, not numerical CFD data.
  // ----------------------------------------------------

  function PressureZones() {
    return (
      <group>
        {/* Upper-side high-pressure concept */}
        <mesh position={[0, 0.25, -0.05]} scale={[0.9, 0.045, 0.42]}>
          <sphereGeometry args={[1, 32, 16]} />
          <meshBasicMaterial
            color="#ff8659"
            transparent
            opacity={0.23}
            depthWrite={false}
          />
        </mesh>

        {/* Lower-side low-pressure concept */}
        <mesh position={[0, -0.25, -0.05]} scale={[0.9, 0.045, 0.42]}>
          <sphereGeometry args={[1, 32, 16]} />
          <meshBasicMaterial
            color="#238bff"
            transparent
            opacity={0.25}
            depthWrite={false}
          />
        </mesh>
      </group>
    );
  }

  // ----------------------------------------------------
  // ILLUSTRATIVE DOWNFORCE ARROW
  // ----------------------------------------------------

  function DownforceArrow() {
    const arrow = useRef<THREE.Group>(null);

    useFrame(({ clock }) => {
      if (arrow.current) {
        arrow.current.position.y =
          -0.58 + Math.sin(clock.elapsedTime * 2.2) * 0.035;
      }
    });

    return (
      <group ref={arrow} position={[0, -0.58, 0.15]}>
        <mesh position={[0, -0.16, 0]}>
          <cylinderGeometry args={[0.035, 0.035, 0.34, 12]} />
          <meshBasicMaterial color="#ff9b62" />
        </mesh>

        <mesh position={[0, -0.39, 0]} rotation={[Math.PI, 0, 0]}>
          <coneGeometry args={[0.12, 0.2, 16]} />
          <meshBasicMaterial color="#ff9b62" />
        </mesh>
      </group>
    );
  }

  // ----------------------------------------------------
  // EXHAUST FAN
  // ----------------------------------------------------

  function ExhaustFan() {
    const blades = useRef<THREE.Group>(null);

    useFrame((_, delta) => {
      if (blades.current) {
        blades.current.rotation.z += delta * 4;
      }
    });

    return (
      <group position={[3.05, 0, 0]}>
        <mesh rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.7, 0.7, 0.16, 40]} />
          <meshStandardMaterial
            color="#35546c"
            metalness={0.75}
            roughness={0.3}
            wireframe
          />
        </mesh>

        <group rotation={[0, Math.PI / 2, 0]}>
          <group ref={blades}>
            {[0, 1, 2, 3].map((i) => (
              <mesh
                key={i}
                rotation={[0, 0, i * Math.PI / 2]}
                position={[0, 0, 0.09]}
              >
                <boxGeometry args={[0.12, 0.57, 0.035]} />
                <meshStandardMaterial
                  color="#62dfff"
                  metalness={0.6}
                  roughness={0.25}
                  emissive="#08799b"
                  emissiveIntensity={0.25}
                />
              </mesh>
            ))}
          </group>
        </group>

        <mesh position={[0.12, 0, 0]}>
          <sphereGeometry args={[0.12, 20, 20]} />
          <meshStandardMaterial color="#a9eaff" metalness={0.6} />
        </mesh>
      </group>
    );
  }

  // ----------------------------------------------------
  // DETAILED CAR MODEL
  // ----------------------------------------------------

  function CarModel() {
    return (
      <group position={[0, -0.58, 0]}>
        {/* Main lower chassis */}
        <mesh position={[0, 0.2, 0]}>
          <boxGeometry args={[1.75, 0.27, 0.72]} />
          <meshPhysicalMaterial
            color="#138cbd"
            metalness={0.72}
            roughness={0.22}
            clearcoat={1}
          />
        </mesh>

        {/* Front hood */}
        <mesh position={[-0.58, 0.34, 0]}>
          <boxGeometry args={[0.58, 0.12, 0.68]} />
          <meshPhysicalMaterial
            color="#24c5ee"
            metalness={0.6}
            roughness={0.23}
          />
        </mesh>

        {/* Cabin */}
        <mesh position={[-0.08, 0.48, 0]}>
          <boxGeometry args={[0.83, 0.4, 0.54]} />
          <meshPhysicalMaterial
            color="#9eeaff"
            metalness={0.35}
            roughness={0.16}
            transparent
            opacity={0.78}
          />
        </mesh>

        {/* Cabin roof */}
        <mesh position={[-0.08, 0.69, 0]}>
          <boxGeometry args={[0.58, 0.035, 0.52]} />
          <meshStandardMaterial color="#b9efff" metalness={0.4} />
        </mesh>

        {/* Front splitter */}
        <mesh position={[-0.91, 0.08, 0]}>
          <boxGeometry args={[0.28, 0.035, 0.86]} />
          <meshStandardMaterial
            color="#111d2b"
            metalness={0.7}
            roughness={0.3}
          />
        </mesh>

        {/* Rear diffuser */}
        <mesh position={[0.86, 0.08, 0]}>
          <boxGeometry args={[0.24, 0.055, 0.7]} />
          <meshStandardMaterial color="#142638" metalness={0.6} />
        </mesh>

        {/* Rear spoiler supports */}
        {[-0.25, 0.25].map((z) => (
          <mesh key={z} position={[0.7, 0.48, z]}>
            <boxGeometry args={[0.045, 0.34, 0.045]} />
            <meshStandardMaterial color="#c9eafa" metalness={0.7} />
          </mesh>
        ))}

        {/* Rear spoiler */}
        <mesh position={[0.72, 0.67, 0]}>
          <boxGeometry args={[0.34, 0.045, 0.9]} />
          <meshPhysicalMaterial
            color="#152d43"
            metalness={0.75}
            roughness={0.2}
          />
        </mesh>

        {/* Wheels and hubs */}
        {[-0.55, 0.57].map((x) =>
          [-0.39, 0.39].map((z) => (
            <group
              key={`${x}-${z}`}
              position={[x, 0.02, z]}
              rotation={[Math.PI / 2, 0, 0]}
            >
              <mesh>
                <cylinderGeometry args={[0.18, 0.18, 0.12, 32]} />
                <meshStandardMaterial color="#101720" roughness={0.9} />
              </mesh>

              <mesh position={[0, 0, 0.066]}>
                <cylinderGeometry args={[0.085, 0.085, 0.012, 24]} />
                <meshStandardMaterial
                  color="#9ac5d9"
                  metalness={0.85}
                  roughness={0.2}
                />
              </mesh>
            </group>
          ))
        )}

        {/* Headlights */}
        {[-0.25, 0.25].map((z) => (
          <mesh key={z} position={[-0.89, 0.27, z]}>
            <boxGeometry args={[0.025, 0.075, 0.14]} />
            <meshStandardMaterial
              color="#e8fbff"
              emissive="#a8eaff"
              emissiveIntensity={1.4}
            />
          </mesh>
        ))}

        {/* Rear lights */}
        {[-0.25, 0.25].map((z) => (
          <mesh key={z} position={[0.89, 0.27, z]}>
            <boxGeometry args={[0.025, 0.07, 0.13]} />
            <meshStandardMaterial
              color="#ff4c56"
              emissive="#ff1525"
              emissiveIntensity={0.8}
            />
          </mesh>
        ))}
      </group>
    );
  }

  // ----------------------------------------------------
  // 3D WIND TUNNEL
  // ----------------------------------------------------

  function ResponsiveCamera() {
    const { camera, size } = useThree();

    useEffect(() => {
      if (!(camera instanceof THREE.PerspectiveCamera)) return;

      const aspect = Math.max(size.width / Math.max(size.height, 1), 0.1);

      const verticalFov = THREE.MathUtils.degToRad(camera.fov);
      const horizontalFov = 2 * Math.atan(
        Math.tan(verticalFov / 2) * aspect
      );

      const limitingHalfAngle =
        Math.min(verticalFov, horizontalFov) / 2;

      // Fit the complete tunnel into the visible viewport.
      const distance = 3.75 / Math.sin(limitingHalfAngle) * 1.12;

      const direction = new THREE.Vector3(5, 3.5, 6).normalize();

      camera.position.copy(direction.multiplyScalar(distance));
      camera.lookAt(0, 0, 0);

      camera.near = 0.05;
      camera.far = 100;
      camera.updateProjectionMatrix();
    }, [camera, size.width, size.height]);

    return null;
  }

  function TunnelModel({
    mode,
    angle,
    speed,
    carModel,
    onCarBounds,
    carBounds
  }: {
    mode: TestMode;
    angle: number;
    speed: number;
    carModel: CarModelId;
    
    onCarBounds: (bounds: {
      length: number;
      height: number;
      width: number;
    }) => void;
    carBounds: {
      length: number;
      height: number;
      width: number;
    };
  }) {
    const wingGeometry = useMemo(
      () => createAirfoilGeometry(true),
      []
    );

    const tunnelGeometry = useMemo(
      () => new THREE.BoxGeometry(6.2, 1.8, 1.8),
      []
    );

    const tunnelEdges = useMemo(
      () => new THREE.EdgesGeometry(tunnelGeometry),
      [tunnelGeometry]
    );

    const curves = useMemo(
      () => makeAirflowCurves(mode, angle),
      [mode, angle]
    );

    useEffect(() => {
      return () => {
        wingGeometry.dispose();
        tunnelGeometry.dispose();
        tunnelEdges.dispose();
      };
    }, [wingGeometry, tunnelGeometry, tunnelEdges]);

    return (
      <>
        <color attach="background" args={["#071321"]} />
        <ResponsiveCamera />
        <ambientLight intensity={1.35} />

        <directionalLight position={[3, 5, 5]} intensity={2.4} />

        <directionalLight
          position={[-4, 2, -3]}
          intensity={1.1}
          color="#1c8bbd"
        />

        <pointLight position={[0, 1.8, 0]} intensity={1.2} color="#39cfff" />

        {/* Transparent tunnel */}
        <mesh geometry={tunnelGeometry}>
          <meshPhysicalMaterial
            color="#328bb5"
            transparent
            opacity={0.045}
            roughness={0.2}
            metalness={0.2}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>

        <lineSegments geometry={tunnelEdges}>
          <lineBasicMaterial
            color="#43bde8"
            transparent
            opacity={0.65}
          />
        </lineSegments>

        {/* Floor */}
        <mesh position={[0, -0.91, 0]}>
          <boxGeometry args={[6.2, 0.045, 1.8]} />
          <meshStandardMaterial
            color="#29465c"
            metalness={0.55}
            roughness={0.4}
          />
        </mesh>

        {/* Floor guide lines */}
        {[-0.6, -0.3, 0, 0.3, 0.6].map((z) => (
          <mesh key={z} position={[0, -0.883, z]}>
            <boxGeometry args={[6.0, 0.003, 0.008]} />
            <meshBasicMaterial color="#4a7793" transparent opacity={0.5} />
          </mesh>
        ))}

        {/* Test object */}
        {mode === "wing" ? (
          <>
            <group
              position={[0, 0, -0.35]}
              rotation={[0, 0, -angle * Math.PI / 180]}
            >
              <mesh geometry={wingGeometry}>
                <meshPhysicalMaterial
                  color="#d9f5ff"
                  metalness={0.52}
                  roughness={0.2}
                  clearcoat={1}
                  side={THREE.DoubleSide}
                />
              </mesh>

              {/* Wing support */}
              <mesh position={[0, -0.28, 0]}>
                <boxGeometry args={[0.07, 0.48, 0.07]} />
                <meshStandardMaterial color="#5d9ab8" metalness={0.7} />
              </mesh>

              <mesh position={[0, -0.51, 0]}>
                <boxGeometry args={[0.38, 0.045, 0.2]} />
                <meshStandardMaterial color="#1d4c69" metalness={0.65} />
              </mesh>
            </group>

            <PressureZones />
            <DownforceArrow />
          </>
        ) : (
          <CarModelGLB
            model={carModel}
            onBounds={onCarBounds}
          />
        )}

        {/* Airflow */}
      <AirflowField
    mode={mode}
    angle={angle}
    speed={speed}
    carBounds={carBounds}
  />

        <ExhaustFan />

        <OrbitControls
    enablePan
    enableZoom
    enableRotate
    minDistance={3}
    maxDistance={30}
    maxPolarAngle={Math.PI * 0.85}
  />
      </>
    );
  }

  // ----------------------------------------------------
  // 2D AIRFLOW ANALYSIS
  // ----------------------------------------------------



  function Flow2D({
    mode,
    angle: wingAngleDeg,
    carModel
  }: {
    mode: TestMode;
    angle: number;
    carModel: CarModelId;
  }) {
    const centerY = mode === "wing" ? 115 : 145;
    const angle = THREE.MathUtils.clamp(wingAngleDeg, -45, 45); // flow effect limit

    // Generate airflow lines that bend around the test object.
    const airflowPaths = Array.from({ length: 13 }, (_, i) => {
      const startY = 15 + i * 16;
      const side = startY < centerY ? -1 : 1;

      const points: string[] = [];

      for (let j = 0; j <= 48; j++) {
        const t = j / 48;
        const x = t * 700;

        const obstacle = Math.exp(
          -Math.pow((x - 350) / (mode === "wing" ? 105 : 145), 2)
        );

        const proximity = Math.exp(
          -Math.abs(startY - centerY) / (mode === "wing" ? 75 : 90)
        );

        const wake = THREE.MathUtils.clamp((x - 425) / 230, 0, 1);

        let y = startY;

        // Split airflow around the object.
        y += side * obstacle * proximity *
          (mode === "wing" ? 28 + Math.abs(angle) * 0.65 : 34);

        if (mode === "wing") {
          // Angle-dependent wake.
          y -= angle * 0.28 * wake;

          // Illustrative separation at higher angles.
          if (Math.abs(angle) > 12 && x > 425) {
            y +=
              Math.sin(x * 0.052 + i * 1.35) *
              (Math.abs(angle) - 12) *
              0.7 *
              wake;
          }
        } else {
          // Disturbed wake behind the car.
          y +=
            Math.sin(x * 0.042 + i * 1.15) *
            10 *
            wake *
            proximity;
        }

        points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
      }

      return `M ${points.join(" L ")}`;
    });

    const isFerrari = carModel === "ferrari-2026";

    return (
      <div className="flow-scene">
        <div className="flow-label">
          {mode === "wing"
            ? "AIRFOIL · ANGLE OF ATTACK · WAKE ANALYSIS"
            : isFerrari
            ? "FERRARI F1 · AERODYNAMIC SIDE PROFILE"
            : "PORSCHE 911 GT3 RS · AERODYNAMIC SIDE PROFILE"}
        </div>

        <svg
          viewBox="0 0 700 230"
          className="flow-svg"
          role="img"
          aria-label="Detailed illustrative airflow around the selected aerodynamic test object"
        >
          <defs>
            <linearGradient id="flowBodyPaint" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#8deaff" />
              <stop offset="45%" stopColor="#20b9e8" />
              <stop offset="100%" stopColor="#07547e" />
            </linearGradient>

            <linearGradient id="flowGlass" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#d9f8ff" />
              <stop offset="100%" stopColor="#387eaa" />
            </linearGradient>

            <linearGradient id="wingHighPressure" x1="0" x2="1">
              <stop offset="0%" stopColor="#ff8055" stopOpacity="0.04" />
              <stop offset="50%" stopColor="#ff654f" stopOpacity="0.48" />
              <stop offset="100%" stopColor="#ff8055" stopOpacity="0.04" />
            </linearGradient>

            <linearGradient id="wingLowPressure" x1="0" x2="1">
              <stop offset="0%" stopColor="#258cff" stopOpacity="0.04" />
              <stop offset="50%" stopColor="#29c8ff" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#258cff" stopOpacity="0.04" />
            </linearGradient>

            <filter id="flowGlow">
              <feGaussianBlur stdDeviation="2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>

            <filter id="carShadow">
              <feGaussianBlur stdDeviation="4" />
            </filter>
          </defs>

          {/* Pressure concept regions for wing mode */}
          {mode === "wing" && (
            <>
              <ellipse
                cx="350"
                cy="80"
                rx="150"
                ry="27"
                fill="url(#wingHighPressure)"
              />
              <ellipse
                cx="350"
                cy="151"
                rx="150"
                ry="27"
                fill="url(#wingLowPressure)"
              />
            </>
          )}

          {/* Airflow behind the object */}
          {airflowPaths.map((path, i) => (
            <path
              key={i}
              d={path}
              className="air-line"
              fill="none"
              filter="url(#flowGlow)"
              strokeWidth={i % 3 === 0 ? 2 : 1.5}
              style={{
                animationDelay: `${i * -0.24}s`,
                opacity: i % 3 === 0 ? 0.95 : 0.65
              }}
            />
          ))}

          {/* WING TEST */}
          {mode === "wing" && (
            <g transform={`translate(350 115) rotate(${wingAngleDeg})`}>
              {/* Wing support and mounting base */}
              <path
                d="M -5 12 L -5 56 L 5 56 L 5 12"
                fill="#397d9c"
                stroke="#8ee8ff"
                strokeWidth="1.5"
              />

              <path
                d="M -34 56 L 34 56"
                stroke="#8ee8ff"
                strokeWidth="5"
                strokeLinecap="round"
              />

              {/* Airfoil: rounded leading edge, tapered trailing edge */}
              <path
                d="
                  M -125 0
                  C -111 -8 -87 -16 -54 -18
                  C -15 -21 40 -12 88 -4
                  C 108 -1 120 0 125 0
                  C 105 5 75 10 40 12
                  C -12 15 -63 9 -99 4
                  C -113 2 -122 1 -125 0
                  Z
                "
                fill="url(#flowBodyPaint)"
                stroke="#8deaff"
                strokeWidth="2.2"
                strokeLinejoin="round"
              />

              {/* Surface highlight */}
              <path
                d="M -105 -5 C -55 -21 18 -15 100 -3"
                fill="none"
                stroke="#f0fdff"
                strokeWidth="2"
                opacity="0.8"
              />

              {/* Trailing-edge detail */}
              <path
                d="M 88 -4 L 125 0 L 88 8"
                fill="none"
                stroke="#d8f7ff"
                strokeWidth="1.2"
                opacity="0.8"
              />

              {/* Chord line */}
              <path
                d="M -125 0 L 125 0"
                stroke="#ffffff"
                strokeDasharray="5 5"
                strokeWidth="1"
                opacity="0.55"
              />

              {/* Quarter-chord reference */}
              <circle
                cx="-62"
                cy="0"
                r="4"
                fill="#ffbd77"
                stroke="#ffffff"
                strokeWidth="1"
              />
            </g>
          )}

          {/* CAR TEST */}
          {mode === "car" && (
            <g transform="translate(350 171)">

              {/* Ground shadow */}
              <ellipse
                cx="0"
                cy="5"
                rx="165"
                ry="12"
                fill="#020914"
                opacity="0.65"
                filter="url(#carShadow)"
              />

              {/* Side-view photo; wheels touch the ground line at y = 16 */}
              <image
                href={isFerrari ? "/images/f1-side.png" : "/images/gt3-side.png"}
                x="-165"
                y={16 - 330 * (isFerrari ? 0.336 : 0.332)}
                width="330"
                height={330 * (isFerrari ? 0.336 : 0.332)}
                preserveAspectRatio="xMidYMid meet"
              />
            </g>
          )}

          {/* Downforce arrow */}
          {mode === "wing" && (
            <g transform="translate(350 181)">
              <path
                d="M 0 -3 L 0 21 M -7 14 L 0 22 L 7 14"
                stroke="#ff9b62"
                strokeWidth="2.5"
                fill="none"
                strokeLinecap="round"
              />
              <text
                x="13"
                y="17"
                fill="#ffb17f"
                fontSize="10"
                fontWeight="600"
              >
                DOWNFORCE CONCEPT
              </text>
            </g>
          )}

          {/* Direction label */}
          <g>
            <path
              d="M 18 12 L 62 12 M 54 6 L 62 12 L 54 18"
              fill="none"
              stroke="#73dfff"
              strokeWidth="1.5"
            />
            <text x="18" y="30" fill="#79cde9" fontSize="9">
              INLET
            </text>

            <path
              d="M 638 12 L 682 12 M 674 6 L 682 12 L 674 18"
              fill="none"
              stroke="#73dfff"
              strokeWidth="1.5"
            />
            <text x="638" y="30" fill="#79cde9" fontSize="9">
              OUTLET
            </text>
          </g>
        </svg>

        <div className="flow-legend">
          <span>
            <i className="legend-dot" />
            Airflow
          </span>

          {mode === "wing" && (
            <>
              <span>
                <i
                  className="legend-dot"
                  style={{ background: "#ff8c60" }}
                />
                Higher-pressure concept
              </span>
              <span>
                <i
                  className="legend-dot"
                  style={{ background: "#299fff" }}
                />
                Lower-pressure concept
              </span>
            </>
          )}

          <span>Illustrative model · Not CFD</span>
        </div>
      </div>
    );
  }

  // ----------------------------------------------------
  // FORCE CHART
  // ----------------------------------------------------

  function ForceChart({ readings }: { readings: Reading[] }) {
    const values = readings.slice(-40);

    const max = Math.max(
      1,
      ...values.map((r) => Math.abs(r.force_N))
    );

    const points = values.map((r, i) => {
      const x = values.length <= 1
        ? 0
        : (i / (values.length - 1)) * 600;

      const y = 100 - ((r.force_N + max) / (2 * max)) * 85;

      return `${x},${y}`;
    }).join(" ");

    return (
      <div className="chart-wrap">
        {values.length > 1 ? (
          <svg viewBox="0 0 600 115" preserveAspectRatio="none">
            <line
              x1="0"
              y1="57"
              x2="600"
              y2="57"
              stroke="#24364b"
              strokeDasharray="4 5"
            />

            <polyline
              points={points}
              fill="none"
              stroke="#39d5ff"
              strokeWidth="3"
            />
          </svg>
        ) : (
          <div className="chart-empty">
            <Activity size={25} />
            Waiting for real sensor readings
          </div>
        )}
      </div>
    );
  }

  // ----------------------------------------------------
  // TELEMETRY VALIDATION
  // ----------------------------------------------------

  function isTelemetry(value: unknown): value is Telemetry {
    if (!value || typeof value !== "object") return false;

    const data = value as Record<string, unknown>;

    return (
      data.type === "telemetry" &&
      typeof data.force_N === "number" &&
      Number.isFinite(data.force_N) &&
      typeof data.angle_deg === "number" &&
      Number.isFinite(data.angle_deg) &&
      (
        data.fan_on === undefined ||
        typeof data.fan_on === "boolean"
      ) &&
      (
        data.calibrated === undefined ||
        typeof data.calibrated === "boolean"
      ) &&
      (
        data.rpm1 === undefined ||
        (typeof data.rpm1 === "number" && Number.isFinite(data.rpm1))
      ) &&
      (
        data.rpm2 === undefined ||
        (typeof data.rpm2 === "number" && Number.isFinite(data.rpm2))
      )
    );
  }

  function ActiveAeroPage() {
    const [raceMode, setRaceMode] = useState<"F1" | "GT3">("F1");
    const [vehicle, setVehicle] = useState<"mclaren" | "bugatti">("mclaren");
    const [throttle, setThrottle] = useState(72);
    const [speed, setSpeed] = useState(0);
    const [camMode, setCamMode] = useState(0);
    const [braking, setBraking] = useState(false);
    const [steer, setSteer] = useState(0); // -1 left, 0 straight, 1 right
    const [accelHeld, setAccelHeld] = useState(false);
    const [autoDrive, setAutoDrive] = useState(false);
    const [activeAero, setActiveAero] = useState(true);
    const [wingAngle, setWingAngle] = useState(12);
    const [phys, setPhys] = useState({ downforce: 0, offroad: false });

    const stage = useRef<HTMLDivElement>(null);
    const sim = useRef(newSim(0)); // car state, written by the 3D scene
    const isF1 = raceMode === "F1";

    // Read the car state from the 3D scene 10x per second. In auto drive, also mirror what the auto driver does.
    useEffect(() => {
      const id = window.setInterval(() => {
        const c = sim.current;
        setSpeed(c.v * 3.6);
        setPhys({ downforce: c.downforce, offroad: c.offroad });
        if (autoDrive) {
          setBraking(c.brake);
          setSteer(c.steer);
          setThrottle(Math.round(c.thrust * 100));
        }
      }, 100);
      return () => {
        window.clearInterval(id);
        if (autoDrive) {
          setBraking(false);
          setSteer(0);
          setThrottle(30);
        }
      };
    }, [autoDrive]);

    const drivePhase = phys.offroad
      ? "OFF TRACK"
      : braking
      ? "BRAKING"
      : steer !== 0
      ? "CORNERING"
      : throttle > 60
      ? "ACCELERATING"
      : "COASTING";

    type DriveAction = "accel" | "brake" | "left" | "right";

    const hold = (action: DriveAction, on: boolean) => {
      if (autoDrive) return;
      if (action === "accel") {
        setAccelHeld(on);
        setThrottle(on ? 100 : 30);
      } else if (action === "brake") {
        setBraking(on);
      } else {
        setSteer(on ? (action === "left" ? -1 : 1) : 0);
      }
    };

    // Keyboard: W/A/S/D or arrow keys, Space = brake. Ignored while a slider is focused.
    useEffect(() => {
      const keys: Record<string, DriveAction> = {
        w: "accel", ArrowUp: "accel",
        s: "brake", ArrowDown: "brake", " ": "brake",
        a: "left", ArrowLeft: "left",
        d: "right", ArrowRight: "right"
      };
      const reset = (e: KeyboardEvent) => {
        if ((e.target as HTMLElement).tagName === "INPUT") return;
        if (e.key.toLowerCase() === "r") sim.current.reset = true;
        if (e.key.toLowerCase() === "c") setCamMode((m) => (m + 1) % 5);
      };
      window.addEventListener("keydown", reset);
      const handler = (on: boolean) => (e: KeyboardEvent) => {
        const action = keys[e.key.length === 1 ? e.key.toLowerCase() : e.key];
        const tag = (e.target as HTMLElement).tagName;
        if (!action || e.repeat || tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
        e.preventDefault();
        hold(action, on);
      };
      const down = handler(true);
      const up = handler(false);
      window.addEventListener("keydown", down);
      window.addEventListener("keyup", up);
      return () => {
        window.removeEventListener("keydown", down);
        window.removeEventListener("keyup", up);
        window.removeEventListener("keydown", reset);
      };
    }, [autoDrive]);

    const effectiveWingAngle = braking
      ? vehicle === "bugatti" ? 55 : 35
      : activeAero
      ? wingAngle + throttle * 0.08 + (steer !== 0 ? 8 : 0) // extra downforce in corners
      : 0;

    // Illustrative simulation value, not measured aerodynamic data.
    const downforce = Math.round(phys.downforce);

    const vehicleName = vehicle === "mclaren"
      ? "McLaren P1"
      : "Bugatti Veyron";

    return (
      <main className="active-aero-page">
        <section className="aero-heading">
          <div>
            <p className="eyebrow">ADVANCED AERODYNAMICS / 002</p>
            <h2>Active Aero <span>Race Simulator</span></h2>
            <p className="muted">
              Explore active aerodynamic systems, race airflow and
              simulated downforce behaviour.
            </p>
          </div>
          <span className="simulation-tag">SIMULATION MODE</span>
        </section>

        <section className="aero-toolbar panel">
          <div className="aero-selector">
            <label>RACE CONFIGURATION</label>
            <div className="mode-switch">
              <button
                className={isF1 ? "selected" : ""}
                onClick={() => setRaceMode("F1")}
              >
                F1 RACE
              </button>
              <button
                className={!isF1 ? "selected" : ""}
                onClick={() => setRaceMode("GT3")}
              >
                GT3 RACE
              </button>
            </div>
          </div>

          <div className="aero-selector">
            <label>ACTIVE AERO VEHICLE</label>
            <select
              className="text-field"
              value={vehicle}
              onChange={(e) =>
                setVehicle(e.target.value as "mclaren" | "bugatti")
              }
            >
              <option value="mclaren">McLaren P1</option>
              <option value="bugatti">Bugatti Veyron</option>
            </select>
          </div>

          <button
            className={activeAero ? "primary-button" : "secondary-button"}
            onClick={() => setActiveAero(!activeAero)}
          >
            {activeAero ? "ACTIVE AERO ON" : "ACTIVE AERO OFF"}
          </button>
        </section>

        <section className="aero-race-grid">
          <article className="panel aero-model-panel">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">ACTIVE AERODYNAMIC SYSTEM</p>
                <h3>{vehicleName}</h3>
              </div>
              <span className="live-label">● ANIMATED</span>
            </div>

            <div className="active-car-visual active-car-3d" ref={stage}>
              <div className="cam-modes">
                {["ORBIT", "CHASE", "FAR", "HOOD", "TOP"].map((name, i) => (
                  <button
                    key={name}
                    type="button"
                    className={camMode === i ? "primary-button" : "secondary-button"}
                    onClick={() => setCamMode(i)}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="secondary-button fullscreen-btn"
                onClick={() =>
                  document.fullscreenElement
                    ? document.exitFullscreen()
                    : stage.current?.requestFullscreen()
                }
              >
                ⛶ FULLSCREEN
              </button>
              <Canvas
                camera={{ position: [3.5, 2.2, 4.5], fov: 42, near: 0.1, far: 1500 }}
                style={{ width: "100%", height: "100%" }}
              >
                <ambientLight intensity={1.5} />
                <directionalLight position={[4, 5, 5]} intensity={2.2} />
                <directionalLight position={[-4, 2, -3]} intensity={1} />

                <ActiveAeroScene
                  model={vehicle === "mclaren" ? "mclarenp1" : "bugatti"}
                  car={isF1 ? "F1" : "GT3"}
                  sim={sim}
                  wingAngle={effectiveWingAngle}
                  accel={accelHeld}
                  braking={braking}
                  steer={steer}
                  auto={autoDrive}
                  cam={camMode}
                />

                <OrbitControls makeDefault enableZoom enableRotate enablePan={false} />
              </Canvas>

              <div className="aero-model-label">
                {vehicleName} · ACTIVE AERO · {drivePhase}
              </div>
            </div>

            <div className="aero-wing-readout">
              <span>REAR WING POSITION</span>
              <strong>{effectiveWingAngle.toFixed(1)}°</strong>
            </div>

            <p className="muted small">
              Concept animation: actual active-aero mechanisms differ
              between the McLaren P1 and Bugatti Veyron.
            </p>
          </article>
        </section>

        <section className="aero-video-section">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">RACE FOOTAGE</p>
              <h3>Motorsport Video Gallery</h3>
            </div>
            <span className="simulation-tag">VIDEO PLAYER</span>
          </div>

          <div className="aero-video-grid">
            <article className="panel aero-video-card">
              <div className="video-heading">
                <h3>FORMULA 1</h3>
                <span>F1 CAR</span>
              </div>

              <video controls preload="metadata">
                <source src="/videos/1.mp4" type="video/mp4" />
                Your browser does not support video playback.
              </video>
            </article>

            <article className="panel aero-video-card">
              <div className="video-heading">
                <h3>GT3 RACING</h3>
                <span>GT3 CAR</span>
              </div>

              <video controls preload="metadata">
                <source src="/videos/2.mp4" type="video/mp4" />
                Your browser does not support video playback.
              </video>
            </article>
          </div>
        </section>

        <section className="aero-stats-grid">
          <article className="stat-card">
            <div className="stat-head">SIMULATED DOWNFORCE</div>
            <strong>{downforce.toLocaleString()}<small> N</small></strong>
            <p>Illustrative aerodynamic estimate</p>
          </article>

          <article className="stat-card">
            <div className="stat-head">VEHICLE SPEED</div>
            <strong>{Math.round(speed)}<small> km/h</small></strong>
            <p>Simulation control</p>
          </article>

          <article className="stat-card">
            <div className="stat-head">THROTTLE</div>
            <strong>{throttle}<small>%</small></strong>
            <p>Driver input simulation</p>
          </article>

          <article className="stat-card">
            <div className="stat-head">AERO MODE</div>
            <strong className="aero-mode-value">
              {braking ? "BRAKE" : activeAero ? "ACTIVE" : "OFF"}
            </strong>
            <p>{braking ? "High-drag braking concept" : "Variable aero concept"}</p>
          </article>
        </section>

        <section className="aero-controls-grid">
          <article className="panel">
            <p className="eyebrow">DRIVER INPUTS</p>
            <h3>Throttle & Speed</h3>

            <div className="aero-control">
              <div className="control-title">
                <span>THROTTLE</span>
                <strong>{throttle}%</strong>
              </div>
              <input type="range" min="0" max="100"
                value={throttle}
                onChange={(e) => setThrottle(Number(e.target.value))}
              />
            </div>

            <div className="aero-control">
              <div className="control-title">
                <span>VEHICLE SPEED</span>
                <strong>{Math.round(speed)} km/h</strong>
              </div>
              <input type="range" min="40" max="360"
                value={Math.round(speed)}
                onChange={(e) => {
                  setSpeed(Number(e.target.value));
                  sim.current.v = Number(e.target.value) / 3.6;
                }}
              />
            </div>

            <button
              className={braking ? "primary-button brake-active" : "secondary-button"}
              onClick={() => setBraking(!braking)}
            >
              {braking ? "RELEASE BRAKING MODE" : "ACTIVATE BRAKING MODE"}
            </button>

            <div className="drive-pad">
              {([
                ["accel", "▲ ACCELERATE", accelHeld],
                ["brake", "▼ BRAKE", braking],
                ["left", "◀ LEFT", steer === -1],
                ["right", "RIGHT ▶", steer === 1]
              ] as [DriveAction, string, boolean][]).map(([action, label, active]) => (
                <button
                  key={action}
                  className={active ? "primary-button" : "secondary-button"}
                  onPointerDown={() => hold(action, true)}
                  onPointerUp={() => hold(action, false)}
                  onPointerLeave={() => hold(action, false)}
                  onPointerCancel={() => hold(action, false)}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="muted small">
              Hold a button or use W / A / S / D (or arrow keys). Space = brake.
            </p>

            <button
              className={autoDrive ? "primary-button" : "secondary-button"}
              onClick={() => setAutoDrive(!autoDrive)}
            >
              {autoDrive ? "STOP AUTO DRIVE" : "START AUTO DRIVE"}
            </button>
            <button className="secondary-button" onClick={() => (sim.current.reset = true)}>
              RESET CAR TO START (R)
            </button>
          </article>

          <article className="panel">
            <p className="eyebrow">WING CONTROL</p>
            <h3>Rear Wing Adjustment</h3>

            <div className="wing-diagram">
              <svg viewBox="0 0 400 130" role="img"
                aria-label="Adjustable rear wing diagram">
                <path d="M65 95 L335 95"
                  stroke="#53758d" strokeWidth="3" strokeDasharray="5 5" />
                <path d="M190 92 L190 50"
                  stroke="#6acbe9" strokeWidth="5" />
                <g
                  style={{
                    transformOrigin: "190px 50px",
                    transform: `rotate(${-effectiveWingAngle}deg)`
                  }}
                >
                  <path d="M105 48 Q190 31 275 48 L270 57 Q190 47 110 58 Z"
                    fill="#39c8ed" stroke="#c4f5ff" strokeWidth="2" />
                </g>
                <path d="M190 50 L190 92"
                  stroke="#6acbe9" strokeWidth="3" />
                <text x="18" y="20" fill="#8fb0c5" fontSize="11">
                  FRONT
                </text>
                <text x="318" y="20" fill="#8fb0c5" fontSize="11">
                  REAR
                </text>
              </svg>
            </div>

            <div className="aero-control">
              <div className="control-title">
                <span>MANUAL WING ANGLE</span>
                <strong>{wingAngle}°</strong>
              </div>
              <input type="range" min="0" max="35"
                value={wingAngle}
                onChange={(e) => setWingAngle(Number(e.target.value))}
                disabled={!activeAero || braking}
              />
            </div>

            <p className="muted small">
              The wing angle and downforce are illustrative controls,
              not vehicle manufacturer specifications.
            </p>
          </article>
        </section>

        <section className="panel aero-explanation">
          <p className="eyebrow">AERODYNAMIC VISUALIZATION</p>
          <h3>How the aero changes</h3>
          <div className="aero-explain-grid">
            <div>
              <span className="pressure-blue">LOW PRESSURE</span>
              <p>Blue airflow indicates a conceptual lower-pressure region.</p>
            </div>
            <div>
              <span className="pressure-red">HIGH PRESSURE</span>
              <p>Red airflow indicates a conceptual higher-pressure region.</p>
            </div>
            <div>
              <span className="pressure-cyan">AIRFLOW</span>
              <p>Moving lines represent the direction of the simulated air.</p>
            </div>
          </div>
          <p className="muted small">
            This is a visual learning model, not CFD. The displayed
            downforce is calculated from illustrative inputs and is
            not a measured or validated aerodynamic result.
          </p>
        </section>
      </main>
    );
  }

  // ----------------------------------------------------
  // MAIN APP
  // ----------------------------------------------------

  type SerialPortLike = {
    open(options: { baudRate: number }): Promise<void>;
    close(): Promise<void>;
    readable: ReadableStream<Uint8Array> | null;
    writable: WritableStream<Uint8Array> | null;
  };

  type UsbLink = {
    port: SerialPortLike;
    reader: ReadableStreamDefaultReader<Uint8Array>;
    writer: WritableStreamDefaultWriter<Uint8Array>;
  };

  export default function App() {
    const [activePage, setActivePage] = useState<"lab" | "aero">("lab");
    const threeViewRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
    const socket = useRef<WebSocket | null>(null);
    const usb = useRef<UsbLink | null>(null);
    const reconnectTimer = useRef<number | null>(null);
    const reconnectEnabled = useRef(false);
    const reconnectAttempt = useRef(0);

    const [connected, setConnected] = useState(false);
    const [connecting, setConnecting] = useState(false);
    const [force, setForce] = useState<number | null>(null);
    const [calibrated, setCalibrated] = useState<boolean | null>(null);
    const [forceUnit, setForceUnit] = useState<"N" | "mN" | "gf">("N");

    const [targetAngle, setTargetAngle] = useState(0);
    const [shutterPct, setShutterPct] = useState(100); // commanded inlet opening, not measured
    const [reportedAngle, setReportedAngle] = useState<number | null>(null);

    const [fanOn, setFanOn] = useState<boolean | null>(null);
    const [fan1Rpm, setFan1Rpm] = useState<number | null>(null);
    const [fan2Rpm, setFan2Rpm] = useState<number | null>(null);
    const [mode, setMode] = useState<TestMode>("wing");

    const [carModel, setCarModel] = useState<CarModelId>("ferrari-2026");

    const [carBounds, setCarBounds] = useState({
      length: 1.9,
      height: 0.5,
      width: 0.9
    });

    const [windSpeed, setWindSpeed] = useState(5);
    const windSpeedRef = useRef(windSpeed);
    windSpeedRef.current = windSpeed;

    const [wsUrl, setWsUrl] = useState("ws://192.168.4.1/ws");

    const [experimentName, setExperimentName] = useState("Wing test 01");
    const [readings, setReadings] = useState<Reading[]>([]);
    const [history, setHistory] = useState<Experiment[]>([]);
    const [message, setMessage] = useState("Hardware not connected");
    
    useEffect(() => {
    const syncFullscreen = () => {
      setIsFullscreen(
        document.fullscreenElement === threeViewRef.current
      );
    };

    document.addEventListener("fullscreenchange", syncFullscreen);

    return () => {
      document.removeEventListener("fullscreenchange", syncFullscreen);
    };
  }, []);
    useEffect(() => {
      fetch("/api/experiments")
        .then((r) => r.ok ? r.json() : [])
        .then((data) => {
          setHistory(Array.isArray(data) ? data : []);
        })
        .catch(() => setHistory([]));

      return () => {
        reconnectEnabled.current = false;

        if (reconnectTimer.current !== null) {
          window.clearTimeout(reconnectTimer.current);
        }

        usb.current?.reader.cancel().catch(() => undefined);

        const currentSocket = socket.current;
        socket.current = null;

        if (currentSocket) {
          currentSocket.onopen = null;
          currentSocket.onmessage = null;
          currentSocket.onerror = null;
          currentSocket.onclose = null;
          currentSocket.close();
        }
      };
    }, []);

    function clearReconnectTimer() {
      if (reconnectTimer.current !== null) {
        window.clearTimeout(reconnectTimer.current);
        reconnectTimer.current = null;
      }
    }
    function toggleFullscreen() {
    const element = threeViewRef.current;

    if (!element) return;

    if (document.fullscreenElement === element) {
      void document.exitFullscreen();
    } else if (!document.fullscreenElement) {
      void element.requestFullscreen();
    }
  }
    function scheduleReconnect() {
      if (!reconnectEnabled.current) return;

      clearReconnectTimer();

      const delay = Math.min(
        1000 * Math.pow(2, reconnectAttempt.current),
        10000
      );

      reconnectAttempt.current += 1;

      setMessage(
        `Connection lost. Retrying in ${Math.ceil(delay / 1000)}s...`
      );

      reconnectTimer.current = window.setTimeout(() => {
        reconnectTimer.current = null;

        if (reconnectEnabled.current) openSocket();
      }, delay);
    }

    function handleTelemetry(data: string) {
      try {
        const parsed: unknown = JSON.parse(data);

        if (!isTelemetry(parsed)) {
          setMessage("Invalid or unsupported telemetry received");
          return;
        }

        setForce(parsed.force_N);
        setCalibrated(typeof parsed.calibrated === "boolean" ? parsed.calibrated : null);
        setReportedAngle(parsed.angle_deg);

        setFanOn(
          typeof parsed.fan_on === "boolean"
            ? parsed.fan_on
            : null
        );

        setFan1Rpm(typeof parsed.rpm1 === "number" ? parsed.rpm1 : null);
        setFan2Rpm(typeof parsed.rpm2 === "number" ? parsed.rpm2 : null);

        setReadings((old) => [
          ...old,
          {
            time: new Date().toLocaleTimeString(),
            force_N: parsed.force_N,
            angle_deg: parsed.angle_deg,
            wind_speed_m_s: windSpeedRef.current,
            wind_source: "SIMULATED" as const,
            calibrated: typeof parsed.calibrated === "boolean" ? parsed.calibrated : null,
          }
        ].slice(-200));

        setMessage("Receiving live ESP32 telemetry");
      } catch {
        setMessage("Received invalid telemetry");
      }
    }

    function openSocket() {
      clearReconnectTimer();

      const address = wsUrl.trim();

      if (
        !address ||
        (!address.startsWith("ws://") && !address.startsWith("wss://"))
      ) {
        setMessage("Enter a valid ws:// or wss:// address");
        setConnecting(false);
        setConnected(false);
        return;
      }

      const previousSocket = socket.current;
      socket.current = null;

      if (previousSocket) {
        previousSocket.onopen = null;
        previousSocket.onmessage = null;
        previousSocket.onerror = null;
        previousSocket.onclose = null;
        previousSocket.close();
      }

      let ws: WebSocket;

      try {
        ws = new WebSocket(address);
      } catch {
        setConnecting(false);
        setConnected(false);
        setMessage("Could not create WebSocket connection");
        scheduleReconnect();
        return;
      }

      socket.current = ws;

      setConnecting(true);
      setConnected(false);
      setMessage("Connecting to ESP32...");

      ws.onopen = () => {
        if (socket.current !== ws) return;

        reconnectAttempt.current = 0;
        setConnected(true);
        setConnecting(false);
        setMessage("ESP32 connected");
      };

      ws.onmessage = (event) => {
        if (socket.current !== ws) return;
        handleTelemetry(event.data);
      };

      ws.onerror = () => {
        if (socket.current !== ws) return;
        setMessage("WebSocket connection error");
      };

      ws.onclose = () => {
        if (socket.current !== ws) return;

        socket.current = null;
        setConnected(false);
        setConnecting(false);
        setFanOn(null);

        if (reconnectEnabled.current) {
          scheduleReconnect();
        } else {
          setMessage("Hardware disconnected");
        }
      };
    }

    async function connectUSB() {
      const serial = (navigator as unknown as {
        serial?: { requestPort(): Promise<SerialPortLike> };
      }).serial;

      if (!serial) {
        setMessage("USB needs Chrome or Edge on a computer");
        return;
      }

      let link: UsbLink | null = null;

      try {
        setConnecting(true);
        const port = await serial.requestPort();
        await port.open({ baudRate: 115200 });

        if (!port.readable || !port.writable) throw new Error("no streams");

        link = {
          port,
          reader: port.readable.getReader(),
          writer: port.writable.getWriter()
        };
        usb.current = link;

        setConnected(true);
        setConnecting(false);
        setMessage("ESP32 connected over USB");
        setTargetAngle(0);
        setShutterPct(100);
        window.setTimeout(() => {
          sendCommand({ type: "set_angle", angle_deg: 0 });
          sendCommand({ type: "set_shutter", open_pct: 100 });
        }, 2500);

        const decoder = new TextDecoder();
        let buffer = "";

        for (;;) {
          const { value, done } = await link.reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });

          let end: number;
          while ((end = buffer.indexOf("\n")) >= 0) {
            const line = buffer.slice(0, end).trim();
            buffer = buffer.slice(end + 1);
            // Only JSON lines are telemetry; boot messages are ignored.
            if (line.startsWith("{")) handleTelemetry(line);
          }
        }
      } catch {
        if (!link) setMessage("Could not open USB. Close the Arduino Serial Monitor first.");
      } finally {
        if (link) {
          try { link.reader.releaseLock(); } catch { /* already released */ }
          try { link.writer.releaseLock(); } catch { /* already released */ }
          try { await link.port.close(); } catch { /* already closed */ }
          if (usb.current === link) usb.current = null;
          setMessage("Hardware disconnected");
        }
        setConnected(false);
        setConnecting(false);
        setFanOn(null);
      }
    }

    function sendCommand(command: object) {
      const line = JSON.stringify(command);

      if (usb.current) {
        usb.current.writer.write(new TextEncoder().encode(line + "\n"))
          .catch(() => setMessage("Could not send command over USB"));
      } else if (socket.current?.readyState === WebSocket.OPEN) {
        try {
          socket.current.send(line);
        } catch {
          setMessage("Could not send command");
        }
      }
    }

    function connect() {
      reconnectEnabled.current = true;
      reconnectAttempt.current = 0;
      clearReconnectTimer();
      openSocket();
    }

    function disconnect() {
      usb.current?.reader.cancel().catch(() => undefined);
      reconnectEnabled.current = false;
      clearReconnectTimer();

      const currentSocket = socket.current;
      socket.current = null;

      setConnected(false);
      setConnecting(false);
      setFanOn(null);

      if (currentSocket) {
        currentSocket.onopen = null;
        currentSocket.onmessage = null;
        currentSocket.onerror = null;
        currentSocket.onclose = null;
        currentSocket.close();
      }

      setMessage("Hardware disconnected");
    }

    function changeShutter(value: number) {
      setShutterPct(value);
      sendCommand({ type: "set_shutter", open_pct: value });
    }

    function changeAngle(value: number) {
      setTargetAngle(value);
      sendCommand({ type: "set_angle", angle_deg: value });
    }

    async function recordExperiment() {
      const name = experimentName.trim();

      if (!name) {
        setMessage("Enter an experiment name first");
        return;
      }

      if (readings.length === 0) {
        setMessage("No real sensor readings to record");
        return;
      }

      try {
        const response = await fetch("/api/experiments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, readings })
        });

        if (!response.ok) throw new Error("Save failed");

        const saved = await response.json() as Experiment;

        if (
          !saved ||
          typeof saved.id !== "string" ||
          !Array.isArray(saved.readings)
        ) {
          throw new Error("Invalid server response");
        }

        setHistory((old) => [saved, ...old]);
        setMessage("Experiment saved");
      } catch {
        setMessage("Could not save experiment. Check the Node.js server.");
      }
    }

    function exportCSV() {
      if (!readings.length) {
        setMessage("No real readings available to export");
        return;
      }

      const rows = [
        [
          "Time",
          "Force_N",
          "Angle_deg",
          "WindSpeed_m_s",
          "WindSource",
          "Calibrated"
        ],
        ...readings.map((r) => [
          r.time,
          r.force_N,
          r.angle_deg,
          r.wind_speed_m_s,
          r.wind_source,
          r.calibrated === null ? "unknown" : r.calibrated ? "yes" : "NO (Force_N column holds raw counts)"
        ])
      ];

      const csv = rows.map((row) =>
        row.map((cell) =>
          `"${String(cell).replace(/"/g, '""')}"`
        ).join(",")
      ).join("\n");

      const blob = new Blob(
        [csv],
        { type: "text/csv;charset=utf-8;" }
      );

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");

      link.href = url;
      link.download = "wind-tunnel-readings.csv";

      document.body.appendChild(link);
      link.click();
      link.remove();

      window.setTimeout(() => URL.revokeObjectURL(url), 1000);

      setMessage("CSV export created");
    }

    return (
      <main className="app-shell">

        {/* HEADER */}
        <header className="topbar">
          
          <div className="brand">
            <div className="brand-icon"><Wind /></div>

            <div>
              <h1>WT <span>/ WIND TUNNEL LAB</span></h1>
              <p>AERODYNAMIC EXPERIMENT SYSTEM</p>
            </div>
          </div>

          <div className={`connection-pill ${connected ? "online" : ""}`}>
            {connected ? <Wifi size={15} /> : <WifiOff size={15} />}
            {connected
              ? "ESP32 ONLINE"
              : connecting
              ? "CONNECTING"
              : "OFFLINE"}
          </div>
          <nav className="page-navigation">
    <button
      className={activePage === "lab" ? "active" : ""}
      onClick={() => setActivePage("lab")}
    >
      <Wind size={15} /> WIND TUNNEL
    </button>

    <button
      className={activePage === "aero" ? "active" : ""}
      onClick={() => setActivePage("aero")}
    >
      <Zap size={15} /> ACTIVE AERO
    </button>
  </nav>
        </header>
        {activePage === "aero" && <ActiveAeroPage />}

  {activePage === "lab" && (
  <>
        {/* WELCOME */}
        <section className="welcome-row">
          <div>
            <p className="eyebrow">ENGINEERING LABORATORY / 001</p>
            <h2>Wind Tunnel <span>Control Center</span></h2>
            <p className="muted">
              Monitor airflow. Test aerodynamics. Analyse performance.
            </p>
          </div>

          <div className="system-clock">
            <span>SYSTEM STATUS</span>
            <strong>
              {connected
                ? "LIVE TELEMETRY"
                : connecting
                ? "CONNECTING"
                : "AWAITING CONNECTION"}
            </strong>
          </div>
        </section>

        {/* STATISTICS */}
        <section className="stats-grid">

          <article className="stat-card">
            <div className="stat-head">
              <Activity /> AERODYNAMIC FORCE
            </div>

            <strong>
              {force === null
                ? "—"
                : calibrated === false
                ? force.toFixed(0)
                : forceUnit === "N"
                ? force.toFixed(3)
                : forceUnit === "mN"
                ? (force * 1000).toFixed(1)
                : ((force * 1000) / 9.80665).toFixed(1)}
              <small>
                {calibrated === false
                  ? " counts"
                  : forceUnit === "gf"
                  ? " gf"
                  : ` ${forceUnit}`}
              </small>
            </strong>

            <p>
              {force === null
                ? "Waiting for real sensor"
                : calibrated === false
                ? "UNCALIBRATED: raw load-cell counts, not Newtons"
                : "Actual load-cell reading"}
            </p>

            <div className="mode-switch">
              {(["N", "mN", "gf"] as const).map((unit) => (
                <button
                  key={unit}
                  className={forceUnit === unit ? "selected" : ""}
                  onClick={() => setForceUnit(unit)}
                  disabled={calibrated === false}
                >
                  {unit}
                </button>
              ))}
            </div>
          </article>

          <article className="stat-card">
            <div className="stat-head">
              <Gauge /> WING ANGLE
            </div>

            <strong>
              {targetAngle.toFixed(0)}
              <small>°</small>
            </strong>

            <p>
              Target: {targetAngle}°
              {" · "}
              {reportedAngle === null
                ? "No hardware feedback"
                : `Reported: ${reportedAngle.toFixed(1)}°`}
            </p>
          </article>

          <article className="stat-card">
            <div className="stat-head">
              <Gauge /> FAN 1 RPM
            </div>

            <strong>
              {fan1Rpm === null ? "—" : fan1Rpm.toLocaleString()}
              <small> RPM</small>
            </strong>

            <p>Measured by ESP32 tachometer</p>
          </article>

          <article className="stat-card">
            <div className="stat-head">
              <Gauge /> FAN 2 RPM
            </div>

            <strong>
              {fan2Rpm === null ? "—" : fan2Rpm.toLocaleString()}
              <small> RPM</small>
            </strong>

            <p>Measured by ESP32 tachometer</p>
          </article>

        </section>

        {/* MAIN VISUALIZATIONS */}
        <section className="main-grid">

          <article className="panel simulation-panel">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">LIVE VISUALIZATION</p>
                <h3><Box size={19} /> 3D Wind Tunnel Simulation</h3>
              </div>

              <span className="simulation-tag">ILLUSTRATIVE</span>
            </div>

            <div className="mode-switch">
              <button
                className={mode === "wing" ? "selected" : ""}
                onClick={() => setMode("wing")}
              >
                <Plane size={16} /> Wing test
              </button>

              <button
                className={mode === "car" ? "selected" : ""}
                onClick={() => setMode("car")}
              >
                <CarFront size={16} /> Car test
              </button>

              {mode === "car" && (
                <select
                  className="text-field"
                  value={carModel}
                  onChange={(e) =>
                    setCarModel(e.target.value as CarModelId)
                  }
                >
                  <option value="ferrari-2026">
                    2026 Ferrari F1
                  </option>

                  <option value="manthey-porsche">
                    Porsche 911 GT3 RS Manthey
                  </option>
                </select>
              )}
            </div>

            
  <div className="three-view" ref={threeViewRef}>
    <button
      className="fullscreen-button"
      onClick={toggleFullscreen}
      title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
      aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
    >
      {isFullscreen ? (
        <Minimize2 size={17} />
      ) : (
        <Maximize2 size={17} />
      )}

      <span>{isFullscreen ? "EXIT FULLSCREEN" : "FULLSCREEN"}</span>
    </button>

    <Canvas
      camera={{ position: [5, 3.5, 6], fov: 48 }}
      style={{ width: "100%", height: "100%" }}
    >
      <TunnelModel
        mode={mode}
        angle={targetAngle}
        speed={windSpeed}
        carModel={carModel}
        carBounds={carBounds}
        onCarBounds={setCarBounds}
      />
    </Canvas>

    <div className="view-hint">
      DRAG TO ROTATE · SCROLL TO ZOOM
    </div>
  </div>


            <div className="flow-speed-control">
              <div>
                <span>DEMO AIRFLOW SPEED</span>
                <strong>{windSpeed.toFixed(1)} m/s</strong>
              </div>

              <input
                type="range"
                min="1"
                max="20"
                step="0.5"
                value={windSpeed}
                onChange={(e) => setWindSpeed(Number(e.target.value))}
              />

              <p className="muted small">
                Animation speed only. No physical wind-speed sensor is connected.
              </p>
            </div>
          </article>

          {/* 2D VISUALIZATION */}
          <article className="panel">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">SCIENTIFIC VIEW</p>
                <h3><Activity size={19} /> 2D Airflow Analysis</h3>
              </div>

              <span className="simulation-tag">ILLUSTRATIVE</span>
            </div>

            <Flow2D
    mode={mode}
    angle={targetAngle}
    carModel={carModel}
  />

            <div className="angle-control">
              <div className="control-title">
                <span>WING ANGLE TARGET</span>
                <strong>{targetAngle.toFixed(0)}°</strong>
              </div>

              <input
                type="range"
                min="-50"
                max="50"
                step="1"
                value={targetAngle}
                onChange={(e) => changeAngle(Number(e.target.value))}
              />

              <div className="range-labels">
                <span>-50°</span>
                <span>50°</span>
              </div>

              <div className="angle-readout">
                <span>TARGET ANGLE</span>
                <strong>{targetAngle.toFixed(0)}°</strong>
                <span>
                  {targetAngle > 0
                    ? "POSITIVE ANGLE"
                    : targetAngle < 0
                    ? "NEGATIVE ANGLE"
                    : "ZERO ANGLE"}
                </span>
              </div>

              <p className="muted small">
                Simulation target only. Physical adjustment requires
                a suitable wing mount and servo.
              </p>

              <p className="muted small">
                The pressure colours and downforce arrow illustrate an
                inverted-wing concept; they are not measured pressure values.
              </p>
            </div>

            <div className="angle-control">
              <div className="control-title">
                <span>INLET SHUTTER (COMMANDED)</span>
                <strong>{shutterPct}% open</strong>
              </div>

              <input
                type="range"
                min="0"
                max="100"
                step="5"
                value={shutterPct}
                onChange={(e) => changeShutter(Number(e.target.value))}
                disabled={!connected}
              />

              <p className="muted small">
                Moves the inlet flap. Airflow is not measured: there is no
                wind-speed sensor, so wind speed stays SIMULATED.
              </p>
            </div>
          </article>

        </section>

        {/* CHARTS AND CONNECTION */}
        <section className="bottom-grid">

          <article className="panel">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">SENSOR TELEMETRY</p>
                <h3><Activity size={19} /> Live Force Monitor</h3>
              </div>

              <span className="live-label">● REAL DATA ONLY</span>
            </div>

            <ForceChart readings={readings} />

            <p className="muted small">
              Graph updates only when real ESP32 telemetry arrives.
            </p>
          </article>

          <article className="panel">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">HARDWARE LINK</p>
                <h3><Radio size={19} /> ESP32 Connection</h3>
              </div>
            </div>

            <label className="field-label">
              WEBSOCKET ADDRESS
            </label>

            <input
              className="text-field"
              value={wsUrl}
              onChange={(e) => setWsUrl(e.target.value)}
              disabled={connected || connecting}
            />

            <div className="connection-actions">
              <button
                className="primary-button"
                onClick={connect}
                disabled={connected || connecting}
              >
                <Wifi size={16} /> Connect (WiFi)
              </button>

              <button
                className="primary-button"
                onClick={connectUSB}
                disabled={connected || connecting}
              >
                <Radio size={16} /> Connect USB
              </button>

              <button
                className="secondary-button"
                onClick={() => sendCommand({ type: "tare" })}
                disabled={!connected}
              >
                Zero force
              </button>

              <button
                className="secondary-button"
                onClick={disconnect}
                disabled={!connected && !connecting}
              >
                Disconnect
              </button>
            </div>

            <p className="muted small status-message">{message}</p>
          </article>

        </section>

        {/* EXPERIMENT MANAGEMENT */}
        <section className="panel experiment-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">DATA MANAGEMENT</p>
              <h3><FlaskConical size={19} /> Experiment Station</h3>
            </div>

            <span className="muted small">
              {readings.length} real readings captured
            </span>
          </div>

          <div className="experiment-controls">
            <input
              className="text-field"
              value={experimentName}
              onChange={(e) => setExperimentName(e.target.value)}
              placeholder="Experiment name"
            />

            <button
              className="primary-button"
              onClick={recordExperiment}
            >
              <Save size={16} /> Save experiment
            </button>

            <button
              className="secondary-button"
              onClick={exportCSV}
            >
              <Download size={16} /> Export CSV
            </button>

            <button
              className="secondary-button"
              onClick={() => setReadings([])}
            >
              <RotateCcw size={16} /> Clear graph
            </button>
          </div>

          <div className="history-list">
            <h4>EXPERIMENT HISTORY</h4>

            {history.length === 0 ? (
              <p className="muted small">
                No saved experiments yet.
              </p>
            ) : (
              history.map((item) => (
                <div className="history-row" key={item.id}>
                  <span>{item.name}</span>
                  <span>{item.readings.length} readings</span>
                  <span>
                    {new Date(item.createdAt).toLocaleString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
  </>
  )}

        <footer>
          WT LAB · MINI AERODYNAMIC RESEARCH SYSTEM

          <span>
            SIMULATIONS ARE ILLUSTRATIVE · REAL READINGS ARE HARDWARE-DEPENDENT
          </span>
        </footer>

      </main>
    );
  }