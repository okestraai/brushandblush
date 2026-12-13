import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

/** SEED-9: prompts (and LLM scenes, titles, tags) never name real people, artists, brands or characters. */
const BlocklistFile = z.object({
  version: z.number(),
  description: z.string().optional(),
  patterns: z.array(z.string()),
  people: z.array(z.string()),
  artists: z.array(z.string()),
  brands: z.array(z.string()),
  characters: z.array(z.string()),
});

export const normalise = (s: string): string =>
  ` ${s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;

export interface BlockHit {
  term: string;
  kind: 'pattern' | 'person' | 'artist' | 'brand' | 'character';
}

export class Blocklist {
  readonly version: number;
  private readonly terms: Array<{ needle: string; term: string; kind: BlockHit['kind'] }> = [];

  constructor(file = join(__dirname, '..', 'blocklist.json')) {
    const data = BlocklistFile.parse(JSON.parse(readFileSync(file, 'utf8')));
    this.version = data.version;
    const add = (list: string[], kind: BlockHit['kind']) => list.forEach((term) => this.terms.push({ needle: normalise(term), term, kind }));
    add(data.patterns, 'pattern');
    add(data.people, 'person');
    add(data.artists, 'artist');
    add(data.brands, 'brand');
    add(data.characters, 'character');
  }

  /** Whole-word, accent- and punctuation-insensitive match ("Pokémon", "spider-man", "Van Gogh's" all hit). */
  check(text: string): BlockHit | null {
    const hay = normalise(text);
    for (const t of this.terms) {
      // plain, plural or possessive ("Van Gogh's" normalises to "van goghs")
      if (hay.includes(t.needle) || hay.includes(`${t.needle.trimEnd()}s `)) return { term: t.term, kind: t.kind };
      // "spiderman" written as one word still hits the two-word term "spider man"
      if (t.needle.trim().includes(' ') && hay.includes(` ${t.needle.replace(/ /g, '')} `)) return { term: t.term, kind: t.kind };
    }
    return null;
  }
}
