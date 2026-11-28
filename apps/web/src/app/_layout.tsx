import { Slot } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { I18nProvider } from '@app/i18n';
import { ThemeProvider } from '@app/ui';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <I18nProvider>
        <ThemeProvider>
          <Slot />
        </ThemeProvider>
      </I18nProvider>
    </SafeAreaProvider>
  );
}
