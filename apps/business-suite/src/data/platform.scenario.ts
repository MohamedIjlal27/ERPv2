import { expect } from 'vitest';
import type { DataApi } from './types';

/** Integrations hub, SMS, backups with restore, sandbox samples and the contact API; run against every data layer. */
export async function platformScenario(api: DataApi, as: (who: 'admin' | 'staff') => Promise<void>, code: (p: Promise<unknown>) => Promise<string>) {
  const p = api.platform; const tag = `${Date.now() % 1000000}`; await as('admin');
  // integrations and SMS
  expect(await code(p.connect('nope' as never, 'x'))).toBe('INVALID_INPUT'); expect(await code(p.connect('sms', ' '))).toBe('INVALID_INPUT');
  await p.disconnect('sms').catch(() => undefined); expect(await code(p.sendSms('+971501234567', 'Hello', undefined))).toBe('NOT_CONNECTED'); expect(await code(p.sync('sms'))).toBe('NOT_CONNECTED');
  await p.connect('sms', `Demo carrier ${tag}`); expect((await p.integrations()).find((x) => x.provider === 'sms')!.account).toBe(`Demo carrier ${tag}`);
  const before = (await p.integrations()).find((x) => x.provider === 'sms')!.synced; expect(await p.sync('sms')).toBeGreaterThanOrEqual(0); expect((await p.integrations()).find((x) => x.provider === 'sms')!.last_sync_at).not.toBeNull(); expect((await p.integrations()).find((x) => x.provider === 'sms')!.synced).toBeGreaterThanOrEqual(before);
  expect(await p.sendSms('+971 50 123 4567', `Quote ready ${tag}`)).toBe('sent'); expect(await p.sendSms('+971501230000', `Refused ${tag}`)).toBe('failed');
  expect(await code(p.sendSms('abc', 'Hello'))).toBe('INVALID_INPUT'); expect(await code(p.sendSms('+971501234567', '  '))).toBe('INVALID_INPUT');
  const log = await p.sms(); expect(log.find((s) => s.body === `Quote ready ${tag}`)!.status).toBe('sent'); expect(log.find((s) => s.body === `Refused ${tag}`)!.status).toBe('failed');
  // backups: delete a lead, restore it
  const lead = await api.create('lead', { first_name: 'Back', last_name: `Me${tag}` }); const bk = await p.createBackup(`Before ${tag}`);
  expect(await code(p.createBackup(' '))).toBe('INVALID_INPUT'); expect((await p.backups()).find((b) => b.id === bk)!.counts.lead).toBeGreaterThanOrEqual(1);
  await api.remove('lead', lead); expect((await api.list('lead')).some((l) => l.id === lead)).toBe(false);
  expect((await p.restoreBackup(bk)).lead).toBeGreaterThanOrEqual(1); expect((await api.list('lead')).some((l) => l.id === lead)).toBe(true); expect((await p.restoreBackup(bk)).lead).toBe(0);
  expect(Object.keys((await p.exportBackup(bk)).data as object)).toEqual(expect.arrayContaining(['lead', 'contact', 'account']));
  // sandbox
  await p.clearSandbox(); expect(await p.loadSandbox()).toBe(5); expect(await p.loadSandbox()).toBe(0); expect(await p.sandboxCount()).toBe(5); expect(await p.clearSandbox()).toBe(5); expect(await p.sandboxCount()).toBe(0);
  // contact API needs its own scope
  const lk = await api.automation.createKey(`Leads ${tag}`, ['read_leads']); const ck = await api.automation.createKey(`Contacts ${tag}`, ['read_contacts']);
  expect(await code(p.apiContacts(lk))).toBe('FORBIDDEN'); expect(Array.isArray(await p.apiContacts(ck))).toBe(true);
  // rights
  await as('staff'); expect(await code(p.connect('sms', 'x'))).toBe('FORBIDDEN'); expect(await code(p.createBackup('x'))).toBe('FORBIDDEN'); expect(await code(p.loadSandbox())).toBe('FORBIDDEN'); expect(await p.backups()).toEqual([]);
  expect((await p.sms()).every((s) => s.created_by === api.session()!.user.id)).toBe(true);
  await as('admin'); await p.deleteBackup(bk); expect((await p.backups()).some((b) => b.id === bk)).toBe(false); await p.disconnect('sms'); expect((await p.integrations()).some((x) => x.provider === 'sms')).toBe(false);
}
