import { Slot, useLocalSearchParams } from 'expo-router';
import { BrandScope } from '@app/ui';
import { CartProvider } from '@/features/guest/Cart';
import { GuestProvider, useGuest } from '@/features/guest/GuestContext';

/**
 * Guest routes: /t/{qrToken}. Static export pre-renders the demo tokens; in production the
 * host rewrites /t/* to the pre-rendered shell, and the token is read on the client.
 */
export async function generateStaticParams(): Promise<{ token: string }[]> {
  return [
    ...Array.from({ length: 12 }, (_, i) => ({ token: `demo-${i + 1}` })),
    ...Array.from({ length: 6 }, (_, i) => ({ token: `marina-${i + 1}` })), // second demo branch
  ];
}

export default function GuestLayout() {
  const { token } = useLocalSearchParams<{ token: string }>();
  return (
    <GuestProvider token={String(token ?? '')}>
      <CartProvider token={String(token ?? '')}>
        <Branded />
      </CartProvider>
    </GuestProvider>
  );
}

/** The venue's accent colour on its guest pages (checked for AA contrast when it is saved). */
function Branded() {
  const g = useGuest();
  return <BrandScope accent={g.ctx?.venue.branding?.accent}><Slot /></BrandScope>;
}
