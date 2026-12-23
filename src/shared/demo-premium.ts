import type { ImageRef } from "./schema";
import type { Persona } from "./demo";

// Fictional people for the premium personal templates, built from profession kits so every
// template is a complete site (home, experience and contact pages) with real CC0 photos.

const st = (name: string, alt: string): ImageRef => ({ stock: name, alt, caption: "" });
const job = (title: string, role: string, period: string, description: string, image: ImageRef, tags = "") => ({ title, role, period, description, images: [image], tags });

export type Kit = { projects: ReturnType<typeof job>[]; experience: { role: string; org: string; period: string; description?: string }[]; skills: string; gallery?: ImageRef[] };

export const PERSONAL_KITS: Record<string, Kit> = {
  design: {
    projects: [
      job("Booking app redesign", "Lead designer", "2025", "Cut the booking flow from nine steps to four.", st("tech-marble-laptop", "A laptop on marble"), "Product, Mobile"),
      job("Identity for a coffee roaster", "Designer", "2024", "Name, logo and packaging for a new roastery.", st("coffee-pourover", "Coffee being poured"), "Brand"),
      job("Museum guide", "Design lead", "2023", "A pocket guide that works without a signal.", st("city-museum-stair", "A museum staircase"), "Culture"),
    ],
    experience: [{ role: "Senior designer", org: "Product studio (fictional)", period: "2021 — now" }, { role: "Designer", org: "Agency (fictional)", period: "2016 — 2021" }],
    skills: "Product design, Brand identity, Prototyping, Design systems, Workshops",
  },
  engineer: {
    projects: [
      job("Payments dashboard", "Engineer", "2025", "Orders, refunds and payouts in one place.", st("biz-analytics", "Charts on a laptop"), "TypeScript, PostgreSQL"),
      job("Delivery tracking", "Tech lead", "2024", "Live tracking for 3,000 daily deliveries.", st("city-night-corner", "City traffic at night"), "Go, Maps"),
      job("Open-source form library", "Maintainer", "2023", "Accessible forms for React apps.", st("tech-gear-flatlay", "Camera gear laid out"), "Open source"),
    ],
    experience: [{ role: "Senior engineer", org: "Logistics company (fictional)", period: "2021 — now" }, { role: "Engineer", org: "Fintech startup (fictional)", period: "2017 — 2021" }],
    skills: "TypeScript, Go, PostgreSQL, React, System design",
  },
  writer: {
    projects: [
      job("A book about small habits", "Author", "2025", "Twelve essays on doing a little every day.", st("obj-reading-list", "A small stack of books"), "Book"),
      job("Weekly letter", "Writer", "Weekly", "One practical idea every Sunday.", st("obj-pencil-coffee", "Coffee and a pencil"), "Newsletter"),
      job("Magazine features", "Writer", "2024", "Long reads on food and work.", st("obj-book-alley", "An alley of books"), "Features"),
    ],
    experience: [{ role: "Writer", org: "Independent", period: "2019 — now" }, { role: "Editor", org: "Magazine (fictional)", period: "2013 — 2019" }],
    skills: "Writing, Editing, Interviews, Newsletters, Workshops",
  },
  photo: {
    projects: [
      job("Lake communities", "Photographer", "2025", "A year with fishing families.", st("photo-fisherman-gold", "Fisherman at golden hour"), "Documentary"),
      job("Portraits of makers", "Photographer", "2024", "Artists photographed where they work.", st("photo-street-artist", "A street artist"), "Portraits"),
      job("Coastline", "Photographer", "2023", "Sea and light along the coast.", st("photo-sea", "The sea"), "Landscape"),
    ],
    experience: [{ role: "Photographer", org: "Independent", period: "2016 — now" }],
    skills: "Portraits, Documentary, Editorial, Film, Retouching",
    gallery: [st("photo-portrait-smile", "Portrait"), st("photo-teal-lake", "Lake"), st("photo-misty-mountains", "Mountains"), st("photo-elder", "Elder"), st("photo-boat", "Boat"), st("photo-kayak", "Kayak")],
  },
  speaker: {
    projects: [
      job("Keynote: leading change", "Speaker", "2025", "A 40-minute talk for leadership teams.", st("pro-speaker-man", "On stage"), "Keynote"),
      job("Strategy workshops", "Facilitator", "2025", "Half-day sessions for boards.", st("biz-boardroom", "A boardroom"), "Workshop"),
      job("Podcast series", "Host", "Weekly", "Conversations with founders.", st("tech-turntable", "A turntable"), "Podcast"),
    ],
    experience: [{ role: "Strategist and speaker", org: "Independent", period: "2018 — now" }, { role: "Head of strategy", org: "Agency (fictional)", period: "2011 — 2018" }],
    skills: "Strategy, Keynotes, Workshops, Brand, Podcasting",
  },
};

