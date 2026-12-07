import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import CarModelGLB, { type CarModelId } from "./CarModelGLB";
import { TRACK_PATH } from "./trackPath";
import { CARS, WHEELBASE, stepCar, type Sim } from "./carPhysics";

const TRACK_URL = "/models/race-track.glb";
const TRACK_SCALE = 0.3; // 1 track unit = 0.3 scene units, so the road is about 3 car-widths wide
const WHEEL_DROP = 0.72; // wheels sit this far below the car origin in CarModelGLB
const METRES_PER_UNIT = 2.37; // car is 1.9 units long, about 4.5 m
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const WING_DIRECTION = 1; // flip to -1 if the McLaren wing tilts the wrong way

// Ground grid made from the track file: 610 x 380 cells of 1 track unit, five planes:
// road flag, ground low, ground high, obstacle low, obstacle high (height = byte / 10 - 8; 0 = none).
// Walls, fences, rocks and steep hillsides are obstacles. x0 = -250, z0 = -195.
const GW = 610, GH = 380, GX0 = -250, GZ0 = -195;
const G = 9.81;
const GRASS_GRIP = 0.45;
const Y_AXIS = new THREE.Vector3(0, 1, 0);

function ground(grid: Uint8Array, px: number, pz: number, yPrev: number) {
  const i = Math.min(GW - 1, Math.max(0, Math.floor(px / TRACK_SCALE - GX0)));
  const j = Math.min(GH - 1, Math.max(0, Math.floor(pz / TRACK_SCALE - GZ0)));
  const k = j * GW + i, n = GW * GH;
  const lo = grid[n + k] / 10 - 8, hi = grid[2 * n + k] / 10 - 8; // two levels where the road crosses itself
  const y = Math.abs(lo - yPrev) < Math.abs(hi - yPrev) ? lo : hi;
  return { road: grid[k] > 0, y: y * TRACK_SCALE };
}

// True if the car (ground height yT, track units) would hit a wall, rock or steep hill at this spot.
function blocked(grid: Uint8Array, px: number, pz: number, yT: number) {
  const i = Math.floor(px / TRACK_SCALE - GX0), j = Math.floor(pz / TRACK_SCALE - GZ0);
  if (i < 0 || i >= GW || j < 0 || j >= GH) return true; // edge of the world
  const k = j * GW + i, n = GW * GH;
  if (grid[4 * n + k] === 0) return false;
  return yT >= grid[3 * n + k] / 10 - 9.5 && yT <= grid[4 * n + k] / 10 - 7.5;
}

function Track() {
  const { scene } = useGLTF(TRACK_URL);
  return (
    <group scale={TRACK_SCALE}>
      <primitive object={scene} />
    </group>
  );
}

type Props = {
  model: CarModelId;
  car: "F1" | "GT3";
  sim: MutableRefObject<Sim>;
  wingAngle: number; // degrees
  accel: boolean;
  braking: boolean;
  steer: number; // -1 left, 0 straight, 1 right
  auto: boolean; // computer drives the lap
  cam: number; // 0 orbit, 1 chase, 2 far chase, 3 hood, 4 top
};

