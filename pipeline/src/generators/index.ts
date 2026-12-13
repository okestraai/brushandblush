import type { Env } from '@bb/config';
import type { PipelineSettings } from '../settings';
import { FallbackImageGenerator } from './fallback';
import { HiggsfieldImageGenerator } from './higgsfield';
import { PlaceholderImageGenerator } from './placeholder';
import { TogetherImageGenerator } from './together-image';
import type { PipelineImageGenerator } from './types';

export * from './types';
export * from './fallback';
export { HiggsfieldImageGenerator } from './higgsfield';
export { TogetherImageGenerator } from './together-image';
export { PlaceholderImageGenerator, drawLineArt } from './placeholder';

/** Same values as the IMAGE_GENERATOR_DRIVER env var (packages/config). */
export type GeneratorMode = Env['IMAGE_GENERATOR_DRIVER'];
export const GENERATOR_MODES: readonly GeneratorMode[] = ['mock', 'higgsfield', 'together', 'fallback'];

/**
 * IMAGE_GENERATOR_DRIVER: `mock` (placeholder line art; dev, tests, proof runs), `higgsfield` or `together` (that
 * provider only), or `fallback` (the providers in the IMAGE_PROVIDER_ORDER setting). Endpoints, models, costs,
 * timeout and retry budget come from admin settings; keys from the environment.
 */
export function buildImageChain(mode: GeneratorMode, env: Pick<Env, 'HIGGSFIELD_KEY_ID' | 'HIGGSFIELD_KEY_SECRET' | 'HIGGSFIELD_BASE_URL' | 'TOGETHER_API_KEY' | 'TOGETHER_BASE_URL'>, settings: PipelineSettings, overrides: { fetchImpl?: typeof fetch; placeholder?: PlaceholderImageGenerator } = {}): FallbackImageGenerator {
  const retryBudget = settings.get('IMAGE_RETRY_BUDGET');
  if (mode === 'mock') return new FallbackImageGenerator([overrides.placeholder ?? new PlaceholderImageGenerator()], { retryBudget });
  const timeoutMs = settings.get('IMAGE_TIMEOUT_SECONDS') * 1000;
  const providers: PipelineImageGenerator[] = [];
  const order = mode === 'fallback' ? settings.get('IMAGE_PROVIDER_ORDER').split(',') : [mode];
  for (const name of order) {
    if (name === 'higgsfield') {
      providers.push(
        new HiggsfieldImageGenerator({
          keyId: env.HIGGSFIELD_KEY_ID,
          keySecret: env.HIGGSFIELD_KEY_SECRET,
          baseUrl: env.HIGGSFIELD_BASE_URL,
          endpoints: { outline: settings.get('HIGGSFIELD_OUTLINE_ENDPOINT'), coloured: settings.get('HIGGSFIELD_COLOURED_ENDPOINT') },
          models: { outline: settings.get('HIGGSFIELD_OUTLINE_MODEL'), coloured: settings.get('HIGGSFIELD_COLOURED_MODEL') },
          costMicrosPerImage: settings.get('IMAGE_COST_MICROS_HIGGSFIELD'),
          timeoutMs,
          fetchImpl: overrides.fetchImpl,
        }),
      );
    } else if (name === 'together') {
      providers.push(
        new TogetherImageGenerator({
          apiKey: env.TOGETHER_API_KEY,
          baseUrl: env.TOGETHER_BASE_URL,
          models: { outline: settings.get('TOGETHER_IMAGE_OUTLINE_MODEL'), coloured: settings.get('TOGETHER_IMAGE_COLOURED_MODEL') },
          costMicrosPerImage: settings.get('IMAGE_COST_MICROS_TOGETHER'),
          timeoutMs,
          fetchImpl: overrides.fetchImpl,
        }),
      );
    } else if (name === 'placeholder') {
      providers.push(overrides.placeholder ?? new PlaceholderImageGenerator());
    }
  }
  return new FallbackImageGenerator(providers, { retryBudget });
}
