import type { Env } from '@bb/config';
import type { LlmClient } from './llm-client';
import { MockLlmClient } from './mock-llm-client';
import { TogetherLlmClient } from './together-llm-client';

/**
 * Builds the configured client. Shared by the API's LlmModule and the seeding pipeline CLI; kept free of
 * Nest decorators so the CLI (tsx/esbuild) can import it without decorator metadata.
 */
export function createLlmClient(
  env: Pick<Env, 'LLM_DRIVER' | 'TOGETHER_API_KEY' | 'TOGETHER_BASE_URL' | 'NODE_ENV'>,
  model: () => Promise<string> | string,
  opts: { costCapMicros?: number | null; log?: (m: string) => void } = {},
): LlmClient {
  if (env.LLM_DRIVER === 'together' && env.NODE_ENV !== 'test') {
    return new TogetherLlmClient({ apiKey: env.TOGETHER_API_KEY, baseUrl: env.TOGETHER_BASE_URL, model, costCapMicros: opts.costCapMicros, log: opts.log });
  }
  return new MockLlmClient({ costCapMicros: opts.costCapMicros });
}
