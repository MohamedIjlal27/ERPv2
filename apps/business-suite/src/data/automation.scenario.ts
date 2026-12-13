import { expect } from 'vitest';
import type { DataApi } from './types';

/** API keys, webhooks with a delivery log, smart alerts and territories; run against every data layer. */
export async function automationScenario(api: DataApi, as: (who: 'admin' | 'staff') => Promise<void>, code: (p: Promise<unknown>) => Promise<string>) {
  const a = api.automation; const tag = `${Date.now() % 1000000}`; await as('staff'); const rep = api.session()!.user.id; await as('admin');
  // keys
  expect(await code(a.createKey('', ['read_leads']))).toBe('INVALID_INPUT'); expect(await code(a.createKey('x', ['write_all' as never]))).toBe('INVALID_INPUT');
  const key = await a.createKey(`Website ${tag}`, ['read_leads']); expect(key.startsWith('sk_')).toBe(true); const listed = (await a.keys()).find((k) => k.name === `Website ${tag}`)!; expect(key.startsWith(listed.prefix)).toBe(true); expect(JSON.stringify(listed)).not.toContain(key);
  await api.create('lead', { first_name: 'Api', last_name: `Visible${tag}` }); expect((await a.apiLeads(key)).some((l) => l.last_name === `Visible${tag}`)).toBe(true); expect(await code(a.apiLeads('sk_nope'))).toBe('FORBIDDEN');
  await a.revokeKey(listed.id); expect(await code(a.apiLeads(key))).toBe('FORBIDDEN');
  // webhooks
  expect(await code(a.saveWebhook(null, { url: 'http://insecure.test', events: ['lead.created'], active: true }))).toBe('INVALID_INPUT'); expect(await code(a.saveWebhook(null, { url: 'https://a.test', events: ['nope' as never], active: true }))).toBe('INVALID_INPUT');
  const wh = await a.saveWebhook(null, { url: `https://example.test/${tag}`, events: ['lead.created'], active: true }); const bad = await a.saveWebhook(null, { url: `https://fail.test/${tag}`, events: ['lead.created'], active: true });
  await api.create('lead', { first_name: 'Hook', last_name: `Fire${tag}` }); const dl = await a.deliveries(); const mine = dl.find((d) => d.webhook_id === wh && d.event === 'lead.created')!; expect(mine.status).toBe('pending'); expect(mine.signature.length).toBeGreaterThan(6);
  expect(await a.sendDelivery(mine.id)).toBe('sent'); const theirs = (await a.deliveries()).find((d) => d.webhook_id === bad)!; expect(await a.sendDelivery(theirs.id)).toBe('failed'); expect((await a.webhooks()).find((w) => w.id === bad)!.failed).toBe(1); expect(await a.sendPending()).toBeGreaterThanOrEqual(1);
  await a.testWebhook(wh); expect((await a.deliveries()).some((d) => d.webhook_id === wh && d.event === 'ping')).toBe(true);
  // territories
  const city = `City${tag}`; await as('admin'); const t = await a.saveTerritory(null, { name: `Rule ${tag}`, city, industry: '', owner_id: rep, priority: 10 });
  expect(await code(a.saveTerritory(null, { name: 'Empty', city: '', industry: '', owner_id: rep, priority: 10 }))).toBe('INVALID_INPUT'); expect(await code(a.saveTerritory(null, { name: 'Ghost', city: 'X', industry: '', owner_id: '00000000-0000-0000-0000-00000000dead', priority: 10 }))).toBe('NOT_FOUND');
  const lead = await api.create('lead', { first_name: 'Terr', last_name: `Match${tag}`, city: city.toLowerCase() }); expect(await a.applyTerritories()).toBeGreaterThanOrEqual(1); expect((await api.list('lead')).find((l) => l.id === lead)!.owner_id).toBe(rep);
  expect((await a.territories()).some((x) => x.id === t)).toBe(true);
  // signals: an overdue task raises an alert for its owner
  await as('staff'); const person = await api.create('lead', { first_name: 'Late', last_name: `Task${tag}` }); await api.create('activity', { kind: 'task', subject: `Chase ${tag}`, related_type: 'lead', related_id: person, due_date: '2020-01-01' });
  expect(await a.scan()).toBeGreaterThanOrEqual(1); expect(await a.scan()).toBe(0); const sig = (await a.signals()).find((s) => s.message.includes(`Chase ${tag}`))!; expect(sig.status).toBe('open');
  expect(await code(a.setSignal(sig.id, 'snoozed', 0))).toBe('INVALID_INPUT'); await a.setSignal(sig.id, 'snoozed', 3); expect((await a.signals()).find((s) => s.id === sig.id)!.status).toBe('snoozed');
  await a.setRule('overdue_task', 5, true); expect((await a.rules()).find((r) => r.kind === 'overdue_task')!.days).toBe(5); expect(await code(a.setRule('overdue_task', 0, true))).toBe('INVALID_INPUT'); await a.setRule('overdue_task', 1, true);
  // rights: only administrators handle keys, hooks and applying territories
  expect(await code(a.createKey('x', ['read_leads']))).toBe('FORBIDDEN'); expect(await a.webhooks()).toEqual([]); expect(await code(a.applyTerritories())).toBe('FORBIDDEN');
  await as('admin'); await a.deleteTerritory(t); await a.deleteWebhook(bad); await a.deleteWebhook(wh); expect((await a.webhooks()).some((w) => w.id === wh)).toBe(false);
}
