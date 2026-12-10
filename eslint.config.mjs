import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const diagnosis = {
  regex: '(?:^|/)assessment(?:\\.[cm]?[jt]sx?)?$',
  message: 'Buka diagnosis melalui AssessmentResult setelah penilaian.',
};
const legacyDiagnostics = {
  regex: '(?:^|/)legacy-diagnostics(?:\\.[cm]?[jt]sx?)?$',
  message: 'Gunakan diagnostik lama hanya untuk migrasi sesi.',
};
const restrictedImports = (...patterns) => ['error', { patterns }];

export default tseslint.config(
  { ignores: ['dist', 'test-results', 'playwright-report'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx,mjs}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/AssessmentResult.tsx', 'src/session.ts', 'src/engine/engine.test.ts'],
    rules: { 'no-restricted-imports': restrictedImports(diagnosis, legacyDiagnostics) },
  },
  {
    files: ['src/AssessmentResult.tsx'],
    rules: { 'no-restricted-imports': restrictedImports(legacyDiagnostics) },
  },
  {
    files: ['src/session.ts'],
    rules: { 'no-restricted-imports': restrictedImports(diagnosis) },
  },
);
