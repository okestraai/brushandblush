import { z } from 'zod';

/** ANA-1 event names (docs/design/ia.md §5). First-party analytics store is not built yet (PRD-review gap). */
export const ANALYTICS_EVENTS = [
  'view_collection',
  'view_design',
  'configure',
  'configure_blocked',
  'add_to_cart',
  'cart_dedup_prompt',
  'cart_dedup_choice',
  'begin_checkout',
  'checkout_step_complete',
  'pay',
  'payment_failed',
  'search',
  'search_no_results',
  'filter_change',
  'download_file',
  'download_link_reissue',
  'download_limit_reached',
  'sign_in',
  'sign_up',
  'sign_out',
] as const;
export const AnalyticsEvent = z.enum(ANALYTICS_EVENTS);
export type AnalyticsEvent = z.infer<typeof AnalyticsEvent>;
