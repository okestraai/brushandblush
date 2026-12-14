/**
 * Showcase sample art (2026-12-13): 3 designs per category with real Higgsfield outlines and coloured samples.
 * Generation itself runs through the Higgsfield MCP (no API key in .env yet); this script does everything around it,
 * so it lives in the repo instead of a scratchpad.
 *
 *   npm run sample-art -- manifest              build prisma/seed-assets/samples.json from showcase-scenes.json (keeps job ids)
 *   npm run sample-art -- todo outline|coloured  print the outstanding MCP batch requests (8 per batch); never lists done work
 *   npm run sample-art -- record outline|coloured <slug> <jobId> [v4]   remember a Higgsfield job for a design
 *   npm run sample-art -- process <rawDir> [slug...]   SIZE-1 gate each raw outline, write master.svg + gate.json
 *   npm run sample-art -- colour <rawDir> [slug...]    raw coloured PNG -> <=1200 px watermarked coloured.png (CAT-5)
 *   npm run sample-art -- report <out.html>      contact sheet: outline next to coloured sample, gate status
 *   npm run sample-art -- push | pull            coloured.png to / from Azure Blob `seed-assets` (kept out of git)
 *
 * Rules:
 *  - Nothing already generated is generated again: a design with a master.svg (or a recorded outline job) is never in
 *    the outline todo; one with a recorded coloured job is never in the coloured todo. New outlines are also checked
 *    against every existing outline's perceptual hash (duplicateOf).
 *  - SIZE-1: an outline must be colourable at every size it is sold at (all active sizes; intricate never at 5x7).
 *    A miss is retried once with the strict lineart v4 wording; the seed sells only the sizes in gate.json `offered`.
 */
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { QueueImagingClient } from '../src/imaging';

const ROOT = resolve(__dirname, '..', '..');
const ASSETS = join(ROOT, 'prisma', 'seed-assets');
const MANIFEST = join(ASSETS, 'samples.json');
const SCENES = join(__dirname, 'showcase-scenes.json');
const BATCH = 8; // Higgsfield runs at most 8 jobs at once
const MIN_REGION_MM = { couples: 2.5, kids: 5 } as const; // MIN_REGION_TENTHS_MM / MIN_REGION_KIDS_TENTHS_MM defaults
const LINE_PT = 1.5;
// Visual check 2026-12-13: level 3 merges nearby lines into blobs (faces and hands crackle); 1 is the most that keeps the drawing intact.
const BRIDGE_LEVELS = [0, 0.5, 1];

type Detail = 'simple' | 'medium' | 'intricate';
interface Scene {
  slug: string;
  collection: 'couples' | 'kids';
  category: string;
  detail: Detail;
  orientation: 'portrait' | 'landscape';
  pairing?: 'woman_man' | 'two_women' | 'two_men';
  ageBand?: 'age_3_5' | 'age_6_8' | 'age_9_12';
  scene: string;
  existing?: boolean;
  allowLetters?: boolean;
}
interface Palette {
  palette: Array<{ name: string; hex: string }>;
  notes: string;
}
interface Sample extends Scene {
  outlinePrompt: string;
  outlinePromptStrict: string;
  colouredPrompt: string;
  colourGuide: Palette;
  outlineJobId?: string;
  outlineTemplate?: 3 | 4;
  colouredJobId?: string;
  /** Higgsfield media id of an uploaded outline, for designs whose outline job id was not kept (the first 14). */
  referenceMediaId?: string;
  gate?: { passed: boolean; reasons: string[]; offered: string[]; phash: string; duplicateOf: string | null; bridgeLevel?: number };
}

// ── prompt building (lineart v3 / v4 wording, pipeline/prompts) ──
const SUBJECT = { woman_man: 'a woman and a man, both adults', two_women: 'two women, both adults', two_men: 'two men, both adults' } as const;
const AGE = {
  age_3_5: 'For children aged 3 to 5: very large shapes, few details.',
  age_6_8: 'For children aged 6 to 8: clear shapes with some detail.',
  age_9_12: 'For children aged 9 to 12: more detail, still clear shapes.',
} as const;
const DETAIL = { simple: 'Simple composition with large open areas.', medium: 'Moderate detail with medium-sized areas.', intricate: 'Intricate detail with many small areas.' } as const;

