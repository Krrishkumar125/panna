import { dayNumber, dueCards, lineCard, pageCards, updateCards } from "./practice.js";
import { getShelf, storeShelf, localDay } from "./shelf.js";
import { PASSAGES } from "./classics.js";

const $ = id => document.getElementById(id);
const LIMIT = 60;
const plural = n => n === 1 ? "1 question" : n + " questions";
const storageError = "Could not save. Check the storage available on this device.";
const full = "Your 60 quick checks are full. Remove a saved question from My shelf first.";

export function createChecks({chapters, state, openPage, closeOverlays, updateShelf, resetRecorder, stopAudio, onSave}) {
  const dialog = $("practiceDialog");
  let round, index, got, later, writable, focusCard, delayed;

  function persist(shelf, practice) {
    if (!storeShelf({ ...shelf, practice })) return false;
    onSave();
    updateShelf();
    return true;
  }

  function toggleCard(card) {
    const shelf = getShelf();
    const list = shelf.practice || [];
    const remaining = list.filter(c => c.id !== card.id);
    const remove = remaining.length < list.length;
    if (!remove && list.length >= LIMIT) return full;
    if (!remove) remaining.push({ ...card, due: dayNumber() + 1, level: 0 });
    if (!persist(shelf, remaining)) return storageError;
    return remove ? "Removed from your quick checks." : "Saved on this device. Come back tomorrow for a quick check.";
  }

  function nextPage(shelf = getShelf()) {
    const { history, practice = [] } = shelf;
    const recent = p => Math.max(-1, ...history.filter(h => h.passageId === p.id).map(h => dayNumber(new Date(h.at))),
      ...practice.filter(c => c.pageId === p.id).map(c => c.seen ?? -1));
    const list = PASSAGES.filter(p => p.id !== state.currentPassage?.id);
    const started = history.length || practice.some(c => c.seen != null);
    const prefer = p => started && p.language === state.preferred ? 1 : 0;
    return list.sort((a, b) => recent(a) - recent(b) || prefer(b) - prefer(a))[0];
  }

  function home(shelf) {
    const cards = shelf.practice || [];
    const today = dayNumber();
    const due = dueCards(cards);
    const seen = cards.filter(c => c.seen === today);
    $("practiceToday").hidden = !cards.length;
    $("todayTitle").textContent = due.length ? plural(due.length) + " ready to revisit" :
      seen.length ? plural(seen.length) + " practised today" : "Your next quick check";
    const next = Math.min(...cards.map(c => c.due - today));
    $("todaySub").textContent = due.length ? "Try from memory before opening the book." :
      (next === 1 ? "Come back tomorrow" : "Come back in " + next + " days") + " or practise early.";
    $("todayGo").textContent = due.length ? "Start quick check →" : "Practise early";
    const returning = shelf.history.length || cards.some(c => c.seen != null);
    const pick = nextPage(shelf);
    $("dailyEdition").textContent = returning ? "Up next · " + pick.readMinutes + " min" : "The reading room";
    $("invitation").textContent = returning
      ? (state.languages.find(l => l.code === pick.language)?.name || "Classic") + " · " + pick.title + ". Tap a line to hear it in your language."
      : "Hear a line in your language. Close the book, tell it back and see what stays with you tomorrow.";
    $("startReading").firstChild.textContent = returning ? "Next read " : "Start reading ";
    $("startReading").onclick = () => openPage(pick);
  }

  function drawer(isSample) {
    const cards = getShelf().practice || [];
    $("practiceSummary").hidden = isSample || !cards.length;
    const list = $("savedQuestions");
    list.replaceChildren();
    if (isSample || !cards.length) return;
    const recent = cards.filter(c => c.lastCheck);
    const due = dueCards(cards);
    $("shelfPractice").textContent = due.length ? "Practise due" : "Practise early";
    $("practiceStats").textContent = plural(cards.length) + " saved · " + due.length + " due." +
      (recent.length ? " You marked " + recent.filter(c => c.lastCheck.remembered).length +
        " of " + recent.length + " remembered at their last scheduled check." : " Self-ratings stay separate from AI scores.");
    for (const c of [...cards].sort((a,b) => a.due - b.due)) {
      const row = document.createElement("div");
      row.className = "saved-check";
      const name = document.createElement("strong");
      name.textContent = c.title;
      const prompt = document.createElement("p");
      prompt.textContent = c.question;
      prompt.lang = c.promptLang || c.language;
      const when = document.createElement("span");
      const days = c.due - dayNumber();
      when.textContent = days <= 0 ? "Due now" : days === 1 ? "Tomorrow" : "In " + days + " days";
      const remove = document.createElement("button");
      remove.className = "text-action";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", "Remove question from " + c.title);
      remove.onclick = () => {
        const shelf = getShelf();
        if (persist(shelf, (shelf.practice || []).filter(a => a.id !== c.id))) {
          drawer(false);
          if (!$("practiceSummary").hidden) $("shelfPractice").focus();
          else $("deckSampleBtn").focus();
          $("clearHistoryBtn").hidden = !(shelf.history.length || shelf.deck.length || shelf.practice?.length > 1 || shelf.practiceDays?.length || shelf.book);
        } else when.textContent = storageError;
      };
      row.append(name, prompt, when, remove);
      list.append(row);
    }
  }

  function renderQuestion() {
    const card = round[index];
    $("practiceTitle").textContent = "Quick check · " + (index + 1) + " of " + round.length;
    $("practiceProgress").style.setProperty("--step", (100 * (index + 1) / round.length) + "%");
    $("exercise").hidden = $("recite").hidden = false;
    $("practiceEnd").hidden = $("answerPanel").hidden = true;
    $("exerciseContext").textContent = card.title + (card.kind === "gap" ? " · Fill in the missing word" : "");
    $("ask").textContent = card.question;
    $("ask").lang = card.promptLang || card.language;
    $("thought").value = $("answerText").textContent = $("answerQuote").textContent = $("myThought").textContent = "";
    $("reciteLabel").textContent = "Say it to yourself or write it below.";
    $("practiceStatus").textContent = "";
    $("ask").focus({preventScroll:true});
    dialog.scrollTop = 0;
  }

  function start(cards) {
    if (!cards.length || dialog.open) return;
    closeOverlays();
    stopAudio();
    if (state.recorder) resetRecorder();
    round = cards;
    index = got = later = delayed = 0;
    writable = true;
    dialog.showModal();
    renderQuestion();
  }

  function review() {
    const cards = getShelf().practice || [];
    const due = dueCards(cards);
    const next = due.length ? due : [...cards].sort((a,b) => a.due - b.due);
    start(next.slice(0, 5));
  }

  function checkPage() {
    const cards = pageCards(state.currentPassage, state.sessionLang);
    start(cards.length ? cards : [lineCard(state.currentPassage, { start:0, text:state.currentPassage.text.slice(0, 360) })]);
  }

  function reveal() {
    const card = round[index];
    $("recite").hidden = true;
    $("answerPanel").hidden = false;
    const thought = $("thought").value.trim();
    $("myThought").hidden = !thought;
    $("myThought").textContent = thought ? "You wrote “" + thought + "”" : "";
    $("answerText").textContent = card.answer || card.source;
    $("answerText").lang = card.answer ? card.promptLang : card.language;
    $("answerQuote").hidden = !card.answer;
    $("answerQuote").lang = card.language;
    $("answerQuote").textContent = card.answer ? card.source : "";
    $("rateLabel").textContent = "Did you remember it? Your rating schedules the next check on this device.";
    $("answerText").focus();
  }

  function rate(remembered) {
    if ($("answerPanel").hidden || !dialog.open || index >= round.length) return;
    const card = round[index];
    const shelf = getShelf();
    const list = shelf.practice || [];
    const next = updateCards(list, card, remembered);
    const dates = [...new Set([localDay(Date.now()), ...(shelf.practiceDays || [])])].slice(0, 60);
    if (next.length > LIMIT || !persist({ ...shelf, practiceDays:dates }, next)) writable = false;
    if (remembered) got++;
    if (card.due != null && card.due <= dayNumber()) delayed++;
    index++;
    if (index < round.length) return renderQuestion();
    $("practiceEnd").hidden = false;
    $("exercise").hidden = true;
    $("practiceTitle").textContent = delayed === round.length ? "Later review · Self-rated" : "Quick check · Self-rated";
    $("finishTitle").textContent = got === round.length ? "You got them all." :
      got === 0 ? "A good place to begin." : got + " of " + round.length + " remembered.";
    const stored = getShelf().practice || [];
    const ids = new Set(round.map(c => c.id));
    later = dueCards(stored).length;
    const days = Math.min(...stored.filter(c => ids.has(c.id)).map(c => c.due - dayNumber()));
    $("finishInfo").textContent = writable ?
      (days === 1 ? "Try these again tomorrow." : "Next check in " + days + " days.") +
      " Your answers stay private. Only the cards and self-ratings are saved." : "";
    $("practiceStatus").textContent = writable ? "" : next.length > LIMIT ? full : storageError;
    $("finishNext").textContent = later ? "More due · " + later : chapters.hasNext() ? "Next section →" : "Next read →";
    $("finishTitle").focus();
  }

  function focusItem(item) {
    const page = state.currentPassage;
    $("saveFocusStatus").textContent = "";
    const source = item?.evidence;
    $("saveFocus").hidden = state.demo || state.example || !source || !page.text.includes(source);
    if ($("saveFocus").hidden) return;
    focusCard = lineCard(page, {start:page.text.indexOf(source), text:source});
    focusCard.id = page.id + "/idea/" + page.text.indexOf(source);
    $("saveFocus").textContent = getShelf().practice?.some(c => c.id === focusCard.id)
      ? "Saved for practice · Remove" : "Practise this line tomorrow";
  }

  $("saveFocus").onclick = () => {
    const status = toggleCard(focusCard);
    $("saveFocusStatus").textContent = status;
    $("saveFocus").textContent = getShelf().practice?.some(c => c.id === focusCard.id)
      ? "Saved for practice · Remove" : "Practise this line tomorrow";
  };
  $("todayGo").onclick = $("shelfPractice").onclick = review;
  $("quickEnd").onclick = $("quickStart").onclick = $("selfCheckBtn").onclick = checkPage;
  $("practiceClose").onclick = $("finishBack").onclick = () => dialog.close();
  $("finishNext").onclick = () => {
    dialog.close();
    if (later) review();
    else if (chapters.hasNext()) chapters.next();
    else openPage(nextPage());
  };
  $("reveal").onclick = reveal;
  $("again").onclick = () => rate(false);
  $("remembered").onclick = () => rate(true);
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    $("thought").value = $("myThought").textContent = $("answerText").textContent = $("answerQuote").textContent = "";
    round = [];
    if (state.act === "home") updateShelf();
  });
  return {home, drawer, toggleCard, focusItem};
}
