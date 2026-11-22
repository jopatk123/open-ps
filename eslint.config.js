import js from '@eslint/js';
import css from '@eslint/css';
import tseslint from 'typescript-eslint';
import pluginVue from 'eslint-plugin-vue';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import { defineConfig, globalIgnores } from 'eslint/config';
import * as vueParser from 'vue-eslint-parser';
import projectRules from './scripts/eslint/effective-lines.mjs';

const effectiveLineRules = {
  'project/effective-lines-warning': 'warn',
  'project/effective-lines-limit': 'error',
};

export default defineConfig(
  globalIgnores(['dist/', 'release/', 'coverage/', 'playwright-report/', 'test-results/']),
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
  prettier,
);
