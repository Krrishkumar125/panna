import { splitLines } from "./practice.js";
import { getShelf, storeShelf } from "./shelf.js";

// Keep the remainder readable and avoid splitting an Indic word or a surrogate pair.
// A section is a slice of the original text, including the whitespace before the next one.
export function sections(text, language) {
  if (text.length <= 1650) return [text];
  const parts = [];
  const starts = splitLines(text, language).map(l => l.start);
  let pos = 0, step = 0;
  while (text.length - pos > 1650) {
    const ideal = pos + 1200;
    while (step < starts.length && starts[step] < ideal) step++;
    const choices = [starts[step - 1], starts[step]].filter(n => n >= pos + 750 && n <= pos + 1600);
    let cut = choices.sort((a,b) => Math.abs(a-ideal) - Math.abs(b-ideal))[0];
    if (!cut) {
      cut = ideal;
      if (/[\uDC00-\uDFFF]/.test(text[cut])) cut--;
    }
    parts.push(text.slice(pos, cut));
    pos = cut;
  }
  parts.push(text.slice(pos));
  // Long whitespace runs in extracted PDFs should not produce empty sections.
  const nonempty = parts.filter(p => p.trim().length >= 30);
  if (nonempty.length !== parts.length) {
    const dense = text.replace(/\s{5,}/gu, "\n\n").trim();
    if (dense.length < text.length) return sections(dense, language);
  }
  return parts;
}

const $ = id => document.getElementById(id);

export function createChapters({open, refresh, show, changed}) {
  let current = null;

  function store(book) {
    const shelf = getShelf();
    if (!storeShelf({ ...shelf, book })) {
      show("Could not update the bookmark. Check this device’s storage.", true);
      return false;
    }
    changed();
    refresh();
    return true;
  }

  function display(page) {
    if (!page || !current || page.bookId !== current.id) {
      const saved = page?.bookId && getShelf().book;
      current = saved?.id && saved.id === page.bookId ? { ...saved, index: page.sectionIndex } : null;
    }
    $("chapterBar").hidden = !current;
    $("chapterAfter").hidden = !hasNext();
    if (!current) return;
    const {index, parts, id} = current;
    $("place").textContent = "Section " + (index + 1) + " of " + parts.length;
    $("chapterPrev").disabled = index === 0;
    $("chapterNext").disabled = !hasNext();
    $("chapterProgress").style.setProperty("--read", (index + 1) / parts.length * 100 + "%");
    const saved = getShelf().book?.id === id;
    $("chapterSave").textContent = saved ? "Remove bookmark" : "Bookmark on device";
    $("chapterSave").setAttribute("aria-pressed", String(saved));
  }

  function move(book, index) {
    if (!book || !book.parts[index]) return;
    const {parts, ...info} = book;
    current = { ...book, index };
    const text = parts[index].trim();
    // A user explicitly chooses whether a complete chapter may persist.
    if (getShelf().book?.id === book.id && index !== book.index) store(current);
    open({
      ...info, id:book.id + "-part-" + index, bookId:book.id, sectionIndex:index,
      title:book.title + " · " + (index + 1) + "/" + parts.length, text,
      readMinutes: Math.max(1, Math.ceil(text.split(/\s+/).length / 200))
    });
  }

  function bring({text, ...page}) {
    const parts = sections(text, page.language);
    if (parts.length === 1) return open({...page, text: parts[0]});
    move({...page, parts, index:0}, 0);
  }

  function hasNext() {
    return Boolean(current && current.index + 1 < current.parts.length);
  }

  function next() {
    if (hasNext()) move(current, current.index + 1);
  }

  $("chapterNext").onclick = $("chapterAfter").onclick = next;
  $("chapterPrev").onclick = () => move(current, current.index - 1);
  $("resumeBook").onclick = () => {
    const book = getShelf().book;
    if (book) move(book, book.index);
    else refresh();
  };
  $("chapterSave").onclick = () => {
    if (!current) return;
    const old = getShelf().book;
    if (old && old.id !== current.id && !confirm("Replace your saved chapter on this device? Your review cards stay on the shelf.")) return;
    const remove = old?.id === current.id;
    if (!store(remove ? null : current)) return;
    $("chapterSave").textContent = remove ? "Bookmark on device" : "Remove bookmark";
    $("chapterSave").setAttribute("aria-pressed", String(!remove));
    show(remove ? "Chapter removed. Saved reviews stay on your shelf." : "Chapter saved. Your bookmark follows you as you read.");
  };
  return {display, bring, next, hasNext};
}
