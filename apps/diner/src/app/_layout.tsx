import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { I18nProvider } from '@app/i18n';
import { ThemeProvider } from '@app/ui';
import { MeProvider } from '@/features/kit';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <I18nProvider>
        <ThemeProvider>
          <MeProvider>
            <StatusBar style="auto" />
            <Stack screenOptions={{ headerShown: false }} />
          </MeProvider>
        </ThemeProvider>
      </I18nProvider>
    </SafeAreaProvider>
  );
}
