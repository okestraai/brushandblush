/**
 * Tailwind 3. Scans this app and the shared design system (packages/ui, owned by ux-designer).
 * If @bb/ui ships a Tailwind preset, it is picked up automatically; until then the defaults apply.
 */
const presets = [];
for (const id of ['@bb/ui/tailwind-preset', '@bb/ui/tailwind.preset', '@bb/ui/tailwind']) {
  try {
    presets.push(require(id));
    break;
  } catch {
    /* preset not published yet */
  }
}

/** @type {import('tailwindcss').Config} */
module.exports = {
  presets,
  // relative: globs resolve from this file, so the dev server also works when started from the repo root.
  content: { relative: true, files: ['./index.html', './src/**/*.{ts,tsx}', '../../packages/ui/src/**/*.{ts,tsx}'] },
  theme: { extend: {} },
  plugins: [],
};
