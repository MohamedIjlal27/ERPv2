import type { ExtrasApi, ForecastAdjustmentRow, PickLine, ProductRef, PublicReviews, ReorderRow, ProductReviewRow, SavedViewRow, ScannedCard } from '../extrasTypes';
import type { SbCtx } from './ctx';
import { ApiError } from '../types';

/** The back-end extras for the real database: only calls; every rule lives in the database functions and the Node server. */
export function makeSqlExtras(ctx: SbCtx): ExtrasApi {
  const sb = ctx.sb;
  return {
    async savedViews(object) { ctx.me(); return ctx.q<SavedViewRow[]>(sb.from('saved_view_v').select('id,object,name,config,shared,owner_id').eq('object', object).order('name')); },
    async saveView(v) { return ctx.write(() => ctx.rpc<string>('saved_view_save', { p: v })); },
    async deleteView(id) { await ctx.write(() => ctx.rpc('saved_view_delete', { p_id: id })); },
    async forecastAdjustments(period) { ctx.me(); return ctx.q<ForecastAdjustmentRow[]>(sb.from('forecast_adjustment_v').select('id,user_id,period,delta_fils,reason,by_user,at').eq('period', period).order('at', { ascending: false })); },
    async forecastAdjust(userId, period, delta, reason) { return ctx.write(() => ctx.rpc<string>('forecast_adjust', { p_user: userId, p_period: period, p_delta_fils: delta, p_reason: reason })); },
    async forecastAdjusted(period) { ctx.me(); return ctx.rpc('forecast_adjusted', { p_period: period }); },
    async sendEmail(type, id, to, subject, body) { return ctx.write(() => ctx.rpc<string>('crm_email_send', { p_type: type, p_id: id, p_to: to, p_subject: subject, p_body: body })); },
    async wishlist() { return ctx.rpc<ProductRef[]>('customer_wishlist_get'); },
    async toggleWishlist(id) { return ctx.rpc<boolean>('customer_wishlist_toggle', { p_product: id }); },
    async recent() { return ctx.rpc<ProductRef[]>('customer_recent_get'); },
    async addRecent(id) { await ctx.rpc('customer_recent_add', { p_product: id }); },
    async addReview(id, rating, title, body) { return ctx.rpc<string>('customer_review_add', { p_product: id, p_rating: rating, p_title: title, p_body: body }); },
    async reviews() { ctx.me(); return ctx.q<ProductReviewRow[]>(sb.from('shop_review_v').select('*').order('created_at', { ascending: false }).limit(200)); },
    async moderateReview(id, status, note = '') { await ctx.write(() => ctx.rpc('shop_review_moderate', { p_id: id, p_status: status, p_note: note })); },
    async publicReviews(shop, id) { return ctx.rpc<PublicReviews>('shop_public_reviews', { p_shop: shop, p_product: id }); },
    async runAbandonedCarts() { return ctx.write(() => ctx.rpc<number>('shop_abandoned_cart_run')); },
    async setReorder(w, v, n) { await ctx.write(() => ctx.rpc('warehouse_reorder_set', { p_warehouse: w, p_variant: v, p_reorder: n })); },
    async reorderList() { ctx.me(); return ctx.q<ReorderRow[]>(sb.from('warehouse_reorder_v').select('*')); },
    async pickList(orderId) { return ctx.rpc<PickLine[]>('order_pick_list', { p_order: orderId }); },
    async registerPush(token, platform) { await ctx.rpc('push_register', { p_token: token, p_platform: platform }); },
    async unregisterPush(token) { await ctx.rpc('push_unregister', { p_token: token }); },
    async setIntegrationLive(provider, live) { await ctx.write(() => ctx.rpc('integration_set_live', { p_provider: provider, p_live: live })); },
    async systemCheck() { ctx.me(); return (await ctx.rpc<{ name: string; ok: boolean; n: number | string; detail: string }[]>('system_check', {})).map((r) => ({ ...r, n: Number(r.n) })); },
    async simulateInbound() { throw new ApiError('UNAVAILABLE', 'inbound mail comes from your mail provider'); },
    async scanCard(input) { return (await ctx.invoke<{ card: ScannedCard }>('card-scan', input)).card; },
    async quotePdf(id) { return ctx.invoke('quote-pdf', { id }); },
  };
}
