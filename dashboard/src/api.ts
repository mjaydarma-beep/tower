import { Device } from './types';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000';

export async function fetchDevices(): Promise<Device[]> {
  const res = await fetch(`${API_URL}/api/devices`);
  return res.json();
}

export async function fetchGroups(): Promise<{ id: number; name: string }[]> {
  const res = await fetch(`${API_URL}/api/groups`);
  return res.json();
}

export async function sendCommand(deviceId: string, command: string, payload: any = {}) {
  await fetch(`${API_URL}/api/devices/${deviceId}/command`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ command, payload }),
  });
}

export async function createGroup(name: string) {
  await fetch(`${API_URL}/api/groups`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
}

export async function assignGroup(groupId: number, deviceId: string) {
  await fetch(`${API_URL}/api/groups/${groupId}/devices/${deviceId}`, { method: 'POST' });
}
