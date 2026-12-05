import { Slot } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { I18nProvider } from '@/i18n';
import { SessionProvider } from '@/features/session';
import { ThemeProvider, ToastProvider } from '@/ui';

export default function Root() {
  return (
    <I18nProvider>
      <ThemeProvider>
        <ToastProvider>
          <SessionProvider>
            <StatusBar style="auto" />
            <Slot />
          </SessionProvider>
        </ToastProvider>
      </ThemeProvider>
    </I18nProvider>
  );
}
