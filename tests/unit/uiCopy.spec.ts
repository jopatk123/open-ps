import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

describe('UI 文案集中在 strings.ts', () => {
  it('忽略真实注释，但识别脚本、模板和样式中的文案并保留原始行列号', async () => {
    const eslint = new ESLint();
    const source = [
      '<script setup lang="ts">',
      '/* 两行',
      '注释 */',
      'const label = "// 文案";',
      '</script>',
      '<template>',
      '  <!-- 注释 -->',
      '  <span title="/* 文案 */">{{ label /* 注释 */ }}</span>',
      '</template>',
      '<style>',
      '/* 注释 */ span::after { content: "/* 文案 */"; }',
      '</style>',
    ].join('\n');

    const [result] = await eslint.lintText(source, { filePath: 'src/ui/CopyFixture.vue' });
    const hits = result?.messages.filter(({ ruleId }) => ruleId === 'project/centralize-ui-copy');
    expect(hits?.map(({ line, column }) => [line, column])).toEqual([
      [4, 19],
      [8, 19],
      [11, 37],
    ]);
  });
});
