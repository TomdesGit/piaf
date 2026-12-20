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
  timer: ReturnType<typeof setInterval> | null;
};

function dispose(session: Session) {
  if (session.timer) clearInterval(session.timer);
  session.stream?.getTracks().forEach((track) => track.stop());
  session.output.disconnect();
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
  const [strength, setStrength] = useState(80);
  const [monitor, setMonitor] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [latency, setLatency] = useState<number | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const settings = useRef({ key, strength, monitor, enabled });

  useEffect(() => {
    settings.current = { key, strength, monitor, enabled };
    const session = sessionRef.current;
    if (session) {
      session.output.gain.setTargetAtTime(monitor ? 0.7 : 0, session.context.currentTime, 0.02);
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
    setMonitor(true);
    setLatency(null);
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
      const context = new AudioContext({ latencyHint: "interactive" });
      session = { context, stream: null, stretch: null, output: context.createGain(), timer: null };
      sessionRef.current = session;
      session.output.gain.value = 0;
      if (!context.audioWorklet) throw new Error("AudioWorklet indisponible");
      // Resume during the click gesture, before awaiting microphone permission.
      await context.resume();
      if (sessionRef.current !== session) return;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: false, autoGainControl: false },
      });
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
      await stretch.configure({ blockMs: 40, intervalMs: 10 });
      await stretch.schedule({ semitones: 0, formantCompensation: true });
      await stretch.start();
      const processingLatency = await stretch.latency();
      if (sessionRef.current !== session) return;
      setLatency(Math.round(processingLatency * 1000));
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      source.connect(stretch);
      stretch.connect(session.output).connect(context.destination);
      session.output.gain.setTargetAtTime(settings.current.monitor ? 0.7 : 0, context.currentTime, 0.02);
      const samples = new Float32Array(analyser.fftSize);
      const detector = PitchDetector.forFloat32Array(samples.length);
      let shift = 0;
      const currentSession = session;
      session.timer = setInterval(() => {
        if (sessionRef.current !== currentSession) return;
        analyser.getFloatTimeDomainData(samples);
        const rms = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
        setLevel(Math.min(100, Math.round(rms * 350)));
        const [frequency, clarity] = detector.findPitch(samples, context.sampleRate);
        const voiced = rms > 0.008 && clarity >= 0.9 && frequency >= 65 && frequency <= 1400;
        const { key: currentKey, strength: amount, enabled: correcting } = settings.current;
        let desired = 0;
        if (voiced) {
          const midi = 69 + 12 * Math.log2(frequency / 440);
          const nearest = currentKey ? nearestScaleNote(midi, currentKey) : null;
          setDetected(noteName(midi));
          setTarget(nearest === null ? "—" : noteName(nearest));
          if (correcting && nearest !== null) desired = (nearest - midi) * amount / 100;
        } else {
          setDetected("—");
          setTarget("—");
        }
        shift = voiced && correcting && currentKey ? shift + (desired - shift) * 0.65 : 0;
        void stretch.schedule({ semitones: shift });
      }, 40);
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

  return { active, starting, message, level, detected, target, strength, setStrength, monitor, setMonitor, enabled, setEnabled, latency, toggleMicrophone, stop };
}
