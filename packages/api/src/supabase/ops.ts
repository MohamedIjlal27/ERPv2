import { PayError, type PayErrorCode, type MenuItemDraft, type MenuSchedule, type ReceiptChannel, type TipRules } from '@app/core';
import type { DashboardApi, DeviceKind, DeviceRow, Menu, MenuCategory, MenuItem, ReceiptDelivery, Range, TipRow, VenueBranding } from '../types';

/**
 * The dashboard's newer modules on Supabase (migration 0010): menu editor, venue look, tip pooling, device registry,
 * receipt deliveries. Every rule lives in the database functions; this layer only calls them, maps rows to the app's
 * types and turns database errors into the same PayError codes the demo backend raises.
 * It takes the client as a parameter so it can be tested without a project. NOT RUN AGAINST A LIVE PROJECT YET.
 */
export interface SbLike {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string; details?: string | null } | null }>;
  from(table: string): any; // PostgREST query builder
}

type Ops = Pick<DashboardApi,
  | 'menuAdmin' | 'saveMenuItem' | 'deleteMenuItem' | 'saveCategory' | 'deleteCategory' | 'moveMenuEntry' | 'saveBranding'
  | 'tips' | 'tipRules' | 'saveTipRules'
  | 'devices' | 'registerDevice' | 'renameDevice' | 'setDeviceStatus' | 'removeDevice'
  | 'sendPaymentReceipt' | 'receiptDeliveries'> & { pairDevice(code: string, platform: 'ios' | 'android' | 'web'): Promise<DeviceRow> };

/** "FORBIDDEN" etc. from the function's message; our validation codes (NAME,PRICE,...) from its DETAIL. */
export function mapError(e: { message: string; details?: string | null }): PayError {
  const code = (/[A-Z][A-Z_]{4,}/.exec(e.message)?.[0] ?? 'INTERNAL') as PayErrorCode;
  const errors = e.details && /^[A-Za-z_,]+$/.test(e.details) ? e.details.split(',') : undefined;
  return new PayError(code, errors ? { errors } : undefined);
}

const i18n = (v: { en?: string; ar?: string } | null | undefined) => ({ en: v?.en ?? '', ar: v?.ar });
const sorted = (xs: Record<string, any>[] | null | undefined): Record<string, any>[] => [...(xs ?? [])].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
const windows = (s: unknown): MenuSchedule => (Array.isArray(s) && s.length ? (s as MenuSchedule) : null);

export function rangeToDates(range: Range, now = new Date()): { from: string; to: string } {
  const days = range === 'today' ? 1 : range === '7d' ? 7 : 30;
  // venue days start at 00:00 in Dubai (UTC+4, no daylight saving)
  const dubai = new Date(now.getTime() + 4 * 3_600_000);
  const startOfToday = Date.UTC(dubai.getUTCFullYear(), dubai.getUTCMonth(), dubai.getUTCDate()) - 4 * 3_600_000;
  return { from: new Date(startOfToday - (days - 1) * 86_400_000).toISOString(), to: new Date(startOfToday + 86_400_000).toISOString() };
}

export function toMenu(venueId: string, rows: Record<string, any>[]): Menu {
  const categories: MenuCategory[] = sorted(rows).map((c) => ({
    id: c.id, name: i18n(c.name_i18n), schedule: windows(c.schedule),
    items: sorted(c.menu_items).map((i): MenuItem => ({
      id: i.id, name: i18n(i.name_i18n), description: i18n(i.desc_i18n), priceMinor: Number(i.price_minor), allergens: i.allergens ?? [], tags: i.tags ?? [],
      available: !!i.available, photoUrl: i.image_path ?? null, schedule: windows(i.schedule), upsellIds: i.upsell_ids ?? [],
      groups: sorted(i.modifier_groups).map((g) => ({
        id: g.id, name: i18n(g.name_i18n), min: g.min_select, max: g.max_select,
        modifiers: sorted(g.modifiers).map((m) => ({ id: m.id, name: i18n(m.name_i18n), priceDeltaMinor: Number(m.price_delta_minor), available: !!m.available })),
      })),
    })),
  }));
  return { venueId, version: 0, categories };
}

