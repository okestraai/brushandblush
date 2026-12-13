import { HealthResponse } from '@bb/contracts';
import { createTestApp, type TestApp } from './helpers';

describe('GET /api/health', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());

  it('reports database and redis up, matching the contract', async () => {
    const res = await t.http().get('/api/health').expect(200);
    const body = HealthResponse.parse(res.body);
    expect(body.checks).toEqual({ database: 'up', redis: 'up' });
    expect(res.headers['cache-control']).toBe('no-store');
  });
});
