import { emptyInbox, type InboxDb } from './inbox';

/** one store in the demo database for every engagement module; each module adds its own part */
export interface GrDb { inbox: InboxDb }
export const emptyGr = (): GrDb => ({ inbox: emptyInbox() });
