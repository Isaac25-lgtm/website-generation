import type { TemplateDef } from "./templates";
import type { Theme } from "./schema";
import { storeRows, type StoreRow } from "./templates-store";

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
  // Batch 2 (29 Nov 2026)
  ["p3d-iris", "Iris", "s3d-iris", ["#f4f3f1", "#e8e6e2", "#17161a", "#5d5b60", "#17161a", "#8a72c8"], "inter-tight", "inter", "A faceted form with an oil-on-water sheen turning beside your name. Calm, modern and exact.", "brand designer, art director, visual designer"],
  ["p3d-mercury", "Mercury", "s3d-blob", ["#0d0d0f", "#18181b", "#f1f1ee", "#a3a3a0", "#f1f1ee", "#c9c9c4"], "syne", "inter", "A liquid-metal blob rippling in the dark and reflecting the room. Bold and sculptural.", "industrial designer, 3D artist, product designer", { dark: true }],
  ["p3d-helix", "Helix", "s3d-spiral", ["#121110", "#1c1a18", "#f3efe8", "#aaa49a", "#f3efe8", "#e0a96d"], "playfair", "inter", "Your photographs on a slowly turning helix that winds further as visitors scroll.", "photographer, filmmaker, visual artist", { dark: true }],
  ["p3d-shelf", "Shelf", "s3d-shelf", ["#f5efe4", "#eadfcd", "#231c15", "#6b5e4f", "#7a2e1f", "#c58b3a"], "fraunces", "lora", "Your books standing on a shelf; the one nearest the cursor slides forward. For authors and writers.", "author, writer, editor, publisher"],
  ["p3d-sway", "Sway", "s3d-cloth", ["#f7f5f1", "#ebe7df", "#1a1917", "#615e57", "#1a1917", "#b4553a"], "instrument-serif", "inter", "One of your photographs hanging like fabric, swaying and rippling where the cursor passes.", "photographer, stylist, fashion designer"],
  ["p3d-nudge", "Nudge", "s3d-push", ["#f6f6f2", "#e9e9e2", "#121212", "#5c5c57", "#121212", "#ff6b3d"], "bricolage", "inter", "Soft shapes float around your name; push them with the cursor and they drift back. Playful and friendly.", "developer, creative technologist, game designer"],
  ["p3d-current", "Current", "s3d-flow", ["#071214", "#0f1d20", "#e8f2f1", "#9db3b1", "#e8f2f1", "#5fd3bf"], "space-grotesk", "inter", "Thousands of particles drifting on an invisible current that parts around the cursor. For AI and research people.", "AI researcher, data scientist, scientist", { dark: true }],
  ["p3d-ribbon", "Ribbon", "s3d-ribbon", ["#fbfaf6", "#efece3", "#161513", "#5f5c55", "#161513", "#e8452c"], "archivo", "inter", "A ribbon printed with your title, twisting and looping beside your name. Confident and memorable.", "speaker, strategist, consultant, coach"],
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

// 3D business templates (29 Nov 2026): the headline leads, with a live scene behind or beside it.
type BizRow = [id: string, name: string, hero: string, pal: Pal, h: Theme["fontHeading"], b: Theme["fontBody"], description: string, industries: string, extra?: Partial<{ dark: boolean; tier: "public" | "member" }>];

const BIZ_ROWS: BizRow[] = [
  ["b3d-spire", "Spire", "s3d-monolith", ["#04141a", "#0c222a", "#f1f5f5", "#a3b6ba", "#f1f5f5", "#e9b872"], "cormorant", "jost", "A city skyline at night standing over open water that moves and reflects it. For property developers, architects and hotels.", "real estate developer, architecture firm, property company", { dark: true, tier: "public" }],
  ["b3d-valley", "Valley", "s3d-valley", ["#eef1ee", "#dfe5df", "#18211d", "#56635c", "#24412f", "#8fa58a"], "fraunces", "dm-sans", "A mountain lake with real depth, and mist drifting between the peaks. For lodges, hotels and tour companies.", "lodge, hotel, tour operator, retreat"],
  ["b3d-compass", "Compass", "s3d-globe", ["#04070f", "#0d1526", "#f3f6fb", "#a2b0c6", "#f3f6fb", "#ff9d52"], "inter-tight", "inter", "The Earth at night, turning slowly, with city lights and glowing routes between trading cities. For firms that work across borders.", "consultancy, logistics, trade advisory, NGO", { dark: true }],
  ["b3d-haze", "Haze", "s3d-haze", ["#f4eee6", "#e9d9c8", "#1c1712", "#6b5f53", "#b0553a", "#e2b68f"], "instrument-serif", "inter", "Your own space seen through a sheet of ribbed glass that bends and catches the light. Warm and quietly premium.", "creative studio, consultancy, agency, wellness brand"],
];

