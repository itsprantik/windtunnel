// Point-mass car with a bicycle-model turn. Illustrative, not measured aero data.
const RHO = 1.2, G = 9.81;
export const WHEELBASE = 3; // m

export type Car = { mass: number; power: number; cdA: number; clA: number; mu: number };
export const CARS: Record<"F1" | "GT3", Car> = {
  F1: { mass: 800, power: 750e3, cdA: 0.9, clA: 3.2, mu: 1.5 },
  GT3: { mass: 1300, power: 410e3, cdA: 0.8, clA: 1.9, mu: 1.25 }
};

// Shared between the scene (writes the car state) and the page (reads it, sets inputs).
export type Sim = {
  v: number; // m/s
  downforce: number; drag: number; gLong: number; gLat: number;
  offroad: boolean;
  thrust: number; brake: boolean; steer: number; // what the driver (or auto driver) is doing
  reset: boolean;
};
export const newSim = (kmh: number): Sim => ({
  v: kmh / 3.6, downforce: 0, drag: 0, gLong: 0, gLat: 0,
  offroad: false, thrust: 0, brake: false, steer: 0, reset: false
});

export type PhysicsIn = {
  v: number; thrust: number; brake: number; // brake pedal 0..1
  curvature: number; // wanted turn, 1/m (absolute)
  wingDeg: number;
  surface: number; // grip multiplier: 1 tarmac, less on grass
  offroad: boolean;
};

// Wing angle adds downforce and drag together (that is the trade-off).
export function stepCar(car: Car, i: PhysicsIn, dt: number) {
  const a = Math.min(Math.abs(i.wingDeg), 60) / 60;
  const q = 0.5 * RHO * i.v * i.v;
  const downforce = q * car.clA * (0.7 + 0.8 * a);
  const drag = q * car.cdA * (0.8 + 0.8 * a);
  const grip = i.surface * car.mu * (car.mass * G + downforce); // N, shared by braking and cornering
  const fLat = car.mass * i.v * i.v * i.curvature;
  const latF = Math.min(fLat, grip);
  const spare = Math.sqrt(Math.max(grip * grip - latF * latF, 0)); // friction circle: cornering uses up braking/driving grip
  const drive = i.thrust > 0 ? Math.min(i.thrust * car.power / Math.max(i.v, 8), spare * 0.6) : 0;
  const brakeF = i.brake * spare;
  const scrub = fLat > grip ? 0.5 * (fLat - grip) : 0; // pushing past the limit scrubs speed
  const gravel = i.offroad ? 0.3 * car.mass * G * Math.min(i.v / 10, 1) : 0;
  const fLong = drive - drag - brakeF - scrub - gravel - 150; // 150 N rolling resistance
  const v = Math.max(0, i.v + (fLong / car.mass) * dt);
  return {
    v, downforce, drag,
    gLong: fLong / car.mass / G,
    gLat: latF / car.mass / G,
    gripG: grip / car.mass / G,
    curvature: i.v > 1 ? Math.min(i.curvature, grip / (car.mass * i.v * i.v)) : i.curvature // what the tyres can actually do
  };
}
