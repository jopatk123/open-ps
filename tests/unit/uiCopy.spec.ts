import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const uiRoot = join(process.cwd(), 'src/ui');
const CJK = /[\u4e00-\u9fff]/;

async function listVue(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await listVue(path)));
    else if (entry.name.endsWith('.vue')) files.push(path);
  }
  return files;
}

function withoutComments(source: string): string {
  return source
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

describe('UI 文案集中在 strings.ts', () => {
  it('src/ui 的 Vue 源码（不含注释）没有汉字字面量', async () => {
    const files = await listVue(uiRoot);
    expect(files.length).toBeGreaterThan(0);
    const hits: string[] = [];
    for (const file of files) {
      const body = withoutComments(await readFile(file, 'utf8'));
      if (!CJK.test(body)) continue;
      const lines = body.split('\n');
      for (const [index, line] of lines.entries()) {
        if (CJK.test(line)) hits.push(`${file}:${index + 1}:${line.trim()}`);
      }
    }
    expect(hits).toEqual([]);
  });
});
