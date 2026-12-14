/**
 * Campaign lifestyle photography (apps/web/public/images/lifestyle). Each image ships at 2000px (`name.webp`) and
 * 1000px (`name-sm.webp`). Use with <ImageFrame {...lifestyle('for-two', '(min-width:1024px) 50vw, 100vw')} />.
 * CAT-7: kids imagery only on kids surfaces; couples imagery never on kids pages.
 */
export type LifestyleImage = 'hero-paint-night' | 'for-two' | 'groups' | 'kids' | 'custom-photo' | 'kit-flatlay' | 'finished-skyline';

export const LIFESTYLE_ALT: Record<LifestyleImage, string> = {
  'hero-paint-night': 'Two people’s hands painting a watercolour city skyline at sunset, with candles and glasses of red wine on the table',
  'for-two': 'A couple seen from behind, colouring a scene together on a sofa',
  groups: 'Friends around a table at a paint party, each colouring their own sheet',
  kids: 'A child’s hands colouring a dinosaur outline with crayons',
  'custom-photo': 'A photo of a golden retriever beside the line-drawing outline made from it, with coloured pencils and a brush',
  'kit-flatlay': 'An open Brush and Blush kit box with an outline sheet, coloured pencils, watercolour pans, brushes, a colour guide and an apron',
  'finished-skyline': 'A finished painting of a river city skyline at sunset on a small easel, beside a glass of rosé, brushes and a palette',
};

export function lifestyle(name: LifestyleImage, sizes = '(min-width: 1024px) 50vw, 100vw') {
  return {
    src: `/images/lifestyle/${name}-sm.webp`,
    srcSet: `/images/lifestyle/${name}-sm.webp 1000w, /images/lifestyle/${name}.webp 2000w`,
    sizes,
    alt: LIFESTYLE_ALT[name],
  };
}
