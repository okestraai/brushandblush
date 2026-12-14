import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { Env } from '@bb/config';
import { GENERATION_PX, GeneratorError, HiggsfieldImageGenerator, PlaceholderImageGenerator, TogetherImageGenerator, type PipelineImageGenerator } from './generators';
import type { ImagingClient, SizeSpec } from './imaging';
import type { PipelineSettings } from './settings';
import { renderTemplate, type TemplateStore } from './templates';

/**
 * `pipeline trial`: the same N prompts across several provider/model candidates, with the quality gate and
 * cost per image, written as a side-by-side HTML contact sheet. Used to pick the outline model (D3).
 */
export const TrialCandidate = z.object({
  label: z.string().min(1).max(60),
  provider: z.enum(['higgsfield', 'together', 'placeholder']),
  /** Higgsfield submit path from its docs, e.g. the model's text-to-image endpoint. */
  endpoint: z.string().regex(/^(\/[A-Za-z0-9._~/-]*)?$/).default(''),
  model: z.string().max(120).default(''),
  costMicrosPerImage: z.number().int().min(0).optional(),
});
export type TrialCandidate = z.infer<typeof TrialCandidate>;

export function loadCandidates(file: string): TrialCandidate[] {
  return z.array(TrialCandidate).min(1).max(12).parse(JSON.parse(readFileSync(file, 'utf8')));
}

/** Without a candidates file: one candidate per provider in IMAGE_PROVIDER_ORDER, as configured in settings. */
export function candidatesFromSettings(settings: PipelineSettings): TrialCandidate[] {
  return settings
    .get('IMAGE_PROVIDER_ORDER')
    .split(',')
    .map((p) => {
      if (p === 'higgsfield') return { label: `Higgsfield ${settings.get('HIGGSFIELD_OUTLINE_MODEL') || settings.get('HIGGSFIELD_OUTLINE_ENDPOINT') || '(unset)'}`, provider: 'higgsfield' as const, endpoint: settings.get('HIGGSFIELD_OUTLINE_ENDPOINT'), model: settings.get('HIGGSFIELD_OUTLINE_MODEL') };
      if (p === 'together') return { label: `Together ${settings.get('TOGETHER_IMAGE_OUTLINE_MODEL') || '(unset)'}`, provider: 'together' as const, endpoint: '', model: settings.get('TOGETHER_IMAGE_OUTLINE_MODEL') };
      return { label: 'Placeholder', provider: 'placeholder' as const, endpoint: '', model: '' };
    });
}

export function generatorFor(c: TrialCandidate, env: Pick<Env, 'HIGGSFIELD_KEY_ID' | 'HIGGSFIELD_KEY_SECRET' | 'HIGGSFIELD_BASE_URL' | 'TOGETHER_API_KEY' | 'TOGETHER_BASE_URL'>, settings: PipelineSettings, fetchImpl?: typeof fetch): PipelineImageGenerator {
  const timeoutMs = settings.get('IMAGE_TIMEOUT_SECONDS') * 1000;
  if (c.provider === 'higgsfield')
    return new HiggsfieldImageGenerator({ keyId: env.HIGGSFIELD_KEY_ID, keySecret: env.HIGGSFIELD_KEY_SECRET, baseUrl: env.HIGGSFIELD_BASE_URL, endpoints: { outline: c.endpoint, coloured: '' }, models: { outline: c.model, coloured: '' }, costMicrosPerImage: c.costMicrosPerImage ?? settings.get('IMAGE_COST_MICROS_HIGGSFIELD'), timeoutMs, fetchImpl });
  if (c.provider === 'together')
    return new TogetherImageGenerator({ apiKey: env.TOGETHER_API_KEY, baseUrl: env.TOGETHER_BASE_URL, models: { outline: c.model, coloured: '' }, costMicrosPerImage: c.costMicrosPerImage ?? settings.get('IMAGE_COST_MICROS_TOGETHER'), timeoutMs, fetchImpl });
  return new PlaceholderImageGenerator({ costMicrosPerImage: c.costMicrosPerImage ?? 0 });
}

export interface TrialCell {
  candidate: string;
  prompt: string;
  ok: boolean;
  error?: string;
  passed: boolean;
  reasons: string[];
  overlap?: number;
  sizesOffered?: string[];
  costMicros: number;
  ms: number;
  sourceDataUri?: string;
  previewDataUri?: string;
}

