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
export type EntrySource = 'manual' | 'order' | 'refund' | 'receipt' | 'supplier_payment' | 'reversal' | 'payroll' | 'payroll_payment' | 'asset_purchase' | 'depreciation' | 'asset_disposal' | 'invoice' | 'invoice_payment' | 'credit_note';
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

export type ProjectStatus = 'planned' | 'active' | 'on_hold' | 'done' | 'cancelled';
export type TaskStatus = 'todo' | 'doing' | 'done';
export interface Project { id: string; code: string; name: string; account_id: string | null; owner_id: string | null; status: ProjectStatus; start_on: string | null; due_on: string | null; budget_minutes: number | null; hourly_rate_fils: number | null; note: string; version: number }
export interface ProjectTask { id: string; project_id: string; title: string; assignee_id: string | null; status: TaskStatus; due_on: string | null; estimate_minutes: number | null }
export interface TimeEntry { id: string; project_id: string; task_id: string | null; user_id: string; work_date: string; minutes: number; note: string; billable: boolean }
export interface ProjectSummary { minutes: number; billable_minutes: number; budget_minutes: number | null; tasks: number; tasks_done: number; billable_fils: number | null; by_person: { user_id: string; minutes: number }[] }
export type ProjectPatch = Partial<Pick<Project, 'name' | 'account_id' | 'owner_id' | 'status' | 'start_on' | 'due_on' | 'budget_minutes' | 'hourly_rate_fils' | 'note'>>;
export interface ProjectsMe { canRead: boolean; canLog: boolean; canCreate: boolean; canEdit: boolean; canViewAll: boolean }
/** Projects, tasks and time tracking. A person records their own time; the hourly rate and billable value are for people who manage projects. */
export interface ProjectsApi {
  me(): Promise<ProjectsMe>;
  projects(): Promise<Project[]>;
  saveProject(id: string | null, patch: ProjectPatch, version?: number): Promise<string>;
  tasks(projectId: string): Promise<ProjectTask[]>;
  saveTask(id: string | null, patch: Partial<Omit<ProjectTask, 'id'>> & { project_id?: string }): Promise<string>;
  deleteTask(id: string): Promise<void>;
  setTaskStatus(id: string, status: TaskStatus): Promise<void>;
  time(projectId: string): Promise<TimeEntry[]>;
  logTime(projectId: string, taskId: string | null, date: string, minutes: number, note: string, billable: boolean): Promise<string>;
  deleteTime(id: string): Promise<void>;
  summary(projectId: string): Promise<ProjectSummary>;
}

export type CampaignStatus = 'draft' | 'sent' | 'cancelled';
export interface Campaign { id: string; name: string; subject: string; body: string; audience: 'contacts' | 'leads' | 'both'; status: CampaignStatus; recipients: number; skipped: number; unsubscribed: number; sent_at: string | null; version: number }
export interface MarketingMe { canRead: boolean; canCreate: boolean; canEdit: boolean; canSend: boolean }
/** Email campaigns to people who have given marketing consent. Nobody without active consent is emailed; every email carries an unsubscribe link that works without signing in. */
export interface MarketingApi {
  me(): Promise<MarketingMe>;
  campaigns(): Promise<Campaign[]>;
  saveCampaign(id: string | null, patch: Partial<Pick<Campaign, 'name' | 'subject' | 'body' | 'audience'>>): Promise<string>;
  /** how many people the campaign would reach now, and how many it would not (no email, no consent, opted out) */
  audience(id: string): Promise<{ eligible: number; not_eligible: number }>;
  launch(id: string): Promise<number>;
  cancel(id: string): Promise<void>;
  /** the link in the email: no sign-in */
  unsubscribe(token: string): Promise<void>;
}

export interface Warehouse { id: string; code: string; name_en: string; name_ar: string; is_main: boolean; active: boolean }
export interface WarehouseStockRow { warehouse_id: string; variant_id: string; qty: number }
export interface StockTransfer { id: string; number: string; from_id: string; to_id: string; note: string; at: string; lines: { variant_id: string; qty: number }[] }
export interface WarehousesMe { canRead: boolean; canEdit: boolean }
/** Stock in several places. The company total stays in the inventory; the main warehouse holds whatever the other warehouses do not. */
export interface WarehousesApi {
  me(): Promise<WarehousesMe>;
  warehouses(): Promise<Warehouse[]>;
  saveWarehouse(id: string | null, patch: { code?: string; name_en?: string; name_ar?: string; active?: boolean }): Promise<string>;
  /** stock per warehouse and variant (all variants, or one) */
  stock(variantId?: string): Promise<WarehouseStockRow[]>;
  transfers(): Promise<StockTransfer[]>;
  /** moves stock now and keeps a numbered record */
  transfer(input: { from_id: string; to_id: string; note?: string; lines: { variant_id: string; qty: number }[] }): Promise<string>;
  /** the warehouse online sales draw from (null: the main one) */
  sellWarehouse(): Promise<string | null>;
  setSellWarehouse(id: string | null): Promise<void>;
  /** variants for the pickers, with the company total on hand */
  variants(): Promise<{ id: string; sku: string; product: string; on_hand: number }[]>;
}

