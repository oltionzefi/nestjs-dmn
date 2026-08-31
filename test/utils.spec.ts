import { cloneContext, cloneOutputValue } from '../src/utils/clone';
import { resolvePath } from '../src/utils/resolve-path';

describe('cloneContext', () => {
  it('deep-clones nested objects', () => {
    const original = { user: { name: 'a', tags: ['x'] } };
    const copy = cloneContext(original);
    expect(copy).toEqual(original);
    expect(copy.user).not.toBe(original.user);
    (copy.user as { tags: string[] }).tags.push('y');
    expect(original.user.tags).toEqual(['x']);
  });

  it('preserves Dates', () => {
    const at = new Date('2020-01-01T00:00:00.000Z');
    const copy = cloneContext({ at });
    // `instanceof Date` is realm-sensitive under jest's sandboxed node env;
    // assert the brand and the value instead.
    expect(Object.prototype.toString.call(copy.at)).toBe('[object Date]');
    expect((copy.at as Date).toISOString()).toBe(at.toISOString());
    expect(copy.at).not.toBe(at);
  });

  it('falls back to a shallow copy when a value is not structured-cloneable', () => {
    const fn = (): number => 1;
    const original = { fn, n: 1 };
    const copy = cloneContext(original);
    expect(copy.fn).toBe(fn);
    expect(copy.n).toBe(1);
    expect(copy).not.toBe(original);
  });
});

describe('cloneOutputValue', () => {
  it('passes primitives through untouched', () => {
    expect(cloneOutputValue(7)).toBe(7);
    expect(cloneOutputValue('a')).toBe('a');
    expect(cloneOutputValue(null)).toBeNull();
    expect(cloneOutputValue(undefined)).toBeUndefined();
  });

  it('clones objects and arrays', () => {
    const obj = { tags: ['a'] };
    const copy = cloneOutputValue(obj) as { tags: string[] };
    expect(copy).toEqual(obj);
    expect(copy).not.toBe(obj);
    expect(copy.tags).not.toBe(obj.tags);
  });
});

describe('resolvePath', () => {
  it('reads a dotted path', () => {
    expect(resolvePath({ fee: { value: 9.99 } }, 'fee.value')).toBe(9.99);
  });

  it('reads a flat key', () => {
    expect(resolvePath({ plan: 'power' }, 'plan')).toBe('power');
  });

  it('returns undefined for a missing or non-object segment', () => {
    expect(resolvePath({ fee: 1 }, 'fee.value')).toBeUndefined();
    expect(resolvePath({}, 'a.b.c')).toBeUndefined();
    expect(resolvePath(null, 'a')).toBeUndefined();
    expect(resolvePath([1, 2], 'a')).toBeUndefined();
  });
});
