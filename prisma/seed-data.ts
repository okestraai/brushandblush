/**
 * Seed reference data (PRD §4, §5). Prices follow the provisional launch price list in docs/pricing.md
 * (DECISIONS 2026-12-13 "Provisional launch prices"); every amount is integer cents and admin-editable (ADM-6).
 */
import type { CollectionAudience, DetailLevel, InkProfile, Pairing, AgeBand, Orientation, KitFormat, KitType } from '@prisma/client';

/**
 * SIZE-2 (owner decision 2026-12-16, DECISIONS.md): a design on its own sells at 11 x 14 and 16 x 20 only; kits and
 * art bundles also keep 5 x 7 and 8 x 10 (`kitsOnly`). 11 x 14 is the default.
 */
export const SIZES = [
  { code: '5x7', label: '5 x 7 in', widthIn: 5, heightIn: 7, aspectRatio: '5:7', basePriceCents: 1200, downloadPriceCents: 500, additionalCopyCents: 700, isDefault: false, sortOrder: 1, active: true, kitsOnly: true },
  { code: '8x10', label: '8 x 10 in', widthIn: 8, heightIn: 10, aspectRatio: '4:5', basePriceCents: 1800, downloadPriceCents: 600, additionalCopyCents: 1000, isDefault: false, sortOrder: 2, active: true, kitsOnly: true },
  { code: '11x14', label: '11 x 14 in', widthIn: 11, heightIn: 14, aspectRatio: '11:14', basePriceCents: 2600, downloadPriceCents: 700, additionalCopyCents: 1500, isDefault: true, sortOrder: 3, active: true, kitsOnly: false },
  { code: '16x20', label: '16 x 20 in', widthIn: 16, heightIn: 20, aspectRatio: '4:5', basePriceCents: 3800, downloadPriceCents: 900, additionalCopyCents: 2200, isDefault: false, sortOrder: 4, active: true, kitsOnly: false },
] as const;

export const MEDIUMS: Array<{ code: string; name: string; surface: string; inkProfile: InkProfile; kidsSafe: boolean; surchargeCents: number; sortOrder: number }> = [
  { code: 'coloured_pencils', name: 'Coloured pencils', surface: 'Smooth heavyweight drawing paper', inkProfile: 'light_grey', kidsSafe: true, surchargeCents: 0, sortOrder: 1 },
  { code: 'crayons', name: 'Crayons', surface: 'Heavyweight drawing paper', inkProfile: 'standard', kidsSafe: true, surchargeCents: 0, sortOrder: 2 },
  { code: 'markers', name: 'Markers', surface: 'Bleed-resistant marker paper', inkProfile: 'standard', kidsSafe: true, surchargeCents: 200, sortOrder: 3 },
  { code: 'watercolour', name: 'Watercolour', surface: 'Cold-press watercolour paper, 140 lb (300 gsm)', inkProfile: 'waterproof', kidsSafe: true, surchargeCents: 400, sortOrder: 4 },
  { code: 'acrylic', name: 'Acrylic', surface: 'Canvas panel', inkProfile: 'waterproof', kidsSafe: false, surchargeCents: 900, sortOrder: 5 },
];

