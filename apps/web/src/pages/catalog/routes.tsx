import { Route } from 'react-router-dom';
import { HomePage } from './HomePage';
import { ListingPage } from './ListingPage';
import { DesignPage } from '../design/DesignPage';
import { SharedWishlistPage, WishlistPage } from '../wishlist/WishlistPage';

/**
 * Catalog lane routes (ia.md §1). Spread inside the app's <Routes> (layout belongs to commerce-engineer):
 *   <Routes><Route element={<Layout/>}>{catalogRoutes()}…</Route></Routes>
 * Keys keep each collection's listing state separate when navigating between them.
 * `/custom` is owned by custom-outline-engineer.
 */
export function catalogRoutes() {
  return (
    <>
      <Route index element={<HomePage />} />
      <Route path="couples" element={<ListingPage key="couples" mode={{ kind: 'collection', collection: 'couples' }} />} />
      <Route path="couples/:category" element={<ListingPage key="couples" mode={{ kind: 'collection', collection: 'couples' }} />} />
      <Route path="kids" element={<ListingPage key="kids" mode={{ kind: 'collection', collection: 'kids' }} />} />
      <Route path="kids/:category" element={<ListingPage key="kids" mode={{ kind: 'collection', collection: 'kids' }} />} />
      <Route path="groups" element={<ListingPage key="groups" mode={{ kind: 'view', defaultView: 'groups' }} />} />
      <Route path="groups/:view" element={<ListingPage key="groups" mode={{ kind: 'view', defaultView: 'groups' }} />} />
      <Route path="search" element={<ListingPage key="search" mode={{ kind: 'search' }} />} />
      <Route path="designs/:slug" element={<DesignPage />} />
      <Route path="wishlist" element={<WishlistPage />} />
      <Route path="wishlist/shared/:token" element={<SharedWishlistPage />} />
    </>
  );
}
