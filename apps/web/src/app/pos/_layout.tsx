import { Slot } from 'expo-router';
import { PosProvider } from '@/features/pos/kit';

/** Halabill POS: register, kitchen display, shift & cash. Client-rendered behind a PIN lock. */
export default function PosLayout() {
  return (
    <PosProvider>
      <Slot />
    </PosProvider>
  );
}