export const SUPPLIES: Array<{ sku: string; medium: string | null; kind: 'supply_set' | 'add_on'; name: string; setSize: number | null; priceCents: number; kidsSafe: boolean; stock: number; fitsSize?: string; active?: boolean }> = [
  { sku: 'PEN-12', medium: 'coloured_pencils', kind: 'supply_set', name: 'Coloured pencil set (12) + sharpener', setSize: 12, priceCents: 900, kidsSafe: true, stock: 500 },
  { sku: 'PEN-24', medium: 'coloured_pencils', kind: 'supply_set', name: 'Coloured pencil set (24) + sharpener', setSize: 24, priceCents: 1500, kidsSafe: true, stock: 500 },
  { sku: 'CRY-12-W', medium: 'crayons', kind: 'supply_set', name: 'Washable crayon set (12)', setSize: 12, priceCents: 600, kidsSafe: true, stock: 500 },
  { sku: 'CRY-24-W', medium: 'crayons', kind: 'supply_set', name: 'Washable crayon set (24)', setSize: 24, priceCents: 1000, kidsSafe: true, stock: 500 },
  { sku: 'MRK-12', medium: 'markers', kind: 'supply_set', name: 'Marker set (12)', setSize: 12, priceCents: 1200, kidsSafe: false, stock: 500 },
  { sku: 'MRK-24', medium: 'markers', kind: 'supply_set', name: 'Marker set (24)', setSize: 24, priceCents: 2000, kidsSafe: false, stock: 500 },
  { sku: 'MRK-12-W', medium: 'markers', kind: 'supply_set', name: 'Washable marker set (12)', setSize: 12, priceCents: 1100, kidsSafe: true, stock: 500 },
  { sku: 'MRK-24-W', medium: 'markers', kind: 'supply_set', name: 'Washable marker set (24)', setSize: 24, priceCents: 1800, kidsSafe: true, stock: 500 },
  { sku: 'WTC-PAN', medium: 'watercolour', kind: 'supply_set', name: 'Paint pan set, two brushes, mixing tray', setSize: 12, priceCents: 1400, kidsSafe: false, stock: 400 },
  { sku: 'WTC-PAN-W', medium: 'watercolour', kind: 'supply_set', name: 'Washable paint pan set, two brushes, mixing tray', setSize: 12, priceCents: 1300, kidsSafe: true, stock: 400 },
  { sku: 'ACR-POT', medium: 'acrylic', kind: 'supply_set', name: 'Acrylic paint pots, three brushes, palette', setSize: 12, priceCents: 2200, kidsSafe: false, stock: 300 },
  { sku: 'ADD-BRUSH', medium: null, kind: 'add_on', name: 'Extra brush set', setSize: null, priceCents: 600, kidsSafe: true, stock: 800 },
  { sku: 'ADD-FRAME-8X10', medium: null, kind: 'add_on', name: 'Frame, 8 x 10', setSize: null, priceCents: 1800, kidsSafe: true, stock: 200, fitsSize: '8x10', active: false },
  { sku: 'ADD-FRAME-11X14', medium: null, kind: 'add_on', name: 'Frame, 11 x 14', setSize: null, priceCents: 2600, kidsSafe: true, stock: 200, fitsSize: '11x14' },
  { sku: 'ADD-FRAME-16X20', medium: null, kind: 'add_on', name: 'Frame, 16 x 20', setSize: null, priceCents: 3800, kidsSafe: true, stock: 100, fitsSize: '16x20' },
  { sku: 'ADD-APRON', medium: null, kind: 'add_on', name: 'Apron', setSize: null, priceCents: 1200, kidsSafe: true, stock: 300 },
  { sku: 'ADD-TABLE', medium: null, kind: 'add_on', name: 'Table cover', setSize: null, priceCents: 800, kidsSafe: true, stock: 300 },
];

/**
 * CFG-2 / CFG-6 / PRD §5. Null = wildcard. Every rule here disables a combination with a stable
 * `reasonCode` (analytics) and plain-words `reason` (UI copy, <= 60 chars, shown verbatim).
 */
interface SeedRule {
  size: string | null;
  medium: string | null;
  detailLevel: DetailLevel | null;
  audience: CollectionAudience | null;
  format: KitFormat | null;
  kitType: KitType | null;
  reasonCode: string;
  reason: string;
}
const rule = (r: Partial<SeedRule> & Pick<SeedRule, 'reasonCode' | 'reason'>): SeedRule => ({
  size: null, medium: null, detailLevel: null, audience: null, format: null, kitType: null, ...r,
});
export const COMPATIBILITY_RULES: SeedRule[] = [
  rule({ size: '5x7', medium: 'acrylic', reasonCode: 'canvas_min_8x10', reason: 'Acrylic comes on canvas, from 8 x 10 up' }),
  rule({ size: '5x7', detailLevel: 'intricate', reasonCode: 'intricate_min_8x10', reason: 'Intricate designs start at 8 x 10' }),
  rule({ size: '16x20', medium: 'markers', reasonCode: 'large_needs_heavy_surface', reason: '16 x 20 is canvas or heavy paper only' }),
  rule({ medium: 'acrylic', audience: 'kids', reasonCode: 'kids_washable_only', reason: 'Kids kits use washable, non-toxic supplies' }),
];

interface CollectionScenes {
  slug: string;
  scenes: Record<string, string[]>;
}

