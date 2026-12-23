import type { ImageRef } from "./schema";
import type { Persona } from "./demo";
import { PERSONAL_KITS, workFor } from "./demo-premium";
import { KITS, shopPersonas, type ShopRow } from "./demo-store";
import { KITS2 } from "./demo-store2";
import { KITS3 } from "./demo-store3";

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
  // Batch 2 (29 Nov 2026)
  ["p3d-iris", "Maren Solvik", "Brand designer", "Bergen", "Identities that stay clear at every size.", "I design brand identities and the systems that keep them consistent, from logo to signage.", "pro-pinkhair-woman", "design"],
  ["p3d-mercury", "Rafael Ondra", "Industrial designer", "Prague", "Objects with weight, made to be held.", "I design furniture, lighting and small objects, and work closely with the workshops that make them.", "pro-coffee-man", "design"],
  ["p3d-helix", "Zanele Mokoena", "Photographer", "Cape Town", "Documentary and portrait work from the southern coast.", "I photograph communities along the coast for magazines and long personal projects.", "pro-smile-woman", "photo"],
  ["p3d-shelf", "Hugo Laurent-Dias", "Novelist and essayist", "Lyon", "Stories about families, food and the places we leave.", "I have written three novels and a book of essays, and I teach a small writing workshop every spring.", "pro-older-man", "writer"],
  ["p3d-sway", "Mei Tanaka-Ross", "Fashion photographer", "London", "Fashion and portraits with natural light.", "I shoot editorials, campaigns and portraits, mostly on location and in daylight.", "pro-city-woman", "photo"],
  ["p3d-nudge", "Arjun Mehra", "Creative developer", "Bengaluru", "Websites and interactive pieces that people want to play with.", "I build interactive websites, small games and installations for studios and brands.", "pro-blazer-laptop-man", "engineer"],
  ["p3d-current", "Lina Haddad", "AI researcher", "Montréal", "Making language models more reliable.", "I research how language models reason and fail, and I publish open tools for testing them.", "pro-desk-woman", "engineer"],
  ["p3d-ribbon", "Tomás Reyes", "Strategist and speaker", "Mexico City", "Helping leadership teams decide what matters.", "I run strategy workshops for leadership teams and speak about focus, change and decision-making.", "pro-consultant-man", "speaker"],
];

export const SCENE_PERSONAS: Record<string, Persona> = Object.fromEntries(ROWS.map(([id, name, title, location, tagline, bio, headshot, kit]) => {
  const k = PERSONAL_KITS[kit];
  return [id, { answers: {
    name, title, location, tagline, bio, email: "hello@example.com",
    headshot: st(headshot, name),
    projects: workFor(id, kit), experience: k.experience, skills: k.skills, gallery: k.gallery,
  } }];
}));

// Fictional companies for the 3D business templates. Names are invented; photos are CC0.
const svc = (title: string, description: string, image: ImageRef, price = "") => ({ title, description, price, image });

type BizRow = { id: string; businessName: string; tagline: string; industry: string; city: string; country: string; description: string; about: string; hero: string; services: ReturnType<typeof svc>[]; benefits: string[]; gallery: ImageRef[]; faqs: { q: string; a: string }[] };

