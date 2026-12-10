/** The browser's position, or null when it is unavailable, refused or slow (a check-in must never wait on it for long). */
export function currentPosition(timeoutMs = 4000): Promise<{ lat: number; lng: number } | null> {
  const g = (globalThis as { navigator?: { geolocation?: { getCurrentPosition(ok: (p: { coords: { latitude: number; longitude: number } }) => void, err: () => void, o: object): void } } }).navigator?.geolocation;
  if (!g) return Promise.resolve(null);
  return new Promise((res) => { g.getCurrentPosition((p) => res({ lat: Math.round(p.coords.latitude * 1e6) / 1e6, lng: Math.round(p.coords.longitude * 1e6) / 1e6 }), () => res(null), { timeout: timeoutMs, maximumAge: 60_000 }); });
}
