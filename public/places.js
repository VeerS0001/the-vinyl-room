// Where the table stands, and everything that changes with it. The photographs come from scene/room.py.
// ink: the lettering, "dark" on a pale view or "light" on a dark one. glow: the mood lights, left and right.
// lamp: the glow around it, its light on the hand, whether it burns or buzzes,
// and where and how a hand works it (metres from its foot). display: what shows the cover.
// live: how the hand and the record in it are lit, to match the photograph.

export const PLACES = [
  {
    id: "home", name: "The listening room", folder: "", ink: "dark", accent: "#dca766",
    glow: [[0.26, 0.11, 0.03], [0.30, 0.14, 0.04]],
    lamp: { glow: [1.0, 0.52, 0.20], light: ["#ff8a35", 46], touch: [0, -0.046, 0.030], way: "press" }, display: "print", live: {}
  },
  {
    id: "pub", name: "Party pub", folder: "pub/", ink: "light", accent: "#ff5fa8",
    lamp: { glow: [1.5, 1.05, 0.48], gain: 1.45, light: ["#ffb060", 52], touch: [0.041, -0.014, 0.127], way: "pull" }, display: "tv", scenery: "bulbs", beams: 1, pressing: "swirl", swirl: [0.16, 0.10, 0.30], glow: [[1.5, 0.10, 0.80], [0.10, 0.40, 1.7]],
    live: { sun: ["#ff5fb0", 0.9], above: ["#ffb39c", 130], fill: ["#5a6cff", "#53102c", 0.7], vinyl: "#a30a26", match: [0.215, 0.053, 0.594, 0.25] }
  },
  {
    id: "cyberpunk", name: "Neon city", folder: "cyberpunk/", ink: "light", accent: "#2fd8ff",
    lamp: { glow: [0.20, 0.62, 1.0], light: ["#7fb4ff", 30], neon: true, touch: [0, -0.044, 0.024], way: "press" }, display: "digital", scenery: "rain", beams: 0, pressing: "neon", glow: [[1.4, 0.06, 0.72], [0.04, 0.85, 1.35]],
    live: { sun: ["#ff4fb4", 0.95], above: ["#d9c0ff", 120], fill: ["#35c9ff", "#4a0f45", 0.8], vinyl: "#141218", match: [0.576, 0.645, 0.972, 0.25] }
  },
  {
    id: "beach", name: "Sunset by the sea", folder: "beach/", ink: "dark", accent: "#ffb27a",
    lamp: { glow: [1.0, 0.50, 0.16], light: ["#ff8f3a", 20], flame: true, touch: [0.002, 0, 0.118], way: "match" }, display: "easel", scenery: "sea", pressing: "swirl", swirl: [1.25, 1.55, 1.9], glow: [[0.9, 0.34, 0.16], [1.0, 0.48, 0.18]],
    live: { sun: ["#ffc09a", 1.5], above: ["#ffd2ac", 230], fill: ["#ffc6b4", "#8a4a30", 1.0], vinyl: "#d9701c", match: [1.18, 1.07, 3, 1] }
  },
  {
    id: "rooftop", name: "Rooftop at night", folder: "rooftop/", ink: "light", accent: "#ffc074",
    lamp: { glow: [1.0, 0.66, 0.36], light: ["#ffb877", 44], touch: [0, -0.044, 0.010], way: "press" }, display: "tablet", scenery: "city", pressing: "stars", swirl: [0.62, 0.74, 1.0], glow: [[0.16, 0.26, 0.85], [0.95, 0.50, 0.16]],
    live: { sun: ["#9db4ff", 0.8], above: ["#ffcb98", 165], fill: ["#44589c", "#4a2512", 0.6], vinyl: "#131b46", match: [0.258, 0.367, 0.352, 0.5] }
  },
  {
    id: "cabin", name: "Cabin in the snow", folder: "cabin/", ink: "light", accent: "#ffbe82",
    lamp: { glow: [1.0, 0.50, 0.17], light: ["#ff9440", 34], flame: true, touch: [0, -0.012, 0.086], way: "match" }, display: "frame", scenery: "snow", sill: { wide: 0.082 }, pressing: "swirl", swirl: [0.62, 0.78, 0.98], glow: [[0.30, 0.50, 1.0], [0.95, 0.48, 0.16]],
    live: { sun: ["#b7ccff", 1.0], above: ["#ffd0a2", 185], fill: ["#7f9ad0", "#5a3018", 0.75], vinyl: "#c9d8e6", match: [0.52, 0.618, 0.762, 1] }
  },
  {
    id: "cafe", name: "Corner café", folder: "cafe/", ink: "light", accent: "#f0c48a",
    lamp: { glow: [1.0, 0.64, 0.32], light: ["#ffb26a", 40], touch: [0, -0.050, 0.022], way: "press" }, display: "tablet", scenery: "bulbs", pressing: "swirl", swirl: [1.9, 2.1, 2.2], glow: [[0.46, 0.25, 0.10], [0.52, 0.28, 0.11]],
    live: { sun: ["#ffd9b0", 1.3], above: ["#ffd3a2", 215], fill: ["#d8b48c", "#6b3a1c", 0.75], vinyl: "#7a4a2c", match: [1.222, 1.983, 1.848, 1] }
  }
];
export const placeNamed = (id) => PLACES.find((place) => place.id === id) || PLACES[0];
export const PLACE_IDS = PLACES.map((place) => place.id);
