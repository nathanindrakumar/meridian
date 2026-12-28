// Draws the menu, tab and Home Screen icons from icon.svg. Run it again after changing the drawing:
//   node tools/icons/render.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { URL } from 'node:url';
import { chromium } from '@playwright/test';

const drawing = readFileSync(new URL('icon.svg', import.meta.url), 'utf8');
// The menu and the browser tab show the globe by itself, on whatever is behind it.
const globe = drawing
  .replace(/ *<!--[^]*?-->\n/g, '')
  .replace(/ *<rect id="background"[^>]*\/>\n/, '');
writeFileSync('public/icons/icon.svg', globe);

const icons = { 'apple-touch-icon': 180, 'icon-192': 192, 'icon-512': 512 };

const browser = await chromium.launch();
for (const [name, size] of Object.entries(icons)) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block}</style>${drawing}`);
  await page.screenshot({ path: `public/icons/${name}.png` });
}
await browser.close();
