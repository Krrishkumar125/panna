import { readingLines, parallelText, lineCard } from "./practice.js";
import { getShelf } from "./shelf.js";

const $ = id => document.getElementById(id);

export function createLineReader({state, post, play, stopAudio, getLangInfo, recordMetric, toggleCard}) {
  const dialog = $("lineDialog");
  const select = $("pairLanguage");
  const player = $("lineAudio");
  let page, index, lines = [], translation;
  let target, openedFrom;

  function reset() {
    translation?.abort();
    stopAudio();
    $("lineStatus").textContent = "";
    $("lineTranslate").disabled = false;
    $("sourceListen").textContent = $("targetListen").textContent = "Listen";
  }

  function updateSaved() {
    const id = lineCard(page, lines[index]).id;
    const saved = getShelf().practice?.some(c => c.id === id);
    $("pinLine").setAttribute("aria-pressed", String(Boolean(saved)));
    $("pinLine").textContent = saved ? "Saved · Remove" : "Save for tomorrow";
  }

  function displayPair(pair) {
    const hasText = Boolean(pair?.text);
    $("parallel").hidden = $("targetListen").hidden = !hasText;
    $("parallel").textContent = pair?.text || "";
    $("parallel").lang = select.value;
    $("lineTranslate").hidden = hasText;
    $("pairNote").textContent = pair?.label || "Translate just this line with Sarvam.";
  }

  function updateTarget() {
    reset();
    target = select.value;
    displayPair(parallelText(page.id, index, target));
    $("lineStatus").textContent = navigator.onLine ?
      "Audio and translation use Sarvam for this line only." :
      "Offline. Saved lines and paired passages are available.";
  }

  function showLine(n) {
    index = n;
    $("linePrev").disabled = index === 0;
    $("lineNext").disabled = index === lines.length - 1;
    $("lineCount").textContent = "Line " + (index + 1) + " of " + lines.length;
    $("lineOriginal").textContent = lines[index].text;
    $("lineOriginal").lang = page.language;
    $("sourceLanguage").textContent = getLangInfo(page.language).nativeName;
    updateSaved();
    updateTarget();
    dialog.scrollTop = 0;
  }

  function open(n, caller) {
    openedFrom = caller;
    select.replaceChildren();
    for (const lang of state.languages) {
      if (lang.code !== page.language) select.add(new Option(lang.nativeName, lang.code));
    }
    const preferred = page.language === state.sessionLang ? null : state.sessionLang;
    select.value = target || preferred || (page.language === "en-IN" ? "hi-IN" : "en-IN");
    if (select.selectedIndex < 0) select.selectedIndex = 0;
    showLine(n);
    dialog.showModal();
  }

  function render(newPage) {
    page = newPage;
    target = null;
    lines = readingLines(page);
    const body = $("readText");
    body.replaceChildren();
    let pos = 0;
    $("lineHint").textContent = ["en-gitanjali-35","bn-chitto-jetha"].includes(page.id)
      ? "Tap a line to compare languages" : "Tap a line to translate or listen";
    // One tab stop for the whole passage. Arrow keys move between sentences.
    lines.forEach((line, i) => {
      const span = document.createElement("span");
      span.className = "read-line";
      span.setAttribute("role", "button");
      span.setAttribute("aria-haspopup", "dialog");
      span.tabIndex = i ? -1 : 0;
      span.textContent = line.text;
      span.addEventListener("click", () => {
        if (!window.getSelection()?.isCollapsed) return;
        open(i, span);
      });
      span.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open(i, span);
        }
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          const el = e.key === "ArrowRight" ? span.nextElementSibling : span.previousElementSibling;
          if (el) {
            span.tabIndex = -1;
            el.tabIndex = 0;
            el.focus();
          }
        }
      });
      body.append(page.text.slice(pos, line.start), span);
      pos = line.start + line.text.length;
    });
    body.append(page.text.slice(pos));
    $("lineOpen").disabled = !lines.length;
  }

  async function translate() {
    const controller = new AbortController();
    translation?.abort();
    translation = controller;
    const {signal} = controller;
    $("lineTranslate").disabled = true;
    $("lineStatus").textContent = "Translating into " + select.selectedOptions[0].textContent + "…";
    try {
      const result = await post("/api/translate", {
        sourceLanguage: page.language, targetLanguage: target, items: [lines[index].text]
      }, signal);
      signal.throwIfAborted();
      const text = result.translated?.[0]?.trim();
      if (!text) throw new Error("Could not translate this line. Try again.");
      displayPair({text, label: "Sarvam · machine translation"});
      $("lineStatus").textContent = "Compare with the original. Wording can vary.";
      $("targetListen").focus({preventScroll:true});
      recordMetric("Translate line", result.model, result.latencyMs, result.cached ? "in memory" : target);
    } catch (e) {
      if (!signal.aborted) $("lineStatus").textContent = e.message;
    } finally {
      if (!signal.aborted) $("lineTranslate").disabled = false;
    }
  }

  function listen(id, element) {
    const button = $(id);
    if (button.classList.contains("playing")) {
      stopAudio();
      button.textContent = "Listen";
      return;
    }
    stopAudio();
    $("sourceListen").textContent = $("targetListen").textContent = "Listen";
    button.textContent = "Loading…";
    const field = $(element);
    play(field.textContent, field.lang, player.id, button).then(() => {
      if (!button.disabled) button.textContent = button.classList.contains("playing") ? "Stop" : "Listen";
    });
  }

  player.addEventListener("ended", () => {
    $("sourceListen").textContent = $("targetListen").textContent = "Listen";
  });
  $("lineOpen").onclick = e => open(0, e.currentTarget);
  $("lineClose").onclick = () => dialog.close();
  $("linePrev").onclick = () => showLine(index - 1);
  $("lineNext").onclick = () => showLine(index + 1);
  $("lineTranslate").onclick = translate;
  $("sourceListen").onclick = () => listen("sourceListen", "lineOriginal");
  $("targetListen").onclick = () => listen("targetListen", "parallel");
  select.onchange = updateTarget;
  $("pinLine").onclick = () => {
    const status = toggleCard(lineCard(page, lines[index]));
    $("lineStatus").textContent = status;
    updateSaved();
  };
  dialog.addEventListener("close", () => {
    reset();
    player.removeAttribute("src");
    if (!$("guideDock").hidden && page) {
      const current = $("readText").querySelectorAll(".read-line")[index];
      current?.focus({preventScroll:true});
      current?.scrollIntoView({block:"center"});
    } else if (openedFrom?.isConnected) openedFrom.focus({preventScroll:true});
  });
  function clear() {
    page = openedFrom = target = null;
    lines = [];
    $("readText").replaceChildren();
    $("lineOriginal").textContent = $("parallel").textContent = "";
  }
  return {render, clear};
}