export interface FixedAsset { id: string; number: string; name: string; cost_fils: number; salvage_fils: number; purchased_on: string; life_months: number; status: 'active' | 'disposed'; disposed_on: string | null; proceeds_fils: number | null; note: string; accumulated_fils: number }
export interface AssetInput { name: string; cost_fils: number; salvage_fils?: number; purchased_on: string; life_months: number; paid_from?: 'bank' | 'cash' | 'payable' | 'none'; vat_fils?: number; note?: string }
/** Fixed assets: a register with straight-line depreciation by month, posted to the ledger. Rights come from accounting (read to see, post to change). */
export interface AssetsApi {
  me(): Promise<{ canRead: boolean; canPost: boolean }>;
  assets(): Promise<FixedAsset[]>;
  register(input: AssetInput): Promise<string>;
  update(id: string, patch: { name?: string; note?: string }): Promise<void>;
  /** books every month not yet booked up to and including this one; returns how many months were booked */
  depreciate(month: string): Promise<number>;
  dispose(id: string, on: string, proceedsFils: number, to: 'bank' | 'cash'): Promise<void>;
}

export interface BankLine { id: string; line_date: string; description: string; reference: string; amount_fils: number; status: 'unmatched' | 'matched' | 'ignored'; journal_line_id: string | null }
export interface BankCandidate { journal_line_id: string; entry_id: string; number: string; entry_date: string; memo: string; net_fils: number }
export interface BankSummary { as_of: string; ledger_balance_fils: number; statement_total_fils: number; unmatched_statement_fils: number; unmatched_statement_count: number; unmatched_ledger_fils: number; unmatched_ledger_count: number; reconciled: boolean }
/** Bank reconciliation: statement lines are matched to ledger lines on the bank account. Rights come from accounting (read to see, post to change). Positive means money in. */
export interface BankApi {
  me(): Promise<{ canRead: boolean; canPost: boolean }>;
  lines(): Promise<BankLine[]>;
  /** adds the lines that are not there yet (same date, amount and text) */
  import(rows: { date: string; description: string; reference: string; amount_fils: number }[]): Promise<{ added: number; skipped: number }>;
  candidates(lineId: string): Promise<BankCandidate[]>;
  match(lineId: string, journalLineId: string): Promise<void>;
  unmatch(lineId: string): Promise<void>;
  ignore(lineId: string): Promise<void>;
  /** pairs every statement line that has exactly one ledger line of the same amount within 5 days; returns how many */
  autoMatch(): Promise<number>;
  /** books the other side of a line (a bank charge, interest) against an account and matches it */
  book(lineId: string, accountId: string, memo?: string): Promise<string>;
  summary(asOf: string): Promise<BankSummary>;
}

