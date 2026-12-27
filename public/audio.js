/**
 * Lightweight browser microphone recorder that outputs 16kHz mono 16-bit PCM WAV.
 * Produces clean audio accepted by Sarvam Saaras v4 across Chrome, Safari, and Firefox.
 */

export class WavRecorder {
  constructor({ onLevel, maxSeconds = 30, onMaxReached } = {}) {
    this.onLevel = onLevel || (() => {});
    this.maxSeconds = maxSeconds;
    this.onMaxReached = onMaxReached || (() => {});
    this.stream = null;
    this.ctx = null;
    this.source = null;
    this.processor = null;
    this.buffers = [];
    this.recording = false;
    this.sampleRate = 16000;
    this.inputRate = 48000;
    this.timerId = null;
  }

  async start() {
    if (this.recording) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      await this.ctx.resume();
      if (this.cancelled) return;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }
      });
      if (this.cancelled) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      this.stream = stream;
      this.inputRate = this.ctx.sampleRate;
      this.source = this.ctx.createMediaStreamSource(stream);
      if (this.ctx.audioWorklet) {
        await this.ctx.audioWorklet.addModule("/pcm.js");
        if (this.cancelled) return;
        this.processor = new AudioWorkletNode(this.ctx, "panna-input");
        this.processor.port.onmessage = e => this.capture(e.data);
      } else {
        this.processor = this.ctx.createScriptProcessor(4096, 1, 1);
        this.processor.onaudioprocess = e => this.capture(new Float32Array(e.inputBuffer.getChannelData(0)));
      }
      this.source.connect(this.processor);
      this.processor.connect(this.ctx.destination);
      this.recording = true;
      this.timerId = setTimeout(this.onMaxReached, this.maxSeconds * 1000);
    } catch (error) {
      this.cancel();
      throw error;
    }
  }

  capture(chunk) {
    if (!this.recording) return;
    this.buffers.push(chunk);
    let sum = 0;
    for (const sample of chunk) sum += sample * sample;
    this.onLevel(Math.min(1, Math.sqrt(sum / chunk.length) * 4.5));
  }

  cancel() {
    this.cancelled = true;
    this.recording = false;
    clearTimeout(this.timerId);
    this.stream?.getTracks().forEach(track => track.stop());
    this.processor?.port?.close();
    this.processor?.disconnect();
    this.source?.disconnect();
    if (this.ctx && this.ctx.state !== "closed") this.ctx.close().catch(() => {});
    this.buffers = [];
    this.onLevel(0);
  }

  async stop() {
    if (!this.recording) return null;
    const chunks = this.buffers;
    this.cancel();
    const merged = mergeBuffers(chunks).subarray(0, this.inputRate * this.maxSeconds);
    const downsampled = downsample(merged, this.inputRate, this.sampleRate);
    const wavBlob = encodeWav(downsampled, this.sampleRate);
    return wavBlob;
  }
}

function mergeBuffers(chunks) {
  let len = 0;
  for (const c of chunks) len += c.length;
  const out = new Float32Array(len);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function downsample(buffer, inRate, outRate) {
  if (outRate === inRate) return buffer;
  const ratio = inRate / outRate;
  const newLen = Math.round(buffer.length / ratio);
  const result = new Float32Array(newLen);
  let outIdx = 0;
  let inIdx = 0;
  while (outIdx < newLen) {
    const nextInIdx = Math.round((outIdx + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = inIdx; i < nextInIdx && i < buffer.length; i++) {
      accum += buffer[i];
      count++;
    }
    result[outIdx] = count > 0 ? accum / count : 0;
    outIdx++;
    inIdx = nextInIdx;
  }
  return result;
}

function encodeWav(samples, sampleRate) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(view, 8, "WAVE");
  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, "data");
  view.setUint32(40, samples.length * 2, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([view], { type: "audio/wav" });
}

function writeString(view, offset, str) {
  for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || "");
      resolve(res.includes(",") ? res.split(",").pop() : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
