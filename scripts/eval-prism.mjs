import fs from "node:fs";
import path from "node:path";
import { loadConfig, loadDotEnv } from "../src/config.mjs";
import { SarvamClient, parseJsonObject, SARVAM_MODELS } from "../src/sarvam.mjs";
import { cohensKappa, confusionMatrix } from "../src/recall.mjs";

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

// 24 balanced items: 8 recalled, 8 partial, 8 missed across English, Hindi, Hinglish, Bengali, Tamil, Marathi, Odia.
const CASES = [
  // Hindi / Hinglish (Idgah)
  { id: "hi_01", lang: "hinglish", passage: "हामिद ने खिलौने और मिठाइयाँ नहीं खरीदीं। उसने बूढ़ी दादी अमीना की उँगलियाँ जलने से बचाने के लिए लोहे का चिमटा खरीदा।", keyPoint: "Hamid bought an iron chimta to keep his grandmother Amina's fingers from burning on the griddle.", transcript: "Hamid didn't buy toys or sweets, he bought a chimta so his dadi Amina's hands wouldn't burn while making rotis.", gold: "recalled" },
  { id: "hi_02", lang: "hinglish", passage: "हामिद ने खिलौने और मिठाइयाँ नहीं खरीदीं। उसने बूढ़ी दादी अमीना की उँगलियाँ जलने से बचाने के लिए लोहे का चिमटा खरीदा।", keyPoint: "Hamid bought an iron chimta to keep his grandmother Amina's fingers from burning on the griddle.", transcript: "Hamid ne mele mein khilone nahi liye, dadi ke liye kuch kaam ki cheez li.", gold: "partial" },
  { id: "hi_03", lang: "en-IN", passage: "हामिद ने खिलौने और मिठाइयाँ नहीं खरीदीं। उसने बूढ़ी दादी अमीना की उँगलियाँ जलने से बचाने के लिए लोहे का चिमटा खरीदा।", keyPoint: "Hamid bought an iron chimta to keep his grandmother Amina's fingers from burning on the griddle.", transcript: "The children rode the giant wheel and ate sweets with their friends all evening.", gold: "missed" },
  // English (Gitanjali)
  { id: "en_04", lang: "en-IN", passage: "Where the mind is without fear and the head is held high; where knowledge is free.", keyPoint: "Tagore envisions a society where people live without fear and knowledge is accessible to everyone.", transcript: "He hopes for a free country where nobody is scared and knowledge belongs to everyone.", gold: "recalled" },
  { id: "en_05", lang: "en-IN", passage: "Where the mind is without fear and the head is held high; where knowledge is free.", keyPoint: "Tagore envisions a society where people live without fear and knowledge is accessible to everyone.", transcript: "It is a poem about courage and holding your head high.", gold: "partial" },
  { id: "en_06", lang: "en-IN", passage: "Where the mind is without fear and the head is held high; where knowledge is free.", keyPoint: "Tagore envisions a society where people live without fear and knowledge is accessible to everyone.", transcript: "The author describes a quiet walk beside the river at sunset.", gold: "missed" },
  // English (Emerson)
  { id: "en_07", lang: "en-IN", passage: "Envy is ignorance; imitation is suicide; he must take himself for better for worse as his portion.", keyPoint: "Copying others destroys individuality, and envy comes from ignorance.", transcript: "Being jealous is ignorance and copying other people is like destroying yourself.", gold: "recalled" },
  { id: "en_08", lang: "hinglish", passage: "A foolish consistency is the hobgoblin of little minds, adored by little statesmen and philosophers and divines.", keyPoint: "Blindly staying consistent out of habit limits small minds.", transcript: "Author says small minds obsess over consistency, bas itna yaad hai.", gold: "partial" },
  { id: "en_09", lang: "en-IN", passage: "Envy is ignorance; imitation is suicide; he must take himself for better for worse as his portion.", keyPoint: "Copying others destroys individuality, and envy comes from ignorance.", transcript: "He advises everyone to travel abroad and imitate successful merchants.", gold: "missed" },
  // Hindi (Panchatantra)
  { id: "hi_10", lang: "hinglish", passage: "खरगोश सिंह को एक गहरे कुएँ के पास ले गया। पानी में अपनी ही परछाईं को दूसरा सिंह समझकर भासुरक कुएँ में कूद पड़ा।", keyPoint: "The hare tricked the lion into jumping into a deep well by showing him his own reflection.", transcript: "Khargosh sher ko kuein ke paas le gaya aur sher ne apni hi parchhai ko dusra sher samajh kar chhalang laga di.", gold: "recalled" },
  { id: "hi_11", lang: "en-IN", passage: "खरगोश सिंह को एक गहरे कुएँ के पास ले गया। पानी में अपनी ही परछाईं को दूसरा सिंह समझकर भासुरक कुएँ में कूद पड़ा।", keyPoint: "The hare tricked the lion into jumping into a deep well by showing him his own reflection.", transcript: "The clever rabbit led the lion to a well and fooled him somehow.", gold: "partial" },
  { id: "hi_12", lang: "en-IN", passage: "खरगोश सिंह को एक गहरे कुएँ के पास ले गया। पानी में अपनी ही परछाईं को दूसरा सिंह समझकर भासुरक कुएँ में कूद पड़ा।", keyPoint: "The hare tricked the lion into jumping into a deep well by showing him his own reflection.", transcript: "The lion spared the rabbit because they became friends and shared fruit.", gold: "missed" },
  // Hindi (Kabir)
  { id: "hi_13", lang: "hi-IN", passage: "काल करे सो आज कर, आज करे सो अब। पल में परलय होएगी, बहुरि करेगा कब।", keyPoint: "Kabir warns against procrastinating because life is uncertain, so good work should be done right away.", transcript: "कबीर कहते हैं कि जो काम कल करना है उसे आज और अभी कर लेना चाहिए, क्योंकि समय कभी भी बदल सकता है।", gold: "recalled" },
  { id: "hi_14", lang: "hi-IN", passage: "बुरा जो देखन मैं चला, बुरा न मिलिया कोय। जो दिल खोजा आपना, मुझसे बुरा न कोय।", keyPoint: "Before judging faults in other people, look honestly inside yourself first.", transcript: "कबीर कहते हैं कि दुनिया में अच्छे लोग ढूँढना मुश्किल है।", gold: "partial" },
  { id: "hi_15", lang: "hinglish", passage: "धीरे-धीरे रे मना, धीरे सब कुछ होय। माली सींचे सौ घड़ा, ऋतु आए फल होय।", keyPoint: "Growth takes patience and the right season even if you put in lots of effort early.", transcript: "Kabir bol rahe hain ki jaldi-jaldi kaam khatam karo, phal turant mil jata hai.", gold: "missed" },
  // Marcus Aurelius
  { id: "en_16", lang: "en-IN", passage: "It is in thy power whenever thou shalt choose to retire into thyself. Nowhere with more quiet does a man retire than into his own soul.", keyPoint: "You do not need mountains or beaches to rest because calm retreat is always available inside your own mind.", transcript: "Marcus says true quiet is inside your own soul whenever you choose to step back, not just in vacation houses.", gold: "recalled" },
  { id: "en_17", lang: "en-IN", passage: "It is in thy power whenever thou shalt choose to retire into thyself. Nowhere with more quiet does a man retire than into his own soul.", keyPoint: "You do not need mountains or beaches to rest because calm retreat is always available inside your own mind.", transcript: "He talks about finding peace and avoiding trouble.", gold: "partial" },
  { id: "en_18", lang: "en-IN", passage: "It is in thy power whenever thou shalt choose to retire into thyself. Nowhere with more quiet does a man retire than into his own soul.", keyPoint: "You do not need mountains or beaches to rest because calm retreat is always available inside your own mind.", transcript: "The emperor recommends buying a quiet house by the sea every winter.", gold: "missed" },
  // Bengali
  { id: "bn_19", lang: "bn-IN", passage: "সকালে সূর্য ওঠার আগে কৃষক মাঠে গিয়ে বীজ বপন করলেন ताकि বর্ষার আগে ফসল ভালো হয়।", keyPoint: "The farmer went to the field before sunrise to sow seeds so the crop would grow well before the monsoon.", transcript: "কৃষক সূর্য ওঠার আগেই মাঠে বীজ লাগিয়েছিলেন যাতে বর্ষার আগে ভালো ফসল হয়।", gold: "recalled" },
  { id: "bn_20", lang: "bn-IN", passage: "সকালে সূর্য ওঠার আগে কৃষক মাঠে গিয়ে বীজ বপন করলেন ताकि বর্ষার আগে ফসল ভালো হয়।", keyPoint: "The farmer went to the field before sunrise to sow seeds so the crop would grow well before the monsoon.", transcript: "একজন কৃষক সকালে মাঠে গিয়েছিলেন।", gold: "partial" },
  // Tamil
  { id: "ta_21", lang: "ta-IN", passage: "கற்க கசடறக் கற்பவை கற்றபின் நிற்க அதற்குத் தக.", keyPoint: "Learn thoroughly without flaws, and then live by what you have learned.", transcript: "ஒரு விஷயத்தை தெளிவாகப் படிக்க வேண்டும், பின் அதன்படி நடக்க வேண்டும்.", gold: "recalled" },
  { id: "ta_22", lang: "ta-IN", passage: "கற்க கசடறக் கற்பவை கற்றபின் நிற்க அதற்குத் தக.", keyPoint: "Learn thoroughly without flaws, and then live by what you have learned.", transcript: "இந்தக் குறள் காலையில் சீக்கிரம் எழுந்து விளையாடுவதைப் பற்றி சொல்கிறது.", gold: "missed" },
  // Marathi
  { id: "mr_23", lang: "mr-IN", passage: "मीनाने दररोज वीस मिनिटे पुस्तक वाचण्याचा नियम केला आणि एका महिन्यात दोन कादंबऱ्या पूर्ण केल्या.", keyPoint: "Meena built a daily 20-minute reading habit and finished two novels in one month.", transcript: "मीनाने रोज थोडं वाचन केलं म्हणून तिला फायदा झाला.", gold: "partial" },
  // Odia
  { id: "od_24", lang: "od-IN", passage: "ସତ୍ୟ ଓ ଅହିଂସା ପଥରେ ଚାଲିଲେ ସମାଜରେ ଶାନ୍ତି ପ୍ରତିଷ୍ଠା ହୁଏ।", keyPoint: "Walking the path of truth and non-violence brings peace to society.", transcript: "ଏହି ଅନୁଚ୍ଛେଦରେ ବଜାରରୁ ପରିବା କିଣିବା ବିଷୟରେ ଲେଖାଯାଇଛି।", gold: "missed" }
];

