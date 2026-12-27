import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:39217";
export default defineConfig({
  testDir: "./browser",
  workers: 1,
  timeout: 120000,
  expect: { timeout: 15000 },
  use: {
    baseURL,
    reducedMotion: "reduce",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined }
  },
  webServer: {
    command: "node src/server.mjs",
    env: { HOST: "127.0.0.1", PORT: "39217", SARVAM_API_KEY: "", SARVAM_API_KEY_FILE: "" },
    url: baseURL + "/health"
  }
});
