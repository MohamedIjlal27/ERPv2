import { Redirect, Slot } from 'expo-router';
import { AppShell } from '@/features/shell/AppShell';
import { useSession } from '@/features/session';

/** Everything behind this layout needs a signed-in person. */
export default function AppLayout() {
  const { session, ready } = useSession();
  if (!ready) return null;
  if (!session) return <Redirect href="/login" />;
  return <AppShell><Slot /></AppShell>;
}
