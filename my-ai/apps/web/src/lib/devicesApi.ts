import { request } from './api';
import { deviceName } from './sync';

export type Device = { id: string; name: string; platform: 'web' | 'android' | 'windows' | 'other'; last_seen_at: string; created_at: string };
const KEY = 'deviceId';
let inflight: Promise<void> | null = null;
export const currentDeviceId = () => localStorage.getItem(KEY);

export const devicesApi = {
  list: () => request<{ devices: Device[] }>('/devices'),
  rename: (id: string, name: string) => request<{ device: Device }>(`/devices/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
  remove: (id: string) => request<void>(`/devices/${id}`, { method: 'DELETE' }),
  signOutOthers: () => request<{ ok: true; removed: number }>('/devices/sign-out-others', { method: 'POST', body: JSON.stringify({ keep_device_id: currentDeviceId() ?? undefined }) }),
  /** Idempotent and single-flight: concurrent calls (React StrictMode, focus events) share one request, so a first run can't create two device rows. */
  register(): Promise<void> {
    inflight ??= (async () => {
      const id = currentDeviceId();
      const r = await request<{ device: Device }>('/devices/register', { method: 'POST', body: JSON.stringify({ ...(id ? { id } : {}), name: deviceName(navigator.userAgent), platform: 'web' }) });
      localStorage.setItem(KEY, r.device.id);
    })().finally(() => { inflight = null; });
    return inflight;
  },
};
