import type { DmnHitPolicy } from 'dmn-moddle';

import type { DmnLoadErrorPolicy, DmnNoMatchPolicy } from './interfaces';

export const DMN_MODULE_OPTIONS = Symbol('DMN_MODULE_OPTIONS');

export const DMN_SOURCE_PROVIDER = Symbol('DMN_SOURCE_PROVIDER');

export const DEFAULT_SUPPORTED_HIT_POLICIES: ReadonlyArray<DmnHitPolicy> = [
  'FIRST',
  'UNIQUE',
  'COLLECT',
  'RULE ORDER',
];

export function defaultLabelToVariableName(label: string): string {
  const firstLowered = label.charAt(0).toLowerCase() + label.slice(1);
  return firstLowered.replace(/\s/g, '');
}

export function defaultOutputCellParser(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export const DEFAULT_ADHOC_CACHE_SIZE = 100;

export const DEFAULT_ON_LOAD_ERROR: DmnLoadErrorPolicy = 'warn';

export const DEFAULT_ON_NO_MATCH: DmnNoMatchPolicy = 'empty';

export const DEFAULT_AUTO_LOAD = true;
