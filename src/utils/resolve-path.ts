/** Reads a dotted path (`'fee.value'`) out of a plain-object tree. */
export function resolvePath(source: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, part) => {
    if (typeof acc !== 'object' || acc === null || Array.isArray(acc)) {
      return undefined;
    }
    return (acc as Record<string, unknown>)[part];
  }, source);
}
