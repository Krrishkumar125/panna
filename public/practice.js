import { getPassageById } from "./classics.js";

// These are paired passages by theme. The two versions are not literal translations.
const en = "en-gitanjali-35";
const bn = "bn-chitto-jetha";
const pairStarts = ["চিত্ত যেথা", "জ্ঞান যেথা", "যেথা গৃহের", "যেথা বাক্য", "যেথা নির্বারিত", "যেথা তুচ্ছ", "নিত্য যেথা", "নিজ হস্তে"];
const meanings = [
  "मन में डर न हो और सिर गर्व से ऊँचा रहे।",
  "ज्ञान सबके लिए खुला हो।",
  "घर और समाज की छोटी सोच दुनिया को टुकड़ों में न बाँटे।",
  "हम जो भी बोलें, वह दिल की सच्चाई से निकले।",
  "हम बिना थके बेहतर बनने की कोशिश करते रहें।",
  "बिना सोचे दोहराई गई आदतों की रेत में तर्क की साफ़ धारा न खो जाए।",
  "हमारी सोच और हमारे काम का दायरा लगातार बढ़ता रहे।",
  "हे पिता, मेरे देश को ऐसी आज़ादी की दुनिया में जगाओ।"
];

export function readingLines(page) {
  if (page.id !== bn) return splitLines(page.text, page.language);
  const offsets = pairStarts.map(s => page.text.indexOf(s));
  if (offsets.some(n => n < 0)) return splitLines(page.text, page.language);
  return offsets.map((start, i) => ({ start, text: page.text.slice(start, offsets[i+1]).trimEnd() }));
}

export function parallelText(pageId, index, target) {
  if (![en, bn].includes(pageId)) return null;
  if (target === "hi-IN" && pageId === en) return { text: meanings[index], label: "Hindi reading note" };
  const other = pageId === en ? bn : en;
  if (getPassageById(other).language !== target) return null;
  return { text: readingLines(getPassageById(other))[index]?.text, label: "Tagore · related passage" };
}

// A self-check stays separate from a Sarvam grade. Quotes refer to the bundled editions.
const prompts = {
  "en-gitanjali-35": [
    ["where knowledge is free;", "Who should have access to knowledge?", "Everyone. Tagore wants knowledge to be free.", "ज्ञान किसके लिए सुलभ होना चाहिए?", "सबके लिए। टैगोर चाहते हैं कि ज्ञान पर कोई रोक न हो।"],
    ["where the clear stream of reason has not lost its way into the dreary desert sand of dead habit;", "What threatens the stream of reason?", "Blind habit. Tagore pictures it as desert sand that can swallow a stream.", "तर्क की धारा को किससे ख़तरा है?", "बिना सोचे दोहराई जाने वाली आदतों से। कवि इनकी तुलना रेगिस्तान की रेत से करते हैं।"]
  ],
  "ta-tirukkural-1": [
    ["அகர முதல எழுத்தெல்லாம் ஆதி பகவன் முதற்றே உலகு.", "What parallel does the first couplet draw?", "As the letter A comes first in the alphabet, the divine comes first in the world.", "முதல் குறள் எவற்றை ஒப்பிடுகிறது?", "எழுத்துகளுக்கு அகரம் முதல். உலகிற்கு இறைவன் முதல்."],
    ["பொறிவாயில் ஐந்தவித்தான் பொய்தீர் ஒழுக்க நெறிநின்றார் நீடுவாழ் வார்.", "What way of life does the sixth couplet praise?", "Truthful conduct and restraint of the five senses.", "ஆறாவது குறள் எந்த நெறியைப் போற்றுகிறது?", "ஐம்புலன்களை அடக்கி, பொய்யற்ற ஒழுக்க நெறியில் வாழ்வதைப் போற்றுகிறது."]
  ],
  "bn-chitto-jetha": [
    ["চিত্ত যেথা ভয়শূন্য, উচ্চ যেথা শির", "Which image opens the poem?", "A head held high and a mind unafraid.", "কবিতার শুরুতে কবি কেমন চিত্তের কথা বলেছেন?", "ভয়হীন চিত্ত, মাথা উঁচু করে বাঁচার সাহস।"],
    ["যেথা তুচ্ছ আচারের মরুবালুরাশি বিচারের স্রোতঃপথ ফেলে নাই গ্রাসি", "What might swallow the current of reason?", "The desert sand of empty customs.", "কী বিচারের স্রোতকে গ্রাস করতে পারে?", "তুচ্ছ আচারের মরুবালুরাশি।"]
  ],
  "hi-idgah": [
    ["हामिद के पास कुल तीन पैसे थे।", "How much could Hamid spend at the fair?", "He had just three paise.", "मेले में हामिद के पास कितने पैसे थे?", "उसके पास सिर्फ़ तीन पैसे थे।"],
    ["उसे अपनी बूढ़ी दादी अमीना की याद आई, जिनकी उँगलियाँ तवे से रोटियाँ उतारते समय जल जाती थीं। इसलिए हामिद ने लोहे का एक चिमटा खरीदा।", "Why did Hamid pass up the toys?", "Tongs would protect his grandmother’s fingers when she lifted rotis off the pan.", "हामिद ने खिलौनों की जगह चिमटा क्यों खरीदा?", "ताकि तवे से रोटियाँ उतारते समय दादी की उँगलियाँ न जलें।"]
  ],
  "hi-kabir-dohe": [
    ["जो दिल खोजा आपना, मुझसे बुरा न कोय।", "Where does the search for faults finally lead?", "Back to the person looking. Kabir asks us to examine ourselves.", "बुराई खोजते हुए कबीर को अंत में क्या मिला?", "अपने भीतर झाँकने पर उन्हें अपनी ही कमियाँ दिखाई दीं।"],
    ["माली सींचे सौ घड़ा, ऋतु आए फल होय।", "What does the gardener teach us about patience?", "Watering helps, but fruit still ripens in its own season.", "माली का उदाहरण धैर्य के बारे में क्या बताता है?", "सौ घड़े पानी देने पर भी फल अपने मौसम में ही आता है।"]
  ],
  "hi-panchatantra": [
    ["क्रोधित सिंह को उसने बताया कि रास्ते में एक दूसरे सिंह ने उसे रोक लिया था और वही खुद को जंगल का राजा कह रहा था।", "What was the hare’s excuse for being late?", "Another lion had stopped him and claimed to be king.", "खरगोश ने देर से आने की क्या वजह बताई?", "उसने कहा कि रास्ते में एक दूसरे सिंह ने उसे रोक लिया था और वह खुद को राजा बता रहा था।"],
    ["पानी में अपनी ही परछाईं को दूसरा सिंह समझकर भासुरक कुएँ में कूद पड़ा।", "What did the lion mistake for his rival?", "His own reflection in the well.", "सिंह ने किसे अपना प्रतिद्वंद्वी समझ लिया?", "कुएँ के पानी में अपनी ही परछाईं को।"]
  ]
};

