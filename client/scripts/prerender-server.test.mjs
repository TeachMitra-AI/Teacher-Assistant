// @vitest-environment node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveConfig } from 'vite';
import { expect, test } from 'vitest';
import { prerenderServerConfig } from './prerender-server.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('the prerender step does not share the dev server dependency cache', async () => {
  const dev = await resolveConfig({ root }, 'serve');
  const prerender = await resolveConfig(prerenderServerConfig(root), 'serve');

  const relative = path.relative(dev.cacheDir, prerender.cacheDir);
  expect(relative.startsWith('..')).toBe(true);
}, 30000);
