import type { ImageRef } from "./schema";
import type { Persona } from "./demo";
import { PERSONAL_KITS } from "./demo-premium";

// Fictional people for the 3D personal templates. Names are invented; photos are CC0 (public/stock/CREDITS.txt).

const st = (name: string, alt: string): ImageRef => ({ stock: name, alt, caption: "" });

type Row = [id: string, name: string, title: string, location: string, tagline: string, bio: string, headshot: string, kit: keyof typeof PERSONAL_KITS];

const ROWS: Row[] = [
  ["p3d-orbit", "Leïla Ferrand", "Motion designer", "Marseille", "Motion and identity for brands that like to move.", "I design moving identities, title sequences and the small animations that make products feel alive.", "pro-studio-woman", "design"],
  ["p3d-loop", "Tomasz Wierzba", "3D artist", "Kraków", "3D work for products, games and music videos.", "I model, light and animate in 3D, from product films to album visuals.", "pro-young-man", "design"],
  ["p3d-gyro", "Abena Kyerewaa", "Robotics engineer", "Accra", "Small robots that do useful work.", "I design control systems and build the robots that use them, mostly for farms and workshops.", "pro-glasses-woman", "engineer"],
  ["p3d-tide", "Kenji Arakawa", "Data scientist", "Osaka", "Turning messy data into decisions.", "I build forecasting models and clear dashboards for teams who need to act on their data.", "pro-laptop-man", "engineer"],
  ["p3d-carousel", "Inés Calvete", "Photographer", "Seville", "Portraits and documentary work from the south of Spain.", "I photograph people where they live and work, for magazines, brands and my own long projects.", "pro-portrait-woman", "photo"],
  ["p3d-blocks", "Daniel Okonjo", "Product designer", "Lagos", "Simple products for complicated problems.", "I design apps and services from first sketch to launch, and I like testing with real people early.", "pro-red-sweater-man", "design"],
  ["p3d-contour", "Sunniva Bergli", "Travel writer", "Tromsø", "Long journeys, written slowly.", "I write about remote places and the people who live there, for magazines and in two books.", "pro-writer-woman", "writer"],
  ["p3d-prism", "Noor Saleh", "Creative director", "Dubai", "Campaigns with one clear idea.", "I lead creative teams on campaigns for fashion and hospitality brands across the Gulf.", "pro-speaker-woman", "speaker"],
];

export const SCENE_PERSONAS: Record<string, Persona> = Object.fromEntries(ROWS.map(([id, name, title, location, tagline, bio, headshot, kit]) => {
  const k = PERSONAL_KITS[kit];
  return [id, { answers: {
    name, title, location, tagline, bio, email: "hello@example.com",
    headshot: st(headshot, name),
    projects: k.projects, experience: k.experience, skills: k.skills, gallery: k.gallery,
  } }];
}));
