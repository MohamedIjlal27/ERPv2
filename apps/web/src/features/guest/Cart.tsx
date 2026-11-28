import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { I18nText } from '@app/api';

export interface CartLine {
  key: string;
  menuItemId: string;
  name: I18nText;
  modifierIds: string[];
  modifierNames: I18nText[];
  qty: number;
  unitMinor: number;
  note: string;
}

interface CartCtx {
  lines: CartLine[];
  count: number;
  totalMinor: number;
  add: (l: Omit<CartLine, 'key'>) => void;
  setQty: (key: string, qty: number) => void;
  remove: (key: string) => void;
  clear: () => void;
  replace: (lines: CartLine[]) => void;
}

const Ctx = createContext<CartCtx | null>(null);

/** Cart per table, kept in sessionStorage so a reload doesn't lose it (and it dies with the tab). */
export function CartProvider({ token, children }: { token: string; children: ReactNode }) {
  const storageKey = `cart:${token}`;
  const [lines, setLines] = useState<CartLine[]>([]);

  useEffect(() => {
    try {
      const raw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(storageKey) : null;
      if (raw) setLines(JSON.parse(raw) as CartLine[]);
    } catch {
      /* ignore */
    }
  }, [storageKey]);

  const persist = useCallback((next: CartLine[]) => {
    setLines(next);
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }, [storageKey]);

  const value = useMemo<CartCtx>(() => ({
    lines,
    count: lines.reduce((s, l) => s + l.qty, 0),
    totalMinor: lines.reduce((s, l) => s + l.qty * l.unitMinor, 0),
    add: (l) => {
      // same item + same modifiers + same note -> bump qty
      const sig = `${l.menuItemId}|${[...l.modifierIds].sort().join(',')}|${l.note.trim()}`;
      const existing = lines.find((x) => `${x.menuItemId}|${[...x.modifierIds].sort().join(',')}|${x.note.trim()}` === sig);
      persist(existing ? lines.map((x) => (x === existing ? { ...x, qty: Math.min(20, x.qty + l.qty) } : x)) : [...lines, { ...l, key: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` }]);
    },
    setQty: (key, qty) => persist(qty <= 0 ? lines.filter((x) => x.key !== key) : lines.map((x) => (x.key === key ? { ...x, qty: Math.min(20, qty) } : x))),
    remove: (key) => persist(lines.filter((x) => x.key !== key)),
    clear: () => persist([]),
    replace: persist,
  }), [lines, persist]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart(): CartCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useCart outside CartProvider');
  return v;
}
