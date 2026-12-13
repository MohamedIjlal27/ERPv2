import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

/** Web shell: open fonts, base CSS (focus ring, reduced motion, print for quotes). */
export default function Html({ children }: PropsWithChildren) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <meta name="theme-color" content="#4338CA" />
        <meta name="description" content="CRM for UAE small and mid-size businesses (working name)." />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600&family=Inter:wght@400;500;600&display=swap" rel="stylesheet" />
        <ScrollViewStyleReset />
        <style dangerouslySetInnerHTML={{ __html: `
          body{font-family:Inter,system-ui,-apple-system,'Segoe UI',sans-serif;-webkit-font-smoothing:antialiased}
          :lang(ar){font-family:'IBM Plex Sans Arabic','Segoe UI',Tahoma,sans-serif}
          *:focus-visible{outline:2px solid var(--focus,#4338CA);outline-offset:2px}
          @media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
          [data-testid=row]:hover{background:rgba(120,130,150,.08)}
        ` }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
