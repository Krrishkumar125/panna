import fs from "node:fs";
import path from "node:path";
import { loadConfig, loadDotEnv } from "../src/config.mjs";
import { SarvamClient, parseJsonObject, SARVAM_MODELS } from "../src/sarvam.mjs";
import { cohensKappa, confusionMatrix, UNCERTAINTY_THRESHOLD } from "../src/recall.mjs";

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

// 30 balanced items: 10 recalled, 10 partial, 10 missed across English, Hinglish, and all 10 Indian languages.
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
  // Odia
  { id: "od_24", lang: "od-IN", passage: "ସତ୍ୟ ଓ ଅହିଂସା ପଥରେ ଚାଲିଲେ ସମାଜରେ ଶାନ୍ତି ପ୍ରତିଷ୍ଠା ହୁଏ।", keyPoint: "Walking the path of truth and non-violence brings peace to society.", transcript: "ଏହି ଅନୁଚ୍ଛେଦରେ ବଜାରରୁ ପରିବା କିଣିବା ବିଷୟରେ ଲେଖାଯାଇଛି।", gold: "missed" },
  // Telugu
  { id: "te_25", lang: "te-IN", passage: "ప్రతిరోజూ ఇరవై నిమిషాలు పుస్తకం చదివితే జ్ఞాపకశక్తి మెరుగుపడుతుందని ఉపాధ్యాయుడు విద్యార్థులకు చెప్పాడు.", keyPoint: "The teacher told the students that reading a book for twenty minutes every day improves memory.", transcript: "ప్రతిరోజూ ఇరవై నిమిషాలు పుస్తకం చదవడం వల్ల జ్ఞాపకశక్తి పెరుగుతుందని టీచర్ చెప్పారు.", gold: "recalled" },
  // Kannada
  { id: "kn_26", lang: "kn-IN", passage: "ರೈತರು ಮಳೆಗಾಲಕ್ಕೂ ಮೊದಲು ಹೊಲದಲ್ಲಿ ಬೀಜ ಬಿತ್ತಿದರು, ಇದರಿಂದ ಬೆಳೆ ಸಮಯಕ್ಕೆ ಸರಿಯಾಗಿ ಬೆಳೆಯಿತು.", keyPoint: "The farmers sowed seeds in the field before the monsoon, so the crop grew on time.", transcript: "ರೈತರು ಹೊಲದಲ್ಲಿ ಬೀಜ ಬಿತ್ತಿದರು.", gold: "partial" },
  // Malayalam
  { id: "ml_27", lang: "ml-IN", passage: "ഗ്രന്ഥശാലയിലെ പഴയ പുസ്തകങ്ങൾ സൂക്ഷിക്കാൻ ഗ്രന്ഥപാലകൻ ഓരോ പുസ്തകത്തിനും പുതിയ പുറംചട്ട ഇട്ടു.", keyPoint: "The librarian put a new cover on each old book in the library to preserve them.", transcript: "കുട്ടികൾ വൈകുന്നേരം കടൽത്തീരത്ത് ഫുട്ബോൾ കളിച്ചു.", gold: "missed" },
  // Gujarati
  { id: "gu_28", lang: "gu-IN", passage: "ગાંધીજીએ કહ્યું કે સાચું સ્વરાજ ત્યારે જ આવશે જ્યારે લોકો પોતાની જાત પર સંયમ રાખશે.", keyPoint: "Gandhi said true self-rule will come only when people practice self-restraint.", transcript: "ગાંધીજીના મતે સાચું સ્વરાજ ત્યારે આવે જ્યારે લોકો પોતાના પર સંયમ રાખે.", gold: "recalled" },
  // Punjabi
  { id: "pa_29", lang: "pa-IN", passage: "ਪਿੰਡ ਦੇ ਬੱਚਿਆਂ ਨੇ ਰਲ ਕੇ ਖੂਹ ਦੇ ਆਲੇ ਦੁਆਲੇ ਰੁੱਖ ਲਾਏ ਤਾਂ ਜੋ ਗਰਮੀਆਂ ਵਿੱਚ ਛਾਂ ਮਿਲੇ।", keyPoint: "The village children planted trees together around the well so there would be shade in summer.", transcript: "ਬੱਚਿਆਂ ਨੇ ਪਿੰਡ ਵਿੱਚ ਰੁੱਖ ਲਾਏ।", gold: "partial" },
  // Telugu (second item, keeps the set balanced at 10/10/10)
  { id: "te_30", lang: "te-IN", passage: "వర్షాకాలంలో నది నీరు పొంగి పొలాల్లోకి వచ్చింది, రైతులు గట్లు కట్టి పంటను కాపాడారు.", keyPoint: "In the monsoon the river overflowed into the fields, and the farmers built bunds to save the crop.", transcript: "ఈ పాఠంలో పట్టణంలో కొత్త రైలు స్టేషన్ కట్టడం గురించి ఉంది.", gold: "missed" }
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
let prismUncertainCount = 0;
const chatPred = [];
const chatLat = [];
let chatParseErrors = 0;
let prismInTokens = 0;
let chatInTokens = 0;
let chatOutTokens = 0;
const hybridPred = [];
const hybridLat = [];
let hybridEscalated = 0;
let hybridEscInTokens = 0;
let hybridEscOutTokens = 0;
const rows = [];

