import { useServerDocumentContext } from 'expo-router/html';
import type { PropsWithChildren } from 'react';
import { color } from '@app/ui';

/**
 * Root HTML for every statically rendered page (runs in Node at build time, no DOM).
 * Body scrolling stays ON (no ScrollViewStyleReset): guest pages are long mobile pages.
 */
const css = `
:root { color-scheme: light dark; }
html, body { margin: 0; background: ${color.light.bg}; -webkit-text-size-adjust: 100%; }
@media (prefers-color-scheme: dark) { html, body { background: ${color.dark.bg}; } }
#root { display: flex; min-height: 100dvh; }
:focus-visible { outline: 2px solid ${color.light.focus}; outline-offset: 2px; }
@media (prefers-color-scheme: dark) { :focus-visible { outline-color: ${color.dark.focus}; } }
@media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
`;

export default function Root({ children }: PropsWithChildren) {
  const { headNodes, bodyNodes, htmlAttributes, bodyAttributes } = useServerDocumentContext();
  return (
    <html lang="en" dir="ltr" {...htmlAttributes}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content={color.light.bg} />
        <title>Halabill · pay at the table, nothing added</title>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* TODO(perf): self-host subsetted woff2 before launch; Google Fonts is a dev convenience. */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Sans+Arabic:wght@400;500;600&display=swap"
        />
        <style dangerouslySetInnerHTML={{ __html: css }} />
        {headNodes}
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
