import { Queue, QueueEvents } from 'bullmq';
import IORedis from 'ioredis';
import { ImagingJob } from '@bb/contracts';

/**
 * The pipeline's view of the Python imaging worker (apps/imaging/bb_imaging/catalog.py). Images travel inline
 * (base64 in `params`), so the worker needs no access to our storage.
 */
export interface SizeSpec {
  code: string;
  widthIn: number;
  heightIn: number;
  linePt: number;
}

export interface CleanResult {
  passed: boolean;
  reasons: string[];
  greyShare: number;
  colourShare: number;
  widthPx: number;
  heightPx: number;
  phash: string;
  cleanedB64: string;
}
export interface CheckResult {
  passed: boolean;
  reasons: string[];
  inkShare: number;
  linePx: number;
  gapLeaks: number;
  regions: number;
  phash: string;
  duplicateOf: string | null;
  duplicateDistance: number | null;
}
export interface TraceResult {
  passed: boolean;
  reasons: string[];
  overlap: { precision: number; recall: number; regions_cleaned: number; regions_rendered: number };
  vectorGapLeaks: number;
  paths: number;
  segments: number;
  sizes: Array<{ code: string; linePt: number; smallestRegionMm: number; narrowShare?: number; offered: boolean; required?: boolean }>;
  svg: string;
}
export interface MasterResult {
  masters: Array<{ code: string; linePt: number; svg: string; pngB64?: string }>;
}
export interface PreviewResult {
  widthPx: number;
  heightPx: number;
  pngB64: string;
}

export interface ImagingClient {
  /** `bridgeGaps`: draw the small bridges between near-touching line ends (EC-GEN-02); off by default. */
  clean(imageB64: string, opts?: { bridgeGaps?: boolean | number }): Promise<CleanResult>;
  check(cleanedB64: string, params: { phash: string; existingHashes: Array<{ id: string; hash: string }> }): Promise<CheckResult>;
  /** SIZE-1: `requiredSizes` = size codes the design must be colourable at; any miss fails the trace. */
  trace(cleanedB64: string, params: { sizes: SizeSpec[]; requiredSizes?: string[]; minRegionMm: number; title: string }): Promise<TraceResult>;
  masters(svg: string, sizes: SizeSpec[], strokeColour?: string): Promise<MasterResult>;
  preview(svg: string, opts?: { longSidePx?: number; watermarkText?: string }): Promise<PreviewResult>;
  coloured(svg: string, opts: { palette: string[]; imageB64?: string; longSidePx?: number; watermarkText?: string }): Promise<PreviewResult>;
  close(): Promise<void>;
}

type Task = ImagingJob['task'];

/** BullMQ producer to the `imaging` queue; waits for each job's result (QueueEvents). */
export class QueueImagingClient implements ImagingClient {
  private readonly connection: IORedis;
  private readonly queue: Queue;
  private readonly events: QueueEvents;
  private readonly eventsConnection: IORedis;

  constructor(redisUrl: string, private readonly timeoutMs = 180_000) {
    this.connection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
    this.queue = new Queue('imaging', { connection: this.connection });
    this.eventsConnection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
    this.events = new QueueEvents('imaging', { connection: this.eventsConnection });
  }

  private async run<T>(task: Task, params: Record<string, unknown>): Promise<T> {
    const data = ImagingJob.parse({ task, sourceKey: 'inline', container: 'masters', params });
    await this.events.waitUntilReady();
    const job = await this.queue.add(task, data, { attempts: 1, removeOnComplete: { age: 600 }, removeOnFail: { age: 3600 } });
    const result = (await job.waitUntilFinished(this.events, this.timeoutMs)) as unknown;
    return (typeof result === 'string' ? JSON.parse(result) : result) as T;
  }

  clean(imageB64: string, opts: { bridgeGaps?: boolean | number } = {}) {
    return this.run<CleanResult>('clean_lineart', { imageB64, ...(opts.bridgeGaps ? { bridgeGaps: opts.bridgeGaps } : {}) });
  }
  check(cleanedB64: string, params: { phash: string; existingHashes: Array<{ id: string; hash: string }> }) {
    return this.run<CheckResult>('quality_check', { imageB64: cleanedB64, ...params });
  }
  trace(cleanedB64: string, params: { sizes: SizeSpec[]; requiredSizes?: string[]; minRegionMm: number; title: string }) {
    return this.run<TraceResult>('vector_trace', { imageB64: cleanedB64, ...params });
  }
  masters(svg: string, sizes: SizeSpec[], strokeColour?: string) {
    return this.run<MasterResult>('render_master', { svg, sizes, ...(strokeColour ? { strokeColour } : {}) });
  }
  preview(svg: string, opts: { longSidePx?: number; watermarkText?: string } = {}) {
    return this.run<PreviewResult>('watermark_preview', { svg, ...opts });
  }
  coloured(svg: string, opts: { palette: string[]; imageB64?: string; longSidePx?: number; watermarkText?: string }) {
    return this.run<PreviewResult>('coloured_example', { svg, ...opts });
  }

  async close(): Promise<void> {
    await this.queue.close();
    await this.events.close();
    // BullMQ never closes connections it was handed; leaving either open kept the CLI alive after a run finished.
    await this.connection.quit().catch(() => undefined);
    await this.eventsConnection.quit().catch(() => undefined);
  }
}
