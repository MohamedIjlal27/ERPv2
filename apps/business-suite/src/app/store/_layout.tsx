import { Slot } from 'expo-router';
import { StoreLayout } from '@/features/shop/Store';

/** The public storefront: no sign-in. */
export default function Layout() {
  return <StoreLayout><Slot /></StoreLayout>;
}
