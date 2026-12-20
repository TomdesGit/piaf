declare module "signalsmith-stretch" {
  export interface StretchNode extends AudioWorkletNode {
    configure(config: { blockMs: number; intervalMs: number }): Promise<void>;
    schedule(config: { semitones: number; formantCompensation?: boolean }): Promise<void>;
    start(): Promise<void>;
    latency(): Promise<number>;
  }
  const createStretch: {
    (context: AudioContext, options?: AudioWorkletNodeOptions): Promise<StretchNode>;
    moduleUrl: string;
  };
  export default createStretch;
}