function template(version: 3 | 4): { template: string; strictSuffix: string } {
  return JSON.parse(readFileSync(join(ROOT, 'pipeline', 'prompts', `lineart.v${version}.json`), 'utf8'));
}

function outlinePrompt(s: Scene, version: 3 | 4): string {
  const t = template(version);
  const subject = s.collection === 'kids' ? "a children's colouring scene" : SUBJECT[s.pairing ?? 'woman_man'];
  const audience = s.collection === 'kids' ? AGE[s.ageBand ?? 'age_6_8'] : 'Warm, wholesome, fully clothed adults.';
  let p = t.template
    .replace('{{subject}}', subject)
    .replace('{{scene}}', s.scene)
    .replace('{{audiencePhrase}}', audience)
    .replace('{{detailPhrase}}', DETAIL[s.detail])
    .replace('{{orientationPhrase}}', s.orientation === 'portrait' ? 'Portrait composition.' : 'Landscape composition.')
    .replace(/\s+/g, ' ')
    .trim();
  // The one alphabet design needs its letter; every other prompt keeps the template's "no letters".
  if (s.allowLetters) p = p.replace('no text, no letters,', 'no other text,');
  return version === 4 ? p + t.strictSuffix : p;
}

const PALETTES: Record<'couples' | 'sunset' | 'kids' | 'winter', Palette> = {
  couples: {
    palette: [
      { name: 'Dusk rose', hex: '#D98C8C' },
      { name: 'Warm ivory', hex: '#F3E6D3' },
      { name: 'Sea glass', hex: '#9CC5B8' },
      { name: 'Plum shadow', hex: '#5B3A55' },
      { name: 'Gold leaf', hex: '#C9A15B' },
      { name: 'Soft sky', hex: '#A9C4E2' },
    ],
    notes: 'Start with the background, then skin and clothing, then the small details. Keep plum shadow for hair and the darkest folds.',
  },
  sunset: {
    palette: [
      { name: 'Apricot glow', hex: '#F2B880' },
      { name: 'Dusk rose', hex: '#D98C8C' },
      { name: 'Sunset coral', hex: '#E8735A' },
      { name: 'Plum shadow', hex: '#5B3A55' },
      { name: 'Twilight blue', hex: '#3E4C7A' },
      { name: 'Gold leaf', hex: '#C9A15B' },
    ],
    notes: 'Blend the sky from apricot at the horizon to rose and twilight blue at the top. Paint the figures and land in plum shadow, and touch the water with gold leaf where the light reflects.',
  },
  winter: {
    palette: [
      { name: 'Pine green', hex: '#3F6B54' },
      { name: 'Berry red', hex: '#B3404A' },
      { name: 'Candle gold', hex: '#E3B65B' },
      { name: 'Snow blue', hex: '#C9DCEB' },
      { name: 'Cocoa', hex: '#7A5240' },
      { name: 'Warm ivory', hex: '#F3E6D3' },
    ],
    notes: 'Light the scene with candle gold first, then the greens and reds. Leave some white for snow and highlights.',
  },
  kids: {
    palette: [
      { name: 'Sunny yellow', hex: '#F6C945' },
      { name: 'Sky blue', hex: '#6BB6E8' },
      { name: 'Leaf green', hex: '#7CC47F' },
      { name: 'Berry pink', hex: '#E5739A' },
      { name: 'Pumpkin', hex: '#F39A4C' },
      { name: 'Grape', hex: '#9B7BC8' },
    ],
    notes: 'Big bright areas first, then the small ones. Any colour is the right colour.',
  },
};

