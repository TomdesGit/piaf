import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";
import { PitchDetector } from "pitchy";

const source = await readFile(new URL("../src/lib/audio/pitch.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { nearestScaleNote, noteName } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

test("scale targeting handles major/minor, octave boundaries and invalid keys", () => {
  assert.equal(nearestScaleNote(61.2, { key: "C", mode: "major" }), 62);
  assert.equal(nearestScaleNote(67.8, { key: "A", mode: "minor" }), 67);
  assert.equal(nearestScaleNote(59.9, { key: "C", mode: "major" }), 60);
  assert.equal(nearestScaleNote(60, { key: "invalid", mode: "major" }), null);
  assert.equal(noteName(69), "A4");
  // The same displayed name can still need a fine pitch correction.
  const detunedB2 = 47 - 0.3;
  const bTarget = nearestScaleNote(detunedB2, { key: "B", mode: "major" });
  assert.equal(noteName(detunedB2), "B2");
  assert.equal(noteName(bTarget), "B2");
  assert.ok(Math.abs((bTarget - detunedB2) * 100 - 30) < 1e-8);
  assert.equal(noteName(nearestScaleNote(60.2, { key: "B", mode: "major" })), "C♯4");
  for (const root of ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"]) {
    for (const mode of ["major", "minor"]) {
      for (let midi = 36; midi < 96; midi += 0.25) {
        assert.ok(Math.abs(nearestScaleNote(midi, { key: root, mode }) - midi) <= 1);
      }
    }
  }
});

test("real Signalsmith WASM transposes a Pitchy-detected tone onto the target note", async () => {
  // Minimal worklet host; processing uses the package's original WASM, not a DSP mock.
  let Processor;
  let ready;
  const initialized = new Promise((resolve) => { ready = resolve; });
  globalThis.sampleRate = 48000;
  globalThis.currentTime = 0;
  globalThis.AudioWorkletProcessor = class {
    port = { onmessage: null, postMessage: (data) => { if (data[0] === "ready") ready(); } };
  };
  globalThis.registerProcessor = (_name, constructor) => { Processor = constructor; };
  try {
    await import("../node_modules/signalsmith-stretch/SignalsmithStretch.mjs");
    const processor = new Processor({ numberOfOutputs: 1, outputChannelCount: [1] });
    await initialized;
    let messageId = 0;
    const send = (method, ...args) => processor.port.onmessage({ data: [messageId++, method, ...args] });
    send("configure", { blockMs: 20, intervalMs: 5 });
    assert.ok(Math.abs(processor.inputLatencySeconds + processor.outputLatencySeconds - 0.02) < 0.001);
    const inputFrequency = 432;
    const samples = Float32Array.from({ length: 2048 }, (_, i) => 0.2 * Math.sin(2 * Math.PI * inputFrequency * i / sampleRate));
    const detector = PitchDetector.forFloat32Array(2048);
    const [frequency, clarity] = detector.findPitch(samples, sampleRate);
    assert.ok(clarity > 0.99);
    const midi = 69 + 12 * Math.log2(frequency / 440);
    const target = nearestScaleNote(midi, { key: "C", mode: "major" });
    assert.equal(target, 69);
    send("schedule", { active: true, semitones: target - midi, formantCompensation: true });
    const output = new Float32Array(48000);
    for (let offset = 0; offset + 128 <= output.length; offset += 128) {
      globalThis.currentTime = offset / sampleRate;
      const input = Float32Array.from({ length: 128 }, (_, i) => 0.2 * Math.sin(2 * Math.PI * inputFrequency * (offset + i) / sampleRate));
      const block = new Float32Array(128);
      processor.process([[input]], [[block]], {});
      assert.ok(block.every(Number.isFinite));
      output.set(block, offset);
    }
    const [corrected, confidence] = detector.findPitch(output.slice(40000, 42048), sampleRate);
    assert.ok(confidence > 0.95);
    // Short analysis windows and STFT introduce a small pitch-estimation ripple.
    assert.ok(Math.abs(1200 * Math.log2(corrected / 440)) < 10, `Expected A4 within 10 cents, got ${corrected} Hz`);
  } finally {
    delete globalThis.AudioWorkletProcessor;
    delete globalThis.registerProcessor;
    delete globalThis.sampleRate;
    delete globalThis.currentTime;
  }
});
