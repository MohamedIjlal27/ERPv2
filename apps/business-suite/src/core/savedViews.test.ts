import { describe, expect, it } from 'vitest';
import { loadViews, removeView, saveView, type ViewStore } from './savedViews';

const mem = (): ViewStore => { let v: string | null = null; return { get: () => v, set: (x) => { v = x; } }; };
describe('saved views', () => {
  it('saves, replaces by name (any case), removes, and survives broken storage', () => {
    const s = mem(); saveView(s, { name: 'Hot leads', q: '', filter: 'working', mine: true }); const a = saveView(s, { name: 'hot LEADS', q: 'dubai', filter: '', mine: false });
    expect(a).toHaveLength(1); expect(a[0]!.q).toBe('dubai'); expect(removeView(s, a[0]!.id)).toHaveLength(0);
    s.set('{not json'); expect(loadViews(s)).toEqual([]); expect(() => saveView(s, { name: '  ', q: '', filter: '', mine: false })).toThrow('NAME_REQUIRED');
  });
  it('stops at 20 views', () => { const s = mem(); for (let i = 0; i < 20; i++) saveView(s, { name: `v${i}`, q: '', filter: '', mine: false }); expect(() => saveView(s, { name: 'one more', q: '', filter: '', mine: false })).toThrow('TOO_MANY_VIEWS'); });
});
