import type { Category, CartLine, DeliveryMethod, Emirate, OrderStatus, PaymentStatus, Pricing, Product, Promo, Variant, Zone } from '@/core/commerce';

export type ShopProduct = Product & { variants: Variant[] };
export interface StoreCatalog { store_name: string; categories: Category[]; products: ShopProduct[]; zones: Zone[] }
export interface CheckoutInput { lines: CartLine[]; code?: string; idempotency_key: string; customer: { name: string; email: string; phone?: string; marketing_consent?: boolean }; ship_to: { emirate: Emirate; area?: string; line1: string; phone?: string }; /** standard (default) or express where the zone offers it */ method?: DeliveryMethod; /** online (default, hosted payment page) or cod (cash on delivery, where the zone offers it) */ payment_method?: 'online' | 'cod' }
export interface CheckoutResult { order_id: string; number: string; total_fils: number; payment_ref: string; repeat: boolean; /** the payment provider's own page, when the provider gives one (the demo provider page is /pay/<ref>) */ payment_url?: string; /** cash on delivery: the order is confirmed and nothing is paid online */ cod?: boolean }
export interface PublicOrder { number: string; status: OrderStatus; payment_status: PaymentStatus; subtotal_fils: number; discount_fils: number; shipping_fils: number; vat_fils: number; total_fils: number; lines: { name_en: string; name_ar: string; qty: number; line_net_fils: number }[]; tracking: { carrier: string; tracking: string } | null }
export interface HostedPayInfo { number: string; amount_fils: number; store_name: string; status: 'created' | 'succeeded' | 'failed' | 'mismatch' }
export interface ShopOrder { id: string; number: string; customer_id: string; status: OrderStatus; payment_status: PaymentStatus; subtotal_fils: number; discount_fils: number; shipping_fils: number; net_fils: number; vat_fils: number; total_fils: number; promo_code: string | null; zone_id: string | null; ship_to: { emirate?: Emirate; area?: string; line1?: string; phone?: string }; stock_state: 'reserved' | 'sold' | 'released'; refunded_fils: number; note: string; placed_at: string; paid_at: string | null; version: number; delivery_method?: DeliveryMethod; payment_method?: 'online' | 'cod'; cod_fee_fils?: number }
export interface ShopOrderLine { id: string; order_id: string; variant_id: string | null; sku: string; name_en: string; name_ar: string; qty: number; unit_price_fils: number; line_net_fils: number; taxable: boolean; restocked: number }
export interface OrderEvent { id: string; order_id: string; at: string; actor: string | null; kind: string; note: string }
export interface Fulfilment { order_id: string; carrier: string; tracking: string; shipped_at: string | null; delivered_at: string | null }
import type { PriceBook } from '@/core/commerce';
export type { PriceBook };
export interface ShopCustomer { id: string; name: string; email: string; phone: string; marketing_consent: boolean; crm_contact_id: string | null; anonymised_at: string | null; created_at: string; price_book_id?: string | null }
export interface CustomerProfile { id: string; name: string; email: string; phone: string; marketing_consent: boolean; shop: string; slug: string }
export interface CustomerOrder { id: string; number: string; status: string; payment_status: string; total_fils: number; refunded_fils: number; placed_at: string; carrier: string | null; tracking: string | null }
export interface CustomerOrderLine { sku: string; name_en: string; name_ar: string; qty: number; unit_price_fils: number; line_net_fils: number }
export interface CustomerAddress { id: string; label: string; emirate: string; area: string; line1: string; phone: string; is_default: boolean }
/** a shopper's own account: sign in by an emailed code, see their orders, keep addresses, erase themselves */
export interface CustomerAccountApi {
  requestCode(slug: string, email: string): Promise<void>;
  verifyCode(slug: string, email: string, code: string): Promise<CustomerProfile>;
  restore(): Promise<CustomerProfile | null>;
  signOut(): Promise<void>;
  profile(): Promise<CustomerProfile | null>;
  saveProfile(patch: { name?: string; phone?: string; marketing_consent?: boolean }): Promise<void>;
  orders(): Promise<CustomerOrder[]>;
  orderLines(orderId: string): Promise<CustomerOrderLine[]>;
  addresses(): Promise<CustomerAddress[]>;
  saveAddress(id: string | null, a: Partial<Omit<CustomerAddress, 'id'>>): Promise<string>;
  deleteAddress(id: string): Promise<void>;
  erase(): Promise<void>;
  /** the cart follows a signed-in shopper across visits and devices */
  cart(): Promise<{ lines: CartLine[]; code: string }>;
  saveCart(lines: CartLine[], code: string): Promise<void>;
}
export interface InventoryRow { variant_id: string; sku: string; product: string; on_hand: number; reserved: number; low_stock_at: number }
export interface StockMove { id: string; variant_id: string; delta: number; kind: 'receive' | 'sale' | 'return' | 'adjust'; ref: string; note: string; at: string }
export interface ShopSettings { slug: string; store_name: string; enabled: boolean; reservation_minutes: number }
export interface ShopReport { orders: number; revenue_net_fils: number; vat_fils: number; refunded_fils: number; by_day: { day: string; orders: number; net_fils: number }[]; by_product: { sku: string; name_en: string; qty: number; net_fils: number }[]; by_category: { category: string; qty: number; net_fils: number }[]; by_emirate: { emirate: string; orders: number; net_fils: number }[]; low_stock: { sku: string; available: number }[]; stock_value_cost_fils: number | null }
export interface ShopMe { canCatalog: boolean; canEditCatalog: boolean; canCost: boolean; canInventory: boolean; canOrders: boolean; canEditOrders: boolean; canRefund: boolean; canCustomers: boolean; canPromo: boolean; canReports: boolean; canSettings: boolean; linkEnabled: boolean }
export type ProductInput = Partial<Pick<Product, 'name_en' | 'name_ar' | 'description_en' | 'description_ar' | 'image_url' | 'tags' | 'tax_class' | 'status' | 'category_id'>> & { variants?: { id?: string; sku: string; price_fils: number; /** grams, for weight-tier delivery */ weight_g?: number; compare_at_fils?: number | null; cost_fils?: number | null; options?: Record<string, string>; active?: boolean }[] };