export const toDraftJson = (d: MenuItemDraft) => ({
  name: d.name, description: d.description ?? { en: '' }, priceMinor: d.priceMinor, photoUrl: d.photoUrl ?? null,
  schedule: d.schedule?.length ? d.schedule : null, upsellIds: d.upsellIds ?? [],
  groups: d.groups.map((g) => ({ name: g.name, min: g.min, max: g.max, modifiers: g.modifiers.map((m) => ({ name: m.name, priceDeltaMinor: m.priceDeltaMinor })) })),
});

const KIND_ADAPTER: Record<string, string> = { card_reader: 'stripe_terminal', printer: 'escpos' };
const toDevice = (d: Record<string, any>, code: string | null = null): DeviceRow => ({
  id: d.id, name: d.name ?? '', kind: d.kind as DeviceKind, platform: d.platform === 'reader' ? null : d.platform, status: d.status,
  pairingCode: d.status === 'pairing' ? (d.pairing_code ?? code) : null, pairingExpiresAt: d.pairing_expires_at ?? null, lastSeenAt: d.last_seen_at ?? null,
  adapter: d.adapter ?? KIND_ADAPTER[d.kind] ?? 'fake', createdAt: d.created_at,
});

export function supabaseOpsApi(sb: SbLike, venueId: () => string): Ops {
  const rpc = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await sb.rpc(fn, args);
    if (error) throw mapError(error);
    return data as T;
  };
  const q = async <T>(p: PromiseLike<{ data: T | null; error: { message: string; details?: string | null } | null }>): Promise<T> => {
    const { data, error } = await p;
    if (error) throw mapError(error);
    return data as T;
  };

  return {
    async menuAdmin() {
      const rows = await q<Record<string, any>[]>(sb.from('menu_categories').select(
        'id, name_i18n, schedule, sort, menus!inner(venue_id), menu_items(id, name_i18n, desc_i18n, price_minor, image_path, allergens, tags, available, schedule, upsell_ids, sort, modifier_groups(id, name_i18n, min_select, max_select, sort, modifiers(id, name_i18n, price_delta_minor, available, sort)))',
      ).eq('menus.venue_id', venueId()).order('sort'));
      return toMenu(venueId(), rows ?? []);
    },
    async saveMenuItem(categoryId, draft) { return { id: await rpc<string>('menu_save_item', { p_category: categoryId, p_item: draft.id ?? null, p_draft: toDraftJson(draft) }) }; },
    async deleteMenuItem(itemId) { await rpc('menu_delete_item', { p_item: itemId }); },
    async saveCategory(c) { return { id: await rpc<string>('menu_save_category', { p_venue: venueId(), p_category: c.id ?? null, p_name: c.name, p_schedule: c.schedule?.length ? c.schedule : null }) }; },
    async deleteCategory(id) { await rpc('menu_delete_category', { p_category: id }); },
    async moveMenuEntry(kind, id, dir) { await rpc('menu_move', { p_kind: kind, p_id: id, p_dir: dir }); },
    async saveBranding(b: VenueBranding | null) {
      await rpc('venue_set_branding', { p_venue: venueId(), p_look: b ? { accent: b.accent, tagline: b.tagline, coverUrl: b.coverUrl, logoUrl: b.logoUrl } : null });
    },

    async tips(range) {
      const { from, to } = rangeToDates(range);
      const rows = await rpc<Record<string, any>[]>('tips_report', { p_venue: venueId(), p_from: from, p_to: to });
      return (rows ?? []).map((r): TipRow => {
        const own = Number(r.own_tips_minor); const base = Number(r.base_minor ?? 0);
        return { staffId: r.staff_id, name: r.name, payments: Number(r.payments), tipsMinor: Number(r.tips_minor), ownTipsMinor: own, tipRateBp: base ? Math.round((own / base) * 10_000) : 0 };
      });
    },
    async tipRules() {
      const r = await q<{ mode: TipRules['mode']; weights: Partial<TipRules['weights']> } | null>(sb.from('tip_pool_rules').select('mode, weights').eq('venue_id', venueId()).maybeSingle());
      const w = r?.weights ?? {};
      return { mode: r?.mode ?? 'individual', weights: { owner: Number(w.owner ?? 0), manager: Number(w.manager ?? 0), cashier: Number(w.cashier ?? 0.5), waiter: Number(w.waiter ?? 1) } };
    },
    async saveTipRules(r) { await rpc('tip_rules_save', { p_venue: venueId(), p_mode: r.mode, p_weights: r.weights }); },

    async devices() {
      const rows = await q<Record<string, any>[]>(sb.from('terminal_devices').select('id, name, kind, platform, status, pairing_code, pairing_expires_at, last_seen_at, adapter, created_at').eq('venue_id', venueId()).order('created_at'));
      const now = Date.now();
      return (rows ?? []).map((d) => toDevice(d)).map((d) => (d.status === 'pairing' && d.pairingExpiresAt && Date.parse(d.pairingExpiresAt) < now ? { ...d, pairingCode: null } : d));
    },
    async registerDevice(name, kind) {
      const [r] = await rpc<{ id: string; pairing_code: string; expires_at: string }[]>('device_register', { p_venue: venueId(), p_name: name, p_kind: kind });
      if (!r) throw new PayError('INTERNAL' as PayErrorCode);
      return { id: r.id, name: name.trim(), kind, platform: null, status: 'pairing', pairingCode: r.pairing_code, pairingExpiresAt: r.expires_at, lastSeenAt: null, adapter: KIND_ADAPTER[kind] ?? 'fake', createdAt: new Date().toISOString() };
    },
    async renameDevice(id, name) {
      if (name.trim().length < 2 || name.trim().length > 60) throw new PayError('INVALID_INPUT', { errors: ['NAME'] });
      await q(sb.from('terminal_devices').update({ name: name.trim() }).eq('id', id));
    },
    async setDeviceStatus(id, status) { await rpc('device_set_status', { p_device: id, p_status: status }); },
    async removeDevice(id) { await rpc('device_remove', { p_device: id }); },
    async pairDevice(code, platform) {
      const id = await rpc<string | null>('device_pair', { p_code: code, p_platform: platform });
      if (!id) throw new PayError('NOT_FOUND', { reason: 'bad_or_expired_code' }); // the database returns null so wrong guesses are counted
      const d = await q<Record<string, any>>(sb.from('terminal_devices').select('id, name, kind, platform, status, pairing_code, pairing_expires_at, last_seen_at, adapter, created_at').eq('id', id).single());
      return toDevice(d);
    },

    async sendPaymentReceipt(paymentId, channel: ReceiptChannel, target) {
      const id = await rpc<string>('receipt_queue', { p_attempt: paymentId, p_channel: channel, p_target: target });
      const d = await q<Record<string, any>>(sb.from('receipt_deliveries').select('id, created_at, channel, to_masked, status, staff_members(display_name)').eq('id', id).single());
      return toDelivery(d);
    },
    async receiptDeliveries(paymentId) {
      const rows = await q<Record<string, any>[]>(sb.from('receipt_deliveries').select('id, created_at, channel, to_masked, status, staff_members(display_name)').eq('attempt_id', paymentId).order('created_at', { ascending: false }));
      return (rows ?? []).map(toDelivery);
    },
  };
}

const toDelivery = (d: Record<string, any>): ReceiptDelivery => ({
  id: d.id, at: d.created_at, channel: d.channel, to: d.to_masked,
  by: (Array.isArray(d.staff_members) ? d.staff_members[0] : d.staff_members)?.display_name ?? '–', status: d.status === 'sent' ? 'sent' : 'queued',
});
