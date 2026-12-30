import js from '@eslint/js';

export default [
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        // Node.js globals
        console: 'readonly',
        process: 'readonly',
        __dirname: 'readonly',
        __filename: 'readonly',
        Buffer: 'readonly',
        module: 'readonly',
        require: 'readonly',
        exports: 'readonly',
        // ES2022 globals
        globalThis: 'readonly',
        // Node 18+/22 runtime globals available in CI
        fetch: 'readonly',
      },
    },
    rules: {
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      // Allow intentionally empty catch blocks in browser assets
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  {
    ignores: ['dist/', 'dist-cjs/', 'dist-lambda/', 'node_modules/', '.serverless/', 'aws/'],
  },
  // Browser asset overrides (Design Manager JS)
  {
    files: [
      'clean-x-hedgehog-templates/assets/js/**/*.js',
      'clean-x-hedgehog-templates/learn/assets/js/**/*.js',
      'verification-output/issue-232/template_enrollment.min.js',
      'verification-output/issue-276/action-runner.js',
      'clean-x-hedgehog-templates/assets/shadow/js/**/*.js',
    ],
    languageOptions: {
      globals: {
        window: 'readonly',
        CustomEvent: 'readonly',
        URLSearchParams: 'readonly',
        document: 'readonly',
        navigator: 'readonly',
        localStorage: 'readonly',
        sessionStorage: 'readonly',
        Blob: 'readonly',
        fetch: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        setInterval: 'readonly',
        clearInterval: 'readonly',
        requestAnimationFrame: 'readonly',
        cancelAnimationFrame: 'readonly',
      },
    },
  },
  {
    files: ['verification-output/issue-267/test-*.js', 'scripts/hubspot/ensure-no-membership-protection.js'],
    languageOptions: { globals: { URL: 'readonly', URLSearchParams: 'readonly' } },
  },
  // GitHub automation scripts run in Node 18+/22 where fetch exists
  {
    files: ['.github/scripts/**/*.mjs'],
    languageOptions: {
      globals: {
        fetch: 'readonly',
      },
    },
  },
];
