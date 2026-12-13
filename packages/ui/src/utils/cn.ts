/** Joins class names, skipping falsy values. Tiny on purpose: no runtime dependency. */
export function cn(...parts: Array<string | false | null | undefined | 0>): string {
  return parts.filter(Boolean).join(' ');
}

/** Visible focus ring used by every interactive component (WCAG 2.4.7). */
export const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-bg';