function paletteFor(s: Scene): Palette {
  if (s.collection === 'kids') return PALETTES.kids;
  if (['nature-and-sunsets', 'paint-night-scenery'].includes(s.category) || /sunset|sundown|golden hour|footprints/.test(s.scene)) return PALETTES.sunset;
  if (/holiday|snow|new year/i.test(s.scene)) return PALETTES.winter;
  return PALETTES.couples;
}

function colouredPrompt(s: Scene, g: Palette): string {
  const look = s.collection === 'kids' ? 'bright, cheerful crayon and marker colouring like a proud child finished it neatly' : 'soft watercolour and coloured-pencil finish, like a beautifully completed paint-night canvas';
  return [
    'Colour in this exact colouring-page line art.',
    'Keep every black line, shape and the composition exactly as drawn: do not add, remove or move anything, no new objects, no text.',
    `Style: ${look}. Colours stay inside the lines.`,
    s.collection === 'couples' ? 'Natural, varied skin tones and natural hair colours.' : 'Friendly natural colours for animals and people.',
    `Main palette: ${g.palette.map((p) => `${p.name} (${p.hex})`).join(', ')}.`,
    'Plain white background outside the drawing, flat even lighting, no paper texture, no shadows outside the artwork.',
  ].join(' ');
}

// ── manifest IO ──
function loadManifest(): Sample[] {
  return existsSync(MANIFEST) ? (JSON.parse(readFileSync(MANIFEST, 'utf8')).designs as Sample[]) : [];
}
function saveManifest(designs: Sample[]) {
  writeFileSync(MANIFEST, JSON.stringify({ _doc: 'Showcase sample art: built by pipeline/scripts/sample-art.ts from showcase-scenes.json. Job ids are Higgsfield jobs; gate = SIZE-1 result.', designs }, null, 1) + '\n');
}
const hasMaster = (slug: string) => existsSync(join(ASSETS, slug, 'master.svg'));

function manifest() {
  const scenes = JSON.parse(readFileSync(SCENES, 'utf8')) as { designs: Scene[] };
  const prev = new Map(loadManifest().map((d) => [d.slug, d]));
  const designs: Sample[] = scenes.designs.map((s) => {
    const g = paletteFor(s);
    const old = prev.get(s.slug);
    return {
      ...s,
      outlinePrompt: outlinePrompt(s, 3),
      outlinePromptStrict: outlinePrompt(s, 4),
      colouredPrompt: colouredPrompt(s, g),
      colourGuide: g,
      ...(old?.outlineJobId ? { outlineJobId: old.outlineJobId, outlineTemplate: old.outlineTemplate } : {}),
      ...(old?.colouredJobId ? { colouredJobId: old.colouredJobId } : {}),
      ...(old?.referenceMediaId ? { referenceMediaId: old.referenceMediaId } : {}),
      ...(old?.gate ? { gate: old.gate } : {}),
    };
  });
  const perCat = new Map<string, number>();
  for (const d of designs) perCat.set(`${d.collection}/${d.category}`, (perCat.get(`${d.collection}/${d.category}`) ?? 0) + 1);
  // Couples: the 3 original designs (one per pairing) + 3 extra man+woman designs (owner, 2026-12-14); kids: 3.
  const expected = (key: string) => (key.startsWith('couples/') ? 6 : 3);
  const off = [...perCat].filter(([k, n]) => n !== expected(k));
  if (off.length) throw new Error(`showcase count off (couples 6, kids 3 per category): ${off.map(([k, n]) => `${k}=${n}`).join(', ')}`);
  saveManifest(designs);
  console.log(`samples.json: ${designs.length} designs in ${perCat.size} categories; ${designs.filter((d) => !hasMaster(d.slug) && !d.existing).length} outlines and ${designs.filter((d) => !d.colouredJobId).length} coloured samples outstanding`);
}

