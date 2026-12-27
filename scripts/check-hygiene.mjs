import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const IGNORE_DIRS = new Set([".git", ".codex", "node_modules", "data", "test-results", "playwright-report"]);
const BANNED = [
  { label: "em dash", re: /\u2014/ },
  { label: "en dash", re: /\u2013/ },
  { label: "login-only email", re: /krrishkumar2028@gmail\.com/i },
  { label: "placeholder TODO", re: /\b(TODO|TBD|FIXME|INSERT_LINK|YOUR_LINK)\b/ },
  { label: "possible Sarvam key", re: /sk_[a-z0-9]{16,}/i }
];

const issues = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    const rel = path.relative(ROOT, full);
    if (rel === "scripts/check-hygiene.mjs" || rel.startsWith(".env") || rel === "package-lock.json") continue;
    if (rel === "test/sarvam.test.mjs") continue; // contains synthetic mock key strings
    const txt = fs.readFileSync(full, "utf8");
    for (const rule of BANNED) {
      if (rule.re.test(txt)) {
        issues.push(`${rel}: matched ${rule.label}`);
      }
    }
  }
}

walk(ROOT);
if (issues.length > 0) {
  console.error("Hygiene check FAILED:\n" + issues.join("\n"));
  process.exit(1);
}
console.log("Hygiene check PASS: zero em/en dashes, zero placeholders, no flagged patterns in tracked source.");
