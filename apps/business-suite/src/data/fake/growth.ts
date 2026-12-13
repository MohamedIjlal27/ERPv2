import { emptyInbox, type InboxDb } from './inbox';
import { emptyOutreach, type OutreachDb } from './outreach';
import { emptyCollab, type CollabDb } from './collab';
import { emptyAuto, type AutoDb } from './automation';
import { emptyPlat, type PlatDb } from './platform';

/** one store in the demo database for every engagement module; each module adds its own part */
export interface GrDb { inbox: InboxDb; outreach: OutreachDb; collab: CollabDb; automation: AutoDb; platform: PlatDb }
export const emptyGr = (): GrDb => ({ inbox: emptyInbox(), outreach: emptyOutreach(), collab: emptyCollab(), automation: emptyAuto(), platform: emptyPlat() });
/** a saved demo database from before a module existed gets that module's starting data */
export function ensureGr(g: Partial<GrDb> | undefined): GrDb { const out = (g ?? {}) as GrDb; const e = emptyGr(); (Object.keys(e) as (keyof GrDb)[]).forEach((k) => { (out as unknown as Record<string, unknown>)[k] ??= e[k]; }); return out; }
