import { expect } from 'vitest';
import type { DataApi } from './types';

/** Inbox: templates and flows (rights, duplicates), a message opens a thread, the chatbot answers and captures one lead, replies and status; run against every data layer. */
export async function inboxScenario(api: DataApi, as: (who: 'admin' | 'staff') => Promise<void>, code: (p: Promise<unknown>) => Promise<string>) {
  const ib = api.inbox; const tag = `${Date.now() % 100000}`; await as('staff');
  expect(await code(ib.saveTemplate(null, { name: `T${tag}`, channel: 'sms', body: 'x', active: true }))).toBe('FORBIDDEN'); expect(await code(ib.saveFlow(null, { name: `F${tag}`, keywords: ['a'], reply: 'r', capture_lead: false, active: true }))).toBe('FORBIDDEN');
  await as('admin'); const t = await ib.saveTemplate(null, { name: `Hello ${tag}`, channel: 'whatsapp', body: 'Hi {{first_name}}', active: true });
  expect(await code(ib.saveTemplate(null, { name: `hello ${tag}`, channel: 'sms', body: 'y', active: true }))).toBe('DUPLICATE_NAME'); expect(await code(ib.saveTemplate(null, { name: `Bad ${tag}`, channel: 'fax' as never, body: 'y', active: true }))).toBe('INVALID_INPUT');
  await ib.saveTemplate(t, { name: `Hello ${tag}`, channel: 'whatsapp', body: 'Hi again {{first_name}}', active: true }); expect((await ib.templates()).find((x) => x.id === t)!.body).toContain('again');
  const kw = `zzprice${tag}`; const f = await ib.saveFlow(null, { name: `Prices ${tag}`, keywords: [kw.toUpperCase(), ' '], reply: 'Prices start at AED 100.', capture_lead: true, active: true }); expect((await ib.flows()).find((x) => x.id === f)!.keywords).toEqual([kw]);
  await as('staff'); const handle = `+97150${String(Date.now()).slice(-7)}`; const before = (await api.list('lead')).length;
  const th = await ib.receive('whatsapp', handle, 'Layla', `What is the ${kw}?`);
  const msgs = await ib.messages(th); expect(msgs.map((m) => m.direction)).toEqual(['in', 'bot']); expect(msgs[1]!.body).toContain('AED 100');
  const mine = (await ib.threads()).find((x) => x.id === th)!; expect(mine.unread).toBe(1); expect(mine.lead_id).toBeTruthy(); expect((await api.list('lead')).length).toBe(before + 1);
  expect(await ib.receive('whatsapp', handle.replace('+971', '+971 '), '', `${kw} again`)).toBe(th); expect((await api.list('lead')).length).toBe(before + 1);
  await ib.markRead(th); expect((await ib.threads()).find((x) => x.id === th)!.unread).toBe(0);
  await ib.reply(th, 'Calling you now'); expect(await code(ib.reply(th, '   '))).toBe('INVALID_INPUT'); expect(await code(ib.reply('00000000-0000-0000-0000-00000000dead', 'hi'))).toBe('NOT_FOUND');
  await ib.setStatus(th, 'closed'); expect((await ib.threads()).find((x) => x.id === th)!.status).toBe('closed'); await ib.receive('whatsapp', handle, '', 'hello'); expect((await ib.threads()).find((x) => x.id === th)!.status).toBe('open');
  expect(await code(ib.receive('telegram' as never, 'x', '', 'hi'))).toBe('INVALID_INPUT');
  await as('admin'); await ib.deleteFlow(f); await ib.deleteTemplate(t); expect(await code(ib.deleteTemplate(t))).toBe('NOT_FOUND');
}
