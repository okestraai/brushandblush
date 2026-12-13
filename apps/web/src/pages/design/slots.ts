import type { ComponentType } from 'react';
import type { DesignDetail } from '@bb/contracts';

/**
 * The design page (catalog lane) renders the configurator (commerce lane) through this slot, so neither lane imports
 * the other's files. commerce-engineer: call `registerConfigurator(Configurator)` once at startup (e.g. in your
 * routes module). The design page passes the full DesignDetail (sizes, recommended mediums, audience, detail level).
 */
export interface ConfiguratorSlotProps {
  design: DesignDetail;
}

let configurator: ComponentType<ConfiguratorSlotProps> | null = null;
const listeners = new Set<() => void>();

export function registerConfigurator(component: ComponentType<ConfiguratorSlotProps>): void {
  configurator = component;
  listeners.forEach((l) => l());
}

export function getConfigurator(): ComponentType<ConfiguratorSlotProps> | null {
  return configurator;
}

export function onConfiguratorRegistered(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
