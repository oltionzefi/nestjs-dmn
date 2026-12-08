import { readFile } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';

import { DmnSourceLoadError } from '../errors';
import type { DmnDecisionSource } from '../interfaces';

/** Short human-readable identifier for a source, used in error messages. */
export function sourceLabel(source: DmnDecisionSource): string {
  if (source.path !== undefined) {
    return source.path;
  }
  return `inline:${source.name}`;
}

/** Resolves a source down to its DMN XML string. */
export async function loadSourceXml(source: DmnDecisionSource, basePath: string): Promise<string> {
  if (source.xml !== undefined) {
    return source.xml;
  }
  const full = isAbsolute(source.path) ? source.path : resolve(basePath, source.path);
  try {
    return await readFile(full, 'utf8');
  } catch (err: unknown) {
    throw new DmnSourceLoadError(sourceLabel(source), `could not read file ${full}`, {
      cause: err,
    });
  }
}
