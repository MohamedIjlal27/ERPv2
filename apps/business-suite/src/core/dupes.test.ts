import { describe, expect, it } from 'vitest';
import { duplicatePairs, pairKey } from './dupes';

const c = (id: string, first: string, last: string, email = '', phone = '') => ({ id, first_name: first, last_name: last, email, phone, mobile: '' });
describe('duplicate pairs', () => {
  it('finds each pair once, best first, and skips dismissed ones', () => {
    const rows = [c('1', 'Mia', 'Khan', 'mia@x.ae'), c('2', 'Mia', 'Khan', 'mia@x.ae'), c('3', 'Omar', 'Ali', '', '+971500000009'), c('4', 'Omar', 'Aly', '', '0500000009'), c('5', 'Zed', 'Zed')];
    const p = duplicatePairs('contact', rows, new Set()); expect(p.length).toBe(2); expect(p[0]!.score).toBe(100); expect(p[0]!.reasons).toContain('email'); expect(p[1]!.reasons).toContain('phone');
    expect(duplicatePairs('contact', rows, new Set([pairKey('2', '1')])).length).toBe(1);
  });
  it('accounts match on name or domain', () => {
    const a = [{ id: 'a', name: 'Gulf Trading LLC', website: 'https://gulf.ae' }, { id: 'b', name: 'Gulf Trading LLC', website: '' }, { id: 'c', name: 'Other', website: 'www.gulf.ae' }];
    expect(duplicatePairs('account', a, new Set()).length).toBe(2);
  });
});
