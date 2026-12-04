import {defineConfig} from 'vite-plus';

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: 'jsdom',
  },
  fmt: {
    ignorePatterns: ['dist/**', '.claude/**', 'skills-lock.json'],
    printWidth: 120,
    singleQuote: true,
    bracketSpacing: false,
  },
  lint: {
    plugins: ['oxc', 'typescript', 'unicorn', 'import', 'vitest'],
    categories: {
      correctness: 'error',
    },
    ignorePatterns: ['dist/**', '.claude/**'],
    rules: {
      'no-unused-vars': 'error',
      'no-unused-expressions': 'error',
      'prefer-const': 'error',
      'no-var': 'error',
      curly: ['error', 'all'],
      'typescript/no-explicit-any': 'error',
      'typescript/no-non-null-asserted-optional-chain': 'error',
      'typescript/consistent-type-imports': ['error', {prefer: 'type-imports', fixStyle: 'separate-type-imports'}],
      'import/consistent-type-specifier-style': ['error', 'prefer-top-level'],
      'vite-plus/prefer-vite-plus-imports': 'error',
    },
    options: {
      typeAware: true,
      typeCheck: true,
    },
    jsPlugins: [
      {
        name: 'vite-plus',
        specifier: 'vite-plus/oxlint-plugin',
      },
    ],
  },
});
