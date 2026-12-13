import { create } from 'zustand';
import { ApiFailure, catalogApi } from '../catalog/api';

/** Saved design ids for hearts on tiles and the design page (CAT-9). Loaded once per page load. */
interface WishlistState {
  ids: Set<string>;
  status: 'idle' | 'loading' | 'ready' | 'signed_out' | 'error';
  load: () => Promise<void>;
  /** Returns false when the visitor must sign in first. */
  toggle: (designId: string) => Promise<boolean>;
}

export const useWishlistStore = create<WishlistState>((set, get) => ({
  ids: new Set(),
  status: 'idle',
  load: async () => {
    if (get().status !== 'idle') return;
    set({ status: 'loading' });
    try {
      const w = await catalogApi.wishlist();
      set({ ids: new Set(w.designIds), status: 'ready' });
    } catch (e) {
      set({ status: e instanceof ApiFailure && e.status === 401 ? 'signed_out' : 'error' });
    }
  },
  toggle: async (designId) => {
    if (get().status === 'signed_out') return false;
    const saved = get().ids.has(designId);
    try {
      const w = saved ? await catalogApi.wishlistRemove(designId) : await catalogApi.wishlistAdd(designId);
      set({ ids: new Set(w.designIds), status: 'ready' });
      return true;
    } catch (e) {
      if (e instanceof ApiFailure && e.status === 401) {
        set({ status: 'signed_out' });
        return false;
      }
      throw e;
    }
  },
}));
