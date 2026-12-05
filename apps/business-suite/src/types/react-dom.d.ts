// react-dom ships no types in this workspace; only createPortal is used (dialogs render at the end of <body>).
declare module 'react-dom' {
  import type { ReactNode, ReactPortal } from 'react';
  export function createPortal(children: ReactNode, container: Element | DocumentFragment): ReactPortal;
}
