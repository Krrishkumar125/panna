import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export class DiskCache {
  constructor(dir) {
    this.dir = dir;
    this.enabled = Boolean(dir);
  }

  key(namespace, payload) {
    const hash = crypto
      .createHash("sha256")
      .update(namespace + ":" + JSON.stringify(payload))
      .digest("hex")
      .slice(0, 24);
    return path.join(this.dir, namespace, `${hash}.json`);
  }

  get(namespace, payload) {
    if (!this.enabled) return null;
    const file = this.key(namespace, payload);
    try {
      if (!fs.existsSync(file)) return null;
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      return null;
    }
  }

  set(namespace, payload, value) {
    if (!this.enabled) return;
    const file = this.key(namespace, payload);
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(value));
    } catch {
      // Caching is best-effort
    }
  }
}