const BIZ: BizRow[] = [
  {
    id: "b3d-spire", businessName: "Northquay Developments", tagline: "Homes on the water, built to stay.", industry: "Residential developer", city: "Rotterdam", country: "Netherlands",
    description: "Waterfront apartments, penthouses and shared gardens on the old harbour.",
    about: "Northquay builds a few carefully designed residential buildings at a time, and keeps managing them after handover.", hero: "biz-towers",
    services: [svc("Residences", "One- to three-bedroom apartments with views across the harbour.", st("home-loft", "An apartment interior"), "From €480,000"), svc("Penthouses", "Six top-floor homes with private terraces.", st("home-minimal-living", "A penthouse living room"), "From €1.2m"), svc("Building services", "A roof garden, bike storage and an on-site manager.", st("stay-rooftop", "The roof terrace"))],
    benefits: ["Energy label A++", "Shared roof garden", "Ten-year build guarantee"],
    gallery: [st("biz-towers", "The buildings"), st("home-white-room", "A finished apartment"), st("home-veranda", "A terrace")],
    faqs: [{ q: "When can I move in?", a: "The first building is handed over next spring." }, { q: "Can I visit a show apartment?", a: "Yes, every Saturday by appointment." }],
  },
  {
    id: "b3d-valley", businessName: "Lake Hollow Lodge", tagline: "A quiet lodge at the end of the valley.", industry: "Mountain lodge", city: "Queenstown", country: "New Zealand",
    description: "Twelve rooms, a lakeside sauna and guided walks into the hills.",
    about: "Lake Hollow is a family-run lodge on the shore of a mountain lake, with twelve rooms and a small restaurant.", hero: "photo-misty-mountains",
    services: [svc("Rooms and suites", "Twelve rooms with lake or mountain views.", st("stay-room-green", "A guest room"), "From NZ$340 a night"), svc("Dining", "Breakfast and dinner from local farms.", st("home-dining", "The dining room"), "Breakfast included"), svc("Guided walks", "Half-day and full-day trips with our guides.", st("photo-kayak", "Kayaking on the lake"), "From NZ$90")],
    benefits: ["Lakeside sauna", "Guided walks every morning", "Twenty minutes from town"],
    gallery: [st("stay-white-bed", "A suite"), st("photo-teal-lake", "The lake"), st("stay-lobby", "The lounge")],
    faqs: [{ q: "What time is check-in?", a: "From 3 pm. Late arrivals are welcome if you let us know." }, { q: "Do you offer airport transfers?", a: "Yes, on request." }],
  },
  {
    id: "b3d-compass", businessName: "Wayline Trade Advisory", tagline: "Helping companies trade across borders.", industry: "Trade advisory", city: "Singapore", country: "Singapore",
    description: "Market entry, customs and supplier checks for companies selling in Asia, Africa and Europe.",
    about: "Wayline has advisers in eight cities who help growing companies enter new markets and stay compliant.", hero: "biz-handshake",
    services: [svc("Market entry", "Research, partners and a clear plan for a new country.", st("biz-analytics", "Market research")), svc("Customs and compliance", "Classification, paperwork and audits.", st("biz-papers", "Trade documents")), svc("Supplier checks", "Visits and reports on factories and partners.", st("biz-review", "A supplier review"))],
    benefits: ["Advisers in eight cities", "Fixed-fee projects", "Reports in plain language"],
    gallery: [st("biz-boardroom", "A client meeting"), st("biz-office", "Our office"), st("biz-team", "The team")],
    faqs: [{ q: "Which countries do you cover?", a: "Most of Asia, East Africa and the European Union." }, { q: "How long does a market-entry study take?", a: "Usually four to six weeks." }],
  },
  {
    id: "b3d-haze", businessName: "Linden & Rowe", tagline: "Brand and strategy for considered companies.", industry: "Brand consultancy", city: "Lisbon", country: "Portugal",
    description: "Positioning, naming and identity for founders who want to grow carefully.",
    about: "Linden & Rowe is a consultancy of seven strategists and designers working with founder-led companies.", hero: "work-sketches",
    services: [svc("Positioning", "Who you are for, and why they should choose you.", st("biz-window-table", "A strategy session"), "From €8,000"), svc("Naming", "Names that are clear, ownable and available.", st("obj-journal", "Naming notes"), "From €6,000"), svc("Identity", "Logo, type and colour that fit the strategy.", st("work-sketches", "Identity sketches"), "From €12,000")],
    benefits: ["Senior people on every project", "Fixed proposals", "Workshops in person or online"],
    gallery: [st("work-pattern", "Pattern studies"), st("home-white-room", "Our studio"), st("home-bud-vases", "Studio details")],
    faqs: [{ q: "Do you work with early-stage companies?", a: "Yes, from the first year of trading." }, { q: "How long does a project take?", a: "Six to ten weeks for most projects." }],
  },
];

export const SCENE_BUSINESS_PERSONAS: Record<string, Persona> = Object.fromEntries(BIZ.map((b) => [b.id, { answers: {
  businessName: b.businessName, tagline: b.tagline, industry: b.industry, city: b.city, country: b.country, description: b.description, about: b.about,
  benefits: b.benefits.join("\n"), heroImage: st(b.hero, b.businessName), gallery: b.gallery, services: b.services, faqs: b.faqs,
  email: "hello@example.com", primaryGoal: "form", quoteForm: true,
} }]));

// Fictional shops for the 3D online-store templates. Names are invented; photos are CC0.
const SHOPS: ShopRow[] = [
  ["e3d-sphere", "tech", "Lowtide Audio", "Speakers and headphones, made to last.", "Audio hardware", "Oslo", "Norway", "EUR", 0.95, "tech-speakers-twin", "Lowtide designs speakers and headphones with repairable parts and a ten-year warranty."],
  ["e3d-plinth", "ceramics", "Stone & Slip", "Tableware thrown by hand.", "Ceramics studio", "Ghent", "Belgium", "EUR", 0.95, "make-ceramics-shelf", "Stone & Slip is a small studio making stoneware for everyday tables, fired in a wood kiln outside Ghent."],
  ["e3d-twist", "fashion", "Maison Arlo", "Evening and day, cut with care.", "Womenswear", "Milan", "Italy", "EUR", 0.95, "fashion-atelier", "Maison Arlo designs womenswear in small runs, cut and sewn in a family workshop near Milan."],
  ["e3d-weave", "home", "Loom & Field", "Linen and wool for slow homes.", "Textiles and homeware", "Edinburgh", "United Kingdom", "GBP", 0.8, "men-tweed-cloth", "Loom & Field weaves linen and wool throws, cushions and bedding with mills in Scotland and Ireland."],
  ["e3d-turntable", "jewellery", "Cassia Gold", "Fine jewellery in recycled gold.", "Fine jewellery", "Geneva", "Switzerland", "CHF", 0.9, "jewel-layered", "Cassia Gold makes rings, chains and earrings in recycled gold, finished by hand in a small workshop."],
  ["e3d-playroom", "kids", "Pocket Parade", "Toys that last longer than childhood.", "Toys and nursery", "Melbourne", "Australia", "AUD", 1.5, "kids-teddy-mobile", "Pocket Parade makes wooden and soft toys designed to be handed down."],
];

export const SCENE_STORE_PERSONAS: Record<string, Persona> = shopPersonas(SHOPS, { ...KITS, ...KITS2, ...KITS3 });
