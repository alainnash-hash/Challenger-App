import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:3100",
    storageState: { cookies: [], origins: [{ origin: "http://127.0.0.1:3100", localStorage: [{ name: "ahp-intro", value: new Date().toDateString() }, { name: "ahp-how-to-start-auto", value: "1" }] }] },
  },
  projects: [{
    name: "chromium",
    use: { browserName: "chromium", viewport: { width: 375, height: 812 } },
  }],
  webServer: {
    command: "npm run build && node tests/e2e/helpers/start-servers.mjs",
    url: "http://127.0.0.1:3100",
    reuseExistingServer: false,
    timeout: 180000,
    // Set public configuration before the build: Next inlines it into server bundles too.
    env: {
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:3101",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-publishable-key",
      SUPABASE_SECRET_KEY: "fixture-secret-not-real",
      AUTH_EMAIL_ENABLED: "true", AUTH_SITE_URL: "http://127.0.0.1:3100",
    },
  },
});