// --reuse: keep stored Prism and 105B grades for items already measured, call live only for new items.
const reuse = process.argv.includes("--reuse");
const stored = new Map();
if (reuse) {
  for (const file of ["results-30.json", "results-24.json"]) {
    const full = path.resolve(process.cwd(), "eval", file);
    if (!fs.existsSync(full)) continue;
    const parsed = JSON.parse(fs.readFileSync(full, "utf8"));
    for (const row of parsed.rows || []) if (!stored.has(row.id)) stored.set(row.id, row);
  }
}

console.log(`Running ${CASES.length}-item eval: ${SARVAM_MODELS.prism} vs ${SARVAM_MODELS.chat} JSON vs hybrid (reuse=${reuse})...`);
for (const c of CASES) {
  const prev = reuse ? stored.get(c.id) : null;
  let pe;
  let prismMs;
  let prismTokens;
  let jRes;
  let source;

  if (prev) {
    pe = { verdict: prev.prism, topProb: prev.prismTopProb, uncertain: prev.prismTopProb < UNCERTAINTY_THRESHOLD };
    prismMs = prev.prismMs;
    prismTokens = prev.prismInTokens ?? null;
    jRes = { verdict: prev.chat105b, parseError: prev.chatParseError, latencyMs: prev.chatMs, inTokens: prev.chatInTokens, outTokens: prev.chatOutTokens };
    source = "reused";
  } else {
    const [pRes, live] = await Promise.all([
      client.scoreRecall({
        text: c.passage,
        transcript: c.transcript,
        keyPoints: [{ id: "kp_1", point: c.keyPoint, evidence: "" }]
      }),
      scoreWithChat105b(c)
    ]);
    pe = pRes.items[0].evaluation;
    prismMs = pRes.latencyMs;
    prismTokens = Number(pRes.usage?.input_tokens || pRes.usage?.prompt_tokens || 0);
    jRes = {
      verdict: live.verdict,
      parseError: live.parseError,
      latencyMs: live.latencyMs,
      inTokens: Number(live.usage?.prompt_tokens || 0),
      outTokens: Number(live.usage?.completion_tokens || 0)
    };
    source = "live";
  }

  // Hybrid: Prism verdict unless raw topProb < 0.65, then the 105B re-grade of that line.
  const escalated = pe.topProb < UNCERTAINTY_THRESHOLD;
  const hybridVerdict = escalated && ["missed", "partial", "recalled"].includes(jRes.verdict) ? jRes.verdict : pe.verdict;
  const hybridMs = prismMs + (escalated ? jRes.latencyMs : 0);

  gold.push(c.gold);
  prismPred.push(pe.verdict);
  prismLat.push(prismMs);
  prismTopProbs.push(pe.topProb);
  if (pe.uncertain) prismUncertainCount += 1;
  if (prismTokens != null) prismInTokens += prismTokens;

  chatPred.push(jRes.verdict);
  chatLat.push(jRes.latencyMs);
  if (jRes.parseError) chatParseErrors += 1;
  if (jRes.inTokens != null) chatInTokens += jRes.inTokens;
  if (jRes.outTokens != null) chatOutTokens += jRes.outTokens;

  hybridPred.push(hybridVerdict);
  hybridLat.push(hybridMs);
  if (escalated) {
    hybridEscalated += 1;
    if (jRes.inTokens != null) hybridEscInTokens += jRes.inTokens;
    if (jRes.outTokens != null) hybridEscOutTokens += jRes.outTokens;
  }

  rows.push({
    id: c.id,
    lang: c.lang,
    gold: c.gold,
    prism: pe.verdict,
    prismTopProb: pe.topProb,
    prismUncertain: pe.uncertain,
    prismMs,
    prismInTokens: prismTokens,
    chat105b: jRes.verdict,
    chatParseError: jRes.parseError,
    chatMs: jRes.latencyMs,
    chatInTokens: jRes.inTokens,
    chatOutTokens: jRes.outTokens,
    hybrid: hybridVerdict,
    hybridEscalated: escalated,
    hybridGradedBy: escalated ? "105b-escalated" : "prism",
    hybridMs,
    source
  });
  console.log(`${c.id} (${c.lang.padEnd(8)}) gold=${c.gold.padEnd(8)} prism=${pe.verdict.padEnd(8)} (p=${pe.topProb.toFixed(2)}, ${prismMs}ms)  105b=${jRes.verdict.padEnd(11)} (${jRes.latencyMs}ms)  hybrid=${hybridVerdict}${escalated ? "*" : ""} [${source}]`);
}

