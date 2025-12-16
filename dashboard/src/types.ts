export interface DeviceTelemetry {
  deviceId: string;
  gps?: { lat: number; lon: number };
  tempC?: number;
  enclosureOpen?: boolean;
  dryContacts?: Record<string, boolean>;
  beacon?: boolean;
  mppt?: Record<string, any>;
  camera?: { streamUrl?: string };
}

export interface Device {
  id: string;
  name?: string;
  online?: number;
  lastSeen?: number;
  firstSeen?: number;
  lastLat?: number;
  lastLon?: number;
  groupId?: number;
  telemetry?: DeviceTelemetry;
}