/** More work for the same professions, so two templates side by side never show the same three pictures. */
const w = (title: string, role: string, period: string, description: string, photo: string, alt: string, tag: string) => job(title, role, period, description, st(photo, alt), tag);
const MORE_WORK: Record<string, Record<string, ReturnType<typeof job>[]>> = {
  photo: {
    style: [
      job("Garden season", "Photographer", "2025", "A summer story in lace and linen.", st("fashion-lace-blouse", "A woman in a lace blouse"), "Editorial"),
      job("White terrace", "Photographer", "2025", "Slip dresses in late light.", st("fashion-slip-dress", "A woman in a slip dress"), "Campaign"),
      job("Olive", "Photographer", "2024", "Portraits for a small outerwear label.", st("fashion-olive-jacket", "A woman in an olive jacket"), "Lookbook"),
    ],
  },
  design: {
    brand: [w("Candle maker identity", "Brand designer", "2025", "Name, labels and tins for a small workshop.", "make-candle-tin", "A candle in a tin", "Packaging"), w("Wine bar menus and signs", "Designer", "2024", "Menus, window lettering and coasters.", "drink-wine-bar", "A wine bar", "Identity"), w("Hotel wayfinding", "Lead designer", "2023", "Signs that guests can follow without asking.", "stay-lobby", "A hotel lobby", "Signage")],
    product: [w("Smartwatch app", "Lead designer", "2025", "Three taps for everything you do daily.", "tech-smartwatch", "A smartwatch", "Product, Wearables"), w("Headphone launch", "Designer", "2024", "Packaging and launch pages.", "tech-headphones-wood", "Headphones on wood", "Launch"), w("City cycling app", "Product designer", "2023", "Quieter routes, chosen by people who ride them.", "sport-cyclists-city", "Cyclists in a city", "Mobile")],
    fashion: [w("Autumn collection", "Designer", "2025", "Twelve looks, from first fitting to final show.", "fashion-atelier", "A fashion atelier", "Collection"), w("Boutique interior", "Art director", "2024", "Rails, lighting and window displays.", "fashion-boutique-rails", "Clothes on rails", "Retail"), w("Cloth archive", "Designer", "2023", "Two hundred tweeds, catalogued by hand.", "men-tweed-cloth", "Tweed cloth", "Textiles")],
    objects: [w("Bentwood chair", "Designer", "2025", "One curve, four joints and no screws.", "home-wood-chair", "A wooden chair", "Furniture"), w("Square pendant", "Designer", "2024", "A light for long tables.", "home-square-pendant", "A square pendant light", "Lighting"), w("Stoneware range", "Maker", "2023", "Everyday bowls, glazed in small batches.", "make-ceramics-shelf", "Ceramics on a shelf", "Ceramics")],
    print: [w("Exhibition catalogue", "Book designer", "2025", "A 300-page record of a travelling show.", "obj-book-pages", "Pages of a book", "Books"), w("Festival posters", "Illustrator", "2024", "Six posters drawn by hand.", "work-drawing", "A drawing in progress", "Posters"), w("Stationery range", "Designer", "2023", "Paper, envelopes and a good pen.", "paper-fountain-pen", "A fountain pen on paper", "Print")],
  },
  engineer: {
    field: [w("Solar monitoring", "Lead engineer", "2025", "Live output and fault alerts for 40 sites.", "solar-field", "Solar panels in a field", "Go, IoT"), w("Greenhouse sensors", "Engineer", "2024", "Water and heat, adjusted every ten minutes.", "farm-greenhouse", "A greenhouse", "Embedded"), w("Clinic records", "Engineer", "2023", "Patient notes that open without a connection.", "health-notes", "A doctor writing notes", "PostgreSQL, Offline")],
    sound: [w("Studio session tool", "Engineer", "2025", "Recordings, takes and notes in one timeline.", "tech-studio-desk", "A studio desk", "TypeScript, Audio"), w("Lens control app", "Engineer", "2024", "Focus and exposure from a phone.", "tech-lens-dial", "A lens dial", "Bluetooth"), w("Speaker firmware", "Maintainer", "2023", "Room correction for small speakers.", "tech-speaker-ceramic", "A ceramic speaker", "C, DSP")],
    tools: [w("Bike courier routing", "Tech lead", "2025", "Shorter rides and fewer missed drops.", "sport-bike-wall", "A bicycle against a wall", "Go, Maps"), w("Team planner", "Engineer", "2024", "A weekly plan that fits on one screen.", "paper-planner", "A paper planner", "React"), w("Review desk", "Engineer", "2023", "Comments, versions and sign-off for contracts.", "biz-review", "People reviewing papers", "TypeScript")],
  },
  writer: {
    travel: [w("Notes from the road", "Author", "2025", "Eleven journeys made without flying.", "paper-travel-journal", "A travel journal", "Book"), w("Letters from the lake", "Writer", "Monthly", "One letter from the same shore each month.", "photo-boat", "A boat on still water", "Letters"), w("A year in the hills", "Writer", "2024", "Four seasons above the fog line.", "photo-misty-mountains", "Mountains in mist", "Features")],
    food: [w("The baker's year", "Author", "2025", "Twelve months in one small bakery.", "food-braided-loaf", "A braided loaf", "Book"), w("Coffee, slowly", "Writer", "Weekly", "Short letters about good cups.", "coffee-pourover", "Pour-over coffee", "Newsletter"), w("Market mornings", "Writer", "2024", "Long reads from five city markets.", "food-market-crates", "Crates at a market", "Features")],
  },
  speaker: {
    teams: [w("Team offsite programme", "Facilitator", "2025", "Two days that end with one shared plan.", "biz-team", "A team planning together", "Workshop"), w("Strategy in a day", "Facilitator", "2025", "A full-day session for leadership teams.", "biz-workshop", "A workshop", "Strategy"), w("The Monday show", "Host", "Weekly", "Twenty minutes with someone who builds things.", "tech-headphones-dark", "Headphones", "Podcast")],
    launch: [w("Boutique relaunch", "Campaign lead", "2025", "Windows, email and opening night.", "fashion-boutique-rails", "Clothes on rails", "Retail"), w("Restaurant opening", "Campaign lead", "2024", "Fully booked for its first month.", "drink-wine-bar", "A wine bar", "Hospitality"), w("Rooftop season", "Creative lead", "2023", "One idea carried across a whole summer.", "stay-rooftop", "A rooftop terrace", "Campaign")],
    food: [w("Fresh pasta, start to finish", "Director", "2025", "A short film with one cook and one table.", "food-fresh-pasta", "Fresh pasta", "Film"), w("Market stories", "Host", "Weekly", "The people behind the stalls.", "food-market-crates", "Crates at a market", "Series"), w("Three days by the pool", "Director", "2024", "A travel film for a small resort.", "stay-pool", "A hotel pool", "Travel")],
  },
};
/** Which work suits whom. Everyone else keeps their profession's first set. */
const WORK_FOR: Record<string, string> = {
  "p-desktop": "fashion", "p-portrait": "fashion", "p-monogram": "fashion", "p-editorial": "product", "p-globe": "brand", "p-fruit": "brand", "p-services": "brand", "p-wordmark": "print", "p-scatter": "print",
  "p-maker": "objects", "p-twotone": "objects", "p-uppercase": "objects", "p-initials": "product", "p-lockscreen": "product", "p-levels": "product", "p-violet": "print", "p-outline": "brand", "p-note": "product", "p-quietnav": "objects", "p-column": "product",
  "p-weight": "field", "p-triple": "sound", "p-island": "sound", "p-sidebar": "tools", "p-resume": "tools", "p-dashboard": "tools", "p-datelist": "sound", "p-desk": "field", "p-fullbleed": "field",
  "p-airy": "travel", "p-storyteller": "food", "p-blog": "food", "p-planet": "travel", "p-behind": "food", "p-ticker": "teams", "p-podcast": "teams", "p-tripane": "launch",
  "p3d-sway": "style", "p3d-orbit": "brand", "p3d-loop": "product", "p3d-gyro": "field", "p3d-blocks": "product", "p3d-contour": "travel", "p3d-prism": "launch", "p3d-iris": "brand", "p3d-mercury": "objects", "p3d-nudge": "sound", "p3d-current": "tools", "p3d-ribbon": "teams",
};
export const workFor = (id: string, kit: string): Kit["projects"] => MORE_WORK[kit]?.[WORK_FOR[id] ?? ""] ?? PERSONAL_KITS[kit].projects;

