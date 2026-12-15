/** Saved views, forecast overrides, CRM email, shopper wishlist and reviews, warehouse reorder, push alerts and server-side helpers (card scan, quote PDF). */
export interface SavedViewRow { id: string; object: string; name: string; config: Record<string, unknown>; shared: boolean; owner_id: string }
export interface ForecastAdjustmentRow { id: string; user_id: string; period: string; delta_fils: number; reason: string; by_user: string | null; at: string }
export interface ProductReviewRow { id: string; product_id: string; author: string; rating: number; title: string; body: string; verified: boolean; status: 'pending' | 'approved' | 'rejected'; note: string; created_at: string }
export interface PublicReviews { count: number; average: number | null; items: { author: string; rating: number; title: string; body: string; verified: boolean; at: string }[] }
export interface ProductRef { product_id: string; name_en: string; name_ar: string }
export interface ReorderRow { warehouse_id: string; variant_id: string; qty: number; reorder_at: number; sku: string }
export interface PickLine { sku: string; name: string; warehouse: string; qty: number }
export interface ScannedCard { first_name: string; last_name: string; company_name: string; title: string; email: string; mobile: string; website: string }
export interface SystemCheckRow { name: string; ok: boolean; n: number; detail: string }
export interface ExtrasApi {
  /** administrators: things that should never be true and queues that are stuck */
  systemCheck(): Promise<SystemCheckRow[]>;
  savedViews(object: string): Promise<SavedViewRow[]>;
  saveView(v: { object: string; name: string; config: Record<string, unknown>; shared?: boolean }): Promise<string>;
  deleteView(id: string): Promise<void>;
  forecastAdjustments(period: string): Promise<ForecastAdjustmentRow[]>;
  forecastAdjust(userId: string, period: string, deltaFils: number, reason: string): Promise<string>;
  forecastAdjusted(period: string): Promise<{ user_id: string; delta_fils: number; changes: number }[]>;
  sendEmail(type: 'lead' | 'contact' | 'account' | 'opportunity', id: string, to: string, subject: string, body: string): Promise<string>;
  wishlist(): Promise<ProductRef[]>; toggleWishlist(productId: string): Promise<boolean>;
  recent(): Promise<ProductRef[]>; addRecent(productId: string): Promise<void>;
  addReview(productId: string, rating: number, title: string, body: string): Promise<string>;
  reviews(): Promise<ProductReviewRow[]>; moderateReview(id: string, status: 'approved' | 'rejected', note?: string): Promise<void>;
  publicReviews(shop: string, productId: string): Promise<PublicReviews>;
  runAbandonedCarts(): Promise<number>;
  setReorder(warehouseId: string, variantId: string, reorderAt: number): Promise<void>; reorderList(): Promise<ReorderRow[]>;
  pickList(orderId: string): Promise<PickLine[]>;
  registerPush(token: string, platform: 'ios' | 'android' | 'web'): Promise<void>; unregisterPush(token: string): Promise<void>;
  setIntegrationLive(provider: string, live: boolean): Promise<void>;
  /** demo only: pretend a provider posted an email to your logging address (the real server endpoint needs the provider's secret) */
  simulateInbound(from: string, subject: string, body: string): Promise<'matched' | 'unmatched'>;
  scanCard(input: { text?: string; image_base64?: string; mime?: string }): Promise<ScannedCard>;
  quotePdf(id: string): Promise<{ filename: string; mime: string; base64: string }>;
}
