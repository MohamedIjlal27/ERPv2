import { beforeEach, describe, expect, it } from 'vitest';
import { fakeExtras as x, resetExtras } from './extras';

describe('demo extras', () => {
  beforeEach(resetExtras);
  it('saved views replace by name; reviews wait for approval and then count in the average; wishlist toggles', async () => {
    await x.saveView({ object: 'lead', name: 'A', config: { q: '1' } }); await x.saveView({ object: 'lead', name: 'A', config: { q: '2' } }); expect((await x.savedViews('lead'))).toHaveLength(1);
    const r = await x.addReview('p1', 4, 'ok', ''); expect((await x.publicReviews('s', 'p1')).count).toBe(0); await x.moderateReview(r, 'approved'); expect(await x.publicReviews('s', 'p1')).toMatchObject({ count: 1, average: 4 });
    await expect(x.addReview('p1', 5, '', '')).rejects.toMatchObject({ code: 'ALREADY_REVIEWED' }); expect(await x.toggleWishlist('p1')).toBe(true); expect(await x.toggleWishlist('p1')).toBe(false);
  });
  it('forecast overrides total per person and need a reason; a card is read from text', async () => {
    await x.forecastAdjust('u1', '2026-Q4', 1000, 'slip'); await x.forecastAdjust('u1', '2026-Q4', -300, 'lost one'); expect(await x.forecastAdjusted('2026-Q4')).toEqual([{ user_id: 'u1', delta_fils: 700, changes: 2 }]);
    await expect(x.forecastAdjust('u1', '2026-Q4', 5, 'x')).rejects.toMatchObject({ code: 'INVALID_INPUT' }); expect((await x.scanCard({ text: 'Omar Said\nomar@said.ae' })).email).toBe('omar@said.ae'); await expect(x.scanCard({})).rejects.toMatchObject({ code: 'NO_TEXT' });
  });
});
