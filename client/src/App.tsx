
import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import {
  Activity, Wind, Gauge, Radio, Download, Save,
  RotateCcw, Wifi, WifiOff, CarFront, Plane,
  Box, FlaskConical, Zap
} from "lucide-react";

type TestMode = "wing" | "car";

type Telemetry = {
  type: "telemetry";
  force_N: number;
  angle_deg: number;
  fan_on: boolean;
};

type Reading = {
  time: string;
  force_N: number;
  angle_deg: number;
};

type Experiment = {
  id: string;
  name: string;
  createdAt: string;
  readings: Reading[];
};

// Stable airflow particles
function AirParticles({ speed }: { speed: number }) {
  const particles = useRef<THREE.Mesh[]>([]);

  useFrame((_, delta) => {
    const velocity = 0.5 + speed * 0.25;

    particles.current.forEach((particle) => {
      if (!particle) return;

      particle.position.x += delta * velocity;

      if (particle.position.x > 3.1) {
        particle.position.x = -3.1;
      }
    });
  });

  return (
    <>
      {Array.from({ length: 85 }, (_, i) => (
        <mesh
          key={i}
          ref={(el) => {
            if (el) particles.current[i] = el;
          }}
          position={[
            -3.1 + ((i * 37) % 100) / 100 * 6.2,
            (((i * 17) % 100) / 100 - 0.5) * 1.45,
            (((i * 29) % 100) / 100 - 0.5) * 1.45
          ]}
        >
          <sphereGeometry args={[0.015, 8, 8]} />
          <meshBasicMaterial
            color="#42d9ff"
            transparent
            opacity={0.8}
          />
        </mesh>
      ))}
    </>
  );
}