// Clean tiny typo in bn_20 Devanagari 'ताकि' -> Bengali 'যাতে'
CASES.find((c) => c.id === "bn_20").passage = "সকালে সূর্য ওঠার আগে কৃষক মাঠে গিয়ে বীজ বপন করলেন যাতে বর্ষার আগে ফসল ভালো হয়।";

async function scoreWithChat105b(c) {
  const start = Date.now();
  const res = await client.request("/v2/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: SARVAM_MODELS.chat,
      messages: [
        {
          role: "system",
          content: 'You grade reading recall. Classify strictly as JSON {"verdict":"missed|partial|recalled"} where missed=not mentioned or opposite, partial=vague or incomplete, recalled=core meaning captured accurately. Ignore grammar, accent, or code-mixing.'
        },
        {
          role: "user",
          content: `Passage: ${c.passage}\nKey point: ${c.keyPoint}\nReader recall: ${c.transcript}`
        }
      ],
      max_tokens: 180,
      temperature: 0,
      reasoning_effort: "low"
    })
  }, { timeoutMs: 30000 });
  const data = await res.json();
  const latencyMs = Date.now() - start;
  const content = data?.choices?.[0]?.message?.content || "";
  let verdict = "parse_error";
  let parseError = false;
  try {
    const parsed = parseJsonObject(content);
    const v = String(parsed.verdict || "").toLowerCase().trim();
    if (v === "missed" || v === "partial" || v === "recalled") verdict = v;
    else parseError = true;
  } catch {
    parseError = true;
  }
  return { verdict, parseError, latencyMs, usage: data?.usage || null };
}

