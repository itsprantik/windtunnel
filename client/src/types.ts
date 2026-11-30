export interface Telemetry {
  type: "telemetry";
  force_N: number;
  angle_deg: number;
  fan_on: boolean;
}

export interface ForceReading {
  time: string;
  force_N: number;
  angle_deg: number;
}

export interface Experiment {
  id: string;
  name: string;
  createdAt: string;
  readings: ForceReading[];
}