export async function runTrial(input: {
  candidates: TrialCandidate[];
  generators: PipelineImageGenerator[];
  scenes: string[];
  imaging: ImagingClient;
  templates: TemplateStore;
  sizes: SizeSpec[];
  minRegionMm: number;
  log?: (m: string) => void;
}): Promise<TrialCell[]> {
  const t = input.templates.get('lineart', 1);
  const cells: TrialCell[] = [];
  for (const [si, scene] of input.scenes.entries()) {
    const prompt = renderTemplate(t.template, { subject: 'a woman and a man, both adults', scene, audiencePhrase: 'Warm, wholesome, fully clothed adults.', detailPhrase: 'Moderate detail with medium-sized areas.', orientationPhrase: 'Portrait composition.' });
    for (const [ci, gen] of input.generators.entries()) {
      const c = input.candidates[ci];
      const started = Date.now();
      const cell: TrialCell = { candidate: c.label, prompt: scene, ok: false, passed: false, reasons: [], costMicros: 0, ms: 0 };
      try {
        const [img] = await gen.generate({ prompt, negativePrompt: t.negative, templateId: `${t.id}@${t.version}`, job: 'outline', count: 1, orientation: 'portrait', ...GENERATION_PX.portrait, seed: 1000 + si, idempotencyKey: `trial:${c.label}:${si}` });
        cell.ok = true;
        cell.costMicros = img.costMicros;
        cell.sourceDataUri = `data:${img.contentType};base64,${img.bytes.toString('base64')}`;
        const clean = await input.imaging.clean(img.bytes.toString('base64'));
        cell.reasons.push(...clean.reasons);
        if (clean.passed) {
          const check = await input.imaging.check(clean.cleanedB64, { phash: clean.phash, existingHashes: [] });
          cell.reasons.push(...check.reasons);
          // SIZE-1: the trial holds every candidate to every active size, the strictest case (simple/medium designs).
          const trace = await input.imaging.trace(clean.cleanedB64, { sizes: input.sizes, requiredSizes: input.sizes.map((s) => s.code), minRegionMm: input.minRegionMm, title: scene });
          cell.reasons.push(...trace.reasons);
          cell.overlap = Math.min(trace.overlap.precision, trace.overlap.recall);
          cell.sizesOffered = trace.sizes.filter((s) => s.offered).map((s) => s.code);
          const preview = await input.imaging.preview(trace.svg, { longSidePx: 360, watermarkText: 'trial' });
          cell.previewDataUri = `data:image/png;base64,${preview.pngB64}`;
          cell.passed = check.passed && trace.passed;
        }
      } catch (e) {
        cell.error = e instanceof GeneratorError ? `${e.kind}: ${e.message}` : e instanceof Error ? e.message : String(e);
      }
      cell.ms = Date.now() - started;
      input.log?.(`trial ${c.label} #${si + 1}: ${cell.error ?? (cell.passed ? 'passed' : cell.reasons.join(','))}`);
      cells.push(cell);
    }
  }
  return cells;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);

export function contactSheetHtml(candidates: TrialCandidate[], scenes: string[], cells: TrialCell[]): string {
  const cell = (c: TrialCell | undefined) => {
    if (!c) return '<td></td>';
    const badge = c.error ? `<span class="bad">${esc(c.error.slice(0, 120))}</span>` : c.passed ? '<span class="ok">passed</span>' : `<span class="bad">${esc(c.reasons.join(', ') || 'rejected')}</span>`;
    return `<td>${c.sourceDataUri ? `<img src="${c.sourceDataUri}" alt="generated">` : ''}${c.previewDataUri ? `<img src="${c.previewDataUri}" alt="vector render">` : ''}<div>${badge}</div><div class="meta">overlap ${c.overlap?.toFixed(3) ?? '-'} · sizes ${c.sizesOffered?.join(' ') || '-'} · $${(c.costMicros / 1e6).toFixed(3)} · ${(c.ms / 1000).toFixed(1)} s</div></td>`;
  };
  const summary = candidates.map((cand) => {
    const mine = cells.filter((c) => c.candidate === cand.label);
    const passed = mine.filter((c) => c.passed).length;
    const cost = mine.reduce((n, c) => n + c.costMicros, 0);
    return `<td><b>${passed}/${mine.length}</b> passed · $${(cost / 1e6).toFixed(2)} · avg ${(mine.reduce((n, c) => n + c.ms, 0) / Math.max(1, mine.length) / 1000).toFixed(1)} s</td>`;
  });
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Image model trial</title><style>
body{font-family:system-ui,sans-serif;margin:24px;color:#2a1f2d}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:8px;vertical-align:top;font-size:12px}
img{width:160px;height:auto;margin:2px;border:1px solid #eee;background:#fff}.ok{color:#11733a;font-weight:600}.bad{color:#a12a2a;font-weight:600}.meta{color:#666;margin-top:4px}th{background:#f6ead2;text-align:left}
</style></head><body><h1>Image model trial</h1><p>${scenes.length} prompts × ${candidates.length} candidates. Left image: provider output; right: our vector trace rendered back (the only thing customers ever see).</p>
<table><thead><tr><th>Prompt</th>${candidates.map((c) => `<th>${esc(c.label)}<br><small>${esc(c.provider)} ${esc(c.model || c.endpoint)}</small></th>`).join('')}</tr></thead><tbody>
<tr><th>Summary</th>${summary.join('')}</tr>
${scenes.map((s) => `<tr><th>${esc(s)}</th>${candidates.map((c) => cell(cells.find((x) => x.candidate === c.label && x.prompt === s))).join('')}</tr>`).join('\n')}
</tbody></table></body></html>`;
}
