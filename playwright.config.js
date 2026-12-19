import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  testMatch: "*.spec.js",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:8787",
    launchOptions: {
      args: ["--disable-gpu", "--no-zygote"],
      executablePath: process.env.CHROMIUM_PATH,
    },
  },
  webServer: {
    command: "npm run dev -- -- --ip 127.0.0.1 --port 8787",
    url: "http://127.0.0.1:8787",
    reuseExistingServer: true,
  },
});
