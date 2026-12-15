/** The new part of an emailed reply: everything from the first "On … wrote:" line, forwarded header, "Original Message" rule or run of "> " lines is the quoted history and is cut off. */
export function stripQuoted(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n'); const cut = lines.findIndex((l, i) => {
    const t = l.trim();
    if (/^-{2,}\s*(original message|forwarded message)\s*-{2,}$/i.test(t) || /^_{5,}$/.test(t)) return true;
    if (/^(on|في)\s.+(wrote|كتب|كتبت)\s*:?$/i.test(t)) return true;
    if (/^on\s.+/i.test(t) && /wrote:?$/i.test((lines[i + 1] ?? '').trim())) return true;     // a long "On … wrote:" that wrapped onto the next line
    if (/^from:\s.+/i.test(t) && /^(sent|date):\s/i.test((lines[i + 1] ?? '').trim())) return true;
    return t.startsWith('>') && lines.slice(i).every((x) => x.trim() === '' || x.trim().startsWith('>'));
  });
  const kept = (cut < 0 ? lines : lines.slice(0, cut)).join('\n').trim();
  return kept || text.trim();      // a message that is only quoted text is kept whole rather than emptied
}
