import { beforeEach, describe, expect, it } from 'vitest';
import { fakeHr as hr, resetHr } from './hr';
import { fakeApi, resetDb } from './index';

const NOW = new Date('2026-12-05T08:00:00Z');
const as = async (u: string) => { await fakeApi.signIn(u); };
const code = async (p: Promise<unknown>) => { try { await p; return 'OK'; } catch (e) { return (e as { code?: string }).code ?? String(e); } };
beforeEach(() => { resetDb(NOW); resetHr(NOW); });

describe('kiosk and location (demo)', () => {
  it('HR checks a person in and out by number; others cannot; unknown number refused', async () => {
    await as('u-dana'); expect((await hr.kiosk('E-006')).action).toBe('in'); expect((await hr.kiosk(' E-006 ')).action).toBe('out'); expect(await code(hr.kiosk('NOPE'))).toBe('NOT_FOUND'); expect(await code(hr.kiosk(''))).toBe('NOT_FOUND');
    expect((await hr.attendance()).some((a) => a.employee_id === 'e-omar' && a.source === 'kiosk' && a.check_out)).toBe(true);
    await as('u-omar'); expect(await code(hr.kiosk('E-006'))).toBe('FORBIDDEN');
  });
  it('the location setting is off by default and only HR can change it', async () => {
    await as('u-dana'); expect((await hr.hrSettings()).geo_logging).toBe(false); await hr.saveHrSettings({ geo_logging: true }); expect((await hr.hrSettings()).geo_logging).toBe(true);
    await as('u-omar'); expect(await code(hr.saveHrSettings({ geo_logging: false }))).toBe('FORBIDDEN');
  });
  it('allowances are one more restricted, logged field: HR and the person read them, colleagues do not', async () => {
    await as('u-dana'); expect((await hr.readPrivate('e-karim', ['allowances'])).allowances).toBe('3000'); await hr.savePrivate('e-omar', { allowances: '1200' }); expect((await hr.readPrivate('e-omar', ['salary', 'allowances']))).toEqual({ salary: '8000', allowances: '1200' });
    await as('u-karim'); expect((await hr.readPrivate('e-karim', ['allowances'])).allowances).toBe('3000'); await as('u-maya'); expect(await code(hr.readPrivate('e-karim', ['allowances']))).toBe('FORBIDDEN');
  });
});
