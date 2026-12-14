import { useEffect } from 'react';
import { create } from 'zustand';
import {
  COMMERCE_ROUTES,
  type AddCartItemRequest,
  type AddCartItemsRequest,
  type CartDto,
  type CheckoutQuoteRequest,
  type CheckoutQuoteResponse,
  type CreateCheckoutRequest,
  type CreateCheckoutResponse,
  type EventEnquiryRequest,
  type GroupPackRequest,
  type OrderByPaymentResponse,
  type OrderDto,
  type QuoteRequest,
  type QuoteResponse,
  type UpdateCartItemRequest,
} from '@bb/contracts';
import { http } from './http';

/** Commerce lane data access (cart, checkout, orders). All prices come from the server in integer cents. */
export const commerceApi = {
  quote: (designId: string, body: QuoteRequest) => http<QuoteResponse>(COMMERCE_ROUTES.quote(designId), { method: 'POST', json: body }),
  cart: () => http<CartDto>(COMMERCE_ROUTES.cart),
  addItem: (body: Partial<AddCartItemRequest>) => http<CartDto>(COMMERCE_ROUTES.cartItems, { method: 'POST', json: body }),
  /** Order builder: every scene in one all-or-nothing write, with the review step's supply answers (CFG-5). */
  addItems: (body: AddCartItemsRequest) => http<CartDto>(COMMERCE_ROUTES.cartItemsBulk, { method: 'POST', json: body }),
  /** Order builder review: the cart as it would be with these lines (server-priced, nothing saved). */
  previewCart: (lines: AddCartItemRequest[], supplyChoices: AddCartItemsRequest['supplyChoices'] = []) => http<CartDto>(COMMERCE_ROUTES.cartPreview, { method: 'POST', json: { lines, supplyChoices } }),
  updateItem: (id: string, body: UpdateCartItemRequest) => http<CartDto>(COMMERCE_ROUTES.cartItem(id), { method: 'PATCH', json: body }),
  removeItem: (id: string) => http<CartDto>(COMMERCE_ROUTES.cartItem(id), { method: 'DELETE' }),
  applyPromo: (code: string) => http<CartDto>(COMMERCE_ROUTES.cartPromo, { method: 'POST', json: { code } }),
  clearPromo: () => http<CartDto>(COMMERCE_ROUTES.cartPromo, { method: 'DELETE' }),
  supplyChoice: (mediumId: string, choice: string | null) => http<CartDto>(COMMERCE_ROUTES.cartSupplyChoices, { method: 'POST', json: { mediumId, choice } }),
  acceptPrices: () => http<CartDto>(COMMERCE_ROUTES.cartAcceptPrices, { method: 'POST' }),
  groupPack: (body: GroupPackRequest) => http<CartDto>(COMMERCE_ROUTES.groupPacks, { method: 'POST', json: body }),
  enquiry: (body: EventEnquiryRequest) => http<{ id: string }>(COMMERCE_ROUTES.eventEnquiries, { method: 'POST', json: body }),
  checkoutQuote: (body: CheckoutQuoteRequest) => http<CheckoutQuoteResponse>(COMMERCE_ROUTES.checkoutQuote, { method: 'POST', json: body }),
  createCheckout: (body: CreateCheckoutRequest) => http<CreateCheckoutResponse>(COMMERCE_ROUTES.checkoutSessions, { method: 'POST', json: body }),
  mockPay: (sessionId: string, outcome: 'succeed' | 'decline') => http<unknown>(COMMERCE_ROUTES.mockPayment(sessionId), { method: 'POST', json: { outcome } }),
  byPayment: (ref: string) => http<OrderByPaymentResponse>(COMMERCE_ROUTES.orderByPayment(ref)),
  orders: () => http<OrderDto[]>(COMMERCE_ROUTES.orders),
  order: (number: string, t?: string | null) => http<OrderDto>(`${COMMERCE_ROUTES.order(number)}${t ? `?t=${encodeURIComponent(t)}` : ''}`),
  cancel: (number: string, t?: string | null) => http<OrderDto>(`${COMMERCE_ROUTES.orderCancel(number)}${t ? `?t=${encodeURIComponent(t)}` : ''}`, { method: 'POST' }),
  reissue: (number: string, t?: string | null) => http<OrderDto>(`${COMMERCE_ROUTES.orderDownloadsReissue(number)}${t ? `?t=${encodeURIComponent(t)}` : ''}`, { method: 'POST' }),
  deleteAccount: () => http<{ status: string }>('/api/account/delete', { method: 'POST', json: { confirm: true } }),
};

/** Cart badge state, shared by the header and every page that changes the cart. */
interface CartState {
  cart: CartDto | null;
  set: (cart: CartDto) => void;
  load: () => Promise<void>;
}
export const useCart = create<CartState>((set) => ({
  cart: null,
  set: (cart) => set({ cart }),
  load: async () => {
    try {
      set({ cart: await commerceApi.cart() });
    } catch {
      /* the badge stays empty when the API is unreachable */
    }
  },
}));

export function useCartLoader(): CartDto | null {
  const { cart, load } = useCart();
  useEffect(() => {
    if (!cart) void load();
  }, [cart, load]);
  return cart;
}

/** Page title in brand form (brand.md: "Brush and Blush"). */
export function usePageTitle(title: string): void {
  useEffect(() => {
    document.title = title ? `${title} · Brush and Blush` : 'Brush and Blush';
  }, [title]);
}
