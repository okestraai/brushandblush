import { Route } from 'react-router-dom';
import { registerConfigurator } from './design/slots';
import { OrderBuilder } from './configurator/OrderBuilder';
import { GroupPackPage } from './configurator/GroupPackPage';
import { EventsPage } from './configurator/EventsPage';
import { CartPage } from './cart/CartPage';
import { CheckoutPage } from './checkout/CheckoutPage';
import { TestPaymentPage } from './checkout/TestPaymentPage';
import { ConfirmationPage } from './checkout/ConfirmationPage';
import { DownloadExpiredPage, DownloadsPage, OrderDetailPage, OrdersPage } from './account/orders/OrdersPages';
import { PrivacyPage } from './account/PrivacyPage';

// The design page (catalog lane) renders the stepped order builder through its configurator slot.
// Keyed by design: moving from one design page to another starts a fresh builder (no scenes carried across).
registerConfigurator((props) => <OrderBuilder key={props.design.id} {...props} />);

/** Commerce lane routes (ia.md §1, §2). Spread inside the layout route in App.tsx. */
export function commerceRoutes() {
  return (
    <>
      <Route path="groups/pack" element={<GroupPackPage />} />
      <Route path="groups/events" element={<EventsPage />} />
      <Route path="cart" element={<CartPage />} />
      <Route path="checkout" element={<CheckoutPage />} />
      <Route path="checkout/test-payment" element={<TestPaymentPage />} />
      <Route path="order/confirmed" element={<ConfirmationPage />} />
      <Route path="order/:number/confirmed" element={<ConfirmationPage />} />
      <Route path="order/:number" element={<OrderDetailPage />} />
      <Route path="account/orders" element={<OrdersPage />} />
      <Route path="account/orders/:number" element={<OrderDetailPage />} />
      <Route path="account/downloads" element={<DownloadsPage />} />
      <Route path="account/privacy" element={<PrivacyPage />} />
      <Route path="download/expired" element={<DownloadExpiredPage />} />
    </>
  );
}
