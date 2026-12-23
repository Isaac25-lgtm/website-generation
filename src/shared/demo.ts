import type { AnyAnswers } from "./generate";
import type { ImageRef, StoreSettings } from "./schema";
import type { CollectionView, ProductView } from "./render/types";
import { slugify } from "./util";
import { STORE_BASE, STORE_PERSONAS } from "./demo-store";
import { SITE_PERSONAS } from "./demo-site";
import { PERSONAL_PERSONAS } from "./demo-personal";
import { BUSINESS_PERSONAS } from "./demo-business";
import { PREMIUM_PERSONAS } from "./demo-premium";
import { BUSINESS4_PERSONAS } from "./demo-business4";
import { STORE2_PERSONAS } from "./demo-store2";
import { STORE3_PERSONAS } from "./demo-store3";
import { SCENE_BUSINESS_PERSONAS, SCENE_PERSONAS, SCENE_STORE_PERSONAS } from "./demo-3d";

// Fictional sample content for template previews and the three public demo
// sites. Every demo is labelled as a demonstration wherever it is shown.

const art = (seed: string, alt = ""): ImageRef => ({ art: seed, alt, caption: "" });
const gal = (seed: string, n: number) => Array.from({ length: n }, (_, i) => art(`${seed}-${i}`));
/** Platform-hosted CC0 photo (public/stock/<name>.webp, see CREDITS.txt). */
const st = (name: string, alt: string): ImageRef => ({ stock: name, alt, caption: "" });

export interface DemoProduct {
  title: string; price: number; compareAt?: number; description: string; collection: string; tags?: string;
  option1?: { name: string; values: string[] }; option2?: { name: string; values: string[] };
  stock?: number; featured?: boolean; digital?: boolean;
  /** stock photo name for the product image */
  image?: string;
  /** extra stock photos (hover image, product-page gallery) */
  images?: string[];
}

export interface Persona {
  answers: AnyAnswers;
  products?: DemoProduct[];
  collections?: string[];
}

