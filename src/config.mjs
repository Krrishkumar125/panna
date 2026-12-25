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
  return {
    sarvamApiKey: apiKey,
    sarvamBaseUrl: (env.SARVAM_BASE_URL || "https://api.sarvam.ai").replace(/\/+$/, ""),
    port: Number.isFinite(port) && port >= 0 ? port : 3456,
    host: env.HOST || "0.0.0.0",
    cacheDir: env.YAAD_CACHE_DIR || path.resolve(process.cwd(), "data/cache"),
    maxUploadBytes: 8 * 1024 * 1024,
    maxTextChars: 12000,
    demoMode: env.YAAD_DEMO_MODE === "1"
  };
}
