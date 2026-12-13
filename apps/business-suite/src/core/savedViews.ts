export interface SavedView { id: string; name: string; q: string; filter: string; mine: boolean }
/** Saved list views for one person and one object, kept on this device. shortcut: not shared between people or devices, move to a database table when sharing is needed. */
export interface ViewStore { get(): string | null; set(v: string): void }
export const viewsKey = (userId: string, object: string) => `bs:views:${userId}:${object}`;
export const browserViews = (userId: string, object: string): ViewStore => ({ get: () => { try { return globalThis.localStorage?.getItem(viewsKey(userId, object)) ?? null; } catch { return null; } }, set: (v) => { try { globalThis.localStorage?.setItem(viewsKey(userId, object), v); } catch { /* blocked */ } } });
export const loadViews = (s: ViewStore): SavedView[] => { try { const v = JSON.parse(s.get() ?? '[]') as SavedView[]; return Array.isArray(v) ? v.filter((x) => x && typeof x.id === 'string' && typeof x.name === 'string') : []; } catch { return []; } };
export function saveView(s: ViewStore, v: Omit<SavedView, 'id'>): SavedView[] {
  const name = v.name.trim().slice(0, 40); if (!name) throw new Error('NAME_REQUIRED');
  const rest = loadViews(s).filter((x) => x.name.toLowerCase() !== name.toLowerCase()); if (rest.length >= 20) throw new Error('TOO_MANY_VIEWS');
  const next = [...rest, { ...v, name, id: `v-${Date.now().toString(36)}-${rest.length}` }]; s.set(JSON.stringify(next)); return next;
}
export function removeView(s: ViewStore, id: string): SavedView[] { const next = loadViews(s).filter((x) => x.id !== id); s.set(JSON.stringify(next)); return next; }
