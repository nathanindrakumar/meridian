/** Checks on the files that people see first: the icons, the name and the link preview. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

describe('icons', () => {
  it.each([
    ['apple-touch-icon.png', 180],
    ['icon-192.png', 192],
    ['icon-512.png', 512],
  ])('%s is a solid square of %i pixels', (name, size) => {
    // A PNG file starts with its size. Byte 25 says how colours are stored: 2 is plain
    // RGB. An icon with see-through parts gets black patches on an iPhone.
    const png = readFileSync(join('public/icons', name));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size, size]);
    expect(png[25]).toBe(2);
  });

  it('are all the same drawing', () => {
    // `node tools/icons/render.mjs` makes the small icon by leaving out the background.
    const drawing = read('tools/icons/icon.svg').replace(/ *<!--[^]*?-->\n/g, '');
    const small = drawing.replace(/ *<rect id="background"[^>]*\/>\n/, '');
    expect(small).not.toBe(drawing);
    expect(read('public/icons/icon.svg')).toBe(small);
  });
});

it('the link preview has a name, a description and a full address for its picture', () => {
  const page = read('index.html');
  for (const property of ['og:title', 'og:description', 'og:url', 'og:image']) {
    expect(page).toContain(`property="${property}"`);
  }
  expect(page).toMatch(/og:image"\s+content="https:\/\/[^"]+\/icons\/icon-512\.png"/);
});

it("never uses another game's name", () => {
  const files = (folder: string): string[] =>
    readdirSync(folder).flatMap((name) => {
      const path = join(folder, name);
      return statSync(path).isDirectory() ? files(path) : [path];
    });
  const all = [...files('src'), ...files('sim'), 'index.html', 'README.md'];
  // In lower case, "risk" is an ordinary word, and the bots use it.
  expect(all.filter((path) => /\bRisk\b|Hasbro/.test(read(path)))).toEqual([]);
});
