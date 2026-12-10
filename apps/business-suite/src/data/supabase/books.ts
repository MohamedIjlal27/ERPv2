import type { AccountingApi, BalanceSheet, Bom, BomLine, ManufacturingApi, ProductionOrder, JournalEntry, JournalLine, LedgerAccount, LedgerView, ProfitLoss, PurchaseLine, PurchaseOrder, PurchasingApi, Supplier, SupplierPayment, TrialRow, VatSummary } from '../booksTypes';
import type { SbCtx } from './ctx';

type R = Record<string, unknown>;
const num = (x: unknown) => Number(x ?? 0);

export function makeSupabasePurchasing(ctx: SbCtx): PurchasingApi {
  const sb = ctx.sb; const rows = <T = R>(table: string, f: (q: ReturnType<typeof sb.from>) => ReturnType<typeof sb.from> = (q) => q) => ctx.q<T[]>(f(sb.from(table).select('*')));
  return {
    async me() { ctx.me(); return { canRead: ctx.can('purchasing', 'read'), canCreate: ctx.can('purchasing', 'create'), canEdit: ctx.can('purchasing', 'edit'), canReceive: ctx.can('purchasing', 'receive'), canPay: ctx.can('purchasing', 'pay') }; },
    async suppliers() { ctx.me(); return (await rows('supplier_v', (q) => q.order('name'))).map((s) => ({ ...s, payment_days: num(s.payment_days), version: num(s.version) }) as unknown as Supplier); },
    async saveSupplier(id, patch) { return ctx.write(() => ctx.rpc<string>('supplier_save', { p_id: id, p: patch })); },
    async orders() { ctx.me(); return (await rows('purchase_order_v', (q) => q.order('number', { ascending: false }))).map((o) => ({ ...o, subtotal_fils: num(o.subtotal_fils), vat_fils: num(o.vat_fils), total_fils: num(o.total_fils), received_value_fils: num(o.received_value_fils), paid_fils: num(o.paid_fils), version: num(o.version) }) as unknown as PurchaseOrder); },
    async lines(orderId) { ctx.me(); return (await rows('purchase_line_v', (q) => q.eq('order_id', orderId))).map((l) => ({ ...l, qty: num(l.qty), unit_cost_fils: num(l.unit_cost_fils), received: num(l.received) }) as unknown as PurchaseLine); },
    async payments(orderId) { ctx.me(); return (await rows('supplier_payment_v', (q) => q.eq('order_id', orderId).order('paid_on'))).map((p) => ({ ...p, amount_fils: num(p.amount_fils) }) as unknown as SupplierPayment); },
    async variants() {
      ctx.me(); const [v, p] = await Promise.all([rows('shop_variant_v', (q) => q.order('sku')), rows('shop_product_v')]);
      return v.filter((x) => x.active !== false).map((x) => ({ id: x.id as string, sku: x.sku as string, product: String(p.find((y) => y.id === x.product_id)?.name_en ?? ''), cost_fils: x.cost_fils === null || x.cost_fils === undefined ? null : num(x.cost_fils) }));
    },
    async saveOrder(id, input, version) { return ctx.write(() => ctx.rpc<string>('po_save', { p_id: id, p: { ...input, ...(version !== undefined ? { version } : {}) } })); },
    async setStatus(id, to, version) { await ctx.write(() => ctx.rpc('po_set_status', { p_id: id, p_to: to, p_version: version })); },
    async receive(id, lines) { await ctx.write(() => ctx.rpc('po_receive', { p_id: id, p_lines: lines })); },
    async pay(id, amount, method, ref, paidOn) { await ctx.write(() => ctx.rpc('po_pay', { p_id: id, p_amount: amount, p_method: method, p_ref: ref, p_paid_on: paidOn ?? null })); },
  };
}

