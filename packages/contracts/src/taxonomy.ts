import type { CollectionAudience, DesignRating, Storefront } from './enums';

/**
 * Launch taxonomy from PRD §4, MVP scope: Couples and Kids only (Intimate removed 2026-12-13).
 * The seed loads exactly this; the admin console edits it afterwards.
 */
export interface TaxonomyCategory {
  slug: string;
  name: string;
  /** Rating every design in this category carries by default. */
  rating: DesignRating;
}
export interface TaxonomyCollection {
  storefront: Storefront;
  slug: string;
  name: string;
  audience: CollectionAudience;
  categories: TaxonomyCategory[];
}

const g = (slug: string, name: string): TaxonomyCategory => ({ slug, name, rating: 'general' });
const k = (slug: string, name: string): TaxonomyCategory => ({ slug, name, rating: 'kids' });

export const LAUNCH_TAXONOMY: TaxonomyCollection[] = [
  {
    storefront: 'main',
    slug: 'couples',
    name: 'Couples',
    audience: 'couples',
    categories: [
      g('nature-and-sunsets', 'Nature and sunsets'),
      g('love-stories', 'Love stories'),
      g('kisses', 'Kisses'),
      g('walks-and-strolls', 'Walks and strolls'),
      g('at-the-beach', 'At the beach'),
      g('cuddling-at-home', 'Cuddling at home'),
      g('date-night', 'Date night'),
      g('travel-and-cities', 'Travel and cities'),
      g('milestones', 'Milestones'),
      g('seasonal', 'Seasonal'),
      // Added 2026-12-13: sunsets, skylines and moonlit scenery with the couple small in frame (paint-and-sip demand).
      g('paint-night-scenery', 'Paint night scenery'),
    ],
  },
  {
    storefront: 'main',
    slug: 'kids',
    name: 'Kids',
    audience: 'kids',
    categories: [
      k('animals', 'Animals'),
      k('vehicles', 'Vehicles'),
      k('dinosaurs', 'Dinosaurs'),
      k('fantasy-and-fairy-tales', 'Fantasy and fairy tales'),
      k('space', 'Space'),
      k('under-the-sea', 'Under the sea'),
      k('food', 'Food'),
      k('alphabet-and-numbers', 'Alphabet and numbers'),
      k('seasonal-and-holidays', 'Seasonal and holidays'),
    ],
  },
];

/** "Groups" is a merchandising view over Couples designs, not a collection (PRD §4). */
export interface TaxonomyMerchView {
  slug: string;
  name: string;
  audience: CollectionAudience;
  description: string;
}
export const LAUNCH_MERCH_VIEWS: TaxonomyMerchView[] = [
  { slug: 'groups', name: 'Groups', audience: 'couples', description: 'Designs that work for parties and group sessions.' },
];
