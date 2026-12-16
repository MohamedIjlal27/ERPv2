import type { CreditNote, EsignApi, EsignRequest, EsignView, Subscription, Invoice, InvoiceLine, InvoicePayment, InvoicingApi, BankApi, BankCandidate, BankLine, BankSummary, AssetsApi, AccountingApi, FixedAsset, StockTransfer, Warehouse, WarehousesApi, WarehouseStockRow, BalanceSheet, Bom, BomLine, Campaign, MarketingApi, ManufacturingApi, Project, ProjectsApi, ProjectSummary, ProjectTask, ProductionOrder, TimeEntry, JournalEntry, JournalLine, LedgerAccount, LedgerView, ProfitLoss, PurchaseLine, PurchaseOrder, PurchasingApi, Supplier, SupplierPayment, TrialRow, VatSummary } from '../booksTypes';
import type { SbCtx } from './ctx';

type R = Record<string, unknown>;
const num = (x: unknown) => Number(x ?? 0);

export function makeSqlPurchasing(ctx: SbCtx): PurchasingApi {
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

export function makeSqlAccounting(ctx: SbCtx): AccountingApi {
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

export function makeSqlManufacturing(ctx: SbCtx): ManufacturingApi {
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

export function makeSqlProjects(ctx: SbCtx): ProjectsApi {
  const sb = ctx.sb; const rows = <T = R>(table: string, f: (q: ReturnType<typeof sb.from>) => ReturnType<typeof sb.from> = (q) => q) => ctx.q<T[]>(f(sb.from(table).select('*')));
  return {
    async me() { ctx.me(); return { canRead: ctx.can('project', 'read'), canLog: ctx.can('project', 'log'), canCreate: ctx.can('project', 'create'), canEdit: ctx.can('project', 'edit'), canViewAll: ctx.can('project', 'view_all') }; },
    async projects() { ctx.me(); return (await rows('project_v', (q) => q.order('code', { ascending: false }))).map((p) => ({ ...p, budget_minutes: p.budget_minutes === null ? null : num(p.budget_minutes), hourly_rate_fils: p.hourly_rate_fils === null || p.hourly_rate_fils === undefined ? null : num(p.hourly_rate_fils), version: num(p.version) }) as unknown as Project); },
    async saveProject(id, patch, version) { return ctx.write(() => ctx.rpc<string>('project_save', { p_id: id, p: { ...patch, ...(version !== undefined ? { version } : {}) } })); },
    async tasks(projectId) { ctx.me(); return (await rows('project_task_v', (q) => q.eq('project_id', projectId).order('created_at'))).map((t) => ({ ...t, estimate_minutes: t.estimate_minutes === null ? null : num(t.estimate_minutes) }) as unknown as ProjectTask); },
    async saveTask(id, patch) { return ctx.write(() => ctx.rpc<string>('task_save', { p_id: id, p: patch })); },
    async deleteTask(id) { await ctx.write(() => ctx.rpc('task_delete', { p_id: id })); },
    async setTaskStatus(id, status) { await ctx.write(() => ctx.rpc('task_set_status', { p_id: id, p_status: status })); },
    async time(projectId) { ctx.me(); return (await rows('time_entry_v', (q) => q.eq('project_id', projectId).order('work_date', { ascending: false }))).map((e) => ({ ...e, minutes: num(e.minutes) }) as unknown as TimeEntry); },
    async logTime(projectId, taskId, date, minutes, note, billable) { return ctx.write(() => ctx.rpc<string>('time_log', { p_project: projectId, p_task: taskId, p_date: date, p_minutes: minutes, p_note: note, p_billable: billable })); },
    async deleteTime(id) { await ctx.write(() => ctx.rpc('time_delete', { p_id: id })); },
    async summary(projectId) { ctx.me(); const s = await ctx.rpc<R>('project_summary', { p_project: projectId }); return { minutes: num(s.minutes), billable_minutes: num(s.billable_minutes), budget_minutes: s.budget_minutes === null ? null : num(s.budget_minutes), tasks: num(s.tasks), tasks_done: num(s.tasks_done), billable_fils: s.billable_fils === null || s.billable_fils === undefined ? null : num(s.billable_fils), by_person: ((s.by_person as { user_id: string; minutes: number }[]) ?? []).map((x) => ({ user_id: x.user_id, minutes: num(x.minutes) })) }; },
  };
}

export function makeSqlMarketing(ctx: SbCtx): MarketingApi {
  const sb = ctx.sb;
  return {
    async me() { ctx.me(); return { canRead: ctx.can('campaign', 'read'), canCreate: ctx.can('campaign', 'create'), canEdit: ctx.can('campaign', 'edit'), canSend: ctx.can('campaign', 'send') }; },
    async campaigns() { ctx.me(); return (await ctx.q<R[]>(sb.from('campaign_v').select('*').order('created_at', { ascending: false }))).map((c) => ({ ...c, recipients: num(c.recipients), skipped: num(c.skipped), unsubscribed: num(c.unsubscribed), version: num(c.version) }) as unknown as Campaign); },
    async saveCampaign(id, patch) { return ctx.write(() => ctx.rpc<string>('campaign_save', { p_id: id, p: patch })); },
    async audience(id) { ctx.me(); const a = await ctx.rpc<R>('campaign_audience', { p_id: id }); return { eligible: num(a.eligible), not_eligible: num(a.not_eligible) }; },
    async launch(id) { return ctx.write(() => ctx.rpc<number>('campaign_launch', { p_id: id })); },
    async cancel(id) { await ctx.write(() => ctx.rpc('campaign_cancel', { p_id: id })); },
    async unsubscribe(token) { await ctx.rpc('marketing_unsubscribe', { p_token: token }); },
  };
}

export function makeSqlWarehouses(ctx: SbCtx): WarehousesApi {
  const sb = ctx.sb; const rows = <T = R>(table: string, f: (q: ReturnType<typeof sb.from>) => ReturnType<typeof sb.from> = (q) => q) => ctx.q<T[]>(f(sb.from(table).select('*')));
  return {
    async me() { ctx.me(); const edit = ctx.can('shop_inventory', 'edit'); return { canRead: edit || ctx.can('shop_inventory', 'read') || ctx.can('shop_catalog', 'read'), canEdit: edit }; },
    async warehouses() { ctx.me(); return rows<Warehouse>('warehouse_v', (q) => q.order('code')); },
    async sellWarehouse() { ctx.me(); return (await ctx.rpc<string | null>('shop_sell_warehouse', {})) ?? null; },
    async setSellWarehouse(id) { await ctx.write(() => ctx.rpc('shop_set_sell_warehouse', { p_warehouse: id })); },
    async saveWarehouse(id, patch) { return ctx.write(() => ctx.rpc<string>('warehouse_save', { p_id: id, p: patch })); },
    async stock(variantId) { ctx.me(); return (await ctx.rpc<R[]>('warehouse_stock', { p_variant: variantId ?? null })).map((r) => ({ warehouse_id: r.warehouse_id as string, variant_id: r.variant_id as string, qty: num(r.qty) }) as WarehouseStockRow); },
    async transfers() {
      ctx.me(); const [t, l] = await Promise.all([rows('stock_transfer_v', (q) => q.order('number', { ascending: false }).limit(200)), rows('stock_transfer_line_v')]);
      return t.map((x) => ({ id: x.id as string, number: x.number as string, from_id: x.from_id as string, to_id: x.to_id as string, note: x.note as string, at: x.at as string, lines: l.filter((y) => y.transfer_id === x.id).map((y) => ({ variant_id: y.variant_id as string, qty: num(y.qty) })) }) as StockTransfer);
    },
    async transfer(input) { return ctx.write(() => ctx.rpc<string>('stock_transfer_create', { p: input })); },
    async variants() {
      ctx.me(); const [v, p, inv] = await Promise.all([rows('shop_variant_v', (q) => q.order('sku')), rows('shop_product_v'), rows('inventory_v')]);
      return v.filter((x) => x.active !== false).map((x) => ({ id: x.id as string, sku: x.sku as string, product: String(p.find((y) => y.id === x.product_id)?.name_en ?? ''), on_hand: num(inv.find((y) => y.variant_id === x.id)?.on_hand) }));
    },
  };
}

export function makeSqlAssets(ctx: SbCtx): AssetsApi {
  const sb = ctx.sb;
  return {
    async me() { ctx.me(); return { canRead: ctx.can('accounting', 'read'), canPost: ctx.can('accounting', 'post') }; },
    async assets() { ctx.me(); return (await ctx.q<R[]>(sb.from('fixed_asset_v').select('*').order('number'))).map((a) => ({ ...a, cost_fils: num(a.cost_fils), salvage_fils: num(a.salvage_fils), life_months: num(a.life_months), proceeds_fils: a.proceeds_fils === null ? null : num(a.proceeds_fils), accumulated_fils: num(a.accumulated_fils) }) as unknown as FixedAsset); },
    async register(input) { return ctx.write(() => ctx.rpc<string>('asset_register', { p: input })); },
    async update(id, patch) { await ctx.write(() => ctx.rpc('asset_update', { p_id: id, p: patch })); },
    async depreciate(month) { return ctx.write(() => ctx.rpc<number>('asset_depreciate', { p_month: month })); },
    async dispose(id, on, proceeds, to) { await ctx.write(() => ctx.rpc('asset_dispose', { p_id: id, p_on: on, p_proceeds: proceeds, p_to: to })); },
  };
}

export function makeSqlBank(ctx: SbCtx): BankApi {
  const sb = ctx.sb;
  return {
    async me() { ctx.me(); return { canRead: ctx.can('accounting', 'read'), canPost: ctx.can('accounting', 'post') }; },
    async lines() { ctx.me(); return (await ctx.q<R[]>(sb.from('bank_line_v').select('*').order('line_date', { ascending: false }).limit(1000))).map((b) => ({ ...b, amount_fils: num(b.amount_fils) }) as unknown as BankLine); },
    async import(rows) { return ctx.write(() => ctx.rpc<{ added: number; skipped: number }>('bank_import', { p_lines: rows })); },
    async candidates(lineId) { ctx.me(); return (await ctx.rpc<R[]>('bank_candidates', { p_line: lineId })).map((c) => ({ ...c, net_fils: num(c.net_fils) }) as unknown as BankCandidate); },
    async match(lineId, jl) { await ctx.write(() => ctx.rpc('bank_match', { p_line: lineId, p_journal_line: jl })); },
    async unmatch(lineId) { await ctx.write(() => ctx.rpc('bank_unmatch', { p_line: lineId })); },
    async ignore(lineId) { await ctx.write(() => ctx.rpc('bank_ignore', { p_line: lineId })); },
    async autoMatch() { return ctx.write(() => ctx.rpc<number>('bank_auto_match', {})); },
    async book(lineId, accountId, memo = '') { return ctx.write(() => ctx.rpc<string>('bank_book', { p_line: lineId, p_account: accountId, p_memo: memo })); },
    async summary(asOf) { ctx.me(); const r = await ctx.rpc<BankSummary>('bank_reconciliation', { p_asof: asOf }); return { ...r, ledger_balance_fils: num(r.ledger_balance_fils), statement_total_fils: num(r.statement_total_fils), unmatched_statement_fils: num(r.unmatched_statement_fils), unmatched_ledger_fils: num(r.unmatched_ledger_fils) }; },
  };
}

export function makeSqlInvoicing(ctx: SbCtx): InvoicingApi {
  const sb = ctx.sb; const rows = <T = R>(table: string, f: (q: ReturnType<typeof sb.from>) => ReturnType<typeof sb.from> = (q) => q) => ctx.q<T[]>(f(sb.from(table).select('*')));
  return {
    async me() { ctx.me(); return { canRead: ctx.can('invoice', 'read'), canCreate: ctx.can('invoice', 'create'), canEdit: ctx.can('invoice', 'edit'), canIssue: ctx.can('invoice', 'issue'), canPay: ctx.can('invoice', 'pay') }; },
    async invoices() { ctx.me(); return (await rows('invoice_v', (q) => q.order('created_at', { ascending: false }).limit(500))).map((i) => ({ ...i, subtotal_fils: num(i.subtotal_fils), vat_fils: num(i.vat_fils), total_fils: num(i.total_fils), paid_fils: num(i.paid_fils), credited_fils: num(i.credited_fils), version: num(i.version) }) as unknown as Invoice); },
    async lines(id) { ctx.me(); return (await rows('invoice_line_v', (q) => q.eq('invoice_id', id))).map((l) => ({ ...l, qty: num(l.qty), unit_price_fils: num(l.unit_price_fils), discount_bp: num(l.discount_bp), line_net_fils: num(l.line_net_fils) }) as unknown as InvoiceLine); },
    async payments(id) { ctx.me(); return (await rows('invoice_payment_v', (q) => q.eq('invoice_id', id).order('paid_on'))).map((p) => ({ ...p, amount_fils: num(p.amount_fils) }) as unknown as InvoicePayment); },
    async save(id, input, version) { return ctx.write(() => ctx.rpc<string>('invoice_save', { p_id: id, p: input, p_version: version ?? null })); },
    async fromQuote(quoteId) { return ctx.write(() => ctx.rpc<string>('invoice_from_quote', { p_quote: quoteId })); },
    async remove(id) { await ctx.write(() => ctx.rpc('invoice_delete', { p_id: id })); },
    async issue(id, version) { return ctx.write(() => ctx.rpc<string>('invoice_issue', { p_id: id, p_version: version ?? null })); },
    async pay(id, amount, method, ref = '', paidOn) { await ctx.write(() => ctx.rpc('invoice_pay', { p_id: id, p_amount: amount, p_method: method, p_ref: ref, p_paid_on: paidOn ?? null })); },
    async void(id, reason) { await ctx.write(() => ctx.rpc('invoice_void', { p_id: id, p_reason: reason })); },
    async subscriptions() { ctx.me(); return (await rows('subscription_v', (q) => q.order('next_run'))).map((s) => ({ ...s, runs: num(s.runs), version: num(s.version) }) as unknown as Subscription); },
    async saveSubscription(id, input, version) { return ctx.write(() => ctx.rpc<string>('subscription_save', { p_id: id, p: input, p_version: version ?? null })); },
    async setSubscriptionStatus(id, status) { await ctx.write(() => ctx.rpc('subscription_set_status', { p_id: id, p_status: status })); },
    async runSubscriptions(asOf) { return num(await ctx.write(() => ctx.rpc<number>('subscription_run', { p_asof: asOf ?? null }))); },
    async creditNotes(id) { ctx.me(); return (await rows('credit_note_v', (q) => q.eq('invoice_id', id).order('issued_on'))).map((c) => ({ ...c, net_fils: num(c.net_fils), vat_fils: num(c.vat_fils), total_fils: num(c.total_fils) }) as unknown as CreditNote); },
    async createCreditNote(id, net, reason) { return ctx.write(() => ctx.rpc<string>('credit_note_create', { p_invoice: id, p_net: net, p_reason: reason })); },
    async setEmail(id, email) { await ctx.write(() => ctx.rpc('invoice_set_email', { p_id: id, p_email: email })); },
    async remind(asOf) { return num(await ctx.write(() => ctx.rpc<number>('invoice_remind', { p_asof: asOf ?? null }))); },
    async customers() { ctx.me(); return (await rows('account_v', (q) => q.order('name'))).map((a) => ({ id: a.id as string, name: a.name as string, trn: (a.trn as string | null) ?? '' })); },
    async acceptedQuotes() {
      ctx.me(); const [q, a, i] = await Promise.all([rows('quote_v', (x) => x.eq('status', 'accepted')), rows('account_v'), rows('invoice_v').catch(() => [] as R[])]);
      return q.map((x) => ({ id: x.id as string, number: x.number as string, account_name: String(a.find((y) => y.id === x.account_id)?.name ?? ''), grand_total: num(x.grand_total), invoiced: i.some((y) => y.quote_id === x.id && y.status !== 'void') }));
    },
  };
}

export function makeSqlEsign(ctx: SbCtx): EsignApi {
  const sb = ctx.sb;
  return {
    async me() { ctx.me(); return { canRead: ctx.can('esign', 'read'), canCreate: ctx.can('esign', 'create') }; },
    async requests() { ctx.me(); return ctx.q<EsignRequest[]>(sb.from('esign_request_v').select('*').order('created_at', { ascending: false }).limit(300)); },
    async create(input) { return ctx.write(() => ctx.rpc<string>('esign_request_create', { p: input })); },
    async cancel(id) { await ctx.write(() => ctx.rpc('esign_request_cancel', { p_id: id })); },
    async view(token) { return ctx.rpc<EsignView>('esign_view', { p_token: token }); },
    async sign(token, name, agree) { await ctx.rpc('esign_sign', { p_token: token, p_name: name, p_agree: agree }); },
    async decline(token, reason) { await ctx.rpc('esign_decline', { p_token: token, p_reason: reason }); },
    async quotes() { ctx.me(); const [q, a] = await Promise.all([ctx.q<R[]>(sb.from('quote_v').select('*').order('number', { ascending: false }).limit(200)), ctx.q<R[]>(sb.from('account_v').select('*')).catch(() => [] as R[])]); return q.map((x) => ({ id: x.id as string, number: x.number as string, account_name: String(a.find((y) => y.id === x.account_id)?.name ?? '') })); },
  };
}
