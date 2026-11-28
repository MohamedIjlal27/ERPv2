import { fakeApi } from './fake';
import type { DataApi } from './types';

export * from './types';
export { fakePos, fakePsp, resetDb } from './fake';

/**
 * The data layer every screen imports. EXPO_PUBLIC_DATA=supabase switches to the real
 * implementation once replica-backend adds it; until then everything runs on the fake.
 */
export const api: DataApi = fakeApi;
