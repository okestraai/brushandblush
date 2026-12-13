import { z } from 'zod';
import { AgeBand, DetailLevel } from '@bb/contracts';
import { parseJsonAnswer, type LlmClient } from '../../apps/api/src/llm/llm-client';
import { inputLine } from '../../apps/api/src/llm/mock-llm-client';
import type { Blocklist } from './blocklist';
import { renderTemplate, type TemplateStore } from './templates';

/** PRD §18 step 1: the LLM expands a category's seed scenes. Blocklisted or duplicate scenes are dropped (SEED-9). */
export async function expandScenes(
  llm: LlmClient,
  templates: TemplateStore,
  blocklist: Blocklist,
  input: { category: string; audience: 'couples' | 'kids'; seeds: string[]; target: number },
): Promise<{ scenes: string[]; dropped: Array<{ scene: string; reason: string }> }> {
  const dropped: Array<{ scene: string; reason: string }> = [];
  const scenes: string[] = [];
  const seen = new Set<string>();
  const add = (s: string) => {
    const scene = s.trim().replace(/\s+/g, ' ').replace(/[.]+$/, '');
    const key = scene.toLowerCase();
    if (!scene || seen.has(key)) return;
    const hit = blocklist.check(scene);
    if (hit) {
      dropped.push({ scene, reason: `blocklist:${hit.kind}:${hit.term}` });
      return;
    }
    seen.add(key);
    scenes.push(scene);
  };
  input.seeds.forEach(add);
  const need = input.target - scenes.length;
  if (need > 0) {
    const t = templates.get('scene-expansion', 1);
    const prompt = renderTemplate(t.template, {
      category: input.category,
      audience: input.audience,
      count: need,
      audienceRule: input.audience === 'kids' ? 'Scenes are for children: friendly, safe, no romance.' : 'Scenes show two adults; keep them warm and wholesome.',
    });
    const res = await llm.chat({
      label: 'scene_expansion',
      json: true,
      temperature: 0.9,
      maxTokens: 1500,
      messages: [
        { role: 'system', content: 'You answer with JSON only.' },
        { role: 'user', content: `${prompt}\nExamples: ${input.seeds.slice(0, 12).join('; ')}\n${inputLine({ category: input.category, audience: input.audience, scenes: input.seeds, count: need })}` },
      ],
    });
    const parsed = z.object({ scenes: z.array(z.string().max(200)).max(100) }).safeParse(parseJsonAnswer(res.text));
    if (parsed.success) parsed.data.scenes.forEach(add);
  }
  return { scenes: scenes.slice(0, Math.max(input.target, input.seeds.length)), dropped };
}

export const DesignMetadata = z.object({
  title: z.string().min(2).max(80),
  description: z.string().min(5).max(400),
  tags: z.array(z.string().min(1).max(40)).min(1).max(12),
  detailLevel: DetailLevel,
  ageBand: AgeBand.nullable(),
  colourGuide: z.object({
    palette: z.array(z.object({ name: z.string().max(40), hex: z.string().regex(/^#[0-9a-fA-F]{6}$/) })).min(2).max(10),
    notes: z.string().max(400).default(''),
  }),
});
export type DesignMetadata = z.infer<typeof DesignMetadata>;

/**
 * PRD §18 step 6: title, description, tags, colour guide, detail level and age band. The answer is validated;
 * a blocklist hit in any text field fails the row (SEED-9). Detail level and age band from the brief win when
 * the LLM disagrees; the disagreement is kept for the reviewer.
 */
export async function writeMetadata(
  llm: LlmClient,
  templates: TemplateStore,
  blocklist: Blocklist,
  input: { scene: string; category: string; audience: 'couples' | 'kids'; detailLevel: DetailLevel; ageBand: AgeBand | null },
): Promise<{ metadata: DesignMetadata; raw: string; model: string; notes: string[] }> {
  const t = templates.get('metadata', 1);
  const prompt = renderTemplate(t.template, {
    scene: input.scene,
    category: input.category,
    audience: input.audience,
    detailLevel: input.detailLevel,
    ageRule: input.audience === 'kids' ? `This is a kids design; ageBand is required (suggested ${input.ageBand}).` : 'This is not a kids design; ageBand is null.',
  });
  const res = await llm.chat({
    label: 'design_metadata',
    json: true,
    temperature: 0.6,
    maxTokens: 800,
    messages: [
      { role: 'system', content: 'You answer with JSON only.' },
      { role: 'user', content: `${prompt}\n${inputLine(input)}` },
    ],
  });
  const parsed = DesignMetadata.safeParse(parseJsonAnswer(res.text));
  if (!parsed.success) throw new Error(`metadata answer invalid: ${parsed.error.issues.map((i) => i.path.join('.')).join(', ')}`);
  const m = parsed.data;
  const hit = blocklist.check([m.title, m.description, ...m.tags].join(' | '));
  if (hit) throw new BlockedError(`metadata names a blocked ${hit.kind}: ${hit.term}`);
  const notes: string[] = [];
  if (m.detailLevel !== input.detailLevel) notes.push(`LLM suggested detail level ${m.detailLevel}`);
  if (input.audience === 'kids' && m.ageBand && m.ageBand !== input.ageBand) notes.push(`LLM suggested age band ${m.ageBand}`);
  const tags = [...new Set(m.tags.map((x) => x.toLowerCase().trim()))].slice(0, 10);
  return { metadata: { ...m, tags, detailLevel: input.detailLevel, ageBand: input.audience === 'kids' ? input.ageBand : null }, raw: res.text, model: res.model, notes };
}

export class BlockedError extends Error {}
