# Brush and Blush: launch price list (provisional)

Set 2026-12-13 so the store can run with real numbers. Every amount is US dollars, stored as integer
cents, and editable in admin price management (ADM-6) without a release. These are working prices:
revisit once fulfilment-partner and supply costs are known (PRD §15 open question on margin).

## How a price is built

```
shipped item = outline(size) + additional copy(size) × (copies − 1) + surface(medium) × copies
             + supply set (Full kit only) + custom surcharge (custom designs) + add-ons
download     = download(size) (+ custom download surcharge)
```

Paper/canvas is chosen from the medium (CFG-1), so its cost is the per-sheet surface surcharge.

## Outline prints (per design)

| Size | First copy | Each additional copy | Download (PDF + PNG) |
|---|---|---|---|
| 5 x 7 | $12 | +$7 | $5 |
| 8 x 10 (default) | $18 | +$10 | $6 |
| 11 x 14 | $26 | +$15 | $7 |
| 16 x 20 | $38 | +$22 | $9 |

Customers choose the number of copies (default 2 for Couples designs, 1 elsewhere). 11 x 14 and 16 x 20 show a hint that one large sheet can be shared.

## Surface surcharge (per sheet, set by the medium)

| Medium | Surface | Per sheet |
|---|---|---|
| Coloured pencils | Smooth heavyweight drawing paper | $0 |
| Crayons | Heavyweight drawing paper | $0 |
| Markers | Bleed-resistant marker paper | +$2 |
| Watercolour | Cold-press 140 lb paper | +$4 |
| Acrylic | Canvas panel | +$9 |

## Supply sets (Full kit adds one; the 24-colour upgrade is the price difference)

| Set | 12 | 24 |
|---|---|---|
| Coloured pencils + sharpener | $9 | $15 |
| Crayons, washable | $6 | $10 |
| Markers (standard or washable) | $12 | $20 |
| Watercolour pans, two brushes, mixing tray | $14 | (n/a) |
| Acrylic pots, three brushes, palette | $22 | (n/a) |

Kids sets are the washable versions at the same price (washable markers $11/$18, washable watercolour $13).
Cart de-duplication (CFG-5): choosing "one set" for two designs saves the set price.

## Add-ons

Extra brush set $6 · Apron $12 · Table cover $8 · Frame 8 x 10 $18 · Frame 11 x 14 $26 · Frame 16 x 20 $38.

## Custom photo outlines

- Custom surcharge: **+$15 per custom design**, on top of the normal print price (covers conversion and moderation).
- Custom download: **$14** at any size.
- Regenerations within the cap are free.

## Group packs (CFG-7)

- Group packs are the copies control at higher numbers. Volume discount on outline prints only: 6–11 sheets 10% off, 12–19 sheets 15% off, 20–30 sheets 20% off.
- Shared supplies: one supply set per 2 people (rounded up).
- Over 30 copies goes to the "contact us for events" form.

## Shipping (US only)

| Option | Price |
|---|---|
| Standard (5–8 business days incl. production) | $6.95, **free on orders of $60 or more** |
| Expedited (3–4 business days incl. production) | $14.95 (hidden when paints are in the cart, FUL-8) |
| Second address (two-address orders) | each extra shipment charged at its own rate; the free-shipping threshold applies per shipment |
| Download-only orders | no shipping |

## Gifting

Gift message card and price-free packing slip: free.

## Worked examples (8 x 10)

| Order | Price |
|---|---|
| 2 copies, coloured pencils, Full kit (12) | 18 + 10 + 0 + 9 = **$37** |
| 2 copies, watercolour, Full kit | 18 + 10 + 4×2 + 14 = **$50** |
| 2 copies, acrylic, Full kit | 18 + 10 + 9×2 + 22 = **$68** |
| 1 copy, outline only, markers paper | 18 + 2 = **$20** |
| Download | **$6** |
| Custom, 2 copies, watercolour, Full kit | 50 + 15 = **$65** |
