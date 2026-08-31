import { join } from 'node:path';

import { DmnSourceLoadError } from '../src';
import { loadSourceXml, sourceLabel } from '../src/loaders/load-source';

describe('loadSourceXml', () => {
  it('returns inline XML unchanged', async () => {
    await expect(loadSourceXml({ name: 'x', xml: '<x/>' }, process.cwd())).resolves.toBe('<x/>');
  });

  it('reads a file relative to basePath', async () => {
    const xml = await loadSourceXml({ name: 'tier', path: 'dmn/tier.dmn' }, __dirname);
    expect(xml).toContain('<decision id="tier"');
  });

  it('reads an absolute path and ignores basePath', async () => {
    const xml = await loadSourceXml(
      { name: 'tier', path: join(__dirname, 'dmn', 'tier.dmn') },
      '/nowhere',
    );
    expect(xml).toContain('<decision id="tier"');
  });

  it('throws DmnSourceLoadError with the original error as cause when the file is missing', async () => {
    expect.assertions(3);
    try {
      await loadSourceXml({ name: 'missing', path: 'dmn/nope.dmn' }, __dirname);
    } catch (err) {
      expect(err).toBeInstanceOf(DmnSourceLoadError);
      expect((err as DmnSourceLoadError).message).toMatch(/could not read file/);
      expect((err as DmnSourceLoadError).cause).toBeDefined();
    }
  });
});

describe('sourceLabel', () => {
  it('labels a file source by its path', () => {
    expect(sourceLabel({ name: 'tier', path: 'dmn/tier.dmn' })).toBe('dmn/tier.dmn');
  });

  it('labels an inline source by its name', () => {
    expect(sourceLabel({ name: 'risk', xml: '<x/>' })).toBe('inline:risk');
  });
});
