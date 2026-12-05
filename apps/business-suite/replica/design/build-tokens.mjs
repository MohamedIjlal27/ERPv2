// Generates tokens.json, tokens.css, tokens.ts and contrast-report.md, and FAILS if any text pair is below WCAG AA.
// Role names are stable; the brand step changes values only. Brand palette "oasis" (deep teal), chosen in the brand step; see replica/brand.md.
import { writeFileSync } from 'node:fs';

const color = {
  light: {
    bg: '#F6F7F9', surface: '#FFFFFF', 'surface-2': '#EEF0F4', border: '#DDE1E8', 'border-input': '#838B99',
    text: '#14181F', 'text-muted': '#4B5563', accent: '#0F766E', 'accent-hover': '#115E59', 'accent-soft': '#E6F5F2',
    'on-accent': '#FFFFFF', 'on-accent-soft': '#134E4A', danger: '#B42318', 'danger-soft': '#FEE4E2', 'on-danger': '#FFFFFF',
    success: '#067647', 'success-soft': '#DCFAE6', warning: '#92400E', 'warning-soft': '#FEF3C7', info: '#0B5CAD', 'info-soft': '#E0F0FF',
    focus: '#0F766E', overlay: 'rgba(15,20,28,0.5)',
    'chart-1': '#0F766E', 'chart-2': '#4338CA', 'chart-3': '#B54708', 'chart-4': '#067647', 'chart-5': '#9E165F', 'chart-6': '#475467',
  },
  dark: {
    bg: '#0E1116', surface: '#151A21', 'surface-2': '#1D232C', border: '#2B3340', 'border-input': '#7A8494',
    text: '#E8EBF0', 'text-muted': '#A3ABB8', accent: '#5EEAD4', 'accent-hover': '#99F6E4', 'accent-soft': '#12302D',
    'on-accent': '#0E1116', 'on-accent-soft': '#99F6E4', danger: '#F97066', 'danger-soft': '#3B1A18', 'on-danger': '#0E1116',
    success: '#47CD89', 'success-soft': '#10301F', warning: '#FDB022', 'warning-soft': '#3A2A0A', info: '#7CB6F2', 'info-soft': '#10263F',
    focus: '#5EEAD4', overlay: 'rgba(0,0,0,0.6)',
    'chart-1': '#5EEAD4', 'chart-2': '#A5B4FC', 'chart-3': '#FDB022', 'chart-4': '#47CD89', 'chart-5': '#F670C7', 'chart-6': '#98A2B3',
  },
};
const font = {
  family: { latin: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif", arabic: "'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, sans-serif", mono: "ui-monospace, 'SF Mono', Menlo, monospace" },
  size: { xs: 12, sm: 14, md: 16, lg: 20, xl: 24, '2xl': 32 }, line: { xs: 16, sm: 20, md: 24, lg: 28, xl: 32, '2xl': 40 },
  weight: { regular: 400, medium: 500, semibold: 600 },
};
const space = { 0: 0, 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40, 12: 48, 16: 64 };
const radius = { sm: 4, md: 6, lg: 10, pill: 999 };
const shadow = { sm: '0 1px 2px rgba(16,24,40,0.06)', md: '0 4px 12px rgba(16,24,40,0.10)', lg: '0 12px 32px rgba(16,24,40,0.16)' };
const motion = { fast: 120, base: 200 };
const layout = { 'content-max': 1280, sidebar: 232, 'sidebar-collapsed': 64, header: 52, 'row-height': 40, 'row-height-touch': 48, 'touch-min': 44, breakpoint: { phone: 0, tablet: 768, desktop: 1100 } };

// ---- WCAG contrast
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = (h) => { const [r, g, b] = rgb(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// every text/background pair the app uses: [fg, bg, minimum, label]
const T = 4.5, G = 3;
const pairs = [
  ['text', 'bg', T], ['text', 'surface', T], ['text', 'surface-2', T], ['text-muted', 'bg', T], ['text-muted', 'surface', T], ['text-muted', 'surface-2', T],
  ['accent', 'surface', T], ['accent', 'bg', T], ['accent', 'accent-soft', T], ['on-accent', 'accent', T], ['on-accent', 'accent-hover', T], ['on-accent-soft', 'accent-soft', T],
  ['danger', 'surface', T], ['danger', 'danger-soft', T], ['on-danger', 'danger', T], ['success', 'surface', T], ['success', 'success-soft', T],
  ['warning', 'surface', T], ['warning', 'warning-soft', T], ['info', 'surface', T], ['info', 'info-soft', T],
  ['border-input', 'surface', G], ['border-input', 'bg', G], ['focus', 'surface', G], ['focus', 'bg', G],
  ...[1, 2, 3, 4, 5, 6].map((n) => [`chart-${n}`, 'surface', G]),
];
let fails = 0; let report = '# Contrast report (WCAG 2.1 AA)\n\nText needs 4.5:1; input borders, focus rings and chart marks need 3:1.\n\n';
for (const mode of ['light', 'dark']) {
  report += `## ${mode}\n\n| foreground | background | ratio | needs | result |\n|---|---|---|---|---|\n`;
  for (const [f, b, min] of pairs) {
    const r = ratio(color[mode][f], color[mode][b]);
    const ok = r >= min; if (!ok) fails++;
    report += `| ${f} ${color[mode][f]} | ${b} ${color[mode][b]} | ${r.toFixed(2)} | ${min} | ${ok ? 'pass' : '**FAIL**'} |\n`;
  }
  report += '\n';
}
report += `AA failures: **${fails}**\n`;
writeFileSync('contrast-report.md', report);
if (fails) { console.error(`${fails} contrast failures, see contrast-report.md`); process.exit(1); }

const tokens = { color, font, space, radius, shadow, motion, layout, pairs: pairs.map(([fg, bg, min]) => ({ fg, bg, min })) };
writeFileSync('tokens.json', JSON.stringify(tokens, null, 2));
const css = (m) => Object.entries(color[m]).map(([k, v]) => `  --${k}: ${v};`).join('\n');
writeFileSync('tokens.css', `:root {\n${css('light')}\n}\n@media (prefers-color-scheme: dark) {\n  :root:not([data-theme='light']) {\n${css('dark').replace(/^/gm, '  ')}\n  }\n}\n:root[data-theme='dark'] {\n${css('dark')}\n}\n`);
writeFileSync('tokens.ts', `// GENERATED by replica/design/build-tokens.mjs. Do not edit.\nexport const color = ${JSON.stringify(color, null, 2)} as const;\nexport const font = ${JSON.stringify(font, null, 2)} as const;\nexport const space = ${JSON.stringify(space)} as const;\nexport const radius = ${JSON.stringify(radius)} as const;\nexport const shadow = ${JSON.stringify(shadow, null, 2)} as const;\nexport const motion = ${JSON.stringify(motion)} as const;\nexport const layout = ${JSON.stringify(layout)} as const;\nexport type ColorRole = keyof typeof color.light;\nexport type ColorMode = 'light' | 'dark';\n`);
console.log(`tokens written, ${pairs.length * 2} pairs checked, 0 AA failures`);
