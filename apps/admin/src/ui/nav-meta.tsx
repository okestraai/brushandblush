import type { AdminArea } from '@bb/contracts';
import type { LucideIcon } from 'lucide-react';
import { ClipboardCheck, Library, MessageSquareQuote, Receipt, ScrollText, Settings2, ShieldAlert, Tags, Workflow } from 'lucide-react';

/** Presentation for each admin area: icon, sidebar group, one-line description and its `g` chord (if any). */
export const AREA_META: Record<AdminArea, { icon: LucideIcon; group: string; description: string; chord?: string }> = {
  review: { icon: ClipboardCheck, group: 'Catalog', description: 'Approve, reject or send back new designs.', chord: 'g r' },
  catalog: { icon: Library, group: 'Catalog', description: 'Search designs, change ratings, schedule and retire.' },
  pipeline: { icon: Workflow, group: 'Catalog', description: 'Seeding runs, costs and counts.' },
  uploads: { icon: ShieldAlert, group: 'Moderation', description: 'Customer photos the scanner was unsure about.', chord: 'g u' },
  reviews: { icon: MessageSquareQuote, group: 'Moderation', description: 'Pending customer reviews, oldest first.' },
  orders: { icon: Receipt, group: 'Commerce', description: 'Find orders, add notes, hold, refund and reprint.', chord: 'g o' },
  prices: { icon: Tags, group: 'Commerce', description: 'Size, medium and supply prices; promo codes.' },
  settings: { icon: Settings2, group: 'Store', description: 'Store settings and feature switches.' },
  audit: { icon: ScrollText, group: 'Store', description: 'Who did what, and when.' },
};

export const GROUP_ORDER = ['Catalog', 'Moderation', 'Commerce', 'Store'];
