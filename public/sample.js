import { PASSAGES } from "./classics.js";

// A scripted walkthrough, never a prediction or a saved attempt.
export const samplePage = PASSAGES[0];
export const examples = {
  "en-gitanjali-35": "Tagore wants people to be fearless and knowledge to be free. He asks us to look past divisions. There was something about truth too.",
  "ta-tirukkural-1": "அகரம் எழுத்துகளுக்கு முதல். உலகிற்கு இறைவன் முதல் என்று வள்ளுவர் சொல்கிறார்.",
  "bn-chitto-jetha": "কবি এমন এক দেশের কথা বলেছেন যেখানে মানুষ নির্ভয়ে মাথা উঁচু করে বাঁচবে এবং জ্ঞান সবার জন্য মুক্ত থাকবে।",
  "hi-idgah": "Hamid ne apne teen paison se khilaune nahi, dadi ke liye chimta khareeda.",
  "hi-kabir-dohe": "कबीर कहते हैं कि काम को टालना नहीं चाहिए और पहले अपने भीतर झाँकना चाहिए।",
  "hi-panchatantra": "खरगोश ने शेर को कुएँ में उसकी परछाईं दिखाई। शेर ने सोचा कि यह कोई दूसरा शेर है।"
};

const ideas = [
  ["Everyone should be able to think fearlessly and learn freely.", 0, 2],
  ["Narrow divisions should not separate people.", 2, 3],
  ["Words should be truthful and effort should continue towards perfection.", 3, 5],
  ["Reason is a clear stream that can disappear in the desert of habit.", 5, 6]
];

export function sampleResult(retry = false) {
  const lines = samplePage.text.split("\n");
  const probs = [[2, 7, 91], [3, 13, 84], [23, 58, 19], retry ? [3, 10, 87] : [89, 8, 3]];
  const items = ideas.map(([point, start, end], i) => {
    const [m, p, r] = probs[i];
    const top = Math.max(m, p, r);
    const score = (p + 2 * r) / 100;
    return {
      id: "kp_" + (i + 1), point, evidence: lines.slice(start, end).join("\n"),
      evaluation: {
        score, percent: Math.round(score * 50), topProb: top / 100,
        verdict: top === r ? "recalled" : top === p ? "partial" : "missed",
        probabilities: { missed: m / 100, partial: p / 100, recalled: r / 100 }
      }
    };
  });
  const count = verdict => items.filter(i => i.evaluation.verdict === verdict).length;
  const highlights = lines.map((line, index) => {
    const idea = items.find(item => item.evidence.includes(line));
    return { text: (index ? "\n" : "") + line, verdict: idea?.evaluation.verdict || "neutral", keyPointIds: idea ? [idea.id] : [] };
  });
  const overallPercent = Math.round(items.reduce((total, item) => total + item.evaluation.score, 0) * 50 / items.length);
  return {
    items, highlights,
    transcript: examples[samplePage.id] + (retry ? " He compares reason to a stream that can dry up in the desert of old habits." : ""),
    summary: { total: items.length, overallPercent, recalledCount: count("recalled"), partialCount: count("partial"), missedCount: count("missed") },
    followUp: { followUpQuestion: retry ? "What kind of effort does the poet ask for?" : "Which two images does Tagore use for reason and habit?" }
  };
}