function pct(arr, q) {
  const sorted = [...arr].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
}

const gold = [];
const prismPred = [];
const prismLat = [];
const prismTopProbs = [];
const prismUncertainCount = { count: 0 };
const chatPred = [];
const chatLat = [];
let chatParseErrors = 0;
let prismInTokens = 0;
let chatInTokens = 0;
let chatOutTokens = 0;
const rows = [];

console.log(`Running 24-item eval: ${SARVAM_MODELS.prism} vs ${SARVAM_MODELS.chat} JSON...`);
for (const c of CASES) {
  const [pRes, jRes] = await Promise.all([
    client.scoreRecall({
      text: c.passage,
      transcript: c.transcript,
      keyPoints: [{ id: "kp_1", point: c.keyPoint, evidence: "" }]
    }),
    scoreWithChat105b(c)
  ]);

  const pe = pRes.items[0].evaluation;
  gold.push(c.gold);
  prismPred.push(pe.verdict);
  prismLat.push(pRes.latencyMs);
  prismTopProbs.push(pe.topProb);
  if (pe.uncertain) prismUncertainCount.count += 1;
  prismInTokens += Number(pRes.usage?.input_tokens || pRes.usage?.prompt_tokens || 0);

  chatPred.push(jRes.verdict);
  chatLat.push(jRes.latencyMs);
  if (jRes.parseError) chatParseErrors += 1;
  chatInTokens += Number(jRes.usage?.prompt_tokens || 0);
  chatOutTokens += Number(jRes.usage?.completion_tokens || 0);

  rows.push({
    id: c.id,
    lang: c.lang,
    gold: c.gold,
    prism: pe.verdict,
    prismTopProb: pe.topProb,
    prismUncertain: pe.uncertain,
    prismMs: pRes.latencyMs,
    chat105b: jRes.verdict,
    chatParseError: jRes.parseError,
    chatMs: jRes.latencyMs
  });
  console.log(`${c.id} (${c.lang.padEnd(8)}) gold=${c.gold.padEnd(8)} prism=${pe.verdict.padEnd(8)} (p=${pe.topProb.toFixed(2)}, ${pRes.latencyMs}ms)  105b=${jRes.verdict.padEnd(11)} (${jRes.latencyMs}ms)`);
}

