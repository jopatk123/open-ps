import js from '@eslint/js';
import css from '@eslint/css';
import tseslint from 'typescript-eslint';
import pluginVue from 'eslint-plugin-vue';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import { defineConfig, globalIgnores } from 'eslint/config';
import * as vueParser from 'vue-eslint-parser';
import projectRules from './scripts/eslint/source-rules.mjs';

const effectiveLineRules = {
  'project/effective-lines-warning': 'warn',
  'project/effective-lines-limit': 'error',
};

export default defineConfig(
  globalIgnores([
    'dist/',
    'release/',
    'coverage/',
    'playwright-report/',
    'test-results/',
    'public/pdfjs/',
  ]),
  {
    files: ['**/*.{js,cjs,mjs,ts,cts,mts,vue}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    files: ['**/*.vue'],
    extends: pluginVue.configs['flat/recommended'],
    languageOptions: {
      parserOptions: { parser: tseslint.parser, extraFileExtensions: ['.vue'] },
    },
    rules: {
      // 组件名沿用 ARCHITECTURE §2（Toolbar、Dialog …）。
      'vue/multi-word-component-names': 'off',
    },
  },
  { files: ['**/*.html'], languageOptions: { parser: vueParser } },
  { files: ['**/*.css'], plugins: { css }, language: 'css/css' },
  {
    files: ['**/*.{js,cjs,mjs,ts,cts,mts,vue,css,html}'],
    plugins: { project: projectRules },
    rules: effectiveLineRules,
  },
  {
    files: ['src/ui/**/*.vue'],
    rules: { 'project/centralize-ui-copy': 'error' },
  },
  {
    files: ['scripts/**/*.mjs', '*.config.{js,ts}', 'tests/**/*.ts'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
  {
    files: ['src/lib/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['vue', 'pinia', '../*'],
              message: 'src/lib 只放纯函数，不依赖 Vue/Pinia 或其他层。',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/document/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'vue', message: 'document/ 不得依赖 Vue。' },
            { name: 'pinia', message: 'document/ 不得依赖 Pinia。' },
          ],
          patterns: [
            {
              group: [
                '**/app/**',
                '**/ui/**',
                '**/canvas/**',
                '**/tools/**',
                '**/filters/**',
                '**/caf/**',
                '**/export/**',
              ],
              message: '依赖方向：document 只能依赖 lib（ARCHITECTURE §2.1）。',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/canvas/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'vue', message: 'canvas/ 不得依赖 Vue。' },
            { name: 'pinia', message: 'canvas/ 不得依赖 Pinia。' },
          ],
          patterns: [
            {
              group: [
                '**/app/**',
                '**/ui/**',
                '**/tools/**',
                '**/filters/**',
                '**/caf/**',
                '**/export/**',
              ],
              message: '依赖方向：canvas 只能依赖 document 与 lib（ARCHITECTURE §2.1）。',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/tools/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'vue', message: 'tools/ 不得依赖 Vue。' },
            { name: 'pinia', message: 'tools/ 不得依赖 Pinia。' },
          ],
          patterns: [
            {
              group: ['**/app/**', '**/ui/**', '**/export/**', '**/caf/**'],
              message: '依赖方向：tools 只能依赖 canvas、document、filters 与 lib。',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/filters/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'vue', message: 'filters/ 不得依赖 Vue。' },
            { name: 'pinia', message: 'filters/ 不得依赖 Pinia。' },
          ],
          patterns: [
            {
              group: [
                '**/app/**',
                '**/ui/**',
                '**/tools/**',
                '**/canvas/**',
                '**/export/**',
                '**/caf/**',
              ],
              message: '依赖方向：filters 只能依赖 document 与 lib。',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/export/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'vue', message: 'export/ 不得依赖 Vue。' },
            { name: 'pinia', message: 'export/ 不得依赖 Pinia。' },
          ],
          patterns: [
            {
              group: ['**/app/**', '**/ui/**', '**/tools/**', '**/filters/**', '**/caf/**'],
              message: '依赖方向：export 只能依赖 document、canvas 与 lib（ARCHITECTURE §2.1）。',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/ui/**/*.{ts,vue}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/document/**',
                '**/canvas/**',
                '**/tools/**',
                '**/filters/**',
                '**/caf/**',
                '**/export/**',
              ],
              message: 'ui/ 只通过 app/ 操作文档，不直接 import document 等层。',
            },
          ],
        },
      ],
    },
  },
  prettier,
);
