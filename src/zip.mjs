import zlib from "node:zlib";

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;

/**
 * Pure Node.js ZIP reader for Document AI output archives.
 * Supports stored (method 0) and deflate (method 8) entries.
 * @param {Buffer | Uint8Array} input
 * @returns {Record<string, Buffer>}
 */
export function unzipBuffers(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (buf.length < 22) {
    throw new Error("Invalid ZIP archive: too short");
  }

  // Locate End of Central Directory record (within last 65557 bytes)
  const searchStart = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= searchStart; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("Invalid ZIP archive: missing end of central directory");
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const files = Object.create(null);

  if (totalEntries > 512) throw new Error("Too many document files");
  let remaining = 32 * 1024 * 1024;
  let pos = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== CD_SIG) {
      throw new Error("Invalid ZIP archive: corrupt central directory entry");
    }
    const method = buf.readUInt16LE(pos + 10);
    const compressedSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.toString("utf8", pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith("/") || name.includes("..")) continue;

    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== LOCAL_SIG) {
      throw new Error("Invalid ZIP archive: corrupt local file header");
    }
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buf.length) {
      throw new Error("Invalid ZIP archive: truncated entry data");
    }

    const raw = buf.subarray(dataStart, dataEnd);
    if (method === 0) {
      if (raw.length > remaining) throw new Error("Document output is too large");
      files[name] = Buffer.from(raw);
    } else if (method === 8) {
      files[name] = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, remaining) });
    } else {
      throw new Error(`Unsupported ZIP compression method: ${method}`);
    }
    remaining -= files[name].length;
    if (remaining < 0) throw new Error("Document output is too large");
  }
  return files;
}

/**
 * Extract the parsed markdown text from a Sarvam Document AI Parse ZIP buffer.
 * @param {Buffer | Uint8Array} input
 * @returns {{ markdown: string, files: string[], manifest: object | null }}
 */
export function extractDocAiMarkdown(input) {
  const entries = unzipBuffers(input);
  const names = Object.keys(entries).sort();
  let manifest = null;
  if (entries["manifest.json"]) {
    try {
      manifest = JSON.parse(entries["manifest.json"].toString("utf8"));
    } catch {
      manifest = null;
    }
  }

  const mdNames = names.filter((n) => n.toLowerCase().endsWith(".md"));
  if (mdNames.length > 0) {
    const markdown = mdNames.map((n) => entries[n].toString("utf8").trim()).filter(Boolean).join("\n\n");
    return { markdown, files: names, manifest };
  }

  // Fallback: collect text blocks from page metadata JSON files
  const metaNames = names.filter((n) => n.toLowerCase().endsWith(".json") && n !== "manifest.json");
  const lines = [];
  for (const name of metaNames) {
    try {
      const page = JSON.parse(entries[name].toString("utf8"));
      if (Array.isArray(page.blocks)) {
        const sorted = [...page.blocks].sort((a, b) => (a.reading_order || 0) - (b.reading_order || 0));
        for (const block of sorted) {
          if (typeof block.text === "string" && block.text.trim()) {
            lines.push(block.text.trim());
          }
        }
      }
    } catch {
      // Ignore unreadable JSON metadata file
    }
  }
  return { markdown: lines.join("\n\n"), files: names, manifest };
}
