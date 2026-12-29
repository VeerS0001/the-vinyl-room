// The parts of the machines that need no picture, so they can be tested in Node.

export const LOW = 88, HIGH = 108; // the numbers printed on the dials, in MHz
export const PLAYERS = [
  { id: "turntable", name: "Turntable", about: "The hand changes the record" },
  { id: "radio", name: "Radio", about: "The hand tunes to the next song" },
  { id: "laptop", name: "Laptop", about: "A tap on the trackpad" },
  { id: "stereo", name: "Stereo", about: "A new cassette for every song" }
];
export const playerNamed = (id) => (PLAYERS.some((p) => p.id === id) ? id : "turntable");

/** Every song has a spot of its own on the dial, the same one every time. */
export function stationOf(key) {
  let n = 2166136261;
  for (const c of String(key || "")) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  return Math.round((LOW + 0.6 + (((n >>> 0) % 10000) / 10000) * (HIGH - LOW - 1.2)) * 10) / 10;
}

/** Where the lamp stands in each photograph, and at what size. */
export const LAMP_FOOT = { wide: { at: [0.5, 0.195, 0], s: 1 }, tall: { at: [0.2, 0.335, 0.15], s: 0.92 } };