/** Outstanding work only. `retry` lists outlines that failed the gate once (strict v4 wording), never a second time. */
function todo(kind: 'outline' | 'coloured' | 'retry') {
  const ds = loadManifest();
  let reqs: Array<{ slug: string; params: Record<string, unknown> }> = [];
  const aspect = (d: Sample) => (d.orientation === 'portrait' ? '4:5' : '5:4');
  const base = { model: 'auto', quality: 'medium', resolution: '1k', background: 'opaque', use_unlim: false };
  if (kind === 'outline') reqs = ds.filter((d) => !d.existing && !hasMaster(d.slug) && !d.outlineJobId).map((d) => ({ slug: d.slug, params: { ...base, aspect_ratio: aspect(d), prompt: d.outlinePrompt } }));
  if (kind === 'retry') reqs = ds.filter((d) => d.gate && !d.gate.passed && d.outlineTemplate === 3).map((d) => ({ slug: d.slug, params: { ...base, aspect_ratio: aspect(d), prompt: d.outlinePromptStrict } }));
  if (kind === 'coloured') reqs = ds.filter((d) => !d.colouredJobId && (hasMaster(d.slug) || d.existing)).map((d) => ({ slug: d.slug, params: { ...base, aspect_ratio: aspect(d), prompt: d.colouredPrompt, medias: [{ role: 'image_references', value: d.outlineJobId ?? d.referenceMediaId ?? `UPLOAD:${d.slug}` }] } }));
  for (let i = 0; i < reqs.length; i += BATCH) console.log(JSON.stringify({ batch: i / BATCH + 1, requests: reqs.slice(i, i + BATCH) }));
  console.error(`${reqs.length} ${kind} requests outstanding`);
}

function record(kind: 'outline' | 'coloured' | 'media', slug: string, jobId: string, v4?: string) {
  const ds = loadManifest();
  const d = ds.find((x) => x.slug === slug);
  if (!d) throw new Error(`unknown slug ${slug}`);
  if (kind === 'outline') {
    if (d.existing) throw new Error(`${slug} already has a generated outline; not recording a new one`);
    d.outlineJobId = jobId;
    d.outlineTemplate = v4 === 'v4' ? 4 : 3;
  } else if (kind === 'media') d.referenceMediaId = jobId;
  else d.colouredJobId = jobId;
  saveManifest(ds);
}

async function sizes() {
  const req = createRequire(join(ROOT, 'package.json'));
  const { PrismaClient } = req('@prisma/client');
  const prisma = new PrismaClient();
  const rows = await prisma.sizeOption.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } });
  await prisma.$disconnect();
  return rows.map((s: { code: string; widthIn: unknown; heightIn: unknown }) => ({ code: s.code, widthIn: Number(s.widthIn), heightIn: Number(s.heightIn), linePt: LINE_PT }));
}