export default function ActiveAeroScene({ model, car: carType, sim, wingAngle, accel, braking, steer, auto, cam }: Props) {
  const rig = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const conceptWing = useRef<THREE.Group>(null);
  const camera = useThree((st) => st.camera);
  const controls = useThree((st) => st.controls) as unknown as { target: THREE.Vector3 } | null;

  const axle = useRef<THREE.Object3D | null>(null);
  const axleBase = useRef(new THREE.Quaternion());
  const tilt = useRef(new THREE.Quaternion());

  const wing = useRef(0);
  const pos = useRef(new THREE.Vector3());
  const theta = useRef(0); // heading: forward = (-cos, sin), turning right lowers it
  const lock = useRef(0); // steering angle, right = +
  const steerIn = useRef(0); // smoothed key input -1..1
  const brakeIn = useRef(0); // smoothed brake pedal 0..1
  const yawRate = useRef(0);
  const vRev = useRef(0); // reverse speed, m/s
  const gripNow = useRef(1.5); // grip in g from the last frame
  const roll = useRef(0);
  const pitch = useRef(0);
  const placed = useRef(false);
  const camReady = useRef(false);
  const grid = useRef<Uint8Array | null>(null);

  const [bounds, setBounds] = useState({ length: 1.9, height: 0.5, width: 0.9 });

  const curve = useMemo(
    () =>
      new THREE.CatmullRomCurve3(
        TRACK_PATH.map(([x, y, z]) => new THREE.Vector3(x, y, z).multiplyScalar(TRACK_SCALE)),
        true,
        "centripetal"
      ),
    []
  );

  // Racing line samples for the auto driver: points, and the corner tightness at each (1/m).
  const line = useMemo(() => {
    const n = 800;
    const pts = curve.getSpacedPoints(n).slice(0, n);
    const ds = (curve.getLength() / n) * METRES_PER_UNIT; // metres between samples
    const ang = pts.map((p, i) => {
      const q = pts[(i + 1) % n];
      return Math.atan2(q.z - p.z, -(q.x - p.x));
    });
    const wrap = (d: number) => Math.atan2(Math.sin(d), Math.cos(d));
    const kappa = pts.map((_, i) => Math.abs(wrap(ang[(i + 3) % n] - ang[i])) / (3 * ds));
    return { pts, ds, kappa, n };
  }, [curve]);

  useEffect(() => {
    let live = true;
    fetch("/models/track-grid.bin")
      .then((r) => r.arrayBuffer())
      .then((b) => {
        if (live) grid.current = new Uint8Array(b);
      })
      .catch(() => {}); // without the grid the car stays parked
    return () => {
      live = false;
    };
  }, []);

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
    const s = sim.current;
    const car = CARS[carType];

    // Wing follows the target angle smoothly.
    wing.current += (wingAngle - wing.current) * ease(5);
    const wingRad = THREE.MathUtils.degToRad(wing.current);
    if (axle.current) {
      tilt.current.setFromAxisAngle(Z_AXIS, WING_DIRECTION * wingRad);
      axle.current.quaternion.copy(axleBase.current).multiply(tilt.current);
    }
    if (conceptWing.current) conceptWing.current.rotation.z = wingRad;

    const g = grid.current;
    if (!g) return;

    // Put the car on the start line (first frame, or when reset).
    if (!placed.current || s.reset) {
      const p0 = curve.getPointAt(0);
      const t0 = curve.getTangentAt(0);
      pos.current.set(p0.x, p0.y, p0.z);
      theta.current = Math.atan2(t0.z, -t0.x);
      lock.current = 0;
      if (s.reset) s.v = 0;
      s.reset = false;
      placed.current = true;
      camReady.current = false;
    }

    const p = pos.current;
    const fwd = new THREE.Vector3(-Math.cos(theta.current), 0, Math.sin(theta.current));
    const here = ground(g, p.x, p.z, (p.y - WHEEL_DROP) / TRACK_SCALE);
    const onRoad = here.road;
    const grip = onRoad ? 1 : GRASS_GRIP;
    const v = s.v;
    const approach = (cur: number, target: number, rate: number) =>
      cur + THREE.MathUtils.clamp(target - cur, -rate * dt, rate * dt);

    // Driver: you (keys) or the auto driver following the racing line.
    let thrust = accel ? 1 : 0, brake = braking, wantLock = 0;
    if (auto) {
      let best = 0, bd = Infinity;
      for (let i = 0; i < line.n; i++) {
        const d = (line.pts[i].x - p.x) ** 2 + (line.pts[i].z - p.z) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
      const look = Math.max(2, Math.round((8 + 0.4 * v) / line.ds));
      const tp = line.pts[(best + look) % line.n];
      const dx = tp.x - p.x, dz = tp.z - p.z;
      const lat = dx * -fwd.z + dz * fwd.x, lon = dx * fwd.x + dz * fwd.z;
      const alpha = Math.atan2(lat, lon);
      const lookM = Math.max(Math.hypot(dx, dz) * METRES_PER_UNIT, 4);
      wantLock = THREE.MathUtils.clamp(Math.atan((2 * Math.sin(alpha) / lookM) * WHEELBASE), -0.45, 0.45);
      steerIn.current = 0;

      // Speed plan: slow enough for every corner ahead, braking distance included.
      const aB = 11 * car.mu;
      let vAllowed = 85;
      for (let j = 0; j < 90; j += 2) {
        const k = line.kappa[(best + j) % line.n];
        const c = 0.8 * car.mu * G;
        const den = k - c * 2.7e-4;
        const vc = den <= 0 ? 85 : Math.sqrt(c / den);
        vAllowed = Math.min(vAllowed, Math.sqrt(vc * vc + 2 * aB * j * line.ds));
      }
      brake = v > vAllowed + 1;
      thrust = brake ? 0 : v < vAllowed - 3 ? 1 : 0.4;
    } else {
      // Keys ramp the wheel in and out. Lock is limited to what the tyres can hold right now,
      // so a held key gives the tightest turn the grip allows, not a spin.
      const flip = steerIn.current !== 0 && Math.sign(steer) === -Math.sign(steerIn.current);
      steerIn.current = approach(steerIn.current, steer, steer === 0 ? 6 : flip ? 7 : 2.8);
      const lockMax = Math.min(0.45, (0.97 * gripNow.current * grip * G * WHEELBASE) / Math.max(v * v, 1));
      wantLock = steerIn.current * lockMax;
    }
    lock.current += (wantLock - lock.current) * ease(auto ? 10 : 30);

    // Brake pedal builds up over about 0.12 s.
    brakeIn.current = approach(brakeIn.current, brake ? 1 : 0, brake ? 8 : 12);
    // Holding brake when (almost) stopped reverses, so you can back out of a wall.
    vRev.current = !auto && braking && v < 0.5 ? Math.min(vRev.current + 5 * dt, 5) : Math.max(vRev.current - 12 * dt, 0);

    const kWanted = Math.abs(Math.tan(lock.current)) / WHEELBASE;
    const r = stepCar(car, { v, thrust, brake: brakeIn.current, curvature: kWanted, wingDeg: wingAngle, surface: grip, offroad: !onRoad }, dt);
    gripNow.current = r.gripG / grip;
    const dir = Math.sign(lock.current);
    // Heading turns toward what the tyres can do, with a short lag so turn-in feels weighty.
    const yawTarget = -dir * r.v * r.curvature + dir * vRev.current * kWanted;
    yawRate.current += (yawTarget - yawRate.current) * ease(12);
    const yawStep = yawRate.current * dt;
    theta.current += yawStep;
    fwd.set(-Math.cos(theta.current), 0, Math.sin(theta.current));

    // Move in small steps so a fast car cannot jump through a thin wall.
    const dist = ((r.v - vRev.current) / METRES_PER_UNIT) * dt;
    const steps = Math.max(1, Math.ceil(Math.abs(dist) / 0.2));
    const yT = here.y / TRACK_SCALE;
    let hit = false;
    for (let i = 0; i < steps && !hit; i++) {
      const nx = p.x + (fwd.x * dist) / steps, nz = p.z + (fwd.z * dist) / steps;
      hit = [0.9, 0, -0.9].some((o) => blocked(g, nx + fwd.x * o, nz + fwd.z * o, yT));
      if (!hit) { p.x = nx; p.z = nz; }
    }
    if (hit) vRev.current = 0;

    s.v = hit ? r.v * 0.25 : r.v; s.downforce = r.downforce; s.drag = r.drag; s.gLong = r.gLong; s.gLat = r.gLat;
    s.offroad = !onRoad; s.thrust = thrust; s.brake = brake; s.steer = Math.abs(lock.current) > 0.02 ? dir : 0;

    // Stick to the ground; look at the slope a little ahead to tilt the nose.
    const ahead = ground(g, p.x + fwd.x * 2, p.z + fwd.z * 2, here.y / TRACK_SCALE);
    const groundY = here.y + WHEEL_DROP + 0.02;
    p.y += (groundY - p.y) * ease(12);
    const slope = Math.atan((ahead.y - here.y) / 2);

    roll.current += (dir * Math.min(r.gLat, 3) * 0.02 - roll.current) * ease(3);
    const pitchTarget = THREE.MathUtils.clamp(-r.gLong * 0.012, -0.03, 0.05) - slope;
    pitch.current += (pitchTarget - pitch.current) * ease(4);

    if (rig.current) {
      rig.current.position.copy(p);
      rig.current.rotation.y = theta.current;
    }
    if (body.current) {
      body.current.rotation.x = roll.current;
      body.current.rotation.z = pitch.current;
    }

    // Camera. Mode 0 follows the car and turns with it, and you can still orbit.
    // Modes 1-4 are fixed views placed from the car's heading.
    const free = cam === 0;
    if (controls) (controls as unknown as { enabled: boolean }).enabled = free;
    camera.up.copy(cam === 4 ? fwd : Y_AXIS);
    if (free) {
      const off = camera.position.clone().sub(controls?.target ?? p);
      if (!camReady.current) {
        off.set(fwd.x * -5, 2.2, fwd.z * -5);
        camReady.current = true;
      } else {
        off.applyAxisAngle(Y_AXIS, yawStep);
      }
      camera.position.copy(p).add(off);
      controls?.target.copy(p);
    } else {
      camReady.current = false;
      const want = new THREE.Vector3();
      if (cam === 1) want.set(p.x - fwd.x * 5, p.y + 2.2, p.z - fwd.z * 5);
      else if (cam === 2) want.set(p.x - fwd.x * 13, p.y + 5.5, p.z - fwd.z * 13);
      else if (cam === 3) want.set(p.x + fwd.x * 0.25, p.y + 0.38, p.z + fwd.z * 0.25);
      else want.set(p.x, p.y + 28, p.z);
      if (cam === 3 || cam === 4) camera.position.copy(want);
      else camera.position.lerp(want, ease(10)); // soft follow so corners don't jerk the view
      camera.lookAt(cam === 3 ? p.x + fwd.x * 30 : p.x, cam === 3 ? p.y + 0.3 : p.y, cam === 3 ? p.z + fwd.z * 30 : p.z);
      controls?.target.copy(p);
    }
  });

  return (
    <>
      <color attach="background" args={["#071321"]} />
      <fog attach="fog" args={["#071321", 40, 420]} />

      <Suspense fallback={null}>
        <Track />
      </Suspense>

      <group ref={rig}>
        <group ref={body}>
          <CarModelGLB model={model} onBounds={setBounds} onReady={onReady} />

          {model === "bugatti" && (
            // shortcut: placed by eye on the rear deck, tune x/y if it floats or clips
            <group position={[bounds.length * 0.42, bounds.height * 0.88 - 0.72, 0]}>
              <group ref={conceptWing}>
                <mesh>
                  <boxGeometry args={[0.28, 0.025, bounds.width * 0.8]} />
                  <meshStandardMaterial color="#10151b" metalness={0.6} roughness={0.35} />
                </mesh>
              </group>
            </group>
          )}
        </group>
      </group>
    </>
  );
}
