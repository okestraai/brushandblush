import type { PrismaClient } from '@prisma/client';
import { SETTINGS, isSettingKey, validateSetting, type SettingKey, type SettingValueOf } from '@bb/contracts';

/** Reads admin settings (app_settings, storefront main) with registry defaults, like the API's SettingsService. */
export class PipelineSettings {
  private constructor(private readonly values: Map<string, unknown>) {}

  static async load(prisma: PrismaClient): Promise<PipelineSettings> {
    const rows = await prisma.appSetting.findMany({ where: { storefront: 'main' } });
    const map = new Map<string, unknown>();
    for (const r of rows) if (isSettingKey(r.key) && validateSetting(r.key, r.value) === null) map.set(r.key, r.value);
    return new PipelineSettings(map);
  }

  static fromObject(values: Partial<Record<SettingKey, unknown>>): PipelineSettings {
    return new PipelineSettings(new Map(Object.entries(values)));
  }

  get<K extends SettingKey>(key: K): SettingValueOf<K> {
    return (this.values.has(key) ? this.values.get(key) : SETTINGS[key].default) as SettingValueOf<K>;
  }
}
