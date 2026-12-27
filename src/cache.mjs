import fs from "node:fs";
import path from "node:path";
import { PASSAGES } from "./passages.mjs";

// Only the curated catalogue can ever generate a cache filename.
// Bump on changes to the corpus, model or extraction contract.
const VERSION = "classics-v3";
const WEEK = 7 * 86400000;

export function classicFor({ text, title, language }) {
  return PASSAGES.find(p => p.text === text && p.title === title && p.language === language);
}

export class DiskCache {
  constructor(dir) {
    this.dir = dir;
  }

  file(namespace, payload) {
    const classic = namespace === "analyze" && classicFor(payload);
    return this.dir && classic && path.join(this.dir, VERSION, classic.id + ".json");
  }

  get(namespace, payload) {
    const file = this.file(namespace, payload);
    if (!file) return null;
    try {
      const { expires, result } = JSON.parse(fs.readFileSync(file, "utf8"));
      return expires > Date.now() ? result : null;
    } catch {
      return null;
    }
  }

  set(namespace, payload, result) {
    const file = this.file(namespace, payload);
    if (!file) return false;
    try {
      const data = JSON.stringify({ expires: Date.now() + WEEK, result });
      if (Buffer.byteLength(data) > 128 * 1024) return false;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + ".tmp", data);
      fs.renameSync(file + ".tmp", file);
      return true;
    } catch {
      return false;
    }
  }
}
