import { Redirect, Tabs } from 'expo-router';
import { Compass, QrCode, UserRound, Wallet } from 'lucide-react-native';
import { useTheme } from '@app/ui';
import { useL, useMe } from '@/features/kit';

export default function TabsLayout() {
  const { c } = useTheme();
  const L = useL();
  const { me, ready } = useMe();
  if (!ready) return null;
  if (!me) return <Redirect href="/welcome" />;
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: c.accent, tabBarInactiveTintColor: c['text-muted'], tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.border, minHeight: 60 }, tabBarLabelStyle: { fontSize: 12, fontWeight: '600' } }}>
      <Tabs.Screen name="index" options={{ title: L({ en: 'Discover', ar: 'اكتشف' }), tabBarIcon: ({ color }) => <Compass color={color} size={22} /> }} />
      <Tabs.Screen name="scan" options={{ title: L({ en: 'Scan & pay', ar: 'امسح وادفع' }), tabBarIcon: ({ color }) => <QrCode color={color} size={22} /> }} />
      <Tabs.Screen name="wallet" options={{ title: L({ en: 'Wallet', ar: 'المحفظة' }), tabBarIcon: ({ color }) => <Wallet color={color} size={22} /> }} />
      <Tabs.Screen name="profile" options={{ title: L({ en: 'Profile', ar: 'الملف' }), tabBarIcon: ({ color }) => <UserRound color={color} size={22} /> }} />
    </Tabs>
  );
}