const prismMetrics = cohensKappa(gold, prismPred);
const chatMetrics = cohensKappa(gold, chatPred);
const hybridMetrics = cohensKappa(gold, hybridPred);
const prismCm = confusionMatrix(gold, prismPred);
const chatCm = confusionMatrix(gold, chatPred);
const hybridCm = confusionMatrix(gold, hybridPred);

// Estimated INR cost from docs pricing: Prism Rs 4/1M in, Rs 0 out; 105B Rs 10/1M in, Rs 25/1M out
const cost105b = (inTok, outTok) => (inTok / 1_000_000) * 10 + (outTok / 1_000_000) * 25;
// Rows reused from the earlier 24-item run have no per-item token counts.
// Their cost share is taken from that run's recorded totals, split evenly per item.
const priorPath = path.resolve(process.cwd(), "eval", "results-24.json");
const prior = fs.existsSync(priorPath) ? JSON.parse(fs.readFileSync(priorPath, "utf8")).summary : null;
const reusedRows = rows.filter((r) => r.source === "reused" && r.prismInTokens == null);
const priorN = prior?.n || 24;
const priorPrismCost = Number(prior?.prism?.estimatedCostInr || 0);
const priorChatCost = Number(prior?.chat105b?.estimatedCostInr || 0);
const reusedPrismCost = (reusedRows.length / priorN) * priorPrismCost;
const reusedChatCost = (reusedRows.length / priorN) * priorChatCost;
const reusedEscalated = reusedRows.filter((r) => r.hybridEscalated).length;
const reusedEscCost = (reusedEscalated / priorN) * priorChatCost;

const livePrismTokens = rows.filter((r) => r.prismInTokens != null).reduce((a, r) => a + r.prismInTokens, 0);
const liveChatIn = rows.filter((r) => r.chatInTokens != null).reduce((a, r) => a + r.chatInTokens, 0);
const liveChatOut = rows.filter((r) => r.chatOutTokens != null).reduce((a, r) => a + r.chatOutTokens, 0);
const liveEsc = rows.filter((r) => r.hybridEscalated && r.chatInTokens != null);
const liveEscIn = liveEsc.reduce((a, r) => a + r.chatInTokens, 0);
const liveEscOut = liveEsc.reduce((a, r) => a + r.chatOutTokens, 0);

