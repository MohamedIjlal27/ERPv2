import { expect } from 'vitest';
import type { DataApi } from './types';

/** Module switches (company, person, web, mobile) and delegated access managers; run against every data layer. */
export async function accessScenario(api: DataApi, as: (who: 'admin' | 'staff' | 'staff2') => Promise<void>, code: (p: Promise<unknown>) => Promise<string>) {
  await as('staff2'); const other = api.session()!.user.id; expect(api.session()!.modules.books).toEqual({ web: true, mobile: true, desktop: true });
  await as('staff'); const rep = api.session()!.user.id; expect(api.session()!.canManageAccess).toBe(false);
  expect(await code(api.setCompanyModule('books', { web: false, mobile: false, desktop: true }))).toBe('FORBIDDEN'); expect(await code(api.setUserModule(other, 'hr', { web: false, mobile: false, desktop: true }))).toBe('FORBIDDEN'); expect(await code(api.adminUsers())).toBe('FORBIDDEN');
  await as('admin'); const boss = api.session()!.user.id;
  await api.setCompanyModule('books', { web: false, mobile: true, desktop: true }); await api.setUserModule(other, 'hr', { web: true, mobile: false, desktop: true });
  await as('staff2'); expect(api.session()!.modules.books).toEqual({ web: false, mobile: true, desktop: true }); expect(api.session()!.modules.hr).toEqual({ web: true, mobile: false, desktop: true }); expect(api.session()!.modules.crm).toEqual({ web: true, mobile: true, desktop: true });
  await as('admin'); expect((await api.companyModules()).books).toEqual({ web: false, mobile: true, desktop: true }); expect((await api.adminUsers()).find((u) => u.id === other)!.modules?.hr).toEqual({ web: true, mobile: false, desktop: true });
  await api.setCompanyModule('books', { web: true, mobile: true, desktop: true }); await api.setUserModule(other, 'hr', null);
  await api.setCompanyModule('books', { web: true, mobile: true, desktop: false }); await as('staff2'); expect(api.session()!.modules.books).toEqual({ web: true, mobile: true, desktop: false }); await as('admin'); await api.setCompanyModule('books', { web: true, mobile: true, desktop: true }); await as('staff2'); expect(api.session()!.modules.hr).toEqual({ web: true, mobile: true, desktop: true });
  // delegation
  await as('admin'); await api.setManager(rep, true);
  await as('staff'); expect(api.session()!.canManageAccess).toBe(true); expect((await api.adminUsers()).length).toBeGreaterThan(2);
  await api.setUserModule(other, 'shop', { web: false, mobile: false, desktop: true });
  expect(await code(api.setUserModule(boss, 'shop', { web: false, mobile: false, desktop: true }))).toBe('FORBIDDEN'); expect(await code(api.setUserModule(rep, 'shop', { web: false, mobile: false, desktop: true }))).toBe('FORBIDDEN');
  expect(await code(api.setManager(other, true))).toBe('FORBIDDEN'); expect(await code(api.setCompanyModule('hr', { web: false, mobile: false, desktop: true }))).toBe('FORBIDDEN');
  expect(await code(api.assignSets(rep, [(await api.permissionSets())[0]!.id]))).toBe('FORBIDDEN'); expect(await code(api.setUserActive(boss, false))).toBe('FORBIDDEN');
  await as('staff2'); expect(api.session()!.modules.shop).toEqual({ web: false, mobile: false, desktop: true });
  await as('admin'); await api.setUserModule(other, 'shop', null); await api.setManager(rep, false);
  await as('staff'); expect(api.session()!.canManageAccess).toBe(false); expect(await code(api.adminUsers())).toBe('FORBIDDEN');
}