export const SCENE_BUSINESS_TEMPLATES: TemplateDef[] = BIZ_ROWS.map(([id, name, hero, c, h, b, description, industries, x = {}]) => ({
  id, name, type: "business", tier: x.tier ?? "member", rank: "signature",
  styles: ["3d", x.dark ? "dark" : "light"], industries: industries.split(", "), description,
  theme: {
    mode: x.dark ? "dark" : "light",
    colors: { bg: c[0], surface: c[1], text: c[2], muted: c[3], primary: c[4], accent: c[5] },
    fontHeading: h, fontBody: b, radius: "sm", density: "airy", headingScale: "lg", animation: "subtle",
    headerStyle: "minimal", cardStyle: "flat", ornament: "none",
  },
  variants: { services: "grid", about: "split", gallery: "grid", footer: "columns", hero },
  art: "arcs",
  css: "",
}));

// 3D online-store templates (29 Nov 2026): the shop's own product photos inside a live scene.
const STORE_ROWS: StoreRow[] = [
  ["e3d-sphere", "Sphere", "tech", "object", "signature", ["#0c0d10", "#16181d", "#eef0f3", "#a0a5ae", "#eef0f3", "#d6b27c"], "inter-tight", "inter", "Your products on a slowly turning sphere in the dark. For audio, gadgets and tech.", "tech, audio, gadgets", { dark: true, tier: "public", hero: "s3d-sphere" }],
  ["e3d-plinth", "Plinth", "makers", "object", "signature", ["#f3efe9", "#e7e0d6", "#1f1b16", "#615a50", "#1f1b16", "#9a7b5a"], "cormorant", "inter", "Your pieces standing on stone plinths; the nearest one lifts as the cursor passes. For ceramics and objects.", "ceramics, homeware, design objects", { hero: "s3d-plinth" }],
  ["e3d-twist", "Twist", "fashion", "editorial", "signature", ["#111010", "#1c1a19", "#f2eee9", "#aaa39b", "#f2eee9", "#c9a27a"], "bodoni-moda", "inter", "Your collection on a turning helix that winds further as shoppers scroll. A lookbook in 3D.", "fashion, womenswear, boutique", { dark: true, hero: "s3d-spiral" }],
  ["e3d-weave", "Weave", "home", "lifestyle", "signature", ["#f6f3ee", "#ebe5dc", "#24211c", "#645e55", "#24211c", "#a3643f"], "fraunces", "inter", "One product photograph rippling like fabric beside a warm serif headline. For textiles and homeware.", "textiles, bedding, homeware", { hero: "s3d-cloth" }],
  ["e3d-turntable", "Turntable", "jewellery", "jewel", "signature", ["#0e0d0c", "#191715", "#f1ebe1", "#aca394", "#f1ebe1", "#d4b06a"], "cormorant", "inter", "Your pieces on a slowly turning ring of photographs, on black. For jewellery and watches.", "jewellery, watches, fine jewellery", { dark: true, hero: "s3d-gallery" }],
  ["e3d-playroom", "Playroom", "kids", "pop", "signature", ["#fffaf3", "#ffe3c9", "#24170f", "#66544a", "#d6452b", "#2f7de0"], "bricolage", "inter", "Soft shapes float beside your headline and bounce away from the cursor. For toys and children's shops.", "toys, kids, nursery", { radius: "xl", hero: "s3d-push" }],
];

export const SCENE_STORE_TEMPLATES: TemplateDef[] = storeRows(STORE_ROWS).map((t) => ({ ...t, styles: ["3d", ...t.styles] }));
