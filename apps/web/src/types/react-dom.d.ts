// Minimal typing for the one react-dom API the web app uses (react-dom ships no types for this version).
declare module 'react-dom' {
  import type { ReactNode, ReactPortal } from 'react';
  export function createPortal(children: ReactNode, container: Element | DocumentFragment): ReactPortal;
}