export function splitLines(text, language) {
  // Keep source offsets and all whitespace intact when the reader moves between lines.
  const lines = [];
  const segmenter = typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(language, { granularity: "sentence" }) : null;
  for (const row of text.matchAll(/[^\r\n]+/gu)) {
    const units = segmenter ? segmenter.segment(row[0]) :
      Array.from(row[0].matchAll(/[^.!?।॥]+[.!?।॥]*|[.!?।॥]+/gu), m => ({ index: m.index, segment: m[0] }));
    for (const unit of units) {
      let start = row.index + unit.index;
      let rest = unit.segment;
      while (rest.length) {
        let cut = rest.length;
        if (cut > 360) {
          const part = rest.slice(0, 360);
          cut = Math.max(part.lastIndexOf(" "), part.lastIndexOf(",")) + 1;
          if (cut < 120) cut = /[\uD800-\uDBFF]/.test(part.at(-1)) ? 359 : 360;
        }
        const chunk = rest.slice(0, cut);
        if (chunk.trim()) lines.push({ start: start + chunk.length - chunk.trimStart().length, text: chunk.trim() });
        start += cut;
        rest = rest.slice(cut);
      }
    }
  }
  return lines;
}

export function lineCard(page, line, question = "") {
  const text = line.text;
  const words = Array.from(text.matchAll(/[\p{L}\p{M}\p{N}]+/gu));
  const word = words.sort((a, b) => b[0].length - a[0].length)[0];
  const cloze = word && words.length > 1 && !question.trim();
  return {
    id: page.id + "/line/" + line.start, pageId: page.id, title: page.title, language: page.language,
    source: text,
    question: question.trim() || (cloze ? text.slice(0, word.index) + "____" + text.slice(word.index + word[0].length)
      : "Which line did you save from this page?"),
    promptLang: cloze ? page.language : "", kind: cloze ? "gap" : "line"
  };
}

export function pageCards(page, language) {
  const set = prompts[page.id];
  if (set) {
    const other = page.language === "en-IN" ? "hi-IN" : page.language;
    const local = language === other;
    return set.map(([source, q, a, q2, a2], index) => ({
      id: page.id + "/question/" + index, pageId: page.id, title: page.title, language: page.language,
      source, question: local ? q2 : q, answer: local ? a2 : a,
      promptLang: local ? other : "en-IN", kind: "question"
    }));
  }
  const lines = splitLines(page.text, page.language).filter(l => l.text.split(/\s+/).length > 2);
  return [...new Set([lines[0], lines.at(-1)])].filter(Boolean).map(l => lineCard(page, l));
}

// Schedule by local calendar day. A retry on the same day can't push a card further out.
export function dayNumber(date = new Date()) {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
}

export function dueCards(cards = [], now = dayNumber()) {
  return cards.filter(c => c.due <= now).sort((a, b) => a.due - b.due || a.level - b.level);
}

export function updateCards(cards, card, remembered, today = dayNumber()) {
  const old = cards.find(c => c.id === card.id);
  if (old && remembered && old.seen === today) return cards;
  if (old && remembered && old.due > today) {
    return cards.map(c => c.id === card.id ? { ...c, seen: today } : c);
  }
  const due = old && old.due <= today;
  const level = remembered ? Math.min(4, (old?.level || 0) + (due ? 1 : 0)) : 0;
  const days = [1, 3, 7, 14, 30][level];
  const next = {
    ...card, level, due: today + days, seen: today,
    lastCheck: due ? { day: today, remembered } : old?.lastCheck
  };
  return [next, ...cards.filter(c => c.id !== card.id)];
}
