export const NOTE_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
export type MusicalKey = { key: string; mode: "major" | "minor" };

export function nearestScaleNote(midi: number, key: MusicalKey): number | null {
  const root = NOTE_NAMES.indexOf(key.key);
  if (root < 0 || !Number.isFinite(midi)) return null;
  const scale = key.mode === "major" ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10];
  let closest = 0;
  let distance = Infinity;
  for (let note = Math.floor(midi) - 2; note <= Math.ceil(midi) + 2; note++) {
    if (!scale.includes(((note - root) % 12 + 12) % 12)) continue;
    if (Math.abs(note - midi) < distance) {
      closest = note;
      distance = Math.abs(note - midi);
    }
  }
  return closest;
}

export function noteName(midi: number): string {
  const note = Math.round(midi);
  return `${NOTE_NAMES[((note % 12) + 12) % 12]}${Math.floor(note / 12) - 1}`;
}
