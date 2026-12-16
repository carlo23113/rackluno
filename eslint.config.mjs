import ts from 'typescript-eslint'
import vue from 'eslint-plugin-vue'
export default [
  {
    ignores: [
      '**/dist/**',
      '**/.nuxt/**',
      '**/.output/**',
      '**/node_modules/**',
      'test-results/**',
    ],
  },
  ...ts.configs.recommended,
  ...vue.configs['flat/essential'],
  {
    files: ['**/*.vue'],
    languageOptions: { parserOptions: { parser: ts.parser } },
  },
  {
    files: ['packages/database/index.js'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
]