const prismCostInr = Number((reusedPrismCost + (livePrismTokens / 1_000_000) * 4).toFixed(6));
const chatCostInr = Number((reusedChatCost + cost105b(liveChatIn, liveChatOut)).toFixed(6));
const hybridCostInr = Number((prismCostInr + reusedEscCost + cost105b(liveEscIn, liveEscOut)).toFixed(6));
const costNote = reusedRows.length
  ? `${reusedRows.length} rows reused from the earlier 24-item run; their cost share uses that run's recorded totals (${priorPrismCost} prism, ${priorChatCost} 105B) split per item. Newly measured rows use recorded token usage.`
  : "All rows measured in this run; cost from recorded token usage.";

const labelCounts = {};
for (const g of gold) labelCounts[g] = (labelCounts[g] || 0) + 1;

const summary = {
  ranAt: new Date().toISOString().slice(0, 10),
  n: CASES.length,
  labelCounts,
  languages: Array.from(new Set(CASES.map((c) => c.lang))),
  escalationThreshold: UNCERTAINTY_THRESHOLD,
  prism: {
    model: SARVAM_MODELS.prism,
    role: "System-1",
    ...prismMetrics,
    confusionMatrix: prismCm,
    medianMs: pct(prismLat, 0.5),
    p90Ms: pct(prismLat, 0.9),
    escalationRate: 0,
    escalatedCount: 0,
    uncertainCount: prismUncertainCount,
    meanTopProb: Number((prismTopProbs.reduce((s, x) => s + x, 0) / prismTopProbs.length).toFixed(4)),
    parseErrors: 0,
    inputTokens: prismInTokens,
    estimatedCostInr: prismCostInr
  },
  chat105b: {
    model: SARVAM_MODELS.chat,
    role: "System-2",
    ...chatMetrics,
    confusionMatrix: chatCm,
    medianMs: pct(chatLat, 0.5),
    p90Ms: pct(chatLat, 0.9),
    escalationRate: 1,
    escalatedCount: CASES.length,
    parseErrors: chatParseErrors,
    inputTokens: chatInTokens,
    outputTokens: chatOutTokens,
    estimatedCostInr: chatCostInr
  },
  hybrid: {
    model: `${SARVAM_MODELS.prism} + ${SARVAM_MODELS.chat} on topProb < ${UNCERTAINTY_THRESHOLD}`,
    role: "System-1 + System-2",
    ...hybridMetrics,
    confusionMatrix: hybridCm,
    medianMs: pct(hybridLat, 0.5),
    p90Ms: pct(hybridLat, 0.9),
    latencyNote: "Per item: Prism latency, plus the 105B latency only when that item was escalated.",
    escalationRate: Number((hybridEscalated / CASES.length).toFixed(4)),
    escalatedCount: hybridEscalated,
    escalationInputTokens: hybridEscInTokens,
    escalationOutputTokens: hybridEscOutTokens,
    estimatedCostInr: hybridCostInr
  },
  costNote,
  escalatedItems: rows
    .filter((r) => r.hybridEscalated)
    .map((r) => ({ id: r.id, lang: r.lang, gold: r.gold, prism: r.prism, prismTopProb: r.prismTopProb, hybrid: r.hybrid }))
};

const evalDir = path.resolve(process.cwd(), "eval");
fs.mkdirSync(evalDir, { recursive: true });
fs.writeFileSync(path.join(evalDir, "summary.json"), JSON.stringify(summary, null, 2));
fs.writeFileSync(path.join(evalDir, "results-30.json"), JSON.stringify({ summary, rows }, null, 2));

console.log("\n=== SUMMARY ===");
for (const [label, m] of [["sarvam-prism", summary.prism], ["sarvam-105b-conversations", summary.chat105b], ["hybrid", summary.hybrid]]) {
  console.log(`${label.padEnd(26)} acc=${(m.accuracy * 100).toFixed(1)}% kappa=${m.kappa} p50=${m.medianMs}ms p90=${m.p90Ms}ms escalated=${m.escalatedCount}/${m.n} cost=Rs ${m.estimatedCostInr}`);
}
