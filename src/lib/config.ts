/** Set VITE_API_BASE (e.g. https://gridlock-xo.you.workers.dev) for the Android app build. */
export const API_BASE = ((import.meta.env.VITE_API_BASE as string | undefined) ?? '').replace(/\/$/, '');

export const isNative = (): boolean =>
  Boolean((window as unknown as {Capacitor?: {isNativePlatform?: () => boolean}}).Capacitor?.isNativePlatform?.());

/** Native builds without an API base can only play offline. */
export const serverAvailable = (): boolean => !isNative() || API_BASE !== '';

export function wsUrl(): string {
  if (API_BASE) return API_BASE.replace(/^http/, 'ws') + '/ws';
  const {protocol, host} = window.location;
  return `${protocol === 'https:' ? 'wss:' : 'ws:'}//${host}/ws`;
}

export function shareBase(): string {
  return API_BASE || window.location.origin;
}
