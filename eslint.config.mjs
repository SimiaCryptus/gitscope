export default [
  {
    ignores: [
      'dist/**',
      'dist-server/**',
      'node_modules/**',
      'public/**',
      '.themecad/**',
      'coverage/**',
    ],
  },
  {
    files: ['src/**/*.{js,mjs}', 'scripts/**/*.{js,mjs}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
    },
    rules: {
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-var': 'error',
      'prefer-const': 'error',
    },
  },
];
