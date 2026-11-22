// @vitest-environment node
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint();

async function lintLineCounts(filePath: string, source: string) {
  const [result] = await eslint.lintText(source, { filePath });
  expect(result?.fatalErrorCount).toBe(0);
  return result?.messages.filter(({ ruleId }) => ruleId?.startsWith('project/effective-lines'));
}

describe('手写源码有效行数', () => {
  it.each([
    [1000, undefined],
    [1001, 1],
    [1200, 1],
    [1201, 2],
  ])('%i 行产生对应的 ESLint 严重级别', async (count, severity) => {
    const source = [
      ...Array.from({ length: count }, () => 'void 0; /* 行内注释 */'),
      '/* 整块注释',
      '   第二行 */ /* 同一行的第二段注释 */',
      '// 整行注释',
      '',
    ].join('\r\n');
    const messages = await lintLineCounts('src/fixture.ts', source);
    expect(messages?.map(({ severity }) => severity)).toEqual(severity ? [severity] : []);
    if (severity) expect(messages?.[0]?.message).toContain(String(count));
  });

  it('Vue 文件合计模板、脚本和样式的有效行', async () => {
    const source = [
      '<template>',
      '<div>',
      '<!-- 模板注释 -->',
      ...Array.from({ length: 492 }, () => '<span />'),
      '</div>',
      '</template>',
      '<script setup lang="ts">',
      ...Array.from({ length: 499 }, () => 'void 0;'),
      '// 脚本注释',
      '</script>',
      '<style>',
      '/* 样式注释 */',
      '.app { color: red; }',
      '</style>',
    ];
    expect(await lintLineCounts('src/Fixture.vue', source.join('\n'))).toEqual([]);
    source.splice(-1, 0, '.app::before { content: "/* 保留字符串 */"; }');
    expect(await lintLineCounts('src/Fixture.vue', source.join('\n'))).toEqual([
      expect.objectContaining({ severity: 1, message: expect.stringContaining('1001') }),
    ]);
  });

  it('CSS 检查有效行数并保留原行号', async () => {
    const source = ['/* 样式注释 */', ...Array(1001).fill('.app { color: red; }')];
    expect(await lintLineCounts('src/fixture.css', source.join('\n'))).toEqual([
      expect.objectContaining({
        severity: 1,
        line: 1002,
        message: expect.stringContaining('1001'),
      }),
    ]);
  });

  it('HTML 计入文档类型声明并跳过注释行', async () => {
    const source = ['<!doctype html>', '<!-- HTML 注释 -->', ...Array(1000).fill('<p>应用</p>')];
    expect(await lintLineCounts('fixture.html', source.join('\n'))).toEqual([
      expect.objectContaining({
        severity: 1,
        line: 1002,
        message: expect.stringContaining('1001'),
      }),
    ]);
  });
});
