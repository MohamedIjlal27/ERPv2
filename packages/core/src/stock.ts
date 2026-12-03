/**
 * Stock (inventory) rules. Quantities are integers in the item's base unit (g, ml, pcs, portion), so
 * there is no float drift. A recipe says how much of each stock item one menu item uses.
 */
export type StockUnit = 'g' | 'ml' | 'pcs' | 'portion';
export interface RecipeLine { stockItemId: string; qty: number }
export type StockMoveKind = 'sale' | 'receive' | 'waste' | 'count' | 'return';

/** How many more of a menu item can be made from what is on hand (Infinity when it has no recipe). */
export function portionsLeft(recipe: readonly RecipeLine[], onHand: Readonly<Record<string, number>>): number {
  if (!recipe.length) return Infinity;
  return Math.max(0, Math.min(...recipe.map((r) => (r.qty > 0 ? Math.floor((onHand[r.stockItemId] ?? 0) / r.qty) : Infinity))));
}

/** Total consumption for selling `qty` of a menu item. */
export function consumption(recipe: readonly RecipeLine[], qty: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of recipe) out[r.stockItemId] = (out[r.stockItemId] ?? 0) + r.qty * qty;
  return out;
}

export function stockStatus(onHand: number, par: number): 'out' | 'low' | 'ok' {
  if (onHand <= 0) return 'out';
  if (onHand <= par) return 'low';
  return 'ok';
}

export function validStockQty(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 10_000_000;
}
