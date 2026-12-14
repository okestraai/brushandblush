import { useLayoutEffect } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

/**
 * Opens every new page at the top (2026-12-13, user request).
 * - Only a change of path counts: query-only changes (the order builder's ?step=, listing filters) keep the scroll.
 * - Back/forward (POP) is left to the browser so returning to a listing keeps your place.
 * - A link with a #hash scrolls to that element instead.
 * `behavior: 'instant'` overrides any CSS `scroll-behavior: smooth`, so the old page never visibly scrolls.
 */
export function ScrollToTop() {
  const { pathname, hash } = useLocation();
  const navType = useNavigationType();

  useLayoutEffect(() => {
    if (navType === 'POP') return;
    if (hash) {
      const el = document.getElementById(decodeURIComponent(hash.slice(1)));
      if (el) {
        el.scrollIntoView({ block: 'start' });
        return;
      }
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run on path changes only
  }, [pathname]);

  return null;
}
