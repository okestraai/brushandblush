import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

/** ADM-2 / SEED-1 step 2: prompt templates are versioned files (`prompts/<id>.v<version>.json`); id + version are stored per design. */
export const PromptTemplate = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  version: z.number().int().min(1),
  job: z.enum(['outline', 'coloured', 'text']),
  description: z.string(),
  template: z.string().min(10),
  negative: z.string().default(''),
  strictSuffix: z.string().default(''),
});
export type PromptTemplate = z.infer<typeof PromptTemplate>;

export const PROMPTS_DIR = join(__dirname, '..', 'prompts');

export class TemplateStore {
  private readonly byKey = new Map<string, PromptTemplate>();

  constructor(dir = PROMPTS_DIR) {
    for (const f of readdirSync(dir).filter((n) => /^[a-z0-9-]+\.v\d+\.json$/.test(n))) {
      const t = PromptTemplate.parse(JSON.parse(readFileSync(join(dir, f), 'utf8')));
      if (f !== `${t.id}.v${t.version}.json`) throw new Error(`prompt template ${f} declares ${t.id} v${t.version}`);
      this.byKey.set(`${t.id}@${t.version}`, t);
    }
  }

  get(id: string, version: number): PromptTemplate {
    const t = this.byKey.get(`${id}@${version}`);
    if (!t) throw new Error(`unknown prompt template ${id} v${version}`);
    return t;
  }

  list(): PromptTemplate[] {
    return [...this.byKey.values()].sort((a, b) => a.id.localeCompare(b.id) || a.version - b.version);
  }
}

/** `{{name}}` substitution. Unknown placeholders are an error so a template typo never ships a broken prompt. */
export function renderTemplate(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => {
    if (!(k in vars)) throw new Error(`template variable {{${k}}} has no value`);
    return String(vars[k]);
  }).replace(/\s+/g, ' ').trim();
}
