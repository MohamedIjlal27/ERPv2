/** Pulls a name, company, title, email, phone and website out of the text of a business card. Pure, so it is tested without a camera. */
export interface Card { first_name: string; last_name: string; company_name: string; title: string; email: string; mobile: string; website: string }
export function parseCard(text: string): Card {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const email = (text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/)?.[0] ?? '').toLowerCase();
  const phone = text.match(/(?:\+|00)?\d[\d\s().-]{7,18}\d/)?.[0]?.replace(/[^\d+]/g, '').replace(/^00/, '+') ?? '';
  const website = (text.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, ' ').match(/(?:https?:\/\/)?(?:www\.)?[A-Za-z0-9-]+\.(?:ae|com|org|net|co|io)(?:\/\S*)?/)?.[0]) ?? '';
  const plain = lines.filter((l) => !/@|\d{5,}|https?:|www\./i.test(l) && /^[\p{L}][\p{L} .,'&-]{1,60}$/u.test(l));
  const nameLine = plain.find((l) => l.split(/\s+/).length >= 2 && l.split(/\s+/).length <= 4 && !/\b(llc|ltd|fze|trading|company|group|est\.?)\b/i.test(l)) ?? '';
  const [first = '', ...rest] = nameLine.split(/\s+/);
  const company = plain.find((l) => l !== nameLine && /\b(llc|ltd|fze|trading|company|group|est\.?|industries|solutions|services)\b/i.test(l)) ?? plain.find((l) => l !== nameLine && l.split(/\s+/).length <= 4 && !/\b(manager|director|officer|engineer|head|ceo|cfo|cto|sales|executive|partner)\b/i.test(l)) ?? '';
  const title = plain.find((l) => l !== nameLine && l !== company && /\b(manager|director|officer|engineer|head|ceo|cfo|cto|sales|executive|partner|founder|consultant)\b/i.test(l)) ?? '';
  return { first_name: first, last_name: rest.join(' '), company_name: company, title, email, mobile: phone, website: website.replace(/[.,;]+$/, '') };
}

