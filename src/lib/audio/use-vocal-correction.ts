"use client";

import { useEffect, useRef, useState } from "react";
import { PitchDetector } from "pitchy";
import type { StretchNode } from "signalsmith-stretch";
import { MusicalKey, nearestScaleNote, noteName } from "./pitch";

type Session = {
  context: AudioContext;
  stream: MediaStream | null;
  stretch: StretchNode | null;
  output: GainNode;
  dry: GainNode;
  wet: GainNode;
  timer: ReturnType<typeof setInterval> | null;
};

function dispose(session: Session) {
  if (session.timer) clearInterval(session.timer);
  session.stream?.getTracks().forEach((track) => track.stop());
  session.output.disconnect();
  session.dry.disconnect();
  session.wet.disconnect();
  session.stretch?.disconnect();
  session.stretch?.port.close();
  void session.context.close().catch(() => {});
}

export function useVocalCorrection(key: MusicalKey | null) {
  const [active, setActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [message, setMessage] = useState("");
  const [level, setLevel] = useState(0);
  const [detected, setDetected] = useState("—");
  const [target, setTarget] = useState("—");
  const [pitchDetails, setPitchDetails] = useState<{
    frequency: number;
    cents: number;
    targetFrequency: number | null;
    correctionCents: number;
  } | null>(null);
  const [strength, setStrength] = useState(80);
  const [monitor, setMonitor] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [echoCancellation, setEchoCancellation] = useState(false);
  const [captureInfo, setCaptureInfo] = useState<{ microphone: string; echoCancellation: boolean | null } | null>(null);
  const [latency, setLatency] = useState<number | null>(null);
  const [deviceLatency, setDeviceLatency] = useState<{ input: number | null; base: number; output: number | null } | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const settings = useRef({ key, strength, monitor, enabled });

  useEffect(() => {
    settings.current = { key, strength, monitor, enabled };
    const session = sessionRef.current;
    if (session) {
      session.output.gain.setTargetAtTime(monitor ? 0.7 : 0, session.context.currentTime, 0.02);
      const useCorrection = Boolean(key && enabled && strength > 0);
      session.dry.gain.setTargetAtTime(useCorrection ? 0 : 1, session.context.currentTime, 0.005);
      session.wet.gain.setTargetAtTime(useCorrection ? 1 : 0, session.context.currentTime, 0.005);
      // Remove the previous song's correction immediately during a new lookup.
      if (!key || !enabled) void session.stretch?.schedule({ semitones: 0 });
    }
  }, [key, strength, monitor, enabled]);

  useEffect(() => () => {
    if (sessionRef.current) dispose(sessionRef.current);
    sessionRef.current = null;
  }, []);

  function stop() {
    if (sessionRef.current) dispose(sessionRef.current);
    sessionRef.current = null;
    setActive(false);
    setStarting(false);
    setLevel(0);
    setDetected("—");
    setTarget("—");
    setPitchDetails(null);
    setMonitor(true);
    setLatency(null);
    setDeviceLatency(null);
    setCaptureInfo(null);
  }

  async function toggleMicrophone() {
    if (sessionRef.current) {
      stop();
      setMessage("");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setMessage("Le micro nécessite HTTPS ou localhost et un navigateur compatible.");
      return;
    }
    setStarting(true);
    setMessage("");
    let session: Session | null = null;
    try {
      const context = new AudioContext({ latencyHint: 0.005 });
      session = { context, stream: null, stretch: null, output: context.createGain(), dry: context.createGain(), wet: context.createGain(), timer: null };
      sessionRef.current = session;
      session.output.gain.value = 0;
      if (!context.audioWorklet) throw new Error("AudioWorklet indisponible");
      // Resume during the click gesture, before awaiting microphone permission.
      await context.resume();
      if (sessionRef.current !== session) return;
      const audioConstraints: MediaTrackConstraints & { latency: { ideal: number } } = {
        channelCount: 1, echoCancellation, noiseSuppression: false, autoGainControl: false,
        latency: { ideal: 0.01 },
        sampleRate: { ideal: context.sampleRate },
      };
      const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
      if (sessionRef.current !== session) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      session.stream = stream;
      const { default: createStretch } = await import("signalsmith-stretch");
      if (sessionRef.current !== session) return;
      createStretch.moduleUrl = "/audio/signalsmith-stretch.mjs";
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const creating = createStretch(context, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      void creating.then((node) => {
        if (sessionRef.current !== session) { node.disconnect(); node.port.close(); }
      }).catch(() => {});
      const stretch = await Promise.race([
        creating,
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error("Le moteur audio ne répond pas")), 15_000);
        }),
      ]).finally(() => clearTimeout(timeout));
      if (sessionRef.current !== session) { stretch.disconnect(); stretch.port.close(); return; }
      session.stretch = stretch;
      await stretch.configure({ blockMs: 20, intervalMs: 5 });
      await stretch.schedule({ semitones: 0, formantCompensation: true });
      await stretch.start();
      const processingLatency = await stretch.latency();
      if (sessionRef.current !== session) return;
      setLatency(Math.round(processingLatency * 1000));
      const captureTrack = stream.getAudioTracks()[0];
      const captureSettings = captureTrack.getSettings() as MediaTrackSettings & { latency?: number };
      setCaptureInfo({
        microphone: captureTrack.label || "Microphone du navigateur",
        echoCancellation: typeof captureSettings.echoCancellation === "boolean" ? captureSettings.echoCancellation : null,
      });
      setDeviceLatency({
        input: captureSettings.latency === undefined ? null : Math.round(captureSettings.latency * 1000),
        base: Math.round(context.baseLatency * 1000),
        output: Number.isFinite(context.outputLatency) ? Math.round(context.outputLatency * 1000) : null,
      });
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      source.connect(stretch);
      // Disabling correction really bypasses the WASM buffering for comparison.
      source.connect(session.dry).connect(session.output);
      stretch.connect(session.wet).connect(session.output);
      session.output.connect(context.destination);
      const useCorrection = Boolean(settings.current.key && settings.current.enabled && settings.current.strength > 0);
      session.dry.gain.value = useCorrection ? 0 : 1;
      session.wet.gain.value = useCorrection ? 1 : 0;
      session.output.gain.setTargetAtTime(settings.current.monitor ? 0.7 : 0, context.currentTime, 0.02);
      const samples = new Float32Array(analyser.fftSize);
      const detector = PitchDetector.forFloat32Array(samples.length);
      let shift = 0;
      let lastDisplay = -Infinity;
      const currentSession = session;
      session.timer = setInterval(() => {
        if (sessionRef.current !== currentSession) return;
        analyser.getFloatTimeDomainData(samples);
        const rms = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
        const updateDisplay = context.currentTime - lastDisplay >= 0.08;
        if (updateDisplay) {
          lastDisplay = context.currentTime;
          setLevel(Math.min(100, Math.round(rms * 350)));
        }
        const [frequency, clarity] = detector.findPitch(samples, context.sampleRate);
        const voiced = rms > 0.008 && clarity >= 0.9 && frequency >= 65 && frequency <= 1400;
        const { key: currentKey, strength: amount, enabled: correcting } = settings.current;
        let desired = 0;
        let details: typeof pitchDetails = null;
        if (voiced) {
          const midi = 69 + 12 * Math.log2(frequency / 440);
          const nearest = currentKey ? nearestScaleNote(midi, currentKey) : null;
          if (updateDisplay) {
            setDetected(noteName(midi));
            setTarget(nearest === null ? "—" : noteName(nearest));
          }
          details = {
            frequency,
            cents: (midi - Math.round(midi)) * 100,
            targetFrequency: nearest === null ? null : 440 * 2 ** ((nearest - 69) / 12),
            correctionCents: 0,
          };
          if (correcting && nearest !== null) desired = (nearest - midi) * amount / 100;
        } else {
          if (updateDisplay) {
            setDetected("—");
            setTarget("—");
          }
        }
        shift = voiced && correcting && currentKey && amount > 0 ? shift + (desired - shift) * 0.35 : 0;
        if (updateDisplay) setPitchDetails(details ? { ...details, correctionCents: shift * 100 } : null);
        void stretch.schedule({ semitones: shift });
      }, 10);
      stretch.onprocessorerror = () => {
        if (sessionRef.current !== currentSession) return;
        stop();
        setMessage("Le traitement audio s’est interrompu. Réactivez le micro.");
      };
      stream.getAudioTracks().forEach((track) => track.addEventListener("ended", () => {
        if (sessionRef.current !== currentSession) return;
        stop();
        setMessage("Le micro a été déconnecté.");
      }, { once: true }));
      setActive(true);
      setStarting(false);
      setMessage("Micro actif — la voix est diffusée sur la sortie audio par défaut, comme YouTube.");
    } catch (error) {
      if (session && sessionRef.current !== session) return;
      stop();
      setMessage(error instanceof DOMException && error.name === "NotAllowedError"
        ? "Accès au micro refusé. Autorisez-le dans les réglages du navigateur."
        : "Impossible de démarrer la correction. Vérifiez le micro et la compatibilité AudioWorklet du navigateur.");
    }
  }

  return { active, starting, message, level, detected, target, pitchDetails, strength, setStrength, monitor, setMonitor, enabled, setEnabled, echoCancellation, setEchoCancellation, captureInfo, latency, deviceLatency, toggleMicrophone, stop };
}
