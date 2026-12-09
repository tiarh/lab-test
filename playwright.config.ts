import { defineConfig, devices } from '@playwright/test';

const deployedUrl = process.env.PLAYWRIGHT_BASE_URL;
const previewUrl = 'http://127.0.0.1:4173/';
const edgePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: deployedUrl ?? previewUrl,
    launchOptions: edgePath ? { executablePath: edgePath } : undefined,
    trace: 'retain-on-failure',
  },
  webServer: deployedUrl ? undefined : {
    command: 'npm run preview -- --host 127.0.0.1 --strictPort',
    url: previewUrl,
    reuseExistingServer: false,
  },
});
