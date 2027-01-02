import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { expect, test } from '@playwright/test';

const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

/**
 * A copy of the site on its own server. Stopping it is a real loss of connection, and
 * changing `version` is a new release.
 */
let server: Server;
let address: string;
let version: string;

test.beforeEach(async () => {
  version = '1';
  server = createServer((request, response) => {
    // Like Cloudflare, give a folder's index.html for an address that ends in a slash.
    const path = (request.url ?? '').split('?')[0]!.replace(/\/$/, '/index.html');
    readFile(join('dist', path)).then(
      (file) => {
        response.setHeader('Content-Type', TYPES[extname(path)] ?? 'text/plain');
        response.setHeader('Cache-Control', 'no-cache');
        response.write(file);
        // Browsers see a new version whenever this file changes in any way.
        response.end(path === '/sw.js' ? `\n// ${version}` : '');
      },
      () => response.writeHead(404).end('Not found'),
    );
  });
  await new Promise<void>((done) => server.listen(0, 'localhost', done));
  address = `http://localhost:${(server.address() as AddressInfo).port}/`;
});

const stop = async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
};
test.afterEach(stop);

test('opens and plays without a connection after one visit', async ({ page }) => {
  await page.goto(address);
  // Ready means that every file is on the phone.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await stop();
  await expect(page.request.get(address)).rejects.toThrow();

  await page.reload();
  const icon = page.locator('main img');
  await expect(icon).toBeVisible();
  expect(await icon.evaluate((img: HTMLImageElement) => img.naturalWidth)).not.toBe(0);
  await page.getByRole('button', { name: 'Quick start' }).tap();
  await expect(page.getByTestId('phase')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /^Resume/ }).tap();
  await expect(page.locator('svg.map')).toBeVisible();
});

test('offers an update on the menu, but never during a game', async ({ page }) => {
  await page.goto(address);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  const update = page.getByRole('button', { name: /^Update available/ });
  await expect(update).toHaveCount(0);

  await page.getByRole('button', { name: 'Quick start' }).tap();
  version = '2';
  // Coming back to the app makes it look for a new version.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(async () =>
    Boolean((await navigator.serviceWorker.getRegistration())?.waiting),
  );
  await expect(page.locator('svg.map')).toBeVisible();
  await expect(update).toHaveCount(0);

  await page.getByRole('button', { name: 'Menu' }).tap();
  const reloaded = page.waitForEvent('load');
  await update.tap();
  await reloaded;
  // The new version is running, and the game is still there.
  await expect(update).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Resume/ })).toBeVisible();
});

// The service worker answers unknown addresses with the menu. The daily puzzle is a page of
// its own, so a link to it has to get past that, also for people who already have the game.
test('opens the daily puzzle for somebody who has the game', async ({ page }) => {
  await page.goto(address);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.goto(`${address}daily/`);
  await expect(page.getByRole('heading', { name: 'Daymarch' })).toBeVisible();
  // Without the slash, Cloudflare sends people on to the address above. This server has no
  // such rule, so a 404 shows that the question got through to it. The menu is a 200.
  const response = await page.goto(`${address}daily`);
  expect(response?.status()).toBe(404);
});

test('can be installed on the Home Screen', async ({ page, request }) => {
  await page.goto(address);
  const link = (rel: string) =>
    page.locator(`link[rel="${rel}"]`).evaluate((it: HTMLLinkElement) => it.href);
  const manifest = await (await request.get(await link('manifest'))).json();
  expect(manifest).toMatchObject({ name: 'Meridian', display: 'standalone' });
  const icons = manifest.icons.map((icon: { src: string }) => icon.src);
  for (const icon of [await link('apple-touch-icon'), ...icons]) {
    const response = await request.get(new URL(icon, address).href);
    expect(response.headers()['content-type']).toBe('image/png');
  }
});
