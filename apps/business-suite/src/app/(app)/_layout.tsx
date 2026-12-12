import { Redirect, Slot, usePathname } from 'expo-router';
import { AppShell } from '@/features/shell/AppShell';
import { moduleOf, moduleOn } from '@/features/access';
import { Page } from '@/features/common';
import { useSession } from '@/features/session';
import { DeniedState } from '@/ui';

/** Everything behind this layout needs a signed-in person, and a module that is switched on for them here. */
export default function AppLayout() {
  const { session, ready } = useSession(); const path = usePathname();
  if (!ready) return null;
  if (!session) return <Redirect href="/login" />;
  const m = moduleOf(path); const off = !!m && !moduleOn(session, m);
  return <AppShell>{off ? <Page title=""><DeniedState /></Page> : <Slot />}</AppShell>;
}