export type InvoiceStatus = 'draft' | 'issued' | 'paid' | 'void';
export interface Invoice { id: string; number: string | null; status: InvoiceStatus; account_id: string | null; quote_id: string | null; customer_name: string; customer_trn: string; customer_address: string; issue_date: string | null; due_date: string | null; subtotal_fils: number; vat_fils: number; total_fils: number; paid_fils: number; notes: string; voided_reason: string | null; subscription_id?: string | null; customer_email?: string; credited_fils?: number; version: number }
export interface InvoiceLine { id: string; invoice_id: string; description: string; qty: number; unit_price_fils: number; discount_bp: number; line_net_fils: number }
export interface InvoicePayment { id: string; invoice_id: string; amount_fils: number; method: 'bank' | 'cash' | 'card' | 'cheque'; ref: string; paid_on: string }
export interface InvoiceInput { account_id?: string | null; customer_name?: string; customer_trn?: string; customer_address?: string; due_date?: string | null; notes?: string; lines?: { description: string; qty: number; unit_price_fils: number; discount_bp?: number }[] }
/** Customer invoices (tax invoices, 5% VAT): draft, issue with a number and the ledger entry, take receipts, void. Needs the company TRN to issue. */
export interface InvoicingApi {
  me(): Promise<{ canRead: boolean; canCreate: boolean; canEdit: boolean; canIssue: boolean; canPay: boolean }>;
  invoices(): Promise<Invoice[]>;
  lines(invoiceId: string): Promise<InvoiceLine[]>;
  payments(invoiceId: string): Promise<InvoicePayment[]>;
  save(id: string | null, input: InvoiceInput, version?: number): Promise<string>;
  /** a draft from an accepted CRM quote; one live invoice per quote */
  fromQuote(quoteId: string): Promise<string>;
  remove(id: string): Promise<void>;
  /** gives the invoice its number and books it; returns the number */
  issue(id: string, version?: number): Promise<string>;
  pay(id: string, amountFils: number, method: InvoicePayment['method'], ref?: string, paidOn?: string): Promise<void>;
  void(id: string, reason: string): Promise<void>;
  /** for the pickers: customers and accepted quotes the person can see */
  customers(): Promise<{ id: string; name: string; trn: string }[]>;
  /** credit notes: a partial or full credit (amount before VAT) against an issued or paid invoice */
  creditNotes(invoiceId: string): Promise<CreditNote[]>;
  createCreditNote(invoiceId: string, netFils: number, reason: string): Promise<string>;
  /** where overdue reminders go */
  setEmail(invoiceId: string, email: string): Promise<void>;
  /** queues a reminder email for each overdue invoice that has an email, at most weekly; returns how many */
  remind(asOf?: string): Promise<number>;
  /** recurring invoices: the same lines every month, quarter or year */
  subscriptions(): Promise<Subscription[]>;
  saveSubscription(id: string | null, input: SubscriptionInput, version?: number): Promise<string>;
  setSubscriptionStatus(id: string, status: Subscription['status']): Promise<void>;
  /** makes one invoice per due period up to the date (default today); returns how many */
  runSubscriptions(asOf?: string): Promise<number>;
  acceptedQuotes(): Promise<{ id: string; number: string; account_name: string; grand_total: number; invoiced: boolean }[]>;
}

export interface Subscription { id: string; account_id: string | null; customer_name: string; customer_trn: string; lines: NonNullable<InvoiceInput['lines']>; period: 'monthly' | 'quarterly' | 'yearly'; next_run: string; end_date: string | null; auto_issue: boolean; status: 'active' | 'paused' | 'ended'; runs: number; notes: string; version: number }
export interface SubscriptionInput { account_id?: string | null; customer_name?: string; customer_trn?: string; lines?: NonNullable<InvoiceInput['lines']>; period?: Subscription['period']; next_run?: string; end_date?: string | null; auto_issue?: boolean; notes?: string }

export interface EsignRequest { id: string; kind: 'quote' | 'document'; quote_id: string | null; title: string; body: string; body_sha256: string; signer_name: string; signer_email: string; token: string; status: 'pending' | 'signed' | 'declined' | 'cancelled'; expires_at: string; signed_name: string | null; signed_at: string | null; decline_reason: string | null; created_at: string; expired: boolean }
export interface EsignView { title: string; body: string; sha256: string; signer_name: string; status: 'pending' | 'signed' | 'declined' | 'cancelled' | 'expired'; signed_name: string | null; signed_at: string | null; expires_at: string; company: string }
export interface EsignInput { kind: 'quote' | 'document'; quote_id?: string; title?: string; body?: string; signer_name: string; signer_email: string; days?: number }
/** Simple electronic signature through a private link: no sign-in for the signer. Whether it binds in a given case needs a lawyer's view. */
export interface EsignApi {
  me(): Promise<{ canRead: boolean; canCreate: boolean }>;
  requests(): Promise<EsignRequest[]>;
  create(input: EsignInput): Promise<string>;
  cancel(id: string): Promise<void>;
  /** the signer's side: by token only */
  view(token: string): Promise<EsignView>;
  sign(token: string, typedName: string, agree: boolean): Promise<void>;
  decline(token: string, reason: string): Promise<void>;
  /** quotes the person can pick */
  quotes(): Promise<{ id: string; number: string; account_name: string }[]>;
}
export interface CreditNote { id: string; invoice_id: string; number: string; net_fils: number; vat_fils: number; total_fils: number; reason: string; issued_on: string }
