// Regenerates the files derived from src/tokens.ts. Run: npm run build:tokens (Node >= 22.6 strips TS types).
//   src/theme.css         CSS variables per theme
//   tailwind-preset.cjs   CommonJS copy of tailwind-preset.ts, so `require('@bb/ui/tailwind-preset')`
//                         works from a plain tailwind.config.cjs
// tokens.test.ts fails if either file is out of date.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const { themes, defaultTheme, themeCssVars } = await import('../src/tokens.ts');
const { default: preset } = await import('../tailwind-preset.ts');
const out = (rel) => fileURLToPath(new URL(rel, import.meta.url));

const block = (selector, theme) =>
  `${selector} {\n${Object.entries(themeCssVars(theme)).map(([k, v]) => `  ${k}: ${v};`).join('\n')}\n}\n`;

let css = `/* GENERATED from src/tokens.ts by scripts/build-tokens.mjs. Do not edit by hand. */\n`;
css += block(`:root,\n[data-theme="${defaultTheme}"]`, themes[defaultTheme]);
for (const t of Object.values(themes)) if (t.name !== defaultTheme) css += '\n' + block(`[data-theme="${t.name}"]`, t);
css += `
html {
  background-color: rgb(var(--bb-color-bg));
  color: rgb(var(--bb-color-ink));
  font-family: var(--bb-font-body);
  -webkit-text-size-adjust: 100%;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  text-rendering: optimizeLegibility;
  font-optical-sizing: auto;
}

::selection {
  background-color: rgb(var(--bb-color-primary-soft));
  color: rgb(var(--bb-color-ink));
}

/* Inside dusk bands (FeatureBand, footer, announcement bar) text defaults to cream. */
[data-surface="dusk"] {
  color: rgb(var(--bb-color-on-dusk));
}
[data-surface="dusk"] ::selection {
  background-color: rgb(var(--bb-color-gold-on-dusk));
  color: rgb(var(--bb-color-dusk));
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
`;
writeFileSync(out('../src/theme.css'), css);

const cjs =
  `/* GENERATED from tailwind-preset.ts by scripts/build-tokens.mjs. Do not edit by hand. */\n` +
  `module.exports = ${JSON.stringify(preset, null, 2)};\n`;
writeFileSync(out('../tailwind-preset.cjs'), cjs);
console.log('wrote src/theme.css and tailwind-preset.cjs');