async function processOutlines(rawDir: string, only: string[]) {
  const ds = loadManifest();
  const all = await sizes();
  const imaging = new QueueImagingClient(process.env.REDIS_URL ?? 'redis://localhost:6390/0');
  // Every outline already in the set (existing and newly passed) is a duplicate candidate.
  const known = ds.filter((d) => d.gate?.phash).map((d) => ({ id: d.slug, hash: d.gate!.phash }));
  try {
    for (const d of ds) {
      if (only.length ? !only.includes(d.slug) : d.existing || hasMaster(d.slug)) continue;
      const file = join(rawDir, `${d.slug}.png`);
      if (!existsSync(file)) {
        console.log(d.slug.padEnd(26), 'no raw file');
        continue;
      }
      const required = all.map((s) => s.code).filter((c) => !(d.detail === 'intricate' && c === '5x7'));
      // EC-GEN-02: escalate gap bridging (none, then small to large) and keep the first level that passes;
      // otherwise the level with the fewest problems. Bigger bridges close more gaps but blur thin details.
      const raw = readFileSync(file).toString('base64');
      type Try = { level: number; clean: Awaited<ReturnType<typeof imaging.clean>>; check: Awaited<ReturnType<typeof imaging.check>>; trace: Awaited<ReturnType<typeof imaging.trace>>; reasons: string[] };
      let best: Try | null = null;
      for (const level of BRIDGE_LEVELS) {
        const clean = await imaging.clean(raw, level ? { bridgeGaps: level } : {});
        if (!clean.passed) {
          if (!best) best = { level, clean, check: null as never, trace: null as never, reasons: clean.reasons };
          break; // shaded or coloured art: bridging cannot help
        }
        const check = await imaging.check(clean.cleanedB64, { phash: clean.phash, existingHashes: known.filter((k) => k.id !== d.slug) });
        const trace = await imaging.trace(clean.cleanedB64, { sizes: all, requiredSizes: required, minRegionMm: MIN_REGION_MM[d.collection], title: d.slug });
        const t: Try = { level, clean, check, trace, reasons: [...check.reasons, ...trace.reasons] };
        if (!best || !best.trace || t.reasons.length < best.reasons.length) best = t;
        if (!t.reasons.length) break;
      }
      if (!best!.trace) {
        d.gate = { passed: false, reasons: best!.reasons, offered: [], phash: best!.clean.phash, duplicateOf: null };
        console.log(d.slug.padEnd(26), 'FAIL clean', best!.reasons.join(','));
        continue;
      }
      const { clean, check, trace } = best!;
      const offered = trace.sizes.filter((s) => s.offered).map((s) => s.code);
      const passed = check.passed && trace.passed;
      d.gate = { passed, reasons: [...check.reasons, ...trace.reasons], offered, phash: clean.phash, duplicateOf: check.duplicateOf, bridgeLevel: best!.level };
      const dir = join(ASSETS, d.slug);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'master.svg'), trace.svg);
      writeFileSync(join(dir, 'gate.json'), JSON.stringify({ ...d.gate, sizes: trace.sizes, template: d.outlineTemplate ?? 3, jobId: d.outlineJobId ?? null }, null, 1) + '\n');
      known.push({ id: d.slug, hash: clean.phash });
      console.log(d.slug.padEnd(26), passed ? 'PASS' : 'FAIL', d.gate.reasons.join(',') || '', '| bridge', best!.level, '| offered', offered.join(' '));
    }
  } finally {
    await imaging.close();
    saveManifest(ds);
  }
}

async function colour(rawDir: string, only: string[]) {
  const ds = loadManifest();
  const imaging = new QueueImagingClient(process.env.REDIS_URL ?? 'redis://localhost:6390/0');
  try {
    for (const d of ds) {
      if (only.length && !only.includes(d.slug)) continue;
      const file = join(rawDir, `${d.slug}.coloured.png`);
      if (!existsSync(file) || !hasMaster(d.slug)) continue;
      // coloured_example with imageB64: downsized to the preview limit and watermarked by the worker (CAT-5).
      const svg = readFileSync(join(ASSETS, d.slug, 'master.svg'), 'utf8');
      const out = await imaging.coloured(svg, { palette: d.colourGuide.palette.map((p) => p.hex), imageB64: readFileSync(file).toString('base64'), longSidePx: 1200 });
      writeFileSync(join(ASSETS, d.slug, 'coloured.png'), Buffer.from(out.pngB64, 'base64'));
      console.log(d.slug.padEnd(26), `coloured ${out.widthPx}x${out.heightPx}`);
    }
  } finally {
    await imaging.close();
  }
}

function report(out: string) {
  const ds = loadManifest();
  const rows = ds
    .map((d) => {
      const dir = join(ASSETS, d.slug).replace(/\\/g, '/');
      const g = d.gate ? (d.gate.passed ? '<b style="color:#2e7d4f">PASS</b>' : `<b style="color:#b3404a">FAIL</b> ${d.gate.reasons.join(', ')}`) : d.existing ? 'existing (pre-gate)' : '<i>not generated</i>';
      return `<tr><td><b>${d.slug}</b><br>${d.collection}/${d.category}<br>${d.detail} · ${d.orientation} · ${d.pairing ?? d.ageBand}<br>${g}<br>sizes: ${d.gate?.offered.join(' ') ?? 'n/a'}<br>outline job: ${d.outlineJobId ?? '-'} (v${d.outlineTemplate ?? '-'})<br>coloured job: ${d.colouredJobId ?? '-'}</td>
<td>${hasMaster(d.slug) ? `<img src="file:///${dir}/master.svg">` : ''}</td><td>${existsSync(join(ASSETS, d.slug, 'coloured.png')) ? `<img src="file:///${dir}/coloured.png">` : ''}</td></tr>`;
    })
    .join('\n');
  writeFileSync(out, `<!doctype html><meta charset=utf-8><style>body{font:13px system-ui;margin:20px}td{vertical-align:top;padding:8px;border-bottom:1px solid #ddd}img{max-width:300px;max-height:300px;background:#fff;border:1px solid #eee}</style><table>${rows}</table>`);
  console.log(`report: ${out}`);
}

