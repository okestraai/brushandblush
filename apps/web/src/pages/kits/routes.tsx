import { Route } from 'react-router-dom';
import { KitsPage } from './KitsPage';
import { KitPage } from './KitPage';
import { BuildBundlePage } from './BuildBundlePage';

/** Kits routes (BUN-1..6). Spread inside the layout route in App.tsx. `/kits/build` is matched before `/kits/:slug`. */
export function kitsRoutes() {
  return (
    <>
      <Route path="kits" element={<KitsPage />} />
      <Route path="kits/build" element={<BuildBundlePage />} />
      <Route path="kits/:slug" element={<KitPage />} />
    </>
  );
}