/** Sample titles per category (~30 per collection). Placeholder art is generated from the title. */
export const SAMPLE_SCENES: CollectionScenes[] = [
  {
    slug: 'couples',
    scenes: {
      'nature-and-sunsets': ['Sunset over the dunes', 'Under the old oak', 'Lakeside evening'],
      'love-stories': ['First letter', 'The long way home', 'Pages of us'],
      kisses: ['Kiss in the rain', 'Forehead kiss', 'Midnight kiss'],
      'walks-and-strolls': ['Autumn stroll', 'Hand in hand on the pier', 'Park bench pause'],
      'at-the-beach': ['Sandcastle builders', 'Shoreline footprints', 'Beach umbrella afternoon'],
      'cuddling-at-home': ['Blanket fort', 'Sunday sofa', 'Reading together'],
      'date-night': ['Candlelit dinner', 'Slow dance', 'Cooking side by side'],
      'travel-and-cities': ['Rooftop in Paris', 'Venice gondola', 'Tokyo lanterns'],
      milestones: ['The proposal', 'Wedding day', 'Keys to our first home'],
      seasonal: ["Valentine's picnic", 'Holiday lights', 'Pumpkin patch'],
      'paint-night-scenery': ['Skyline at sundown', 'Palms at golden hour', 'Moon over the bay'],
    },
  },
  {
    slug: 'kids',
    scenes: {
      animals: ['Friendly fox', 'Sleepy panda', 'Busy beavers', 'Jungle parade'],
      vehicles: ['Fire engine', 'Steam train', 'Hot air balloon'],
      dinosaurs: ['Stegosaurus stroll', 'Baby T-rex hatching', 'Dino volcano'],
      'fantasy-and-fairy-tales': ['Castle in the clouds', 'Friendly dragon', 'Fairy garden', 'Unicorn meadow'],
      space: ['Rocket launch', 'Moon picnic', 'Planet parade'],
      'under-the-sea': ['Octopus garden', 'Coral reef friends', 'Treasure chest', 'Whale song'],
      food: ['Pancake stack', 'Fruit friends', 'Pizza party'],
      'alphabet-and-numbers': ['A is for apple', 'Counting ducks', '1 to 10 garden'],
      'seasonal-and-holidays': ['Snowman family', 'Spring chicks', 'Autumn leaves'],
    },
  },
];

/**
 * Extra couples designs with explicit attributes (owner, 2026-12-14: 3 more man+woman designs per couples category).
 * Kept apart from SAMPLE_SCENES, whose detail/orientation/pairing come from position: appending there would change
 * the existing designs' attributes.
 */
