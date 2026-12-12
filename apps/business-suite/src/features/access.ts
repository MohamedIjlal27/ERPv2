import { Platform } from 'react-native';
import type { ModuleKey, SessionInfo } from '@/data';

/** Which module a route belongs to; routes outside the nine switchable modules (overview, admin, search, studio-less CRM pages) return null for overview/admin. */
export function moduleOf(path: string): ModuleKey | null {
  if (path.startsWith('/hr')) return 'hr'; if (path.startsWith('/shop')) return 'shop'; if (path.startsWith('/desk')) return 'desk'; if (path.startsWith('/buy')) return 'buy'; if (path.startsWith('/books')) return 'books'; if (path.startsWith('/make')) return 'make'; if (path.startsWith('/projects')) return 'projects'; if (path.startsWith('/marketing')) return 'marketing'; if (path.startsWith('/crm')) return 'crm';
  return null;
}
/** the app on a phone or tablet uses the mobile switch; the browser uses the web switch */
export const moduleOn = (s: SessionInfo | null, m: ModuleKey) => !s || s.modules[m]?.[Platform.OS === 'web' ? 'web' : 'mobile'] !== false;
