import type { LlmAdapter } from '@/core/scoring';
import type { HrApi } from './hrTypes';
import type { ShopApi } from './shopTypes';
import type { DataApi } from './types';

export * from './types';
export * from './hrTypes';
export * from './shopTypes';

/**
 * EXPO_PUBLIC_DATA=supabase uses the real database through the Supabase adapter (see supabase/migrations and supabase/functions).
 * Anything else (the default) uses the in-browser demo data. The choice is made when the app is built, so the unused one is left out.
 */
interface Kit { api: DataApi; hr: HrApi; shop: ShopApi; setLlm: (a: LlmAdapter) => void; reset: (now?: Date) => void }
function build(): Kit {
  // a literal comparison in an if/else lets the bundler drop the branch that is not used
  if (process.env.EXPO_PUBLIC_DATA === 'supabase') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const k = (require('./supabase/client') as typeof import('./supabase/client')).createSupabaseKit();
    return { ...k, reset: () => undefined };
  } else {
    /* eslint-disable @typescript-eslint/no-require-imports */
    const f = require('./fake') as typeof import('./fake'); const h = require('./fake/hr') as typeof import('./fake/hr'); const s = require('./fake/shop') as typeof import('./fake/shop');
    /* eslint-enable @typescript-eslint/no-require-imports */
    return { api: f.fakeApi, hr: h.fakeHr, shop: s.fakeShop, setLlm: f.setLlm, reset: (now = new Date()) => { f.resetDb(now); h.resetHr(now); s.resetShop(now); } };
  }
}
const kit = build();

/** The one data layer every screen imports. */
export const api: DataApi = kit.api;
/** The HR module's data layer. */
export const hr: HrApi = kit.hr;
/** The shop's data layer: public storefront calls need no sign-in, back office calls need the right permissions. */
export const shop: ShopApi = kit.shop;
export const setLlm = kit.setLlm;
/** resets the whole demo (does nothing against a real database) */
export const resetDb = kit.reset;