export interface ExtraScene {
  collection: 'couples';
  category: string;
  title: string;
  detail: DetailLevel;
  orientation: Orientation;
  pairing: Pairing;
}
export const EXTRA_SCENES: ExtraScene[] = [
  { collection: 'couples', category: 'nature-and-sunsets', title: "Firefly field", detail: 'simple', orientation: 'portrait', pairing: 'woman_man' },
  { collection: 'couples', category: 'nature-and-sunsets', title: "Treehouse sunset", detail: 'medium', orientation: 'landscape', pairing: 'woman_man' },
  { collection: 'couples', category: 'nature-and-sunsets', title: "Kayak among the lilies", detail: 'intricate', orientation: 'portrait', pairing: 'woman_man' },
  { collection: 'couples', category: 'love-stories', title: "Spilled oranges", detail: 'simple', orientation: 'portrait', pairing: 'woman_man' },
  { collection: 'couples', category: 'love-stories', title: "Paper boats", detail: 'medium', orientation: 'landscape', pairing: 'woman_man' },
  { collection: 'couples', category: 'love-stories', title: "Planting our tree", detail: 'intricate', orientation: 'landscape', pairing: 'woman_man' },
  { collection: 'couples', category: 'kisses', title: "Lantern festival kiss", detail: 'simple', orientation: 'portrait', pairing: 'woman_man' },
  { collection: 'couples', category: 'kisses', title: "Scooter stop kiss", detail: 'medium', orientation: 'landscape', pairing: 'woman_man' },
  { collection: 'couples', category: 'kisses', title: "Sunflower field kiss", detail: 'intricate', orientation: 'portrait', pairing: 'woman_man' },
  { collection: 'couples', category: 'walks-and-strolls', title: "Flower market stroll", detail: 'simple', orientation: 'portrait', pairing: 'woman_man' },
  { collection: 'couples', category: 'walks-and-strolls', title: "Puddle jumping", detail: 'medium', orientation: 'landscape', pairing: 'woman_man' },
  { collection: 'couples', category: 'walks-and-strolls', title: "Tangled leashes", detail: 'intricate', orientation: 'landscape', pairing: 'woman_man' },
  { collection: 'couples', category: 'at-the-beach', title: "Tidepool explorers", detail: 'simple', orientation: 'portrait', pairing: 'woman_man' },
  { collection: 'couples', category: 'at-the-beach', title: "Kite on the dunes", detail: 'medium', orientation: 'landscape', pairing: 'woman_man' },
  { collection: 'couples', category: 'at-the-beach', title: "Hammock between palms", detail: 'intricate', orientation: 'portrait', pairing: 'woman_man' },
  { collection: 'couples', category: 'cuddling-at-home', title: "Flour fight", detail: 'simple', orientation: 'portrait', pairing: 'woman_man' },
  { collection: 'couples', category: 'cuddling-at-home', title: "Puzzle night", detail: 'medium', orientation: 'landscape', pairing: 'woman_man' },
  { collection: 'couples', category: 'cuddling-at-home', title: "Sunroom nap", detail: 'intricate', orientation: 'landscape', pairing: 'woman_man' },
  { collection: 'couples', category: 'date-night', title: "Roller rink", detail: 'simple', orientation: 'portrait', pairing: 'woman_man' },
  { collection: 'couples', category: 'date-night', title: "Drive-in movie", detail: 'medium', orientation: 'landscape', pairing: 'woman_man' },
  { collection: 'couples', category: 'date-night', title: "Pottery wheel date", detail: 'intricate', orientation: 'portrait', pairing: 'woman_man' },
  { collection: 'couples', category: 'travel-and-cities', title: "Hot air balloon ride", detail: 'simple', orientation: 'portrait', pairing: 'woman_man' },
  { collection: 'couples', category: 'travel-and-cities', title: "Night market", detail: 'medium', orientation: 'landscape', pairing: 'woman_man' },
  { collection: 'couples', category: 'travel-and-cities', title: "Cable car views", detail: 'intricate', orientation: 'landscape', pairing: 'woman_man' },
  { collection: 'couples', category: 'milestones', title: "Painting the nursery", detail: 'simple', orientation: 'portrait', pairing: 'woman_man' },
  { collection: 'couples', category: 'milestones', title: "Over the threshold", detail: 'medium', orientation: 'landscape', pairing: 'woman_man' },
  { collection: 'couples', category: 'milestones', title: "Golden anniversary dance", detail: 'intricate', orientation: 'portrait', pairing: 'woman_man' },
  { collection: 'couples', category: 'seasonal', title: "Snowball ambush", detail: 'simple', orientation: 'portrait', pairing: 'woman_man' },
  { collection: 'couples', category: 'seasonal', title: "Cherry blossom rowboat", detail: 'medium', orientation: 'landscape', pairing: 'woman_man' },
  { collection: 'couples', category: 'seasonal', title: "Halloween porch", detail: 'intricate', orientation: 'landscape', pairing: 'woman_man' },
  { collection: 'couples', category: 'paint-night-scenery', title: "Northern lights cabin", detail: 'simple', orientation: 'portrait', pairing: 'woman_man' },
  { collection: 'couples', category: 'paint-night-scenery', title: "Lavender fields at sunset", detail: 'medium', orientation: 'landscape', pairing: 'woman_man' },
  { collection: 'couples', category: 'paint-night-scenery', title: "Cliffside lighthouse", detail: 'intricate', orientation: 'portrait', pairing: 'woman_man' },
];

export const COUPLE_PAIRINGS: Pairing[] = ['woman_man', 'two_women', 'two_men'];
export const KIDS_AGE_BANDS: AgeBand[] = ['age_3_5', 'age_6_8', 'age_9_12'];
export const ORIENTATIONS: Orientation[] = ['portrait', 'landscape'];
export const COUPLES_DETAIL: DetailLevel[] = ['simple', 'medium', 'intricate'];
export const KIDS_DETAIL: DetailLevel[] = ['simple', 'simple', 'medium'];

