import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

const require = createRequire(import.meta.url);
const rootDir = dirname(fileURLToPath(import.meta.url));

function packPdfjsDir(kind: string, dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith('LICENSE')) continue;
    out[`${kind}/${name}`] = readFileSync(join(dir, name)).toString('base64');
  }
  return out;
}

function writePdfjsBinariesJson(): void {
  const pkg = dirname(require.resolve('pdfjs-dist/package.json'));
  const destDir = join(rootDir, 'public', 'pdfjs');
  mkdirSync(destDir, { recursive: true });
  writeFileSync(
    join(destDir, 'binaries.json'),
    JSON.stringify({
      ...packPdfjsDir('cMapUrl', join(pkg, 'cmaps')),
      ...packPdfjsDir('standardFontDataUrl', join(pkg, 'standard_fonts')),
      ...packPdfjsDir('wasmUrl', join(pkg, 'wasm')),
    }),
  );
}

function pdfjsBinariesPlugin(): Plugin {
  return {
    name: 'pdfjs-binaries-json',
    buildStart() {
      writePdfjsBinariesJson();
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [vue(), pdfjsBinariesPlugin()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.spec.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,vue}'],
      reporter: ['text', 'html', 'lcov'],
    },
  },
});