// Animated exhaust fan
function ExhaustFan() {
  const blades = useRef<THREE.Group>(null);

  useFrame((_, delta) => {
    if (blades.current) {
      blades.current.rotation.x += delta * 4;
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

      <mesh position={[0, 0, 0.12]}>
        <sphereGeometry args={[0.12, 20, 20]} />
        <meshStandardMaterial color="#a9eaff" metalness={0.6} />
      </mesh>
    </group>
  );
}

// 3D wind tunnel and test objects
function TunnelModel({
  mode,
  angle,
  speed
}: {
  mode: TestMode;
  angle: number;
  speed: number;
}) {
  const wingGeometry = useMemo(() => {
    const shape = new THREE.Shape();

    // Aerodynamic airfoil cross-section
    shape.moveTo(-0.95, 0);

    shape.bezierCurveTo(
      -0.62, 0.15,
      0.35, 0.13,
      0.95, 0
    );

    shape.bezierCurveTo(
      0.5, -0.055,
      -0.5, -0.075,
      -0.95, 0
    );

    return new THREE.ExtrudeGeometry(shape, {
      depth: 0.7,
      bevelEnabled: true,
      bevelSegments: 4,
      bevelSize: 0.012,
      bevelThickness: 0.012,
      steps: 1,
      curveSegments: 32
    });
  }, []);

  const tunnelGeometry = useMemo(
    () => new THREE.BoxGeometry(6.2, 1.8, 1.8),
    []
  );

  const tunnelEdges = useMemo(
    () => new THREE.EdgesGeometry(tunnelGeometry),
    [tunnelGeometry]
  );

  return (
    <>
      <color attach="background" args={["#081522"]} />

      <ambientLight intensity={1.5} />

      <directionalLight
        position={[3, 5, 5]}
        intensity={2.3}
      />

      <pointLight
        position={[0, 1.8, 0]}
        intensity={1.3}
        color="#39cfff"
      />

      <pointLight
        position={[-3, 0, 2]}
        intensity={0.7}
        color="#147cba"
      />

      {/* Transparent tunnel body */}
      <mesh geometry={tunnelGeometry}>
        <meshPhysicalMaterial
          color="#328bb5"
          transparent
          opacity={0.055}
          roughness={0.2}
          metalness={0.2}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>

      {/* Tunnel outline */}
      <lineSegments geometry={tunnelEdges}>
        <lineBasicMaterial
          color="#43bde8"
          transparent
          opacity={0.7}
        />
      </lineSegments>

      {/* Tunnel floor */}
      <mesh position={[0, -0.91, 0]}>
        <boxGeometry args={[6.2, 0.045, 1.8]} />
        <meshStandardMaterial
          color="#29465c"
          metalness={0.55}
          roughness={0.4}
        />
      </mesh>

      {/* Wing */}
      {mode === "wing" ? (
        <group
          position={[0, 0, -0.35]}
          rotation={[
            0,
            0,
            -angle * Math.PI / 180
          ]}
        >
          <mesh geometry={wingGeometry}>
            <meshPhysicalMaterial
              color="#d8f5ff"
              metalness={0.45}
              roughness={0.24}
              clearcoat={0.9}
              side={THREE.DoubleSide}
            />
          </mesh>

          {/* Wing centre marking */}
          <mesh position={[0, 0.015, 0.35]}>
            <boxGeometry args={[0.1, 0.015, 0.71]} />
            <meshStandardMaterial
              color="#28cafa"
              emissive="#087ca0"
              emissiveIntensity={0.6}
            />
          </mesh>
        </group>
      ) : (
        <group position={[0, -0.58, 0]}>
          {/* Car chassis */}
          <mesh position={[0, 0.2, 0]}>
            <boxGeometry args={[1.55, 0.32, 0.68]} />
            <meshPhysicalMaterial
              color="#22bce9"
              metalness={0.65}
              roughness={0.24}
            />
          </mesh>

          {/* Cabin */}
          <mesh position={[-0.12, 0.47, 0]}>
            <boxGeometry args={[0.78, 0.36, 0.53]} />
            <meshPhysicalMaterial
              color="#a6e9ff"
              metalness={0.5}
              roughness={0.2}
              transparent
              opacity={0.88}
            />
          </mesh>

          {/* Wheels */}
          {[-0.48, 0.48].map((x) =>
            [-0.37, 0.37].map((z) => (
              <mesh
                key={`${x}-${z}`}
                position={[x, 0, z]}
                rotation={[Math.PI / 2, 0, 0]}
              >
                <cylinderGeometry args={[0.17, 0.17, 0.11, 32]} />
                <meshStandardMaterial
                  color="#101923"
                  roughness={0.85}
                />
              </mesh>
            ))
          )}
        </group>
      )}

      <ExhaustFan />

      <AirParticles speed={speed} />

      <OrbitControls
        enablePan
        enableZoom
        enableRotate
        minDistance={3}
        maxDistance={12}
        maxPolarAngle={Math.PI * 0.85}
      />
    </>
  );
}

// 2D illustrative airflow
function Flow2D({
  mode,
  angle
}: {
  mode: TestMode;
  angle: number;
}) {
  return (
    <div className="flow-scene">
      <div className="flow-label">
        AIRFLOW VISUALIZATION · ILLUSTRATIVE
      </div>

      <svg viewBox="0 0 700 230" className="flow-svg">
        {Array.from({ length: 9 }, (_, i) => (
          <path
            key={i}
            d={`M 0 ${30 + i * 21} Q 300 ${30 + i * 21} 700 ${30 + i * 21}`}
            className="air-line"
            style={{ animationDelay: `${i * -0.3}s` }}
          />
        ))}

        {mode === "wing" ? (
          <g transform={`translate(350 115) rotate(${-angle})`}>
            <path
              d="M -100 0 Q -65 -13 0 -9 Q 70 -5 100 0 Q 25 12 -55 7 Z"
              fill="#d7f3ff"
              stroke="#42d9ff"
              strokeWidth="2"
            />

            <path
              d="M -100 0 L 100 0"
              stroke="#36d6ff"
              strokeWidth="1"
              strokeDasharray="5 5"
            />
          </g>
        ) : (
          <g transform="translate(350 135)">
            <path
              d="M -100 0 L -75 -30 L 30 -30 L 75 0 Z"
              fill="#42c9f4"
              stroke="#b8edff"
              strokeWidth="2"
            />

            <path
              d="M -50 -30 L -25 -55 L 25 -55 L 50 -30 Z"
              fill="#9ce6ff"
            />

            <circle cx="-60" cy="4" r="12" fill="#152333" />
            <circle cx="60" cy="4" r="12" fill="#152333" />
          </g>
        )}
      </svg>

      <div className="flow-legend">
        <span><i className="legend-dot" /> Airflow direction</span>
        <span>Not a CFD calculation</span>
      </div>
    </div>
  );
}

// Force chart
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

export default function App() {
  const socket = useRef<WebSocket | null>(null);

  const [connected, setConnected] = useState(false);
  const [force, setForce] = useState<number | null>(null);

  // Target and reported angles are separate
  const [targetAngle, setTargetAngle] = useState(0);
  const [reportedAngle, setReportedAngle] = useState<number | null>(null);

  const [fanOn, setFanOn] = useState<boolean | null>(null);
  const [mode, setMode] = useState<TestMode>("wing");

  const [windSpeed, setWindSpeed] = useState(5);
  const [wsUrl, setWsUrl] = useState("ws://192.168.4.1/ws");

  const [experimentName, setExperimentName] = useState("Wing test 01");
  const [readings, setReadings] = useState<Reading[]>([]);
  const [history, setHistory] = useState<Experiment[]>([]);
  const [message, setMessage] = useState("Hardware not connected");

  useEffect(() => {
    fetch("/api/experiments")
      .then((r) => r.ok ? r.json() : [])
      .then((data) => setHistory(Array.isArray(data) ? data : []))
      .catch(() => setHistory([]));

    return () => socket.current?.close();
  }, []);

  function connect() {
    socket.current?.close();

    try {
      const ws = new WebSocket(wsUrl);
      socket.current = ws;

      setMessage("Connecting...");

      ws.onopen = () => {
        setConnected(true);
        setMessage("ESP32 connected");
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data) as Telemetry;

          if (data.type !== "telemetry") return;

          if (
            !Number.isFinite(data.force_N) ||
            !Number.isFinite(data.angle_deg)
          ) {
            setMessage("Invalid sensor data received");
            return;
          }

          setForce(data.force_N);
          setFanOn(data.fan_on);
          setReportedAngle(data.angle_deg);

          setReadings((old) => [
            ...old,
            {
              time: new Date().toLocaleTimeString(),
              force_N: data.force_N,
              angle_deg: data.angle_deg
            }
          ].slice(-200));

        } catch {
          setMessage("Received invalid telemetry");
        }
      };

      ws.onerror = () => {
        setMessage("Connection error");
      };

      ws.onclose = () => {
        setConnected(false);
        setMessage("Hardware disconnected");
      };

    } catch {
      setMessage("Invalid WebSocket address");
    }
  }

  function disconnect() {
    socket.current?.close();
    setConnected(false);
  }

  // Update target angle and send command
  function changeAngle(value: number) {
    setTargetAngle(value);

    if (socket.current?.readyState === WebSocket.OPEN) {
      socket.current.send(JSON.stringify({
        type: "set_angle",
        angle_deg: value
      }));
    }
  }

  async function recordExperiment() {
    if (readings.length === 0) {
      setMessage("No real sensor readings to record");
      return;
    }

    try {
      const response = await fetch("/api/experiments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: experimentName,
          readings
        })
      });

      if (!response.ok) throw new Error("Save failed");

      const saved = await response.json() as Experiment;

      setHistory((old) => [saved, ...old]);
      setMessage("Experiment saved");

    } catch {
      setMessage("Could not save experiment. Is Node.js running?");
    }
  }

  function exportCSV() {
    if (!readings.length) {
      setMessage("No real readings available to export");
      return;
    }

    const rows = [
      ["Time", "Force_N", "Angle_deg", "WindSpeed_m_s", "WindSource"],
      ...readings.map((r) => [
        r.time,
        r.force_N,
        r.angle_deg,
        windSpeed,
        "SIMULATED"
      ])
    ];

    const csv = rows.map((row) =>
      row.map((cell) =>
        `"${String(cell).replace(/"/g, '""')}"`
      ).join(",")
    ).join("\n");

    const url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv" })
    );

    const link = document.createElement("a");
    link.href = url;
    link.download = "wind-tunnel-readings.csv";
    link.click();

    URL.revokeObjectURL(url);
  }

  return (
    <main className="app-shell">

      {/* Header */}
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
          {connected ? "ESP32 ONLINE" : "OFFLINE"}
        </div>
      </header>

      {/* Welcome */}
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
            {connected ? "LIVE TELEMETRY" : "AWAITING CONNECTION"}
          </strong>
        </div>
      </section>

      {/* Statistics */}
      <section className="stats-grid">

        <article className="stat-card">
          <div className="stat-head">
            <Activity /> AERODYNAMIC FORCE
          </div>

          <strong>
            {force === null ? "—" : force.toFixed(3)}
            <small> N</small>
          </strong>

          <p>
            {force === null
              ? "Waiting for real sensor"
              : "Actual load-cell reading"}
          </p>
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

        <article className="stat-card demo-card">
          <div className="stat-head">
            <Wind /> WIND SPEED
          </div>

          <strong>
            {windSpeed.toFixed(1)}
            <small> m/s</small>
          </strong>

          <p><span className="demo-tag">SIMULATED DEMO</span></p>
        </article>

        <article className="stat-card">
          <div className="stat-head">
            <Zap /> EXHAUST FAN
          </div>

          <strong className="fan-value">
            {fanOn === null ? "UNKNOWN" : fanOn ? "ON" : "OFF"}
          </strong>

          <p>Manual AC fan · dashboard does not control it</p>
        </article>

      </section>

      {/* Main visualizations */}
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
          </div>

          <div className="three-view">
            <Canvas camera={{ position: [5, 3.5, 6], fov: 48 }}>
              <TunnelModel
                mode={mode}
                angle={targetAngle}
                speed={windSpeed}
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
          </div>
        </article>

        {/* 2D visualization */}
        <article className="panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">SCIENTIFIC VIEW</p>
              <h3><Activity size={19} /> 2D Airflow Analysis</h3>
            </div>

            <span className="simulation-tag">ILLUSTRATIVE</span>
          </div>

          <Flow2D mode={mode} angle={targetAngle} />

          <div className="angle-control">
            <div className="control-title">
              <span>WING ANGLE TARGET</span>
              <strong>{targetAngle.toFixed(0)}°</strong>
            </div>

            <input
              type="range"
              min="-15"
              max="30"
              step="1"
              value={targetAngle}
              onChange={(e) =>
                changeAngle(Number(e.target.value))
              }
            />

            <div className="range-labels">
              <span>-15°</span>
              <span>0°</span>
              <span>30°</span>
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
          </div>
        </article>

      </section>

      {/* Charts and connection */}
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
          />

          <div className="connection-actions">
            <button
              className="primary-button"
              onClick={connect}
              disabled={connected}
            >
              <Wifi size={16} /> Connect
            </button>

            <button
              className="secondary-button"
              onClick={disconnect}
              disabled={!connected}
            >
              Disconnect
            </button>
          </div>

          <p className="muted small status-message">{message}</p>
        </article>

      </section>

      {/* Experiment management */}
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

      <footer>
        WT LAB · MINI AERODYNAMIC RESEARCH SYSTEM

        <span>
          SIMULATIONS ARE ILLUSTRATIVE · REAL READINGS ARE HARDWARE-DEPENDENT
        </span>
      </footer>

    </main>
  );
}
  