export const PERSONAS: Record<string, Persona> = {
  // ─── personal ───
  "p-folio": { answers: {
    name: "Wanjiru Kamau", title: "Writer & Brand Strategist", tagline: "Words that make brands feel human.", location: "London, United Kingdom",
    bio: "I help founders and teams find the words for what they do. For eight years I've written brand stories, product launches and long-form features for clients across Europe and North America.\n\nMy process is simple: listen closely, write clearly, and edit until every sentence earns its place.",
    email: "hello@example.com", skills: "Brand voice, Copywriting, Editorial strategy, Content design, Workshops",
    projects: [
      { title: "Brand voice for a fintech launch", role: "Lead writer", period: "2025", description: "Defined tone of voice, naming and launch messaging for a mobile savings product.", tags: "Brand voice, Naming", images: [art("folio-a")] },
      { title: "Coastal travel feature series", role: "Writer", period: "2024", description: "A six-part feature series on sustainable travel along the Atlantic coast.", tags: "Editorial", images: [art("folio-b")] },
      { title: "Nonprofit annual report", role: "Editor", period: "2024", description: "Edited and structured a 40-page impact report into a clear narrative.", tags: "Editing, Reports", images: [art("folio-c")] },
    ],
    experience: [{ role: "Independent brand writer", org: "Self-employed", period: "2021 — now", description: "Brand voice, messaging and editorial work for startups and NGOs." }, { role: "Senior copywriter", org: "Agency (fictional)", period: "2017 — 2021", description: "Campaigns and content for retail and telecom clients." }],
    socials: [{ network: "LinkedIn", url: "https://www.linkedin.com/" }],
  } },
  "p-kernel": { answers: {
    name: "Tunde Adebayo", title: "Full-stack engineer", tagline: "I build fast, reliable software for the web.", location: "Berlin, Germany",
    bio: "Full-stack engineer focused on TypeScript, edge computing and data-heavy dashboards. I care about performance budgets, accessible interfaces and boring, dependable infrastructure.",
    email: "dev@example.com", skillGroups: [{ name: "Languages", items: "TypeScript, Python, SQL, Go" }, { name: "Platforms", items: "Cloudflare Workers, PostgreSQL, React, Docker" }],
    projects: [
      { title: "Logistics tracking dashboard", role: "Lead engineer", period: "2025", description: "Real-time shipment tracking for 2,000+ daily deliveries with offline-first mobile views.", tags: "React, Workers, D1", images: [art("kernel-a")], link: "https://example.com" },
      { title: "Open-source CSV validator", role: "Maintainer", period: "2024", description: "A small library that validates large CSV uploads in the browser.", tags: "TypeScript, OSS", images: [art("kernel-b")] },
      { title: "School fees payment portal", role: "Backend", period: "2023", description: "Payment reconciliation and receipts for a network of schools.", tags: "Python, SQL", images: [art("kernel-c")] },
    ],
    experience: [{ role: "Senior software engineer", org: "Logistics startup (fictional)", period: "2022 — now", location: "Remote", description: "Owns the tracking platform and developer tooling." }],
    education: [{ title: "BSc Computer Science", org: "University (fictional)", period: "2015 — 2019" }],
    socials: [{ network: "GitHub", url: "https://github.com/" }, { network: "LinkedIn", url: "https://www.linkedin.com/" }],
  } },
  "p-scholar": { answers: {
    name: "Dr. Naledi Mokoena", title: "Public health researcher", tagline: "", location: "Toronto, Canada",
    bio: "I study how community health programmes can reach more people at lower cost. My work combines field trials, survey methods and health economics.",
    email: "research@example.com", headshot: st("pro-portrait-woman-head", "Portrait of Dr. Naledi Mokoena"),
    projects: [
      { title: "Community health visits", role: "Principal investigator", period: "2023 — now", description: "What regular home visits cost, and what they save.", images: [{ stock: "health-notes", alt: "Notes at a desk", caption: "" }] },
      { title: "Clean water survey", role: "Co-investigator", period: "2021", description: "A household survey across forty villages.", images: [{ stock: "photo-teal-lake", alt: "A lake", caption: "" }] },
      { title: "Handbook for field teams", role: "Author", period: "2020", description: "A practical guide to running a survey well.", images: [{ stock: "paper-notebook-pencil", alt: "A notebook and pencil", caption: "" }] },
    ],
    experience: [{ role: "Senior research fellow", org: "Research institute (fictional)", period: "2020 — now", description: "Leads a programme evaluating community health worker models." }, { role: "Postdoctoral researcher", org: "University (fictional)", period: "2017 — 2020" }],
    education: [{ title: "PhD, Epidemiology", org: "University (fictional)", period: "2017" }, { title: "MPH", org: "University (fictional)", period: "2012" }],
    achievements: [{ title: "Cost-effectiveness of community health visits (journal article)", year: "2025", detail: "Sample publication entry." }, { title: "Early-career research award (sample)", year: "2023" }],
    skills: "Epidemiology, Survey design, Stata, R, Health economics",
  } },
  "p-studio": { answers: {
    name: "Kofi Mensah", title: "Illustrator & animator", tagline: "Bold pictures for brave brands.", location: "New York, United States",
    bio: "I make loud, joyful illustrations and short animations for brands, books and music. Colour first, always.",
    email: "studio@example.com",
    projects: [
      { title: "Album artwork series", period: "2025", description: "Cover art and animated loops for an independent label.", tags: "Illustration, Motion", images: [art("pop-a")] },
      { title: "Children's picture book", period: "2024", description: "32 illustrated spreads for a bilingual picture book.", tags: "Books", images: [art("pop-b")] },
      { title: "Festival identity", period: "2024", description: "Posters, stage graphics and merch for a city arts festival.", tags: "Branding", images: [art("pop-c")] },
    ],
    gallery: gal("pop-g", 6),
  } },
  "p-lens": { answers: {
    name: "Amina Yusuf", title: "Documentary and portrait photographer", tagline: "Portraits and long stories from people who work on the water.", location: "Lisbon, Portugal",
    bio: "I photograph people whose day is set by the water: fishing crews, boat builders, and the market sellers who wait for them at first light. I spend weeks with the same families before I choose a single picture.\n\nMost of my work is commissioned as a series of eight to twenty photographs, with captions and permission from everyone in them. I also make portraits, on location, in natural light.\n\nI travel from Lisbon and usually need two weeks' notice.",
    email: "photo@example.com", heroImage: st("photo-hero", "A small boat on a misty lake at sunrise"),
    gallery: [
      st("photo-portrait-smile", "Portrait of a young woman laughing"), st("photo-fisherman-gold", "A fisherman walking ashore at golden hour"),
      st("photo-teal-lake", "A teal mountain lake seen from above"), st("photo-street-artist", "A street artist drawing portraits"),
      st("photo-sea", "A woman standing in shallow sea water"), st("photo-misty-mountains", "Mist rolling over forested mountains"),
      st("photo-elder", "Black and white portrait of an elderly man"), st("photo-kayak", "View from a kayak on a calm lake"),
      st("photo-boat", "A lone boat on a still horizon"),
    ],
    projects: [
      { title: "First light", period: "2025", role: "Photographs and captions", description: "A year beside one lake, following three fishing families from the four o'clock launch to the last sale of the morning. Shown as eighteen photographs, in the order of a single day.", tags: "Documentary, Series", images: [st("photo-fisherman-bw", "Fisherman steering a boat"), st("photo-fisherman-gold", "Fisherman at golden hour"), st("photo-boat", "Boat on the horizon")] },
      { title: "Hands at work", period: "2024", role: "Portraits", description: "Portraits of people who make things, each taken where they work and with the tools they use every day. No studio, no flash, one hour each.", tags: "Portraits, Natural light", images: [st("photo-street-artist", "Street artist at work"), st("photo-portrait-smile", "Portrait of a young woman"), st("photo-elder", "Portrait of an elderly man")] },
      { title: "Still water", period: "2023", role: "Landscapes", description: "Lakes and coast photographed before sunrise, when there is no wind and no one else about. Available as prints, signed and numbered.", tags: "Landscape, Prints", images: [st("photo-teal-lake", "A teal mountain lake seen from above"), st("photo-kayak", "View from a kayak on a calm lake"), st("photo-misty-mountains", "Mist over forested mountains")] },
    ],
    skillGroups: [{ name: "What I photograph", items: "Working lives, Portraits, Coast and lakes" }, { name: "What you receive", items: "Edited photographs, Captions, Signed permissions, Print files" }],
    socials: [{ network: "Instagram", url: "https://www.instagram.com/" }],
  } },
  "p-aura": { answers: {
    name: "Grace Njeri", title: "Career coach & speaker", tagline: "Find work that fits the life you want.", location: "Online · Worldwide",
    bio: "I help professionals navigate career changes with clarity and confidence through 1:1 coaching, workshops and talks.",
    email: "coach@example.com", primaryCta: "booking", bookingUrl: "https://example.com/book",
    projects: [{ title: "1:1 career coaching", description: "Six sessions to map your strengths, options and next move.", images: [st("room-tall-windows", "A bright room with tall windows")] }, { title: "Team workshops", description: "Interactive workshops on feedback, growth and wellbeing at work.", images: [st("room-coworking", "A comfortable meeting space")] }],
  } },
  // ─── business ───
  "b-meridian": { answers: {
    businessName: "Kingsway Advisory", tagline: "Finance, tax and planning for owner-run companies.", industry: "Business advisors", city: "London", country: "United Kingdom",
    description: "We tidy the numbers, file on time and plan the next twelve months with you. For companies of five to eighty people in the UK and Europe.",
    about: "Kingsway works with owners who have outgrown the spreadsheet they started with. We usually begin with the cash: what comes in, what goes out, and the month where the two don't meet.\n\nFrom there we build a forecast you can update yourself, agree a tax calendar, and meet once a month to compare the plan with what really happened.\n\nThe advisor who takes your first call does the work and writes the report. You are never handed to a junior.",
    benefits: "The advisor you meet is the advisor who does the work\nA fixed fee, agreed in writing before we start\nReports of two pages, in plain language",
    targetCustomers: "companies of five to eighty people", serviceAreas: "the UK and Europe, in person or online",
    heroImage: st("biz-hero", "An advisor meeting a client by a window overlooking the city"),
    gallery: [
      st("biz-team", "The advisory team in a planning meeting"), st("biz-review", "Advisors reviewing a client's figures together"),
      st("biz-office", "Glass-walled meeting rooms in the office"), st("biz-handshake", "A handshake across a meeting table"),
    ],
    services: [
      { title: "Cash-flow forecast", description: "A twelve-month forecast built from your own bank and sales records, with the three decisions that change it most.", price: "From £1,500", image: st("biz-analytics", "A laptop showing financial charts") },
      { title: "Tax calendar and filing", description: "Every deadline for the year in one calendar, returns prepared and filed, and a call before each payment is due.", price: "From £900", image: st("biz-papers", "Working through tax papers at a desk") },
      { title: "Growth planning days", description: "Two working days with your team on pricing, hiring or a new market. You leave with a costed plan and named owners.", price: "From £2,400", image: st("biz-workshop", "A strategy workshop with a client team") },
    ],
    faqs: [{ q: "How do engagements start?", a: "With a free 30-minute call to understand your goals, then a fixed-fee proposal." }, { q: "Do you work with businesses outside London?", a: "Yes. We work with clients across the UK and Europe, in person or online." }, { q: "How are fees agreed?", a: "Every engagement has a fixed fee agreed in writing before work begins." }],
    phone: "+44 20 7946 0123", email: "info@example.com", address: "1 Sample Street, Canary Wharf", mapQuery: "Canary Wharf, London", primaryGoal: "quote", quoteForm: true,
    hours: [{ days: "Monday – Friday", hours: "8:30 – 17:30" }],
  } },
  "b-localpro": { answers: {
    businessName: "Bright Plumbing & Repairs", tagline: "Fast, honest home repairs.", industry: "Home services", city: "Austin", country: "United States",
    description: "Plumbing, electrical and general home repairs across Austin. Call or message us for a visit.",
    about: "A small team of qualified technicians handling leaks, installations and repairs for homes and offices.",
    services: [{ title: "Leak repairs", description: "Taps, pipes, tanks and toilets fixed properly.", price: "From $90", image: st("trade-pipes", "New water pipes") }, { title: "Installations", description: "Water heaters, sinks, showers and pumps.", image: st("room-blue-kitchen", "A fitted kitchen") }, { title: "Electrical fixes", description: "Sockets, lighting and safe wiring checks.", image: st("trade-wires", "Electrical wiring") }],
    phone: "+1 512 555 0142", whatsapp: "+15125550142", whatsappFloat: true, primaryGoal: "whatsapp", serviceAreas: "Austin and Round Rock", heroImage: st("trade-electrician", "A technician at work"), gallery: [st("home-kitchen", "A finished kitchen"), st("make-tools", "Our tools")], address: "Sample Avenue, East Austin", mapQuery: "East Austin, Texas",
    hours: [{ days: "Mon – Sat", hours: "7:00 – 19:00" }],
  } },
  "b-savanna": { answers: {
    businessName: "Kijani Trails", tagline: "Small-group wildlife journeys, expertly guided.", industry: "Tours & safaris", city: "London", country: "United Kingdom",
    description: "Guided safaris, mountain treks and nights under the stars in the world's great parks, with local guides who know every track.",
    about: "Kijani Trails runs small-group trips that put local guides and communities first. Groups stay small, between two and eight travellers, so every trip feels personal and every sighting is yours to enjoy.",
    benefits: "Local, licensed guides\nGroups of 2–8 travellers\nTailor-made itineraries",
    heroImage: st("safari-hero", "A traveller watching elephants from a safari vehicle"),
    gallery: [
      st("safari-giraffe", "A giraffe browsing beside an acacia tree"), st("safari-lion", "A male lion resting"), st("safari-sunset-giraffe", "A giraffe silhouetted at sunset"),
      st("safari-zebra", "A zebra grazing"), st("safari-plains", "Sunset over open plains"), st("safari-dust", "A safari vehicle on a dusty game drive"),
    ],
    services: [
      { title: "Classic safari", description: "Five days across the northern parks in an open-roof vehicle with an expert guide.", price: "From $1,450", image: st("safari-drive", "Safari vehicle on the savanna") },
      { title: "Mountain treks", description: "Guided multi-day hikes with porters, cooks and camp crews.", price: "From $980", image: st("safari-trek", "A hiker on a mountain ridge") },
      { title: "Fly-camp nights", description: "Sleep out in the bush under a sky full of stars, with a private camp team.", price: "From $420", image: st("safari-camp", "A lit tent under the night sky") },
    ],
    email: "trips@example.com", whatsapp: "+447700900123", whatsappFloat: true, primaryGoal: "quote", quoteForm: true,
    faqs: [{ q: "How big are your groups?", a: "Between 2 and 8 travellers." }, { q: "Can you arrange airport transfers?", a: "Yes, on request when you book." }, { q: "When is the best time to travel?", a: "June to October for the dry season, but every month has something special. Ask us." }],
  } },
  "b-atelier": { answers: {
    businessName: "Form Studio", tagline: "Architecture and interiors with restraint.", industry: "Architecture", city: "Copenhagen", country: "Denmark",
    description: "Residential and small commercial projects designed for light, material and longevity.",
    about: "Form Studio is a small practice working on homes, studios and workplaces.",
    services: [{ title: "Residential architecture", description: "New homes and renovations from concept to completion.", image: st("city-yellow-facade", "") }, { title: "Interior design", description: "Material palettes, joinery and furniture.", image: st("home-tulip-table", "") }, { title: "Feasibility studies", description: "Site analysis, massing and budget guidance.", image: st("build-plans", "") }],
    heroImage: st("city-yellow-facade", "A yellow and white facade against a blue sky"), gallery: [st("home-minimal-living", "A living room"), st("room-minimal-studio", "A studio interior"), st("city-glass-dome", "A glass dome"), st("room-tall-windows", "Tall windows"), st("home-kitchen", "A kitchen"), st("biz-facade-bw", "A facade")], email: "studio@example.com", primaryGoal: "email",
  } },
  "b-pulse": { answers: {
    businessName: "Nimbus Digital", tagline: "Software products, shipped.", industry: "Software agency", city: "Singapore", country: "Singapore",
    description: "We design and build web apps, mobile apps and internal tools for ambitious teams.",
    about: "A senior team of designers and engineers delivering in small, predictable sprints.", heroImage: st("city-singapore-night", "Singapore at night"), gallery: [st("city-airport-hall", "A project in the field"), st("room-coworking", "The studio")],
    services: [{ title: "Product design", description: "Research, UX and interface design.", image: st("tech-flatlay-grey", "") }, { title: "Web & mobile apps", description: "Production-grade apps with modern stacks.", image: st("tech-marble-laptop", "") }, { title: "Cloud & DevOps", description: "Reliable infrastructure and CI/CD.", image: st("city-teal-bridge", "") }],
    email: "hello@example.com", primaryGoal: "quote", quoteForm: true,
  } },
  "b-harvest": { answers: {
    businessName: "Mama Rosa's Kitchen", tagline: "Home-style cooking, every day.", industry: "Restaurant", city: "Melbourne", country: "Australia",
    description: "Fresh seasonal dishes, cooked daily. Eat in, take away or order for events.",
    about: "A family kitchen serving the dishes we grew up with.",
    services: [{ title: "Hand-made pappardelle", description: "Slow-cooked beef ragù and parmesan.", price: "A$26" }, { title: "Wood-fired margherita", description: "San Marzano tomato, fior di latte and basil.", price: "A$22" }, { title: "Tiramisu", description: "Made fresh every morning.", price: "A$12" }, { title: "Event catering", description: "Trays for 20–200 guests.", price: "On request" }],
    phone: "+61 3 5550 1234", address: "Sample Street, Fitzroy", mapQuery: "Fitzroy, Melbourne", primaryGoal: "call",
    hours: [{ days: "Mon – Fri", hours: "11:00 – 21:00" }, { days: "Sat – Sun", hours: "12:00 – 22:00" }], gallery: [st("food-restaurant-table", "A table at lunch"), st("food-pasta-jar", "Dried pasta"), st("food-fresh-pasta", "Fresh pasta")], heroImage: st("food-pasta-bowl", "A bowl of fresh pasta"),
  } },
  // ─── e-commerce ───
  "e-maison": {
    answers: { storeName: "Maison Nia", tagline: "Dresses and separates, cut and sewn in our Paris studio.", industry: "Womenswear", description: "Natural fabrics, small runs and free alterations for thirty days after you buy.", about: "Maison Nia is a studio of four people above a courtyard in Paris. We draw, cut and sew every garment in the same room, in runs of thirty or fewer.\n\nWe buy the ends of natural fabric rolls that larger houses no longer need. That is why some colours appear once and don't come back.\n\nIf a seam, a hem or a strap isn't right, bring it in or send it back within thirty days. We'll alter it without charge.", faqs: [{ q: "How do I choose a size?", a: "Each product page gives the garment's measurements. If you're between sizes, take the larger one and we'll alter it free within thirty days." }, { q: "Will a sold-out piece be made again?", a: "Only if we find the same fabric. Message us and we'll tell you honestly whether it's likely." }, { q: "Can I try things on first?", a: "Yes. Choose studio pickup, try everything on when you collect, and leave whatever doesn't suit you." }], currency: "EUR", country: "France", city: "Paris", whatsapp: "+33199000001", email: "shop@example.com", heroImage: st("fashion-hero", "Two women in floral dresses holding a hydrangea"), gallery: [st("fashion-atelier", "Inside the atelier, among rails of clothing")], promoBanner: "Free studio pickup in Paris", store: STORE_BASE("EUR", "Tracked delivery", 600, "Studio pickup") },
    collections: ["Dresses", "Tops & jackets", "Accessories"],
    products: [
      { title: "Floral wrap dress", price: 68, description: "A relaxed wrap dress in printed cotton with a tie waist and flutter sleeves.", collection: "Dresses", option1: { name: "Size", values: ["S", "M", "L"] }, option2: { name: "Colour", values: ["Navy", "Blush"] }, stock: 4, featured: true, image: "fashion-floral-dress" },
      { title: "Black slip dress", price: 54, compareAt: 64, description: "A bias-cut slip dress that layers easily, day to night.", collection: "Dresses", option1: { name: "Size", values: ["S", "M", "L"] }, stock: 6, featured: true, image: "fashion-slip-dress" },
      { title: "Olive utility jacket", price: 89, description: "Structured cotton twill with a high collar and tonal buttons.", collection: "Tops & jackets", option1: { name: "Size", values: ["S", "M", "L"] }, stock: 5, featured: true, image: "fashion-olive-jacket" },
      { title: "Cream lace blouse", price: 42, description: "Soft lace sleeves and a relaxed body in natural cream.", collection: "Tops & jackets", option1: { name: "Size", values: ["S", "M", "L"] }, stock: 8, featured: true, image: "fashion-lace-blouse" },
      { title: "Tie-neck camisole", price: 32, description: "A fluid camisole with a ribbon tie at the neck.", collection: "Tops & jackets", option1: { name: "Size", values: ["S", "M", "L"] }, stock: 0, image: "fashion-tie-top" },
      { title: "Leather weekender", price: 120, description: "Full-grain leather holdall with brass hardware and a shoulder strap.", collection: "Accessories", stock: 3, featured: true, image: "fashion-weekender" },
      { title: "Canvas mini backpack", price: 46, description: "A compact everyday backpack with a drawstring top.", collection: "Accessories", stock: 7, image: "fashion-backpack" },
      { title: "Spiral brass earrings", price: 18, description: "Hand-formed brass spirals on hypoallergenic hooks.", collection: "Accessories", stock: 12, featured: true, image: "fashion-earrings" },
    ] },
  "e-volt": {
    answers: { heroImage: st("tech-headphones-dark", "Black headphones in low light"), storeName: "Voltline", tagline: "Gadgets that just work.", industry: "Electronics", description: "Audio, wearables and desk gear with a two-year warranty.", about: "Voltline tests every product for a month before it goes on sale, and stocks only what passes. Every item carries a two-year warranty, handled by our own support team in San Francisco.", faqs: [{ q: "What does the warranty cover?", a: "Faults in materials and workmanship for two years from delivery. We repair or replace the item." }, { q: "How fast is shipping?", a: "Orders placed before 2 pm ship the same day." }], currency: "USD", country: "United States", city: "San Francisco", whatsapp: "+14155550123", store: STORE_BASE("USD", "Standard shipping", 500, "Store pickup") },
    collections: ["Audio", "Wearables", "Desk"],
    products: [
      { title: "Wireless earbuds", price: 49, description: "Noise reduction and a 24-hour battery with the case.", collection: "Audio", option1: { name: "Colour", values: ["Mint", "White"] }, stock: 10, featured: true, image: "tech-earbuds-pastel" },
      { title: "Smartwatch S2", price: 129, description: "Heart rate, sleep and four days between charges.", collection: "Wearables", stock: 15, featured: true, image: "tech-smartwatch" },
      { title: "Bluetooth speaker", price: 39, description: "Splash-proof speaker with 12 hours of playtime.", collection: "Audio", stock: 3, featured: true, image: "tech-speaker-black" },
      { title: "Studio headphones", price: 89, description: "Closed-back headphones with soft, replaceable pads.", collection: "Audio", stock: 9, featured: true, image: "tech-headphones-dark" },
      { title: "Desk speakers, pair", price: 74, description: "Two small speakers that run from one USB-C port.", collection: "Desk", stock: 20, image: "tech-speakers-twin" },
    ] },
  "e-fresh": {
    answers: { heroImage: st("food-veg-board", "Fresh vegetables on a board"), storeName: "Field & Basket", tagline: "Farm-fresh groceries to your door.", industry: "Groceries", description: "Vegetables, bread and pantry staples from independent farms.", about: "Field & Basket buys directly from twelve independent farms within 80 miles of London. We pack orders the morning they are delivered, so produce is usually picked the day before.", faqs: [{ q: "When do you deliver?", a: "Every day except Sunday, between 8 am and 8 pm." }, { q: "What if something is not fresh?", a: "Tell us within 24 hours and we will refund or replace it." }], currency: "GBP", country: "United Kingdom", city: "London", whatsapp: "+447700900456", promoBanner: "Free delivery on orders over £40", store: STORE_BASE("GBP", "Same-day delivery", 399, "Market stall pickup") },
    collections: ["Vegetables", "Bakery", "Pantry"],
    products: [
      { title: "Seasonal veg box", price: 18, description: "A week of seasonal vegetables for two.", collection: "Vegetables", stock: 20, featured: true, image: "food-market-crates" },
      { title: "Farmhouse loaf", price: 4.5, description: "Slow-proved and baked the morning it is delivered.", collection: "Bakery", stock: 30, featured: true, image: "food-braided-loaf" },
      { title: "Fresh pasta, 500g", price: 5.5, description: "Rolled daily with free-range eggs.", collection: "Pantry", stock: 25, featured: true, image: "food-fresh-pasta" },
      { title: "Garden greens and herbs", price: 3.2, description: "Picked the day before, washed and ready.", collection: "Vegetables", stock: 14, featured: true, image: "food-veg-board" },
      { title: "Seeded bagels, 4 pack", price: 4, description: "Boiled, seeded and baked.", collection: "Bakery", stock: 40, image: "food-bagels" },
      { title: "Oat cookies, 6 pack", price: 6, description: "Made with rolled oats and dark chocolate.", collection: "Bakery", stock: 2, image: "food-cookies" },
    ] },
  "e-lumiere": {
    answers: { heroImage: st("beauty-serum-portrait", "A woman applying face oil"), storeName: "Lumière Botanics", tagline: "Gentle skincare from botanical oils.", industry: "Skincare", description: "Small-batch skincare made with shea, marula and baobab.", about: "Lumière Botanics makes face and body care in small batches in Sydney. Every formula uses cold-pressed plant oils, and every batch is dated so you know how fresh it is.", faqs: [{ q: "Are your products suitable for sensitive skin?", a: "Most are fragrance-free. Each product page lists every ingredient." }, { q: "How long do products last?", a: "Twelve months unopened, six months once opened." }], currency: "USD", country: "Australia", city: "Sydney", store: STORE_BASE("USD", "Courier delivery", 600, "Studio collection") },
    collections: ["Face", "Body"],
    products: [
      { title: "Marula face oil", price: 28, description: "Lightweight daily face oil.", collection: "Face", stock: 12, featured: true, image: "beauty-dropper-tan" },
      { title: "Shea body butter", price: 22, description: "Rich whipped shea butter.", collection: "Body", option1: { name: "Size", values: ["100ml", "250ml"] }, stock: 10, featured: true, image: "beauty-cream-jar" },
      { title: "Baobab cleansing bars", price: 24, description: "Three bars that melt away make-up and SPF.", collection: "Body", stock: 7, featured: true, image: "beauty-soap-bars" },
    ] },
  "e-craft": {
    answers: { heroImage: st("make-potter", "A potter shaping clay on a wheel"), storeName: "Hearth & Hand", tagline: "Handmade by artisans, made to last.", industry: "Handmade goods", description: "Ceramics, textiles and candles from artisan cooperatives.", about: "Hearth & Hand sells work from five craft cooperatives: two weave, two throw pots and one pours candles. The maker's name is on the label of every piece.\n\nWe order in the quantities a workshop can make in a month, pay when the order is placed, and don't ask for discounts. When something sells out, the next batch is usually four to six weeks away.", faqs: [{ q: "Can I wash the ceramics in a dishwasher?", a: "Yes. The glazes are food safe and dishwasher safe. Avoid sudden changes of temperature." }, { q: "Why does my mug look different from the photo?", a: "Each one is thrown and glazed by hand, so the shape and tone vary a little." }], currency: "USD", country: "Canada", city: "Vancouver", store: STORE_BASE("USD", "Courier delivery", 800, "Workshop pickup") },
    collections: ["Ceramics", "Textiles", "Candles"],
    products: [
      { title: "Speckled stoneware mug", price: 16, description: "Wheel-thrown mug, food safe glaze.", collection: "Ceramics", stock: 14, featured: true, image: "make-mug-shelf" },
      { title: "Woven cushion pair", price: 35, description: "Two cushions with hand-knitted covers.", collection: "Textiles", stock: 6, featured: true, image: "home-cushions" },
      { title: "Candle in a tin", price: 19, description: "Soy wax with a cotton wick, poured by hand.", collection: "Candles", stock: 5, featured: true, image: "make-candle-tin" },
      { title: "Serving bowl", price: 38, description: "Large hand-glazed serving bowl.", collection: "Ceramics", stock: 3, featured: true, image: "make-ceramics-shelf" },
    ] },
  "e-concrete": {
    answers: { heroImage: st("street-hoodie-camera", "A photographer in a hoodie"), storeName: "CONCRETE", tagline: "Streetwear from the block.", industry: "Streetwear", description: "Heavyweight hoodies, headwear and shoes.", about: "CONCRETE makes heavyweight hoodies and headwear in small runs in Los Angeles. Each drop is made once and not restocked.", faqs: [{ q: "How do your hoodies fit?", a: "Boxy and slightly cropped. Take your usual size for the intended fit." }, { q: "Will a sold-out drop come back?", a: "No. Each design is made once." }], currency: "USD", country: "United States", city: "Los Angeles", store: STORE_BASE("USD", "Standard shipping", 500, "Pickup") },
    collections: ["Hoodies", "Headwear", "Shoes"],
    products: [
      { title: "Heavyweight hoodie", price: 65, description: "450gsm brushed fleece, oversized hood.", collection: "Hoodies", option1: { name: "Size", values: ["S", "M", "L", "XL"] }, option2: { name: "Colour", values: ["Grey", "Black"] }, stock: 6, featured: true, image: "street-grey-hoodie" },
      { title: "Block zip hoodie", price: 72, description: "Full zip, boxy fit and a printed star.", collection: "Hoodies", option1: { name: "Size", values: ["M", "L", "XL"] }, stock: 4, featured: true, image: "street-hoodie-sitting" },
      { title: "Ribbed beanie", price: 25, description: "Heavy rib knit with a deep cuff.", collection: "Headwear", stock: 9, featured: true, image: "men-beanie" },
      { title: "Suede high-top", price: 98, description: "Two-tone suede on a vulcanised sole.", collection: "Shoes", option1: { name: "Size", values: ["41", "42", "43", "44"] }, stock: 7, featured: true, image: "shoe-green-hightops" },
    ] },
  ...STORE_PERSONAS,
  ...SITE_PERSONAS,
  ...PERSONAL_PERSONAS,
  ...BUSINESS_PERSONAS,
  ...PREMIUM_PERSONAS,
  ...BUSINESS4_PERSONAS,
  ...STORE2_PERSONAS,
  ...STORE3_PERSONAS,
  ...SCENE_PERSONAS,
  ...SCENE_BUSINESS_PERSONAS,
  ...SCENE_STORE_PERSONAS,
};

