import fs from "node:fs";
import path from "node:path";

export function loadDotEnv(filePath = path.resolve(process.cwd(), ".env")) {
  if (!fs.existsSync(filePath)) return;
  const raw = fs.readFileSync(filePath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

export function loadConfig(env = process.env) {
  let apiKey = (env.SARVAM_API_KEY || "").trim();
  const keyFile = (env.SARVAM_API_KEY_FILE || "").trim();
  if (!apiKey && keyFile && fs.existsSync(keyFile)) {
    apiKey = fs.readFileSync(keyFile, "utf8").trim();
  }
  const port = Number.parseInt(env.PORT || "3456", 10);
  const rateLimitPerMin = Number.parseInt(env.PANNA_RATE_LIMIT_PER_MIN || "30", 10);
  const dailyLiveCallLimit = Number.parseInt(env.PANNA_DAILY_LIVE_CALL_LIMIT || "300", 10);
  const dailyBudgetInr = Number.parseFloat(env.PANNA_DAILY_BUDGET_INR || "250");
  return {
    sarvamApiKey: apiKey,
    sarvamBaseUrl: (env.SARVAM_BASE_URL || "https://api.sarvam.ai").replace(/\/+$/, ""),
    port: Number.isFinite(port) && port >= 0 ? port : 3456,
    host: env.HOST || "0.0.0.0",
    cacheDir: env.PANNA_CACHE_DIR || path.resolve(process.cwd(), "data/cache"),
    maxUploadBytes: 8 * 1024 * 1024,
    maxTextChars: 12000,
    demoMode: env.PANNA_DEMO_MODE === "1",
    trustProxy: env.TRUST_PROXY === "1",
    rateLimitPerMin: Number.isFinite(rateLimitPerMin) && rateLimitPerMin > 0 ? rateLimitPerMin : 30,
    dailyLiveCallLimit: Number.isFinite(dailyLiveCallLimit) && dailyLiveCallLimit > 0 ? dailyLiveCallLimit : 300,
    dailyBudgetInr: Number.isFinite(dailyBudgetInr) && dailyBudgetInr > 0 ? dailyBudgetInr : 250
  };
}
