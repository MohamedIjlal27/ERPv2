import { describe, expect, it } from 'vitest';
import { cleanKeywords, matchFlow, render, sameHandle } from './inbox';

describe('inbox rules', () => {
  it('fills placeholders and falls back to "there"', () => { expect(render('Hi {{first_name}} {{last_name}} at {{company}}', { first_name: 'Sara', last_name: 'Ali', company: 'Acme' })).toBe('Hi Sara Ali at Acme'); expect(render('Hi {{first_name}}', {})).toBe('Hi there'); });
  it('matches the same phone written differently, and emails by case', () => { expect(sameHandle('whatsapp', '+971 50 111 2233', '+971501112233')).toBe(true); expect(sameHandle('sms', '123', '124')).toBe(false); expect(sameHandle('email', 'A@x.ae', 'a@X.ae')).toBe(true); });
  it('the first active flow with a keyword answers', () => {
    const f = [{ id: 1, keywords: ['price'], active: false }, { id: 2, keywords: ['price', 'cost'], active: true }, { id: 3, keywords: ['cost'], active: true }];
    expect(matchFlow(f, 'What is the COST?')?.id).toBe(2); expect(matchFlow(f, 'hello')).toBeNull();
  });
  it('keywords are trimmed, lower-cased and capped', () => { expect(cleanKeywords(' Price, , COST ')).toEqual(['price', 'cost']); expect(cleanKeywords(Array.from({ length: 30 }, (_, i) => `k${i}`).join(',')).length).toBe(20); });
});