/**
 * Coloured samples (~1.6 MB each) live in Azure Blob, not git: container `seed-assets` in the Brush & Blush storage
 * account (SEED_ASSETS_STORAGE_CONNECTION_STRING in .env, a real account, not the app's Azurite). Outlines, gate
 * results and the manifest stay in git. `push` uploads what is on disk; `pull` fetches what is missing, before seeding.
 */
const SEED_CONTAINER = 'seed-assets';
async function seedContainer() {
  let conn = process.env.SEED_ASSETS_STORAGE_CONNECTION_STRING ?? '';
  const envFile = join(ROOT, '.env');
  if (!conn && existsSync(envFile)) conn = /^SEED_ASSETS_STORAGE_CONNECTION_STRING=(.*)$/m.exec(readFileSync(envFile, 'utf8'))?.[1]?.trim() ?? '';
  if (!conn) throw new Error('SEED_ASSETS_STORAGE_CONNECTION_STRING is not set (.env); see .env.example');
  const { BlobServiceClient } = createRequire(join(ROOT, 'apps', 'api', 'package.json'))('@azure/storage-blob') as typeof import('@azure/storage-blob');
  const container = BlobServiceClient.fromConnectionString(conn).getContainerClient(SEED_CONTAINER);
  await container.createIfNotExists(); // private: no public access level
  return container;
}

async function push() {
  const container = await seedContainer();
  let sent = 0;
  for (const d of loadManifest()) {
    const file = join(ASSETS, d.slug, 'coloured.png');
    if (!existsSync(file)) continue;
    await container.getBlockBlobClient(`${d.slug}/coloured.png`).uploadFile(file, { blobHTTPHeaders: { blobContentType: 'image/png' } });
    sent++;
  }
  console.log(`pushed ${sent} coloured samples to ${SEED_CONTAINER}`);
}

async function pull() {
  const container = await seedContainer();
  let got = 0;
  let missing = 0;
  for (const d of loadManifest()) {
    const file = join(ASSETS, d.slug, 'coloured.png');
    if (existsSync(file)) continue;
    const blob = container.getBlockBlobClient(`${d.slug}/coloured.png`);
    if (!(await blob.exists())) {
      missing++;
      continue;
    }
    mkdirSync(join(ASSETS, d.slug), { recursive: true });
    await blob.downloadToFile(file);
    got++;
  }
  console.log(`pulled ${got} coloured samples${missing ? `; ${missing} not in ${SEED_CONTAINER}` : ''}`);
}

const [cmd, ...args] = process.argv.slice(2);
(async () => {
  if (cmd === 'manifest') manifest();
  else if (cmd === 'todo') todo(args[0] as 'outline' | 'coloured' | 'retry');
  else if (cmd === 'record') record(args[0] as 'outline' | 'coloured' | 'media', args[1], args[2], args[3]);
  else if (cmd === 'process') await processOutlines(args[0], args.slice(1));
  else if (cmd === 'colour') await colour(args[0], args.slice(1));
  else if (cmd === 'report') report(args[0]);
  else if (cmd === 'push') await push();
  else if (cmd === 'pull') await pull();
  else throw new Error('usage: manifest | todo outline|coloured|retry | record <kind> <slug> <jobId> [v4] | process <rawDir> [slug...] | colour <rawDir> [slug...] | report <out.html> | push | pull');
})().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
