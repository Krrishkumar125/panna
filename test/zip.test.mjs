import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { unzipBuffers, extractDocAiMarkdown } from "../src/zip.mjs";

function makeZip(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const rawData = Buffer.from(entry.content, "utf8");
    const method = entry.deflate ? 8 : 0;
    const compData = entry.deflate ? zlib.deflateRawSync(rawData) : rawData;

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(compData.length, 18);
    local.writeUInt32LE(rawData.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);

    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(compData.length, 20);
    cd.writeUInt32LE(rawData.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    nameBuf.copy(cd, 46);

    localParts.push(local, compData);
    cdParts.push(cd);
    offset += local.length + compData.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

test("unzipBuffers handles stored and deflated entries", () => {
  const zip = makeZip([
    { name: "page.pdf/page.md", content: "# Hello\n\nWorld", deflate: true },
    { name: "manifest.json", content: '{"status":"completed","page_count":1}', deflate: false }
  ]);
  const files = unzipBuffers(zip);
  assert.equal(files["page.pdf/page.md"].toString("utf8"), "# Hello\n\nWorld");
  assert.equal(JSON.parse(files["manifest.json"].toString("utf8")).page_count, 1);
});

test("extractDocAiMarkdown extracts markdown and skips path traversal names", () => {
  const zip = makeZip([
    { name: "../evil.md", content: "bad", deflate: false },
    { name: "doc/page.md", content: "## Chapter 1\n\nReading helps recall.", deflate: true },
    { name: "manifest.json", content: '{"status":"completed"}', deflate: false }
  ]);
  const out = extractDocAiMarkdown(zip);
  assert.equal(out.markdown, "## Chapter 1\n\nReading helps recall.");
  assert.equal(out.manifest.status, "completed");
  assert.ok(!out.files.includes("../evil.md"));
});

test("extractDocAiMarkdown falls back to page metadata blocks when no md file exists", () => {
  const pageJson = JSON.stringify({
    blocks: [
      { reading_order: 2, text: "Second paragraph." },
      { reading_order: 1, text: "First heading." }
    ]
  });
  const zip = makeZip([{ name: "page/metadata/page_001.json", content: pageJson, deflate: true }]);
  const out = extractDocAiMarkdown(zip);
  assert.equal(out.markdown, "First heading.\n\nSecond paragraph.");
});

test("unzipBuffers rejects invalid archives", () => {
  assert.throws(() => unzipBuffers(Buffer.from("not a zip")), /Invalid ZIP/);
});