type Row = [id: string, name: string, title: string, location: string, tagline: string, bio: string, headshot: string, kit: keyof typeof PERSONAL_KITS];

const ROWS: Row[] = [
  ["p-desktop", "Femi Adewale", "Art director", "Ibadan", "Art direction for record labels, fashion and film.", "I art-direct campaigns and album artwork, and I keep my CV one click away.", "pro-young-man", "design"],
  ["p-retro", "Marta Novak", "Builder", "Ljubljana", "I build small tools and write about how they work.", "Developer building small, useful tools for other developers.", "pro-glasses-woman", "engineer"],
  ["p-globe", "Rafael Duarte", "Growth designer", "Porto Alegre", "Brand, product and growth design for companies selling across borders.", "I help companies grow in new markets with clear brands and simple products.", "pro-consultant-man", "design"],
  ["p-planet", "Astrid Holm", "Builder and writer", "Aarhus", "I make small things for the internet and write about them.", "Builder and writer working on tools for people who write.", "pro-coast-woman", "writer"],
  ["p-behind", "Leah Bouchard", "Content creator", "Montreal", "Videos and stories about food, travel and small businesses.", "I make short films about food and the people who make it.", "pro-smile-woman", "speaker"],
  ["p-portrait", "Carla Benedetti", "Costume designer", "Turin", "Costume design for theatre, film and opera.", "Costume designer with twenty productions across Europe.", "pro-city-woman", "design"],
  ["p-scatter", "Hugo Lefèvre", "Designer", "Nantes", "Design for books, posters and exhibitions.", "Graphic designer working with publishers and museums.", "", "design"],
  ["p-lockscreen", "Noor Haddad", "App designer", "Beirut", "I design apps people open every day.", "Mobile designer for banking, travel and health apps.", "pro-pinkhair-woman", "design"],
  ["p-levels", "Andrés Molina", "Designer", "Medellín", "Ten years of design, one level at a time.", "Product and game designer.", "pro-young-man", "design"],
  ["p-fruit", "Ben Carver", "Designer", "Denver", "Bright, friendly design for brands people like.", "Designer and illustrator for food and drink brands.", "pro-coffee-man", "design"],
  ["p-weight", "Chidi Nwosu", "Engineer", "Enugu", "I build reliable systems for payments and logistics.", "Backend engineer with nine years in payments.", "pro-blazer-laptop-man", "engineer"],
  ["p-stickies", "Kaisa Mets", "Product thinker", "Tartu", "Product strategy, research and a lot of sticky notes.", "Product manager helping teams decide what to build.", "pro-window-woman", "speaker"],
  ["p-initials", "Daniel Ho", "Senior product designer", "Taipei", "Product design for travel and finance.", "Senior designer working across Hong Kong and London.", "", "design"],
  ["p-ticker", "Owen Pryce", "Strategist & speaker", "Cardiff", "Strategy talks and workshops for brands that want to stay relevant.", "Strategist, speaker and podcast host.", "pro-red-sweater-man", "speaker"],
  ["p-clients", "Joost Verbeek", "Web developer", "Rotterdam", "Websites for architects, galleries and studios.", "Independent web developer building fast, accessible sites.", "", "engineer"],
  ["p-storyteller", "Abena Owusu", "Brand storyteller", "Bristol", "Stories that make people remember your brand.", "I write brand stories, scripts and launch campaigns.", "pro-fence-woman", "writer"],
  ["p-swiss", "Lukas Brunner", "Interface designer", "Basel", "Interfaces that are calm, clear and easy to use.", "Brand and interface designer working with software and design studios. I care about grids, type and small details.", "", "design"],
  ["p-sidebar", "Elif Aydın", "Design engineer", "Izmir", "I design and build interfaces.", "Design engineer working between Figma and code.", "pro-coast-woman", "engineer"],
  ["p-outline", "Adjoa Frimpong", "Design leader", "Accra", "Eighteen years leading design for banks, telecoms and retail.", "Design director building teams across Africa and Europe.", "pro-portrait-woman-head", "design"],
  ["p-wordmark", "Nate Holm", "Designer", "Seattle", "Design for brands, books and the web.", "Independent designer.", "", "design"],
  ["p-monogram", "Kelechi Eze", "Designer", "Port Harcourt", "Considered identities for hospitality and fashion.", "Designer working on identities for hotels, restaurants and labels.", "", "design"],
  ["p-uppercase", "Rohan Mehta", "Designer & maker", "Pune", "Designer and maker", "I design products and build them.", "", "design"],
  ["p-datelist", "Cian Byrne", "Designer & engineer", "Galway", "Selected work, newest first.", "Designer and engineer.", "", "engineer"],
  ["p-tripane", "Efua Mensah", "Digital marketing strategist", "Takoradi", "Marketing plans that small businesses can actually follow.", "I help small businesses plan their marketing and stick to it.", "pro-smile-woman", "speaker"],
  ["p-avatar", "Yaw Darko", "Engineer & writer", "Cape Coast", "Engineer writing about building software in West Africa.", "Software engineer and writer.", "pro-young-man", "writer"],
  ["p-resume", "Arvind Rao", "Founder & developer", "Hyderabad", "Developer and founder of a small web studio.", "Fifteen years building websites and web apps for clients in Asia and Europe.", "pro-laptop-man", "engineer"],
  ["p-centeravatar", "Tobi Adeyinka", "Founding product designer", "Abeokuta", "Founding designer for early-stage startups.", "I join startups early and design the first versions of their products.", "pro-advisor-man", "design"],
  ["p-desk", "Moussa Diallo", "Full-stack engineer", "Saint-Louis", "I build web apps from database to button.", "Full-stack engineer working with small teams.", "obj-journal", "engineer"],
  ["p-editorial", "Jonas Keller", "Growth designer", "Leipzig", "Design that helps products grow.", "Growth designer for subscription products.", "fashion-street", "design"],
  ["p-maker", "Simran Gill", "Maker & consultant", "Calgary", "Furniture, prototypes and advice for people starting to make things.", "Maker and product consultant.", "make-bench", "design"],
  ["p-triple", "Erik Sand", "Maker", "Gothenburg", "I try it. I make it. I write it up.", "Maker and tester of hardware and software.", "pro-coffee-man", "engineer"],
  ["p-mockups", "Pranav Iyer", "Mobile engineer", "Bengaluru", "Mobile apps that feel fast and simple.", "Mobile engineer building iOS and Android apps.", "", "engineer"],
  ["p-airy", "Wen Jiahui", "Writer & artist", "Hangzhou", "Writing, drawing and slow work.", "Writer and artist.", "", "writer"],
  ["p-podcast", "Leo Navarro", "Podcast host", "San Diego", "A weekly show about people who build things.", "Host of a weekly interview podcast.", "pro-red-sweater-man", "speaker"],
  ["p-photogrid", "Ruth Okonkwo", "Portrait photographer", "Winnipeg", "Portraits, film and stills.", "Portrait photographer.", "", "photo"],
  ["p-calm", "Paolo Greco", "Product designer", "Bari", "Calm software for busy people.", "Product designer working on productivity tools.", "pro-coffee-man", "design"],
  ["p-quietnav", "Thandi Nkosi", "Product designer", "Durban", "I design products that respect people's time.", "Product designer.", "", "design"],
  ["p-column", "Saruul Bat", "Product designer", "Almaty", "Product design for health and education.", "Product designer working on health and education products.", "pro-desk-woman", "design"],
  ["p-faintgrid", "Ifeoma Obi", "Product designer", "Owerri", "Product designer who writes things down.", "I design products for fintech and education, and I document everything.", "", "design"],
  ["p-twotone", "Mei Tan", "Spatial product designer", "Penang", "Designing products for spaces and the people in them.", "Product designer working on spatial and physical interfaces.", "", "design"],
  ["p-note", "Bisi Ogun", "Product designer", "Ilorin", "I turn messy problems into products people enjoy.", "Product designer.", "", "design"],
  ["p-fullbleed", "Tamás Kiss", "Product designer & engineer", "Debrecen", "Product designer and engineer.", "I design and build products.", "pro-older-man", "engineer"],
  ["p-chat", "Can Demir", "Product manager", "Bursa", "Product manager who likes to talk to customers.", "I run discovery and delivery for software teams.", "", "speaker"],
  ["p-dashboard", "Tom Ashby", "Product manager", "Sheffield", "Product, operations and the numbers in between.", "Product manager for operations software.", "photo-teal-lake", "engineer"],
  ["p-profile", "Aisyah Rahim", "Senior product designer", "Johor Bahru", "Senior product designer.", "Product designer for banking and e-commerce.", "pro-reader-woman", "design"],
  ["p-services", "Greta Vogel", "Visual designer", "Bremen", "Brand and visual design that people remember.", "Visual designer for brands and campaigns.", "", "design"],
  ["p-blog", "Walter Simms", "Writer & web designer", "Philadelphia", "Notes on making websites that last.", "Writer, designer and editor.", "", "writer"],
  ["p-island", "Iker Salas", "Game & web maker", "Guadalajara", "Small worlds you can explore.", "I make small games and interactive websites.", "home-white-room", "engineer"],
  ["p-violet", "Zhou Ning", "Designer & builder", "Chengdu", "I design and build tools for creative people.", "Designer and builder.", "", "design"],
];

export const PREMIUM_PERSONAS: Record<string, Persona> = Object.fromEntries(ROWS.map(([id, name, title, location, tagline, bio, headshot, kit]) => {
  const k = PERSONAL_KITS[kit];
  return [id, { answers: {
    name, title, location, tagline, bio, email: "hello@example.com",
    headshot: headshot ? st(headshot.replace("-x", ""), name) : undefined,
    projects: workFor(id, kit), experience: k.experience, skills: k.skills, gallery: k.gallery,
  } }];
}));