export function makeSupabaseAccounting(ctx: SbCtx): AccountingApi {
  const sb = ctx.sb; const rows = <T = R>(table: string, f: (q: ReturnType<typeof sb.from>) => ReturnType<typeof sb.from> = (q) => q) => ctx.q<T[]>(f(sb.from(table).select('*')));
  return {
    async me() { ctx.me(); return { canRead: ctx.can('accounting', 'read'), canPost: ctx.can('accounting', 'post'), canAdmin: ctx.can('accounting', 'admin') }; },
    async accounts() { ctx.me(); return rows<LedgerAccount>('ledger_account_v', (q) => q.order('code')); },
    async saveAccount(id, patch) { return ctx.write(() => ctx.rpc<string>('ledger_account_save', { p_id: id, p: patch })); },
    async entries() { ctx.me(); return rows<JournalEntry>('journal_entry_v', (q) => q.order('entry_date', { ascending: false }).limit(500)); },
    async entryLines(entryId) { ctx.me(); return (await rows('journal_line_v', (q) => q.eq('entry_id', entryId))).map((l) => ({ ...l, debit_fils: num(l.debit_fils), credit_fils: num(l.credit_fils) }) as unknown as JournalLine); },
    async postJournal(date, memo, lines) { return ctx.write(() => ctx.rpc<string>('journal_post', { p_date: date, p_memo: memo, p_lines: lines })); },
    async reverse(id, date, memo) { return ctx.write(() => ctx.rpc<string>('journal_reverse', { p_id: id, p_date: date ?? null, p_memo: memo ?? '' })); },
    async lockedUntil() { ctx.me(); const r = await ctx.q<R | null>(sb.from('accounting_setting_v').select('*').maybeSingle()); return (r?.locked_until as string | null) ?? null; },
    async lock(date) { await ctx.write(() => ctx.rpc('accounting_lock', { p_date: date })); },
    async trialBalance(asOf) { ctx.me(); return ctx.rpc<TrialRow[]>('trial_balance', { p_asof: asOf }); },
    async profitAndLoss(from, to) { ctx.me(); return ctx.rpc<ProfitLoss>('profit_and_loss', { p_from: from, p_to: to }); },
    async balanceSheet(asOf) { ctx.me(); return ctx.rpc<BalanceSheet>('balance_sheet', { p_asof: asOf }); },
    async vatSummary(from, to) { ctx.me(); return ctx.rpc<VatSummary>('vat_summary', { p_from: from, p_to: to }); },
    async ledger(accountId, from, to) { ctx.me(); return ctx.rpc<LedgerView>('general_ledger', { p_account: accountId, p_from: from, p_to: to }); },
  };
}

export function makeSupabaseManufacturing(ctx: SbCtx): ManufacturingApi {
  const sb = ctx.sb; const rows = <T = R>(table: string, f: (q: ReturnType<typeof sb.from>) => ReturnType<typeof sb.from> = (q) => q) => ctx.q<T[]>(f(sb.from(table).select('*')));
  return {
    async me() { ctx.me(); return { canRead: ctx.can('manufacturing', 'read'), canCreate: ctx.can('manufacturing', 'create'), canEdit: ctx.can('manufacturing', 'edit'), canComplete: ctx.can('manufacturing', 'complete') }; },
    async boms() { ctx.me(); return (await rows('bom_v')).map((b) => ({ ...b, yield_qty: num(b.yield_qty), version: num(b.version) }) as unknown as Bom); },
    async bomLines(bomId) { ctx.me(); return (await rows('bom_line_v', (q) => q.eq('bom_id', bomId))).map((l) => ({ ...l, qty: num(l.qty) }) as unknown as BomLine); },
    async saveBom(id, input, version) { return ctx.write(() => ctx.rpc<string>('bom_save', { p_id: id, p: { ...input, ...(version !== undefined ? { version } : {}) } })); },
    async orders() { ctx.me(); return (await rows('production_order_v', (q) => q.order('number', { ascending: false }))).map((o) => ({ ...o, runs: num(o.runs), produced_qty: num(o.produced_qty), cost_fils: num(o.cost_fils), version: num(o.version) }) as unknown as ProductionOrder); },
    async saveOrder(id, input) { return ctx.write(() => ctx.rpc<string>('production_save', { p_id: id, p: input })); },
    async setStatus(id, to, version) { await ctx.write(() => ctx.rpc('production_set_status', { p_id: id, p_to: to, p_version: version })); },
    async complete(id) { await ctx.write(() => ctx.rpc('production_complete', { p_id: id })); },
    async variants() {
      ctx.me(); const [v, p, inv] = await Promise.all([rows('shop_variant_v', (q) => q.order('sku')), rows('shop_product_v'), rows('inventory_v').catch(() => [] as R[])]);
      return v.filter((x) => x.active !== false).map((x) => { const i = inv.find((y) => y.variant_id === x.id); return { id: x.id as string, sku: x.sku as string, product: String(p.find((y) => y.id === x.product_id)?.name_en ?? ''), cost_fils: x.cost_fils === null || x.cost_fils === undefined ? null : num(x.cost_fils), free: i ? num(i.on_hand) - num(i.reserved) : 0 }; });
    },
  };
}