export interface ShopApi {
  // public storefront (no sign-in)
  catalog(slug: string): Promise<StoreCatalog>;
  quote(slug: string, lines: CartLine[], code: string, emirate: string, opts?: { method?: DeliveryMethod; cod?: boolean }): Promise<Pricing>;
  checkout(slug: string, input: CheckoutInput): Promise<CheckoutResult>;
  lookup(slug: string, number: string, email: string): Promise<PublicOrder>;
  hostedPay(ref: string): Promise<HostedPayInfo>;
  /** what the payment provider calls: the body is checked against its signature before anything changes */
  webhook(body: string, signature: string, ts: number): Promise<string>;
  /** demo only: plays the provider's hosted page ("pay" or "fail") */
  simulateProvider(ref: string, result: 'succeeded' | 'failed'): Promise<string>;
  // back office
  me(): Promise<ShopMe>;
  categories(): Promise<Category[]>;
  saveCategory(id: string | null, patch: Partial<Category>): Promise<string>;
  products(): Promise<ShopProduct[]>;
  saveProduct(id: string | null, patch: ProductInput, version?: number): Promise<string>;
  inventory(): Promise<InventoryRow[]>;
  stockMoves(variantId: string): Promise<StockMove[]>;
  adjustStock(variantId: string, delta: number, kind: 'receive' | 'adjust', note?: string): Promise<number>;
  promotions(): Promise<Promo[]>;
  savePromotion(id: string | null, patch: Partial<Promo>): Promise<string>;
  zones(): Promise<Zone[]>;
  saveZone(id: string | null, patch: Partial<Zone>): Promise<string>;
  settings(): Promise<ShopSettings>;
  saveSettings(patch: Partial<ShopSettings>): Promise<void>;
  orders(): Promise<ShopOrder[]>;
  orderLines(orderId: string): Promise<ShopOrderLine[]>;
  orderEvents(orderId: string): Promise<OrderEvent[]>;
  fulfilment(orderId: string): Promise<Fulfilment | null>;
  setStatus(id: string, to: OrderStatus, version: number, extra?: { carrier?: string; tracking?: string; note?: string }): Promise<void>;
  refund(id: string, restock: boolean, note: string): Promise<void>;
  /** an amount (incl. VAT) back to the customer, optionally putting some items back in stock; the order stays open until the whole total is refunded */
  refundPartial(id: string, amountFils: number, restock: { line_id: string; qty: number }[], note: string): Promise<void>;
  sweep(): Promise<number>;
  customers(): Promise<ShopCustomer[]>;
  priceBooks(): Promise<PriceBook[]>;
  priceBookEntries(bookId: string): Promise<{ variant_id: string; price_fils: number }[]>;
  savePriceBook(id: string | null, patch: Partial<Pick<PriceBook, 'name' | 'active' | 'starts_on' | 'ends_on' | 'note'>>, entries?: { variant_id: string; price_fils: number }[]): Promise<string>;
  deletePriceBook(id: string): Promise<void>;
  setCustomerBook(customerId: string, bookId: string | null): Promise<void>;
  /** shoppers' accounts (the demo and the Node server have them) */
  account?: CustomerAccountApi;
  exportCustomer(id: string): Promise<unknown>;
  anonymiseCustomer(id: string): Promise<void>;
  linkContact(customerId: string, contactId: string | null): Promise<void>;
  contactOrders(contactId: string): Promise<{ id: string; number: string; status: OrderStatus; total_fils: number; placed_at: string }[]>;
  report(from: string, to: string): Promise<ShopReport>;
}
