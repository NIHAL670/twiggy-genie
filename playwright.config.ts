import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  testMatch: "web.spec.ts",
  workers: 1,
  timeout: 70000,
  expect: { timeout: 16000 },
  use: {
    baseURL: process.env.BASE_URL || "http://127.0.0.1:3100",
    launchOptions: process.env.BROWSER_PATH
      ? { executablePath: process.env.BROWSER_PATH }
      : {},
  },
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: "pnpm start",
        url: "http://127.0.0.1:3100/health",
        timeout: 90000,
        env: { DATA_DIR: "memory://", STEP_MS: "8000" },
      },
});