export const slugify = (s: string): string =>
  s
    .toLowerCase()
    .replace(/'/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Slugs of every sample design the seed writes (tests scope their assertions to these). */
export const SAMPLE_DESIGN_SLUGS: string[] = [
  ...SAMPLE_SCENES.flatMap((c) => Object.values(c.scenes).flat().map(slugify)),
  ...EXTRA_SCENES.map((e) => slugify(e.title)),
];

// ─── Curated kits (BUN-1..8, 2026-12-14) ─────────────────────────────────────
// The starter curation. The seed creates a kit only when its slug is missing, so edits made in admin (BUN-7) survive
// a reseed. Couples kits list an even number of designs (BUN-2) in curator order: the 2-design kit takes the first two,
// so those lead with designs that also print at 5 x 7. Group kits ask for the head count at purchase (BUN-3).
export interface LaunchKit {
  slug: string;
  name: string;
  description: string;
  kind: 'couples' | 'group';
  pairing: 'woman_man' | 'two_women' | 'two_men' | null;
  designs: string[];
}

export const LAUNCH_KITS: LaunchKit[] = [
  // Mixed-category couples kits.
  { slug: 'sunset-lovers', name: 'Sunset lovers', description: 'Six golden-hour scenes, from the dunes to the lighthouse cliffs. Made for warm palettes and slow evenings.', kind: 'couples', pairing: 'woman_man', designs: ['sunset-over-the-dunes', 'lavender-fields-at-sunset', 'firefly-field', 'skyline-at-sundown', 'treehouse-sunset', 'cliffside-lighthouse'] },
  { slug: 'date-night-in', name: 'Date night in', description: 'Blanket forts, puzzles and a flour fight: cosy scenes for a night at home together.', kind: 'couples', pairing: 'woman_man', designs: ['blanket-fort', 'puzzle-night', 'flour-fight', 'candlelit-dinner', 'first-letter', 'sunroom-nap'] },
  { slug: 'around-the-world', name: 'Around the world', description: 'Paris rooftops, night markets and a balloon over the fields. Travel together, one page at a time.', kind: 'couples', pairing: 'woman_man', designs: ['rooftop-in-paris', 'hot-air-balloon-ride', 'night-market', 'scooter-stop-kiss', 'lantern-festival-kiss', 'cable-car-views'] },
  { slug: 'seasons-of-love', name: 'Seasons of love', description: 'A scene for every season: blossom, sunflowers, autumn leaves and a snowball ambush.', kind: 'couples', pairing: 'woman_man', designs: ['valentines-picnic', 'snowball-ambush', 'cherry-blossom-rowboat', 'autumn-stroll', 'sunflower-field-kiss', 'halloween-porch'] },
  { slug: 'milestones-and-memories', name: 'Milestones & memories', description: 'The proposal, the first home, the nursery and a golden anniversary dance. Your story so far.', kind: 'couples', pairing: 'woman_man', designs: ['the-proposal', 'over-the-threshold', 'painting-the-nursery', 'paper-boats', 'planting-our-tree', 'golden-anniversary-dance'] },
  // Two women and two men, collected across categories.
  { slug: 'two-women-favourites', name: 'Two women: our favourites', description: 'Six of our favourite scenes with two women, from a forehead kiss to a gondola in Venice.', kind: 'couples', pairing: 'two_women', designs: ['forehead-kiss', 'slow-dance', 'shoreline-footprints', 'sunday-sofa', 'venice-gondola', 'wedding-day'] },
  { slug: 'two-men-favourites', name: 'Two men: our favourites', description: 'Six of our favourite scenes with two men, from Tokyo lanterns to the keys to a first home.', kind: 'couples', pairing: 'two_men', designs: ['midnight-kiss', 'cooking-side-by-side', 'reading-together', 'tokyo-lanterns', 'lakeside-evening', 'keys-to-our-first-home'] },
  // One kit per couples category.
  { slug: 'golden-hour-together', name: 'Golden hour together', description: 'Nature and sunsets: dunes, fireflies, a treehouse and a kayak among the lilies.', kind: 'couples', pairing: 'woman_man', designs: ['sunset-over-the-dunes', 'firefly-field', 'treehouse-sunset', 'kayak-among-the-lilies'] },
  { slug: 'our-love-story', name: 'Our love story', description: 'Love stories: a first letter, spilled oranges, paper boats and a tree planted together.', kind: 'couples', pairing: 'woman_man', designs: ['first-letter', 'spilled-oranges', 'paper-boats', 'planting-our-tree'] },
  { slug: 'stolen-kisses', name: 'Stolen kisses', description: 'Kisses in the rain, under lanterns, by a scooter and in a field of sunflowers.', kind: 'couples', pairing: 'woman_man', designs: ['kiss-in-the-rain', 'lantern-festival-kiss', 'scooter-stop-kiss', 'sunflower-field-kiss'] },
  { slug: 'wander-with-me', name: 'Wander with me', description: 'Walks and strolls: autumn leaves, the flower market, puddles and two tangled leashes.', kind: 'couples', pairing: 'woman_man', designs: ['autumn-stroll', 'flower-market-stroll', 'puddle-jumping', 'tangled-leashes'] },
  { slug: 'beach-days', name: 'Beach days', description: 'At the beach: sandcastles, a kite on the dunes, tide pools and a hammock between palms.', kind: 'couples', pairing: 'woman_man', designs: ['sandcastle-builders', 'kite-on-the-dunes', 'tidepool-explorers', 'hammock-between-palms'] },
  { slug: 'cosy-at-home', name: 'Cosy at home', description: 'Cuddling at home: a blanket fort, a flour fight, puzzle night and a sunroom nap.', kind: 'couples', pairing: 'woman_man', designs: ['blanket-fort', 'flour-fight', 'puzzle-night', 'sunroom-nap'] },
  { slug: 'date-night-out', name: 'Date night out', description: 'Date night: candlelight, the roller rink, a drive-in movie and the pottery wheel.', kind: 'couples', pairing: 'woman_man', designs: ['candlelit-dinner', 'roller-rink', 'drive-in-movie', 'pottery-wheel-date'] },
  { slug: 'passport-for-two', name: 'Passport for two', description: 'Travel and cities: a Paris rooftop, a hot air balloon, a night market and a cable car.', kind: 'couples', pairing: 'woman_man', designs: ['rooftop-in-paris', 'hot-air-balloon-ride', 'night-market', 'cable-car-views'] },
  { slug: 'big-moments', name: 'Big moments', description: 'Milestones: the proposal, painting the nursery, over the threshold and a golden anniversary.', kind: 'couples', pairing: 'woman_man', designs: ['the-proposal', 'painting-the-nursery', 'over-the-threshold', 'golden-anniversary-dance'] },
  { slug: 'through-the-seasons', name: 'Through the seasons', description: 'Seasonal: a Valentine picnic, a snowball ambush, a blossom rowboat and a Halloween porch.', kind: 'couples', pairing: 'woman_man', designs: ['valentines-picnic', 'snowball-ambush', 'cherry-blossom-rowboat', 'halloween-porch'] },
  { slug: 'paint-night-at-home', name: 'Paint night at home', description: 'Paint night scenery: a skyline at sundown, northern lights, lavender fields and a lighthouse.', kind: 'couples', pairing: 'woman_man', designs: ['skyline-at-sundown', 'northern-lights-cabin', 'lavender-fields-at-sunset', 'cliffside-lighthouse'] },
  // Group kits: the head count is chosen at purchase; copies are spread across the scenes.
  { slug: 'paint-night-party', name: 'Paint night party', description: 'Scenery-led canvases for a group paint night: skylines, palms, moonlit bays and lavender fields.', kind: 'group', pairing: null, designs: ['skyline-at-sundown', 'palms-at-golden-hour', 'moon-over-the-bay', 'lavender-fields-at-sunset', 'northern-lights-cabin', 'cliffside-lighthouse'] },
  { slug: 'celebration', name: 'Celebration', description: 'Engagements, weddings and anniversaries: romantic scenes for a party that paints together.', kind: 'group', pairing: null, designs: ['the-proposal', 'wedding-day', 'slow-dance', 'lantern-festival-kiss', 'candlelit-dinner', 'golden-anniversary-dance'] },
  { slug: 'team-social', name: 'Team social', description: 'Easy-going travel and outdoor scenes for a team or friends night: gondolas, kites and old oaks.', kind: 'group', pairing: null, designs: ['venice-gondola', 'tokyo-lanterns', 'hot-air-balloon-ride', 'sandcastle-builders', 'kite-on-the-dunes', 'under-the-old-oak'] },
];
