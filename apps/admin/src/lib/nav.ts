import { ADMIN_AREAS, type AdminArea } from '@bb/contracts';

/** Left-nav order (admin.md §1). Areas come from `areasForRole` (ADM-1); hidden areas are absent, not disabled. */
export const NAV_ORDER: AdminArea[] = ['review', 'catalog', 'uploads', 'reviews', 'orders', 'prices', 'pipeline', 'settings', 'audit'];

export const AREA_PATH: Record<AdminArea, string> = {
  review: '/review',
  catalog: '/catalog',
  uploads: '/uploads',
  reviews: '/reviews',
  orders: '/orders',
  prices: '/prices',
  pipeline: '/pipeline',
  settings: '/settings',
  audit: '/audit',
};

export function navItems(allowed: AdminArea[]): Array<{ area: AdminArea; label: string; path: string }> {
  return NAV_ORDER.filter((a) => allowed.includes(a)).map((area) => ({ area, label: ADMIN_AREAS[area].label, path: AREA_PATH[area] }));
}

export function areaForPath(path: string, allowed: AdminArea[]): AdminArea | null {
  const hit = NAV_ORDER.find((a) => path === AREA_PATH[a] || path.startsWith(`${AREA_PATH[a]}/`));
  if (hit && allowed.includes(hit)) return hit;
  return navItems(allowed)[0]?.area ?? null;
}
