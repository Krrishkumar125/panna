import fs from "node:fs";
import { loadConfig, loadDotEnv } from "../src/config.mjs";
import { DiskCache } from "../src/cache.mjs";
import { SarvamClient } from "../src/sarvam.mjs";
import { PASSAGES } from "../src/passages.mjs";

loadDotEnv();
const envWithFallback = { ...process.env };
if (!envWithFallback.SARVAM_API_KEY && !envWithFallback.SARVAM_API_KEY_FILE && fs.existsSync("/tmp/sarvam_api_key.txt")) {
  envWithFallback.SARVAM_API_KEY_FILE = "/tmp/sarvam_api_key.txt";
}
const config = loadConfig(envWithFallback);
const client = new SarvamClient({ apiKey: config.sarvamApiKey, baseUrl: config.sarvamBaseUrl });
const cache = new DiskCache(config.cacheDir);

if (!client.configured) {
  console.error("Missing SARVAM_API_KEY or SARVAM_API_KEY_FILE.");
  process.exit(1);
}

for (const p of PASSAGES) {
  const key = { text: p.text, language: p.language, title: p.title };
  if (cache.get("analyze", key)) {
    console.log("cached:", p.id);
    continue;
  }
  const analysis = await client.extractKeyPoints({ text: p.text, language: p.language, title: p.title });
  if (!cache.set("analyze", key, analysis)) throw new Error("Cannot seed " + p.id);
  console.log("seeded:", p.id, analysis.keyPoints.length, "keyPoints", analysis.latencyMs, "ms");
}
