import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test as base } from '@playwright/test';
import { preview } from 'vite';
import pkg from '../../package.json' with { type: 'json' };

const archive = fileURLToPath(
  new URL(`../../release/${pkg.name}-${pkg.version}.zip`, import.meta.url),
);
const subpath = '/toy/open-ps/';

export const test = base.extend<object, { releaseUrl: URL }>({
  releaseUrl: [
    async ({ browserName }, use) => {
      const directory = await mkdtemp(join(tmpdir(), `open-ps-${browserName}-release-`));
      const site = join(directory, 'site');
      try {
        execFileSync('unzip', ['-tq', archive], { stdio: 'inherit' });
        execFileSync('unzip', ['-q', archive, '-d', site], { stdio: 'inherit' });
        const entries = await readdir(site, { withFileTypes: true });
        if (!entries.some((entry) => entry.name === 'index.html' && entry.isFile())) {
          throw new Error('发布包根目录必须包含 index.html。');
        }
        const server = await preview({
          appType: 'mpa',
          base: subpath,
          build: { outDir: site },
          configFile: false,
          preview: { host: '127.0.0.1', port: 0, strictPort: true },
          root: directory,
        });
        try {
          const address = server.httpServer.address();
          if (!address || typeof address === 'string') throw new Error('无法获取发布包服务端口。');
          await use(new URL(subpath, `http://127.0.0.1:${address.port}`));
        } finally {
          await server.close();
        }
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
    { scope: 'worker' },
  ],
});
