import { Platform } from 'react-native';
import type { ModuleKey, SessionInfo } from '@/data';

/** Which module a route belongs to; routes outside the nine switchable modules (overview, admin, search, studio-less CRM pages) return null for overview/admin. */
export function moduleOf(path: string): ModuleKey | null {
  if (path.startsWith('/hr')) return 'hr'; if (path.startsWith('/shop')) return 'shop'; if (path.startsWith('/desk')) return 'desk'; if (path.startsWith('/buy')) return 'buy'; if (path.startsWith('/books')) return 'books'; if (path.startsWith('/make')) return 'make'; if (path.startsWith('/projects')) return 'projects'; if (path.startsWith('/marketing')) return 'marketing'; if (path.startsWith('/crm')) return 'crm';
  return null;
}
export function isDesktopApp(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  if ((window as unknown as { __SUITE_DESKTOP__?: boolean }).__SUITE_DESKTOP__) return true; // set by a native desktop wrapper
  return !/Android|iPhone|iPad/.test(navigator.userAgent) && !!window.matchMedia?.('(display-mode: standalone), (display-mode: window-controls-overlay)').matches;
}
/** the installed desktop app uses the desktop switch, the browser the web switch, a phone or tablet app the mobile switch */
export const moduleOn = (s: SessionInfo | null, m: ModuleKey) => !s || s.modules[m]?.[Platform.OS !== 'web' ? 'mobile' : isDesktopApp() ? 'desktop' : 'web'] !== false;