const prismMetrics = cohensKappa(gold, prismPred);
const chatMetrics = cohensKappa(gold, chatPred);
const prismCm = confusionMatrix(gold, prismPred);
const chatCm = confusionMatrix(gold, chatPred);

// Estimated INR cost from docs pricing: Prism Rs 4/1M in, Rs 0 out; 105B Rs 10/1M in, Rs 25/1M out
const prismCostInr = Number(((prismInTokens / 1_000_000) * 4).toFixed(6));
const chatCostInr = Number(((chatInTokens / 1_000_000) * 10 + (chatOutTokens / 1_000_000) * 25).toFixed(6));

const summary = {
  ranAt: new Date().toISOString().slice(0, 10),
  n: CASES.length,
  languages: Array.from(new Set(CASES.map((c) => c.lang))),
  prism: {
    model: SARVAM_MODELS.prism,
    ...prismMetrics,
    confusionMatrix: prismCm,
    medianMs: pct(prismLat, 0.5),
    p90Ms: pct(prismLat, 0.9),
    uncertainCount: prismUncertainCount.count,
    meanTopProb: Number((prismTopProbs.reduce((s, x) => s + x, 0) / prismTopProbs.length).toFixed(4)),
    parseErrors: 0,
    inputTokens: prismInTokens,
    estimatedCostInr: prismCostInr
  },
  chat105b: {
    model: SARVAM_MODELS.chat,
    ...chatMetrics,
    confusionMatrix: chatCm,
    medianMs: pct(chatLat, 0.5),
    p90Ms: pct(chatLat, 0.9),
    parseErrors: chatParseErrors,
    inputTokens: chatInTokens,
    outputTokens: chatOutTokens,
    estimatedCostInr: chatCostInr
  }
};

const evalDir = path.resolve(process.cwd(), "eval");
fs.mkdirSync(evalDir, { recursive: true });
fs.writeFileSync(path.join(evalDir, "summary.json"), JSON.stringify(summary, null, 2));
fs.writeFileSync(path.join(evalDir, "results-24.json"), JSON.stringify({ summary, rows }, null, 2));

console.log("\n=== SUMMARY ===");
console.log(`sarvam-prism:               acc=${(prismMetrics.accuracy * 100).toFixed(1)}% kappa=${prismMetrics.kappa} p50=${summary.prism.medianMs}ms p90=${summary.prism.p90Ms}ms uncertain=${summary.prism.uncertainCount}/24 cost=Rs ${prismCostInr}`);
console.log(`sarvam-105b-conversations:  acc=${(chatMetrics.accuracy * 100).toFixed(1)}% kappa=${chatMetrics.kappa} p50=${summary.chat105b.medianMs}ms p90=${summary.chat105b.p90Ms}ms parseErr=${chatParseErrors} cost=Rs ${chatCostInr}`);