/** Expand a demo product list into ProductViews (for template previews rendered in memory). */
export function demoProductViews(persona: Persona, currency: string): { products: ProductView[]; collections: CollectionView[] } {
  const collections: CollectionView[] = (persona.collections ?? []).map((name, i) => ({ id: `c${i}`, name, handle: slugify(name), description: "" }));
  const minor = (v: number) => (["UGX", "JPY", "RWF", "KRW"].includes(currency) ? Math.round(v) : Math.round(v * 100));
  const products: ProductView[] = (persona.products ?? []).map((p, i) => {
    const o1 = p.option1?.values ?? [null];
    const o2 = p.option2?.values ?? [null];
    const variants = o1.flatMap((a) => o2.map((b) => ({ a, b })));
    const stock = p.stock ?? 5;
    return {
      id: `p${i}`, title: p.title, handle: slugify(p.title), description: p.description,
      priceMinor: minor(p.price), compareAtMinor: p.compareAt ? minor(p.compareAt) : null, currency,
      images: p.image ? [st(p.image, p.title), ...(p.images ?? []).map((n, k) => st(n, `${p.title}, view ${k + 2}`))] : [art(`${p.title}-img`, p.title)], tags: (p.tags ?? "").split(",").map((t) => t.trim()).filter(Boolean),
      collections: [slugify(p.collection)], featured: !!p.featured, productType: p.digital ? "digital" : "physical",
      option1Name: p.option1?.name ?? null, option2Name: p.option2?.name ?? null, maxPerOrder: 10, createdAt: i,
      variants: variants.map((v, j) => ({
        id: `p${i}v${j}`, title: [v.a, v.b].filter(Boolean).join(" / ") || "Default", option1: v.a, option2: v.b,
        priceMinor: minor(p.price), available: stock > 0, stock, backorder: false,
      })),
    };
  });
  return { products, collections };
}

/** The three publicly linked demo sites (one per paid product). */
export const PUBLIC_DEMOS = [
  { slug: "demo-portfolio", templateId: "p-lens", type: "personal" as const, name: "Demo: Amina Yusuf photography" },
  { slug: "demo-business", templateId: "b-meridian", type: "business" as const, name: "Demo: Kingsway Advisory" },
  { slug: "demo-store", templateId: "e-maison", type: "ecommerce" as const, name: "Demo: Maison Nia store" },
];
