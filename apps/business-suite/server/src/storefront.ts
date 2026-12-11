/** Server-rendered public storefront pages (search engines and link previews see real HTML). The interactive shop stays the app at /store; these pages link into it. */
interface V { price_fils: number; sku?: string }
interface P { id: string; name_en: string; name_ar: string; description_en?: string | null; description_ar?: string | null; image_url?: string | null; variants?: V[] }
export interface Catalog { store_name: string; products: P[] }

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const aed = (fils: number) => `AED ${(fils / 100).toFixed(2)}`;
const from = (p: P) => Math.min(...(p.variants ?? []).map((v) => v.price_fils));
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

const page = (title: string, desc: string, body: string, canonical: string, ld?: object) => `<!doctype html><html lang="en" dir="ltr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><meta name="description" content="${esc(clip(desc, 160))}"><link rel="canonical" href="${esc(canonical)}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(clip(desc, 160))}"><meta property="og:type" content="website">${ld ? `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>` : ''}<style>body{font:16px/1.5 system-ui,sans-serif;max-width:60rem;margin:0 auto;padding:1rem;color:#1b2430}a{color:#0b5cad}li{margin:.4rem 0}img{max-width:100%;height:auto}</style></head><body>${body}</body></html>`;

/** the shop's product list page */
export function renderShop(cat: Catalog, slug: string, origin: string): string {
  const items = cat.products.filter((p) => p.variants?.length).map((p) => `<li><a href="/s/${esc(slug)}/p/${esc(p.id)}">${esc(p.name_en)}</a> <span lang="ar" dir="rtl">${esc(p.name_ar)}</span> — from ${aed(from(p))}</li>`).join('');
  return page(`${cat.store_name} — shop`, `Shop ${cat.store_name}: ${cat.products.length} products with prices in AED including 5% VAT.`, `<h1>${esc(cat.store_name)}</h1><p><a href="/store">Open the shop to order</a></p><ul>${items}</ul>`, `${origin}/s/${slug}`);
}
/** one product page, with structured data for search results */
export function renderProduct(cat: Catalog, slug: string, id: string, origin: string): string | null {
  const p = cat.products.find((x) => x.id === id && x.variants?.length); if (!p) return null;
  const url = `${origin}/s/${slug}/p/${p.id}`; const desc = p.description_en || p.name_en;
  const img = p.image_url ? (p.image_url.startsWith('/') ? origin + p.image_url : p.image_url) : undefined;
  return page(`${p.name_en} — ${cat.store_name}`, desc, `<p><a href="/s/${esc(slug)}">${esc(cat.store_name)}</a></p><h1>${esc(p.name_en)}</h1><p lang="ar" dir="rtl">${esc(p.name_ar)}</p>${img ? `<img src="${esc(img)}" alt="${esc(p.name_en)}" width="400">` : ''}<p>${esc(desc)}</p><p><strong>From ${aed(from(p))}</strong> (5% VAT included where it applies)</p><p><a href="/store/p/${esc(p.id)}">Choose options and order</a></p>`, url,
    { '@context': 'https://schema.org', '@type': 'Product', name: p.name_en, description: desc, ...(img ? { image: img } : {}), offers: { '@type': 'AggregateOffer', priceCurrency: 'AED', lowPrice: (from(p) / 100).toFixed(2), offerCount: p.variants!.length } });
}
export function renderSitemap(cat: Catalog, slug: string, origin: string): string {
  const u = [`${origin}/s/${slug}`, ...cat.products.filter((p) => p.variants?.length).map((p) => `${origin}/s/${slug}/p/${p.id}`)];
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${u.map((x) => `<url><loc>${esc(x)}</loc></url>`).join('')}</urlset>`;
}
