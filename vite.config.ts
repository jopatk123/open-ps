import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

const require = createRequire(import.meta.url);
const rootDir = dirname(fileURLToPath(import.meta.url));

function packPdfjsDir(kind: string, dir: string, licenseDir: string): Record<string, string> {
  const notices = join(licenseDir, kind);
  mkdirSync(notices, { recursive: true });
  const out: Record<string, string> = {};
  for (const name of readdirSync(dir).sort()) {
    const source = join(dir, name);
    if (name.startsWith('LICENSE')) {
      copyFileSync(source, join(notices, name));
    } else {
      out[`${kind}/${name}`] = readFileSync(source).toString('base64');
    }
  }
  return out;
}

function writePdfjsBinariesJson(): void {
  const pkg = dirname(require.resolve('pdfjs-dist/package.json'));
  const destDir = join(rootDir, 'public', 'pdfjs');
  const licenseDir = join(destDir, 'licenses');
  mkdirSync(licenseDir, { recursive: true });
  copyFileSync(join(pkg, 'LICENSE'), join(licenseDir, 'LICENSE'));
  writeFileSync(
    join(destDir, 'binaries.json'),
    JSON.stringify({
      ...packPdfjsDir('cMapUrl', join(pkg, 'cmaps'), licenseDir),
      ...packPdfjsDir('standardFontDataUrl', join(pkg, 'standard_fonts'), licenseDir),
      ...packPdfjsDir('wasmUrl', join(pkg, 'wasm'), licenseDir),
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
    rolldownOptions: {
      output: {
        // 框架独立缓存，编辑器更新时不重复下载 Vue 与 Pinia。
        codeSplitting: {
          groups: [{ name: 'framework', test: /node_modules\/(?:@vue|vue|pinia)\// }],
        },
        // Toy 上 .mjs 返回 404。只改发布文件名，保留 PDF.js 主线程回退所需的模块导出。
        assetFileNames: ({ names }) =>
          names.includes('pdf.worker.min.mjs')
            ? 'assets/[name]-[hash].js'
            : 'assets/[name]-[hash][extname]',
      },
    },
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
