/**
 * Brush & Blush design tokens.
 *
 * Colours are semantic roles, never raw names, so a theme swap re-skins every component.
 * Each role becomes a CSS variable `--bb-color-<role>` holding space-separated RGB channels
 * (e.g. "168 50 74"), which the Tailwind preset reads as `rgb(var(--bb-color-primary) / <alpha-value>)`.
 *
 * Themes:
 * - `main`   Direction A "Sunday Studio" (recommended, default). See docs/design/brand.md.
 * - `bright` Direction B "Bright Linework" (alternative, kept so the owner can compare live).
 *
 * `src/theme.css` must match `themeCssVars()` for every theme; a test enforces it, and a
 * second test enforces WCAG 2.1 AA contrast for every text/background pair components use.
 */

export const colorRoles = [
  'bg', // page background
  'surface', // cards, sheets, inputs
  'surface-2', // sunken panels, skeletons
  'ink', // body text
  'ink-muted', // secondary text (AA on bg, surface, surface-2)
  'line', // decorative dividers (no contrast requirement)
  'line-strong', // input / option-card borders (>= 3:1 on surface)
  'primary', // primary actions, links, selected state
  'primary-hover',
  'primary-ink', // text on primary
  'primary-soft', // selected fill (ink text on it)
  'accent', // illustration, highlight borders; text on it uses accent-ink
  'accent-ink',
  'success',
  'warning',
  'danger',
  'info',
  'focus', // focus ring
  'overlay', // scrim behind sheets (used with alpha)
] as const;

export type ColorRole = (typeof colorRoles)[number];
export type ThemeName = 'main' | 'bright';

export interface Theme {
  name: ThemeName;
  label: string;
  colors: Record<ColorRole, `#${string}`>;
  fonts: { display: string; body: string };
  /** Google Fonts stylesheet URL. The app adds it in index.html (with preconnect). */
  fontHref: string;
  radius: { card: string; control: string; chip: string; sheet: string };
}

export const themes: Record<ThemeName, Theme> = {
  main: {
    name: 'main',
    label: 'Sunday Studio',
    colors: {
      bg: '#FBF6F1', // Cream paper
      surface: '#FFFFFF', // White
      'surface-2': '#F4EAE3', // Oat
      ink: '#2A1F2D', // Aubergine
      'ink-muted': '#6B5A66', // Dusk
      line: '#E6D9D0', // Linen
      'line-strong': '#8A7C85', // Stone
      primary: '#A8324A', // Rosewood
      'primary-hover': '#8E2A3F', // Deep rose
      'primary-ink': '#FFFFFF',
      'primary-soft': '#F2C7B8', // Blush
      accent: '#E8A33D', // Marigold
      'accent-ink': '#2A1F2D',
      success: '#3E6B55', // Sage
      warning: '#9A5B00', // Ochre
      danger: '#B42318', // Brick
      info: '#2F5E8A', // Lake blue
      focus: '#2F5E8A', // Lake blue: never reads as "selected"
      overlay: '#2A1F2D',
    },
    fonts: {
      display: '"Fraunces", Georgia, "Times New Roman", serif',
      body: '"DM Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    },
    fontHref:
      'https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,700&family=Fraunces:opsz,wght,SOFT@9..144,500..600,50&display=swap',
    radius: { card: '12px', control: '9999px', chip: '9999px', sheet: '20px' },
  },
  bright: {
    name: 'bright',
    label: 'Bright Linework',
    colors: {
      bg: '#FFFFFF',
      surface: '#FFFFFF',
      'surface-2': '#F3F5FA', // Mist
      ink: '#14213D', // Midnight
      'ink-muted': '#4A5570', // Slate
      line: '#E3E7F0', // Haze
      'line-strong': '#7D879E', // Steel
      primary: '#2348D8', // Cobalt
      'primary-hover': '#1A37A8',
      'primary-ink': '#FFFFFF',
      'primary-soft': '#DCE5FF', // Ice
      accent: '#FF8A7A', // Coral
      'accent-ink': '#14213D',
      success: '#1F7A4D', // Leaf
      warning: '#8A5A00',
      danger: '#B42318',
      info: '#2348D8',
      focus: '#2348D8',
      overlay: '#14213D',
    },
    fonts: {
      display: '"Bricolage Grotesque", system-ui, sans-serif',
      body: '"Figtree", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    },
    fontHref:
      'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@600;800&family=Figtree:wght@400;500;700&display=swap',
    radius: { card: '8px', control: '10px', chip: '9999px', sheet: '16px' },
  },
};

export const defaultTheme: ThemeName = 'main';

/** Type scale: [mobile px, desktop px, line-height]. Body never below 16px on inputs (prevents iOS zoom). */
export const typeScale = {
  micro: { size: '0.75rem', lineHeight: '1rem' },
  small: { size: '0.875rem', lineHeight: '1.25rem' },
  body: { size: '1rem', lineHeight: '1.5rem' },
  lead: { size: '1.125rem', lineHeight: '1.75rem' },
  h3: { size: '1.125rem', lineHeight: '1.5rem', desktop: '1.25rem' },
  h2: { size: '1.375rem', lineHeight: '1.2', desktop: '1.75rem' },
  h1: { size: '1.75rem', lineHeight: '1.15', desktop: '2.25rem' },
  display: { size: '2rem', lineHeight: '1.05', desktop: '3rem' },
} as const;

/** Minimum touch target. WCAG 2.1 AA does not require it; we do (STO-2, one-handed use). */
export const tapTarget = '44px';

export const shadows = {
  card: '0 1px 2px rgb(42 31 45 / 0.06), 0 2px 8px rgb(42 31 45 / 0.06)',
  raised: '0 4px 16px rgb(42 31 45 / 0.12)',
  sheet: '0 -8px 32px rgb(42 31 45 / 0.18)',
} as const;

export const motion = {
  duration: { fast: '150ms', base: '200ms', slow: '250ms' },
  easing: { out: 'cubic-bezier(0.2, 0.8, 0.2, 1)', inOut: 'cubic-bezier(0.4, 0, 0.2, 1)' },
} as const;

/** Layering. Sticky bottom action bar sits below sheets; toasts sit above everything. */
export const zIndex = { sticky: '30', header: '40', overlay: '50', sheet: '60', toast: '70' } as const;

/** Mobile-first: base styles target the 390px design width; these are min-width breakpoints. */
export const breakpoints = { sm: '640px', md: '768px', lg: '1024px', xl: '1280px' } as const;

// ---------------------------------------------------------------------------

export function hexToRgbChannels(hex: string): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

/** CSS custom properties for a theme, e.g. for `style={themeCssVars(themes.bright)}` on a preview. */
export function themeCssVars(theme: Theme): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const role of colorRoles) vars[`--bb-color-${role}`] = hexToRgbChannels(theme.colors[role]);
  vars['--bb-font-display'] = theme.fonts.display;
  vars['--bb-font-body'] = theme.fonts.body;
  vars['--bb-radius-card'] = theme.radius.card;
  vars['--bb-radius-control'] = theme.radius.control;
  vars['--bb-radius-chip'] = theme.radius.chip;
  vars['--bb-radius-sheet'] = theme.radius.sheet;
  return vars;
}

/** WCAG 2.1 relative-luminance contrast ratio between two hex colours. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r = 0, g = 0, bl = 0] = hexToRgbChannels(hex)
      .split(' ')
      .map((v) => {
        const c = Number(v) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const la = lum(a);
  const lb = lum(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}
