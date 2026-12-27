#!/bin/bash
# Prepares a Claude Code cloud session: npm packages, then Playwright's browsers.
# Runs at every session start, so each step is skipped when it is already done.
set -euo pipefail

# Do nothing on a personal computer.
if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

cd "${CLAUDE_PROJECT_DIR:-.}"

# Install packages only if one of these files changed since the last good install.
# The record lives in node_modules, so it disappears if the packages do.
hashes=node_modules/.session-start.sha256
if ! sha256sum --check --status "$hashes" 2>/dev/null; then
  rm -f "$hashes"
  npm install --no-audit --no-fund
  sha256sum package.json package-lock.json .claude/hooks/session-start.sh > "$hashes"
fi

# Cloud sessions come with Chromium. WebKit, Safari's engine, has to be downloaded.
# A blocked download must not stop the session: Playwright then skips WebKit here,
# and CI still tests it.
for browser in chromium webkit; do
  if ! node -e "
    const path = require('@playwright/test')['$browser'].executablePath();
    process.exit(require('node:fs').existsSync(path) ? 0 : 1);
  "; then
    # Download first: if the network blocks it, this fails in a second or two.
    { npx playwright install "$browser" >/dev/null 2>&1 &&
      npx playwright install-deps "$browser" >/dev/null; } ||
      echo "Playwright's $browser is not installed. Run: npx playwright install --with-deps $browser"
  fi
done
