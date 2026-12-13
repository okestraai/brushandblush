import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ENV, type Env } from '../config/env.module';
import { Prisma } from '@prisma/client';
import { SETTINGS, SETTING_KEYS, isSettingKey, validateSetting, type SettingKey, type SettingValue, type SettingValueOf, type Storefront } from '@bb/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ApiException } from '../common/api-exception';

const CACHE_MS = 15_000;

export interface SettingView {
  key: SettingKey;
  value: SettingValue;
  isDefault: boolean;
  definition: (typeof SETTINGS)[SettingKey];
}

/**
 * Feature switches and tunables (DocuIntelli settingsRegistry pattern). Reads fall back to the
 * registry default when no row exists; writes validate against the registry and are audit-logged.
 */
@Injectable()
export class SettingsService {
  private cache: { at: number; values: Map<string, SettingValue> } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private async values(): Promise<Map<string, SettingValue>> {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache.values;
    const rows = await this.prisma.appSetting.findMany();
    const values = new Map<string, SettingValue>();
    for (const row of rows) {
      if (isSettingKey(row.key) && validateSetting(row.key, row.value) === null) values.set(`${row.storefront}:${row.key}`, row.value as SettingValue);
    }
    this.cache = { at: Date.now(), values };
    return values;
  }

  async get<K extends SettingKey>(key: K, storefront: Storefront = 'main'): Promise<SettingValueOf<K>> {
    const stored = (await this.values()).get(`${storefront}:${key}`);
    return this.enforce(key, (stored ?? SETTINGS[key].default) as SettingValueOf<K>);
  }

  /**
   * MOD-8 / MOD-9 (M1-F07): custom outlines stay off in production while the content classifier or hash matcher is a
   * mock, whatever the stored row says (a row copied from staging, written by SQL, or set before a driver was switched
   * back). Enforced on read so every caller of `get` / `list` / `customOutlinesAvailable` sees it.
   */
  safetyVendorsMissing(): boolean {
    return this.env.NODE_ENV === 'production' && (this.env.CONTENT_CLASSIFIER_DRIVER === 'mock' || this.env.HASH_MATCHER_DRIVER === 'mock');
  }

  /** The custom lane's gate: use this (or `get('CUSTOM_OUTLINES_ENABLED')`), never the raw row. */
  async customOutlinesAvailable(storefront: Storefront = 'main'): Promise<boolean> {
    return (await this.get('CUSTOM_OUTLINES_ENABLED', storefront)) === true;
  }

  private enforce<K extends SettingKey>(key: K, value: SettingValueOf<K>): SettingValueOf<K> {
    if (key === 'CUSTOM_OUTLINES_ENABLED' && value === true && this.safetyVendorsMissing()) return false as SettingValueOf<K>;
    return value;
  }

  async list(storefront: Storefront = 'main'): Promise<SettingView[]> {
    const values = await this.values();
    return SETTING_KEYS.map((key) => {
      const stored = values.get(`${storefront}:${key}`);
      return { key, value: this.enforce(key, (stored ?? SETTINGS[key].default) as SettingValueOf<typeof key>), isDefault: stored === undefined, definition: SETTINGS[key] };
    });
  }

  async set(key: string, value: unknown, actorId: string, ip?: string, storefront: Storefront = 'main'): Promise<SettingView> {
    if (!isSettingKey(key)) throw new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'Unknown setting');
    const problem = validateSetting(key, value);
    if (problem) throw new ApiException(HttpStatus.BAD_REQUEST, 'validation_failed', problem);
    if (key === 'CUSTOM_OUTLINES_ENABLED' && value === true && this.safetyVendorsMissing()) {
      throw new ApiException(HttpStatus.CONFLICT, 'safety_pipeline_missing', 'Connect the content classifier and hash matcher before turning on custom outlines');
    }
    const before = await this.get(key, storefront);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({
        where: { storefront_key: { storefront, key } },
        create: { storefront, key, value: value as Prisma.InputJsonValue, updatedBy: actorId },
        update: { value: value as Prisma.InputJsonValue, updatedBy: actorId },
      });
      await this.audit.record({ actorId, action: 'settings.update', subjectType: 'setting', subjectId: key, before, after: value, ip }, tx);
    });
    this.cache = null;
    return { key, value: value as SettingValue, isDefault: false, definition: SETTINGS[key] };
  }

  /** Tests only. */
  clearCache(): void {
    this.cache = null;
  }
}
