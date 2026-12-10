export type PoStatus = 'draft' | 'sent' | 'partial' | 'received' | 'cancelled';
export interface Supplier { id: string; name: string; trn: string; email: string; phone: string; address: string; payment_days: number; note: string; active: boolean; version: number }
export interface PurchaseOrder { id: string; number: string; supplier_id: string; status: PoStatus; expected_on: string | null; note: string; subtotal_fils: number; vat_fils: number; total_fils: number; received_value_fils: number; paid_fils: number; version: number; created_at: string }
export interface PurchaseLine { id: string; order_id: string; variant_id: string; sku: string; name: string; qty: number; unit_cost_fils: number; received: number }
export interface SupplierPayment { id: string; order_id: string; amount_fils: number; paid_on: string; method: 'bank' | 'cash' | 'cheque'; ref: string }
export interface PoLineInput { variant_id: string; qty: number; unit_cost_fils: number }
export interface PoInput { supplier_id?: string; expected_on?: string | null; note?: string; lines?: PoLineInput[] }
export interface PurchasingMe { canRead: boolean; canCreate: boolean; canEdit: boolean; canReceive: boolean; canPay: boolean }
/** Suppliers, purchase orders, receiving (adds to shop stock) and paying suppliers. */
export interface PurchasingApi {
  me(): Promise<PurchasingMe>;
  suppliers(): Promise<Supplier[]>;
  saveSupplier(id: string | null, patch: Partial<Omit<Supplier, 'id' | 'version'>>): Promise<string>;
  orders(): Promise<PurchaseOrder[]>;
  lines(orderId: string): Promise<PurchaseLine[]>;
  payments(orderId: string): Promise<SupplierPayment[]>;
  /** what can be ordered: every variant with its SKU, product name and last cost */
  variants(): Promise<{ id: string; sku: string; product: string; cost_fils: number | null }[]>;
  saveOrder(id: string | null, input: PoInput, version?: number): Promise<string>;
  setStatus(id: string, to: 'sent' | 'cancelled', version: number): Promise<void>;
  receive(id: string, lines: { line_id: string; qty: number }[]): Promise<void>;
  pay(id: string, amountFils: number, method: SupplierPayment['method'], ref: string, paidOn?: string): Promise<void>;
}

export type AccountType = 'asset' | 'liability' | 'equity' | 'income' | 'expense';
export interface LedgerAccount { id: string; code: string; name_en: string; name_ar: string; type: AccountType; system_key: string | null; active: boolean }
export type EntrySource = 'manual' | 'order' | 'refund' | 'receipt' | 'supplier_payment' | 'reversal';
export interface JournalEntry { id: string; number: string; entry_date: string; memo: string; source: EntrySource; source_id: string | null; reverses: string | null; created_at: string }
export interface JournalLine { id: string; entry_id: string; account_id: string; debit_fils: number; credit_fils: number; memo: string }
export interface JournalLineInput { account_id: string; debit_fils?: number; credit_fils?: number; memo?: string }
export interface TrialRow { id: string; code: string; name_en: string; name_ar: string; type: AccountType; debit_fils: number; credit_fils: number }
export interface Section { code: string; name_en: string; name_ar: string; amount_fils: number }
export interface ProfitLoss { income: Section[]; expenses: Section[]; income_fils: number; expenses_fils: number; profit_fils: number }
export interface BalanceSheet { assets: Section[]; liabilities: Section[]; equity: Section[]; assets_fils: number; liabilities_fils: number; equity_fils: number; earnings_fils: number; balanced: boolean }
export interface VatSummary { output_vat_fils: number; input_vat_fils: number; net_vat_fils: number; sales_fils: number; purchases_fils: number }
export interface LedgerView { account: { code: string; name_en: string; name_ar: string; type: AccountType }; opening_fils: number; lines: { entry_id: string; number: string; date: string; memo: string; line_memo: string; debit_fils: number; credit_fils: number }[] }
export interface AccountingMe { canRead: boolean; canPost: boolean; canAdmin: boolean }
/** A double-entry ledger. Shop sales and refunds, goods received and supplier payments post themselves; entries are never edited, only reversed. */
export interface AccountingApi {
  me(): Promise<AccountingMe>;
  accounts(): Promise<LedgerAccount[]>;
  saveAccount(id: string | null, patch: Partial<Pick<LedgerAccount, 'code' | 'name_en' | 'name_ar' | 'type' | 'active'>>): Promise<string>;
  entries(): Promise<JournalEntry[]>;
  entryLines(entryId: string): Promise<JournalLine[]>;
  postJournal(date: string, memo: string, lines: JournalLineInput[]): Promise<string>;
  reverse(id: string, date?: string, memo?: string): Promise<string>;
  lockedUntil(): Promise<string | null>;
  lock(date: string | null): Promise<void>;
  trialBalance(asOf: string): Promise<TrialRow[]>;
  profitAndLoss(from: string, to: string): Promise<ProfitLoss>;
  balanceSheet(asOf: string): Promise<BalanceSheet>;
  vatSummary(from: string, to: string): Promise<VatSummary>;
  ledger(accountId: string, from: string, to: string): Promise<LedgerView>;
}

export type MoStatus = 'draft' | 'released' | 'done' | 'cancelled';
export interface Bom { id: string; variant_id: string; yield_qty: number; note: string; active: boolean; version: number }
export interface BomLine { id: string; bom_id: string; variant_id: string; qty: number }
export interface ProductionOrder { id: string; number: string; bom_id: string; runs: number; status: MoStatus; planned_on: string | null; note: string; produced_qty: number; cost_fils: number; completed_at: string | null; version: number }
export interface BomInput { variant_id?: string; yield_qty?: number; note?: string; active?: boolean; lines?: { variant_id: string; qty: number }[] }
export interface ManufacturingMe { canRead: boolean; canCreate: boolean; canEdit: boolean; canComplete: boolean }
/** Bills of materials and production orders: finishing one takes the components out of stock and the made goods in. */
export interface ManufacturingApi {
  me(): Promise<ManufacturingMe>;
  boms(): Promise<Bom[]>;
  bomLines(bomId: string): Promise<BomLine[]>;
  saveBom(id: string | null, input: BomInput, version?: number): Promise<string>;
  orders(): Promise<ProductionOrder[]>;
  saveOrder(id: string | null, input: { bom_id?: string; runs?: number; planned_on?: string | null; note?: string }): Promise<string>;
  setStatus(id: string, to: 'released' | 'cancelled', version: number): Promise<void>;
  complete(id: string): Promise<void>;
  /** every variant with its SKU and product name (for the pickers) and how many are free to use now */
  variants(): Promise<{ id: string; sku: string; product: string; cost_fils: number | null; free: number }[]>;
}
