import { existsSync } from 'node:fs';
import { chromium, defineConfig, devices, webkit } from '@playwright/test';

const PORT = 4173;
const isCI = Boolean(process.env.CI);

// WebKit is Safari's engine, so it is the one that matters most on iPhone.
const engines = [
  { name: 'webkit', type: webkit },
  { name: 'chromium', type: chromium },
] as const;

const phones = [
  { name: 'iphone-se', device: devices['iPhone SE (3rd gen)'] },
  { name: 'iphone-pro-max', device: devices['iPhone 15 Pro Max'] },
];

// CI always runs every engine. Elsewhere, leave out one that isn't installed, and say so.
const available = engines.filter(({ name, type }) => {
  if (isCI || existsSync(type.executablePath())) return true;
  // Every worker process reads this file, so only the main one prints the message.
  if (!process.env.TEST_WORKER_INDEX)
    console.warn(`Skipping ${name}: not installed. Run: npx playwright install ${name}`);
  return false;
});

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: isCI,
  reporter: isCI ? [['github'], ['list']] : 'list',
  use: { baseURL: `http://localhost:${PORT}` },

  // One project per engine and phone, for example "webkit-iphone-se".
  projects: available.flatMap((engine) =>
    phones.map((phone) => ({
      name: `${engine.name}-${phone.name}`,
      use: { ...phone.device, browserName: engine.name },
    })),
  ),

  // Test the real production build. Wrangler runs it on this computer the way Cloudflare
  // does, including the server for online games.
  webServer: {
    command: `npm run build && npx wrangler dev --port ${PORT}`,
    env: { WRANGLER_SEND_METRICS: 'false' },
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
  },
});
