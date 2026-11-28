import type { TemplateDef } from "./templates";
import type { Theme } from "./schema";

// 3D personal templates (owner, 28 Nov 2026): striking personal sites with a live 3D hero drawn by
// public/vendor/scenes3d.js (our code + three.js, MIT). Each has a poster image of its scene in
// public/scenes/<id>.webp for thumbnails, exports, older browsers and reduced-motion visitors.

type Pal = [bg: string, surface: string, text: string, muted: string, primary: string, accent: string];
type Row = [id: string, name: string, hero: string, pal: Pal, h: Theme["fontHeading"], b: Theme["fontBody"], description: string, industries: string, extra?: Partial<{ dark: boolean; tier: "public" | "member" }>];

const ROWS: Row[] = [
  ["p3d-orbit", "Orbit", "s3d-orb", ["#f6f1ea", "#ece4d8", "#1d1a16", "#5f584e", "#1d1a16", "#d2693a"], "instrument-serif", "inter", "A warm cream page with a living terracotta orb beside your name. It breathes slowly and turns towards the cursor.", "motion designer, designer, illustrator", { tier: "public" }],
  ["p3d-loop", "Loop", "s3d-knot", ["#0f1115", "#181b21", "#eef0f3", "#a3a8b3", "#c9ced8", "#7a9cff"], "space-grotesk", "inter", "A polished metal knot turning in the dark beside a confident name. For 3D artists and creative technologists.", "3D artist, creative technologist, developer", { dark: true }],
  ["p3d-gyro", "Gyro", "s3d-rings", ["#f4f5f2", "#e7e9e3", "#15181a", "#5a6064", "#15181a", "#c8553d"], "archivo", "inter", "Three gyroscope rings spinning around a small core. Precise and engineered, for engineers and builders.", "engineer, robotics engineer, hardware designer"],
  ["p3d-tide", "Tide", "s3d-field", ["#0b1020", "#131a30", "#eef1f8", "#a2aac2", "#eef1f8", "#7fd4c1"], "manrope", "inter", "A calm sea of points rolling across a night-blue page, lifting where the cursor passes. For data and AI people.", "data scientist, ML engineer, researcher", { dark: true }],
  ["p3d-carousel", "Carousel", "s3d-gallery", ["#111111", "#1b1b1b", "#f2f2f0", "#a9a9a5", "#f2f2f0", "#d9b26f"], "cormorant", "inter", "Your photographs on a slowly turning ring in space, with a classic serif name over them.", "photographer, filmmaker, visual artist", { dark: true }],
  ["p3d-blocks", "Blocks", "s3d-blocks", ["#fbf8f2", "#f0e9dc", "#1a1a1a", "#5e5a52", "#2b59c3", "#f2a93b"], "bricolage", "inter", "Soft rounded blocks floating in a grid and turning with the cursor. Friendly and modern for product designers.", "product designer, UX designer, design engineer"],
  ["p3d-contour", "Contour", "s3d-terrain", ["#0e1512", "#16201b", "#eef2ee", "#a4b0a8", "#eef2ee", "#8fc79a"], "newsreader", "inter", "A wireframe landscape drifting towards you under a quiet serif name. For writers, travellers and researchers.", "writer, travel writer, researcher", { dark: true }],
  ["p3d-prism", "Prism", "s3d-glass", ["#f5f3f8", "#e9e3f3", "#18151f", "#5e5869", "#3d2a7a", "#e98a6a"], "instrument-serif", "inter", "Glass shapes floating over soft colour bands, refracting what sits behind them. For creative directors and stylists.", "creative director, art director, stylist"],
];

export const SCENE_PERSONAL_TEMPLATES: TemplateDef[] = ROWS.map(([id, name, hero, c, h, b, description, industries, x = {}]) => ({
  id, name, type: "personal", tier: x.tier ?? "member", rank: "signature",
  styles: ["3d", x.dark ? "dark" : "light"], industries: industries.split(", "), description,
  theme: {
    mode: x.dark ? "dark" : "light",
    colors: { bg: c[0], surface: c[1], text: c[2], muted: c[3], primary: c[4], accent: c[5] },
    fontHeading: h, fontBody: b, radius: "md", density: "airy", headingScale: "xl", animation: "subtle",
    headerStyle: "minimal", cardStyle: "flat", ornament: "none",
  },
  variants: { about: "columns", projects: "cards", experience: "table", footer: "simple", hero },
  art: "arcs",
  css: "",
}));
