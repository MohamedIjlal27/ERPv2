import { Slot } from 'expo-router';
import { DashboardProvider } from '@/features/dashboard/kit';

/** Restaurant dashboard (S50-S70). Client-rendered behind the session guard in DashShell. */
export default function DashboardLayout() {
  return (
    <DashboardProvider>
      <Slot />
    </DashboardProvider>
  );
}
