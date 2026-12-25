import fs from "node:fs";
import { loadConfig, loadDotEnv } from "../src/config.mjs";
import { SarvamClient } from "../src/sarvam.mjs";
import { cohensKappa } from "../src/recall.mjs";

loadDotEnv();
const envWithFallback = { ...process.env };
if (!envWithFallback.SARVAM_API_KEY && !envWithFallback.SARVAM_API_KEY_FILE && fs.existsSync("/tmp/sarvam_api_key.txt")) {
  envWithFallback.SARVAM_API_KEY_FILE = "/tmp/sarvam_api_key.txt";
}
const config = loadConfig(envWithFallback);
const client = new SarvamClient({ apiKey: config.sarvamApiKey });
if (!client.configured) {
  console.error("Missing SARVAM_API_KEY or SARVAM_API_KEY_FILE.");
  process.exit(1);
}

const CASES = [
  {
    id: "idgah_chimta_recalled",
    passage: "हामिद ने खिलौने और मिठाइयाँ नहीं खरीदीं। उसने बूढ़ी दादी अमीना की उँगलियाँ जलने से बचाने के लिए लोहे का चिमटा खरीदा।",
    keyPoint: "Hamid bought an iron chimta to keep his grandmother Amina's fingers from burning on the griddle.",
    transcript: "Hamid didn't buy toys or sweets, he bought a chimta so his dadi Amina's hands wouldn't burn while making rotis.",
    gold: "recalled"
  },
  {
    id: "idgah_chimta_partial",
    passage: "हामिद ने खिलौने और मिठाइयाँ नहीं खरीदीं। उसने बूढ़ी दादी अमीना की उँगलियाँ जलने से बचाने के लिए लोहे का चिमटा खरीदा।",
    keyPoint: "Hamid bought an iron chimta to keep his grandmother Amina's fingers from burning on the griddle.",
    transcript: "Hamid bought something useful from the fair for his grandmother instead of toys.",
    gold: "partial"
  },
  {
    id: "idgah_chimta_missed",
    passage: "हामिद ने खिलौने और मिठाइयाँ नहीं खरीदीं। उसने बूढ़ी दादी अमीना की उँगलियाँ जलने से बचाने के लिए लोहे का चिमटा खरीदा।",
    keyPoint: "Hamid bought an iron chimta to keep his grandmother Amina's fingers from burning on the griddle.",
    transcript: "The children enjoyed riding the giant wheel and ate lots of sweets at the fair.",
    gold: "missed"
  },
  {
    id: "gitanjali_fear_recalled",
    passage: "Where the mind is without fear and the head is held high; where knowledge is free.",
    keyPoint: "Tagore envisions a society where people live without fear and knowledge is accessible to everyone.",
    transcript: "He wants a free country where nobody is scared and knowledge is free for all.",
    gold: "recalled"
  },
  {
    id: "gitanjali_fear_partial",
    passage: "Where the mind is without fear and the head is held high; where knowledge is free.",
    keyPoint: "Tagore envisions a society where people live without fear and knowledge is accessible to everyone.",
    transcript: "It is a poem about courage and being proud.",
    gold: "partial"
  },
  {
    id: "gitanjali_fear_missed",
    passage: "Where the mind is without fear and the head is held high; where knowledge is free.",
    keyPoint: "Tagore envisions a society where people live without fear and knowledge is accessible to everyone.",
    transcript: "The author describes a quiet walk beside the ocean during sunset.",
    gold: "missed"
  },
  {
    id: "emerson_imitation_recalled",
    passage: "Envy is ignorance; imitation is suicide; he must take himself for better for worse as his portion.",
    keyPoint: "Copying others destroys your individuality, and envy comes from ignorance.",
    transcript: "Emerson says being jealous is ignorance and imitating other people is like suicide.",
    gold: "recalled"
  },
  {
    id: "panchatantra_well_partial",
    passage: "खरगोश सिंह को एक गहरे कुएँ के पास ले गया। पानी में अपनी ही परछाईं को दूसरा सिंह समझकर भासुरक कुएँ में कूद पड़ा।",
    keyPoint: "The rabbit tricked the lion into jumping into a deep well by showing him his own reflection.",
    transcript: "The clever rabbit took the lion near a well and tricked him somehow.",
    gold: "partial"
  },
  {
    id: "panchatantra_well_missed",
    passage: "खरगोश सिंह को एक गहरे कुएँ के पास ले गया। पानी में अपनी ही परछाईं को दूसरा सिंह समझकर भासुरक कुएँ में कूद पड़ा।",
    keyPoint: "The rabbit tricked the lion into jumping into a deep well by showing him his own reflection.",
    transcript: "The lion and the rabbit became best friends and shared food together.",
    gold: "missed"
  }
];

const gold = [];
const pred = [];
const latencies = [];

for (const c of CASES) {
  const res = await client.scoreRecall({
    text: c.passage,
    transcript: c.transcript,
    keyPoints: [{ id: "kp_1", point: c.keyPoint, evidence: "" }]
  });
  const got = res.items[0].evaluation.verdict;
  const conf = res.items[0].evaluation.confidence;
  gold.push(c.gold);
  pred.push(got);
  latencies.push(res.latencyMs);
  console.log(`${c.id.padEnd(28)} gold=${c.gold.padEnd(8)} pred=${got.padEnd(8)} conf=${conf.toFixed(2)} ${res.latencyMs}ms`);
}

latencies.sort((a, b) => a - b);
const median = latencies[Math.floor(latencies.length / 2)];
const p90 = latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.9))];
const metrics = cohensKappa(gold, pred);
console.log("---");
console.log(`n=${metrics.n} accuracy=${(metrics.accuracy * 100).toFixed(1)}% kappa=${metrics.kappa} medianMs=${median} p90Ms=${p90}`);
