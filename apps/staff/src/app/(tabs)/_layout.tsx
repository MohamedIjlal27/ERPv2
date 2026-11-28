import { Redirect, Tabs } from 'expo-router';
import { Bell, HandCoins, LayoutGrid, Menu, UtensilsCrossed } from 'lucide-react-native';
import { orders, staff } from '@app/api';
import { useTheme } from '@app/ui';
import { useL, useLoad, useSession } from '@/features/kit';

/** Bottom tabs. Signed-out users go to /login. Alerts badge counts unread notifications. */
export default function TabsLayout() {
  const { c } = useTheme();
  const L = useL();
  const { session, ready } = useSession();
  const notes = useLoad(() => (session ? staff.notifications() : Promise.resolve([])), [session?.staffId]);
  const unread = (notes.data ?? []).filter((n) => !n.read).length;
  const ord = useLoad(() => (session ? orders.listOrders({ scope: 'active' }) : Promise.resolve([])), [session?.staffId]);
  const activeOrders = (ord.data ?? []).filter((o) => o.status === 'placed').length;
  if (!ready) return null;
  if (!session) return <Redirect href="/login" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.accent,
        tabBarInactiveTintColor: c['text-muted'],
        tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.border, minHeight: 60 },
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: L({ en: 'Floor', ar: 'الصالة' }), tabBarIcon: ({ color }) => <LayoutGrid color={color} size={22} /> }} />
      <Tabs.Screen name="orders" options={{ title: L({ en: 'Orders', ar: 'الطلبات' }), tabBarBadge: activeOrders || undefined, tabBarIcon: ({ color }) => <UtensilsCrossed color={color} size={22} /> }} />
      <Tabs.Screen name="alerts" options={{ title: L({ en: 'Alerts', ar: 'التنبيهات' }), tabBarBadge: unread || undefined, tabBarIcon: ({ color }) => <Bell color={color} size={22} /> }} />
      <Tabs.Screen name="tips" options={{ title: L({ en: 'My tips', ar: 'إكرامياتي' }), tabBarIcon: ({ color }) => <HandCoins color={color} size={22} /> }} />
      <Tabs.Screen name="more" options={{ title: L({ en: 'More', ar: 'المزيد' }), tabBarIcon: ({ color }) => <Menu color={color} size={22} /> }} />
    </Tabs>
  );
}
