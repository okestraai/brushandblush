import { request } from '@playwright/test';
import { E2E } from './fixtures/env';
import { newRunId } from './fixtures/run';

/** Fails fast with a clear message if the compose stack is not up, then starts a run. */
export default async function globalSetup(): Promise<void> {
  const ctx = await request.newContext();
  for (const url of [`${E2E.apiUrl}/api/health`, `${E2E.webUrl}/api/health`]) {
    const res = await ctx.get(url).catch((e: unknown) => {
      throw new Error(`Stack not reachable at ${url} (${String(e)}). Is \`docker compose ps\` healthy?`);
    });
    const body = (await res.json()) as { status: string };
    if (body.status !== 'ok') throw new Error(`${url} reports ${JSON.stringify(body)}`);
  }
  await ctx.dispose();
  const id = newRunId();
  console.log(`e2e run ${id}`);
}
