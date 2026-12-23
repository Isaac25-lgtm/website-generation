import type { ImageRef } from "./schema";
import type { Persona } from "./demo";

// Fictional businesses for the premium business templates, built from industry kits.
// Names are invented and unrelated to the reference sites; photos are CC0.

const st = (name: string, alt: string): ImageRef => ({ stock: name, alt, caption: "" });
const svc = (title: string, description: string, image: ImageRef, price = "") => ({ title, description, price, image });

interface Kit { services: ReturnType<typeof svc>[]; benefits: string; gallery: ImageRef[]; faqs: { q: string; a: string }[] }

const KITS: Record<string, Kit> = {
  studio: {
    services: [svc("Brand identity", "Strategy, naming and visual identity.", st("work-sketches", "Identity sketches"), "From $9,000"), svc("Websites", "Design and build of fast, accessible sites.", st("work-wireframes", "Wireframes"), "From $12,000"), svc("Packaging", "Labels, boxes and retail displays.", st("home-bud-vases", "Packaged ceramics"), "From $6,000")],
    benefits: "Senior team on every project\nFixed proposals\nHand-over files you own",
    gallery: [st("work-pattern", "A sculptural pattern"), st("obj-journal", "Sketchbook"), st("biz-glass", "Office building"), st("home-white-room", "Studio space")],
    faqs: [{ q: "How long does a brand project take?", a: "Usually eight to twelve weeks." }, { q: "Do you work with small companies?", a: "Yes. Most of our clients have fewer than fifty people." }],
  },
  industry: {
    services: [svc("Engineering", "Design and testing of equipment and plant.", st("make-tools", "Workshop tools"), ""), svc("Manufacturing", "Small-batch production in our own facility.", st("make-bench", "A workbench"), ""), svc("Field service", "Installation, maintenance and support on site.", st("safari-drive", "A vehicle on a field site"), "")],
    benefits: "Own test facility\nCertified engineers\nSupport in the field",
    gallery: [st("biz-facade-bw", "Our building"), st("make-apron", "An engineer at work"), st("photo-misty-mountains", "A field site"), st("biz-team", "The team")],
    faqs: [{ q: "Do you work outside your region?", a: "Yes, with partners in several countries." }, { q: "Can you build to our specification?", a: "Yes. Send us drawings and we will quote within ten days." }],
  },
  finance: {
    services: [svc("Long-term investment", "Patient capital for profitable private companies.", st("biz-dark-boardroom", "A boardroom"), ""), svc("Property", "Residential and commercial buildings held for decades.", st("biz-towers", "Office towers"), ""), svc("Family governance", "Structures that help families decide together.", st("biz-window-table", "A meeting by a window"), "")],
    benefits: "Independent and family-owned\nTen-year holding periods\nNo outside funds",
    gallery: [st("biz-boardroom", "Boardroom"), st("biz-review", "Reviewing figures"), st("biz-office", "Office")],
    faqs: [{ q: "Do you take outside money?", a: "No. We invest only family capital." }, { q: "What size of company do you back?", a: "Profitable companies with revenue between two and fifty million." }],
  },
  health: {
    services: [svc("Primary care", "Family doctors and nurses in twelve neighbourhood clinics.", st("health-stethoscope", "A doctor with a stethoscope and a tablet"), ""), svc("Mental health", "Counselling and therapy, in person or online.", st("pro-window-woman", "A counsellor by a window"), ""), svc("Community programmes", "Health education in schools and workplaces.", st("biz-workshop", "A community workshop"), "")],
    benefits: "Same-week appointments\nCare in five languages\nFees on a sliding scale",
    gallery: [st("biz-team", "Our team"), st("home-white-room", "A clinic room"), st("biz-window-table", "A consultation")],
    faqs: [{ q: "Do I need a referral?", a: "No. You can book directly." }, { q: "Do you offer online sessions?", a: "Yes, for counselling and follow-up appointments." }],
  },
  property: {
    services: [svc("Mountain residences", "Apartments with views across the valley.", st("photo-misty-mountains", "Mountains in mist"), "From €640,000"), svc("Hotel suites", "Serviced suites managed by our team.", st("stay-room-green", "A hotel suite"), "From €420,000"), svc("Chalets", "Five private chalets on the upper slope.", st("home-leather-armchair", "A chalet interior"), "From €1.4m")],
    benefits: "Built to passive-house standard\nManaged by an on-site team\nTen minutes from the lifts",
    gallery: [st("photo-teal-lake", "A mountain lake"), st("home-loft", "Residence interior"), st("stay-white-bed", "A suite bedroom")],
    faqs: [{ q: "When will the development be complete?", a: "The first residences are handed over next winter." }, { q: "Can buyers rent out their homes?", a: "Yes, through our management programme." }],
  },
  food: {
    services: [svc("Plant-based mince", "For ragù, tacos and pies, made from peas and beets.", st("food-spaghetti-flatlay", "Spaghetti with sauce"), ""), svc("For restaurants", "Bulk packs and chef support.", st("food-pasta-bowl", "A plated dish"), ""), svc("In stores", "Find us in the chilled aisle.", st("food-market-crates", "Fresh food on display"), "")],
    benefits: "Made in our own kitchens\nNo artificial colours\nSold in 400 stores",
    gallery: [st("home-dining", "Dinner table"), st("home-kitchen", "Our kitchen"), st("biz-team", "The team")],
    faqs: [{ q: "Where can I buy your products?", a: "In supermarkets across the country, and online." }, { q: "Are your products gluten free?", a: "Most are. Every pack lists the ingredients." }],
  },
  publishing: {
    services: [svc("Books", "Four new titles a year, printed in small runs.", st("obj-old-books", "Books on a shelf"), "From £14"), svc("Prints", "Limited-edition prints from our archive.", st("work-drawing", "A drawing"), "From £40"), svc("Archive visits", "Reading-room appointments for researchers.", st("obj-book-pages", "An open book"), "By appointment")],
    benefits: "Independent since 1998\nPrinted locally\nOpen archive",
    gallery: [st("obj-open-book", "An open book"), st("obj-journal", "Notebook"), st("pro-reader-woman", "A reader")],
    faqs: [{ q: "Do you accept manuscripts?", a: "Yes, twice a year. Check the dates on our contact page." }, { q: "Can I visit the archive?", a: "Yes, by appointment on weekdays." }],
  },
  events: {
    services: [svc("Main stage", "Two days of talks from builders and artists.", st("photo-neon-silhouette", "A guest in front of bright screens"), "From $480"), svc("Workshops", "Small hands-on sessions.", st("biz-workshop", "A workshop"), "From $120"), svc("Partner programme", "For companies who want to take part.", st("biz-boardroom", "A partner meeting"), "On request")],
    benefits: "Two days, 3,000 guests\nSixty sessions\nHeld in a former factory",
    gallery: [st("stay-lobby", "The venue"), st("biz-team", "Guests"), st("pro-speaker-woman", "A talk")],
    faqs: [{ q: "When is the next edition?", a: "Every May. Dates are announced in January." }, { q: "Are tickets refundable?", a: "Tickets can be transferred to another person at no charge." }],
  },
};

/** What each business really offers, in place of one shared trio. */
const OWN_SERVICES: Record<string, ReturnType<typeof svc>[]> = {
  "b-colorword": [svc("Snack packaging", "Boxes and bags that stand out on a full shelf.", st("food-market-crates", "Snack packaging"), "From $9,000"), svc("Drinks identity", "Name, label and launch.", st("drink-lemon-soda", "Drinks identity"), "From $12,000"), svc("Campaigns", "One bright idea, everywhere at once.", st("art-banana", "Campaigns"), "From $18,000")],
  "b-ragged": [svc("Brand identity", "Names, marks and signs that age well.", st("men-heritage-shop", "Brand identity"), "From £9,000"), svc("Brand films", "Shot on location, whatever the weather.", st("safari-drive", "Brand films"), "From £14,000"), svc("Packaging", "Labels, tins and sacks for things people make.", st("coffee-beans", "Packaging"), "From £6,000")],
  "b-typeintro": [svc("Objects", "Lamps, vessels and small furniture.", st("home-pendant-shelves", "Objects")), svc("Spaces", "Shops, studios and apartments.", st("room-minimal-studio", "Spaces")), svc("Stories", "Books and exhibitions about how things are made.", st("obj-page-wall", "Stories"))],
  "b-bigword": [svc("Houses", "New homes shaped by light and weather.", st("city-yellow-facade", "Houses")), svc("Interiors", "Rooms with fewer, better things.", st("room-tall-windows", "Interiors")), svc("Furniture", "Tables and chairs in short runs.", st("home-tulip-table", "Furniture"))],
  "b-headline": [svc("Hospitality", "Names, menus and rooms for cafes and hotels.", st("food-blue-cafe", "Hospitality"), "From A$12,000"), svc("Retail", "Shops people walk into on purpose.", st("fashion-linen-robes", "Retail"), "From A$15,000"), svc("Culture", "Exhibitions, festivals and museums.", st("city-museum-stair", "Culture"), "From A$10,000")],
  "b-dark3d": [svc("Product renders", "Pictures of products that don't exist yet.", st("auto-silhouette", "Product renders"), "From €2,000"), svc("Material studies", "Metal, glass and light, tested on screen.", st("home-brass-pendants", "Material studies"), "From €1,200"), svc("Launch films", "Thirty seconds that show the detail.", st("tech-woofer", "Launch films"), "From €6,000")],
  "b-marquee": [svc("Product design", "From first sketch to production drawings.", st("tech-smartwatch", "Product design"), "From €14,000"), svc("Brand systems", "A complete set of rules your team can use.", st("paper-planner", "Brand systems"), "From €9,000"), svc("Digital", "Sites and shops that load fast.", st("tech-marble-laptop", "Digital"), "From €12,000")],
  "b-typing": [svc("Websites", "Clear pages your team can edit.", st("tech-marble-laptop", "Websites"), "From €8,000"), svc("Apps", "Booking, ordering and loyalty.", st("tech-flatlay-grey", "Apps"), "From €18,000"), svc("Internal tools", "One screen in place of six spreadsheets.", st("tech-desk-tray", "Internal tools"), "From €10,000")],
  "b-objects": [svc("Furniture", "Chairs and tables made to be repaired.", st("home-orange-armchair", "Furniture")), svc("Lighting", "Fittings and lamps, from sketch to safety test.", st("art-teal-spotlights", "Lighting")), svc("Kitchenware", "Jugs, bowls and boards for daily use.", st("home-white-jug", "Kitchenware"))],
  "b-devices": [svc("Shop websites", "Sell online and in store from one list.", st("fashion-boutique-rails", "Shop websites"), "From NZ$6,000"), svc("Restaurant websites", "Menus, bookings and gift cards.", st("food-restaurant-table", "Restaurant websites"), "From NZ$4,500"), svc("Booking apps", "Rooms, tables and classes on a phone.", st("stay-pool", "Booking apps"), "From NZ$14,000")],
  "b-founder": [svc("Operations review", "Two weeks inside your agency, one clear plan.", st("room-white-boardroom", "Operations review"), "$6,000"), svc("Team workshops", "Roles, meetings and who decides what.", st("biz-workshop", "Team workshops"), "$3,500"), svc("Monthly advice", "One long call and a written note each month.", st("paper-planner", "Monthly advice"), "$1,200 a month")],
  "b-packshot": [svc("Food packaging", "Jars, pouches and boxes.", st("food-spread-jar", "Food packaging"), "From $5,000"), svc("Drinks labels", "Wine, beer and soft drinks.", st("drink-wine-bottle", "Drinks labels"), "From $4,000"), svc("Gift boxes", "Seasonal sets people keep.", st("food-chocolate-berries", "Gift boxes"), "From $6,500")],
  "b-blackgrid": [svc("Bags and leather", "Cut, stitched and finished by hand.", st("fashion-weekender", "Bags and leather")), svc("Lighting", "Brass and glass, made in small runs.", st("home-brass-pendants", "Lighting")), svc("Accessories", "Ties, pocket squares and small gifts.", st("men-pocket-square", "Accessories"))],
  "b-friendly": [svc("Interviews", "An hour each with the people who buy from you.", st("biz-window-table", "Interviews"), "From €4,500"), svc("Surveys", "Short questions, honest numbers.", st("biz-analytics", "Surveys"), "From €3,000"), svc("Workshops", "Turn the findings into decisions.", st("biz-team", "Workshops"), "From €2,500")],
  "b-consult": [svc("Accounts and invoicing", "Orders, invoices and payments in step.", st("biz-papers", "Accounts and invoicing")), svc("Stock and orders", "Every branch on the same numbers.", st("men-shop", "Stock and orders")), svc("Reports", "Monday's figures, ready on Monday.", st("biz-analytics", "Reports"))],
  "b-huge": [svc("Campaigns", "Launches people talk about.", st("city-night-corner", "Campaigns")), svc("Sites", "Pages with sound, film and motion.", st("tech-headphones-dark", "Sites")), svc("Products", "Shoes, gadgets and limited editions.", st("shoe-runners-magenta", "Products"))],
  "b-unseen": [svc("Films", "Short documentaries and brand films.", st("tech-lenses", "Films")), svc("Identities", "Marks and type for museums and labels.", st("city-museum-night", "Identities")), svc("Digital", "Quiet websites with a point of view.", st("photo-swimmer", "Digital"))],
  "b-phantom": [svc("Brand", "Names, colours and characters.", st("art-yellow-pencils", "Brand"), "From €7,000"), svc("Digital", "Sites and small apps.", st("tech-flatlay-grey", "Digital"), "From €9,000"), svc("Motion", "Titles, loops and ads.", st("art-teal-spotlights", "Motion"), "From €4,000")],
  "b-trionn": [svc("Mobile apps", "iOS and Android, one team.", st("tech-smartwatch", "Mobile apps"), "From $20,000"), svc("Web platforms", "Built to grow with your customers.", st("city-golden-skyline", "Web platforms"), "From $25,000"), svc("Dashboards", "Live numbers, clearly drawn.", st("biz-analytics", "Dashboards"), "From $12,000")],
  "b-twotone": [svc("Strategy", "What you stand for, in one page.", st("obj-reading-list", "Strategy"), "From €5,000"), svc("Brand design", "Logo, type, colour and tone.", st("plant-eucalyptus", "Brand design"), "From €9,000"), svc("Guidelines", "A handbook your team will open.", st("paper-grid-notebook", "Guidelines"), "From €4,000")],
  "b-kode": [svc("Websites", "Designed and built in the same room.", st("city-glass-dome", "Websites"), "From €7,000"), svc("Apps", "Tested on real phones, not only on screens.", st("tech-marble-laptop", "Apps"), "From €15,000"), svc("Support", "Updates, backups and a person who answers.", st("tech-gear-flatlay", "Support"), "From €400 a month")],
  "b-blueprint": [svc("Bridges and roads", "Loans matched to the life of the structure.", st("city-teal-bridge", "Bridges and roads")), svc("Water", "Treatment works and pipelines.", st("trade-pipes", "Water")), svc("Energy", "Solar, wind and storage.", st("solar-hillside", "Energy"))],
  "b-pixel": [svc("Private companies", "Family firms with a good product.", st("make-workshop-lamps", "Private companies")), svc("Property", "Buildings we intend to keep.", st("city-golden-skyline", "Property")), svc("Farmland", "Vineyards and fields, farmed well.", st("farm-red-soil", "Farmland"))],
  "b-venture": [svc("Energy", "Storage, heat and clean power.", st("solar-field", "Energy")), svc("Industry", "Machines, materials and building.", st("build-site-above", "Industry")), svc("Health", "Devices and tests for ordinary clinics.", st("dental-chair", "Health"))],
  "b-index": [svc("Books", "Four new titles a year, printed in small runs.", st("obj-book-alley", "Books"), "From £14"), svc("Prints", "Limited-edition prints from our archive.", st("food-plate-wall", "Prints"), "From £40"), svc("Archive visits", "Reading-room appointments for researchers.", st("obj-old-books", "Archive visits"), "By appointment")],
  "b-editorial": [svc("Exhibitions", "Free shows in public buildings.", st("city-museum-night", "Exhibitions")), svc("Publications", "Essays and guides on better places.", st("obj-page-wall", "Publications")), svc("Research", "How people really use a street.", st("city-yellow-facade", "Research"))],
  "b-report": [svc("The annual report", "Jobs, homes and health in sixty coastal towns.", st("obj-reading-list", "A stack of books"), "Free"), svc("Town studies", "A close look at one town, for its council.", st("photo-boat", "A boat near the shore"), "From £8,000"), svc("Talks and briefings", "The findings, explained in an hour.", st("biz-boardroom", "A briefing"), "From £600")],
  "b-orbit": [svc("Satellite imaging", "Fresh pictures of any site, every morning.", st("tech-lenses", "Camera lenses")), svc("Crop monitoring", "Field health and soil moisture for growers.", st("farm-red-soil", "Farmland seen from above")), svc("Climate data", "Long records, cleaned and ready to use.", st("biz-analytics", "Charts on a laptop"))],
  "b-aerial": [svc("Plant feedstocks", "Sugars from grain grown close to our plant.", st("farm-grain", "A field of grain")), svc("Cleaning ingredients", "Mild bases for soap and detergent makers.", st("beauty-soap-bars", "Bars of soap")), svc("Water treatment", "Bio-based agents for towns and factories.", st("trade-pipes", "Water pipes"))],
  "b-silhouette": [svc("Structure inspection", "Cranes, bridges and towers, checked from the ground.", st("build-crane", "A tower crane")), svc("Pipeline inspection", "Crawlers that travel two kilometres on one charge.", st("trade-pipes", "Large pipes")), svc("Robot engineering", "Custom sensors and arms, built to your drawings.", st("make-caliper", "A caliper measuring a part"))],
  "b-earth": [svc("Drilling", "Surveying, drilling and testing of new wells.", st("build-digger", "An excavator on open ground")), svc("Heat networks", "Insulated pipework from the plant to every street.", st("trade-pipes", "Pipes ready to be laid")), svc("Plant design", "Drawings, permits and construction.", st("build-plans", "An engineer working on plans"))],
  "b-technical": [svc("Solar and battery units", "Quiet power that arrives ready to connect.", st("solar-panel", "A solar panel")), svc("Installation", "Wired, tested and signed off by our own electricians.", st("trade-electrician", "An electrician at a panel")), svc("Field service", "Support on site, wherever the road ends.", st("auto-four-by-four", "A four-wheel-drive vehicle"))],
  "b-grid": [svc("Site collection", "Scheduled pick-up from factories and building sites.", st("build-site-above", "A construction site from above")), svc("Sorting and testing", "Every batch measured before it moves on.", st("make-caliper", "A caliper measuring a part")), svc("Metal recovery", "Steel, copper and aluminium, returned to makers.", st("auto-sockets", "Polished metal parts"))],
  "b-leather": [svc("Hides for bag makers", "Firm, vegetable-tanned sides in six colours.", st("bag-leather-duffle", "A leather holdall")), svc("Leather for shoemakers", "Soles and uppers, cut to your patterns.", st("men-brogues", "Leather brogues")), svc("Upholstery leather", "Large, even hides for chairs and benches.", st("home-leather-armchair", "A leather armchair"))],
  "b-care": [svc("Individual therapy", "Fifty minutes, weekly, with the same therapist.", st("home-armchair-detail", "An armchair in a quiet room")), svc("Couples", "Time for both of you to be heard.", st("biz-window-table", "Two people talking by a window")), svc("Online sessions", "The same care, from wherever you are.", st("tech-tablet-glasses", "A tablet and a pair of glasses"))],
};

type Row = [id: string, name: string, tagline: string, industry: string, city: string, country: string, description: string, about: string, hero: string, kit: keyof typeof KITS];

const ROWS: Row[] = [
  ["b-colorword", "Bright & Fable", "A brand agency for companies that make things people use every day.", "Brand agency", "Brooklyn", "United States", "Identity, packaging and campaigns for consumer brands.", "Bright & Fable is fourteen designers and writers.", "", "studio"],
  ["b-ragged", "Flint Harbour", "Brands with a bit of grit.", "Branding agency", "Glasgow", "United Kingdom", "Branding and film for food, drink and outdoor companies.", "We are a branding and film studio working with companies that make real things.", "safari-dust", "studio"],
  ["b-blueprint", "Ledger Line Trust", "Infrastructure finance, built to last fifty years.", "Infrastructure finance", "Toronto", "Canada", "Long-term finance for bridges, water and energy projects.", "We lend to public infrastructure projects and stay with them for decades.", "", "finance"],
  ["b-typeintro", "Halden Works", "We design objects, spaces and stories with care, slowly.", "Design collective", "Copenhagen", "Denmark", "A collective of designers working across products and spaces.", "Halden Works is a small collective of independent designers sharing one studio.", "", "studio"],
  ["b-bigword", "Kvadrat Nine", "Architecture and design from a small studio by the sea.", "Design studio", "Bergen", "Norway", "Houses, interiors and furniture.", "A studio of six architects and designers.", "", "studio"],
  ["b-headline", "Fieldwork Co.", "We make brands, websites and the things in between.", "Design studio", "Melbourne", "Australia", "Design for hospitality, retail and culture.", "Fieldwork is a studio of twelve, working with independent businesses.", "", "studio"],
  ["b-dark3d", "Volume", "Objects, renders and identities with weight.", "3D and design studio", "Bucharest", "Romania", "3D product visuals and identities.", "Volume makes product renders and identities for consumer brands.", "flower-amber-dahlia", "studio"],
  ["b-marquee", "Northline", "A design studio measured by what changed for our clients.", "Design studio", "Oslo", "Norway", "Product, brand and digital design.", "Northline works with growing companies in Scandinavia.", "", "studio"],
  ["b-pixel", "Ashgrove Holdings", "Patient capital for good companies.", "Family office", "Zurich", "Switzerland", "A family office investing in private companies and property.", "Ashgrove has invested one family's capital since 1987.", "", "finance"],
  ["b-alpine", "Valmont Residences", "Homes above the valley, built to last.", "Mountain real estate", "Chamonix", "France", "Residences, suites and chalets on the upper slope.", "Valmont is a small development of forty homes built to passive-house standards.", "photo-misty-mountains", "property"],
  ["b-orbit", "Meridian Orbital", "Seeing the planet clearly, every day.", "Earth observation", "Toulouse", "France", "Satellites and imaging for agriculture and climate research.", "We build small imaging satellites and sell the data to researchers and farmers.", "farm-cattle", "industry"],
  ["b-aerial", "Greenfield Materials", "Cleaner chemicals, made from plants.", "Materials manufacturer", "Houston", "United States", "Bio-based chemicals for cleaning, farming and water treatment.", "We turn plant sugars into everyday chemicals in our own plant.", "farm-red-soil", "industry"],
  ["b-silhouette", "Northwind Robotics", "Inspection robots for bridges, tunnels and pipelines.", "Robotics", "Pittsburgh", "United States", "Robots and drones that inspect infrastructure safely.", "Northwind builds inspection robots so people don't have to climb into dangerous places.", "city-teal-bridge", "industry"],
  ["b-earth", "Deepcore Energy", "Heat from the ground, for whole towns.", "Geothermal energy", "Reykjavík", "Iceland", "Geothermal plants and district heating.", "Deepcore drills, builds and runs geothermal heating plants.", "photo-fog-lake", "industry"],
  ["b-technical", "Fluxion Power", "Compact power units for remote sites.", "Energy hardware", "Seattle", "United States", "Power units for clinics, towers and field stations.", "Fluxion designs and builds compact power units.", "make-tools", "industry"],
  ["b-alliance", "Harbourline Health", "Care that starts in your neighbourhood.", "Community health network", "Liverpool", "United Kingdom", "Twelve neighbourhood clinics and community programmes.", "Harbourline is a not-for-profit network of community clinics.", "biz-window-table", "health"],
  ["b-typing", "Two Rivers Studio", "We design and build websites and apps for companies that would rather not think about software.", "Design and development studio", "Kraków", "Poland", "Websites, apps and internal tools.", "A studio of nine designers and developers.", "", "studio"],
  ["b-objects", "Form & Matter", "Industrial design for products people keep.", "Industrial design studio", "Milan", "Italy", "Product design, prototyping and production support.", "Form & Matter designs furniture, lighting and kitchenware.", "", "studio"],
  ["b-devices", "Brightwater Digital", "Websites and apps for ambitious small businesses.", "Digital agency", "Auckland", "New Zealand", "Design, development and support.", "A team of eleven designers and developers.", "", "studio"],
  ["b-founder", "Mara Ellison Studio", "I help agencies grow without burning out their teams.", "Agency consultancy", "Austin", "United States", "Operations and growth consulting for agencies.", "I ran an agency for twelve years. Now I help other founders build calmer ones.", "pro-glasses-woman", "studio"],
  ["b-care", "Willow Room Therapy", "Therapy that feels like a conversation.", "Therapy practice", "Brighton", "United Kingdom", "Counselling for adults, couples and young people.", "Willow Room is a practice of six accredited therapists.", "pro-window-woman", "health"],
  ["b-grid", "Cycle Industrial", "We recover metals and plastics from factory waste.", "Industrial recycling", "Rotterdam", "Netherlands", "Collection, sorting and recovery for manufacturers.", "Cycle Industrial runs three recovery plants serving 400 factories.", "", "industry"],
  ["b-leather", "Tannery Row", "Leather tanned slowly, the old way.", "Leather manufacturer", "Porto", "Portugal", "Vegetable-tanned leather for makers and brands.", "We tan leather with plant extracts in a family tannery.", "fashion-weekender", "industry"],
  ["b-packshot", "Shelf Life Studio", "Packaging that sells itself.", "Packaging studio", "Philadelphia", "United States", "Packaging and branding for food and drink.", "Shelf Life designs packaging for independent food brands.", "", "studio"],
  ["b-blackgrid", "Obsidian & Oak", "Products designed to be kept.", "Product studio", "London", "United Kingdom", "Product and brand design.", "A product studio designing homeware and accessories.", "", "studio"],
  ["b-friendly", "Clearview Research", "We find out what your customers think, and why.", "Research firm", "Dublin", "Ireland", "Customer research, surveys and workshops.", "Clearview is a team of researchers and analysts.", "biz-workshop", "studio"],
  ["b-consult", "Keel Systems", "We connect the software your business already has.", "Systems consultancy", "Nairobi", "Kenya", "Integration and process consulting for growing businesses.", "Keel helps businesses join up their accounting, stock and sales systems.", "", "studio"],
  ["b-venture", "Lantern Ventures", "We back founders building in hard industries.", "Venture capital", "San Francisco", "United States", "Early investment in industrial, energy and health companies.", "Lantern invests at the first round and stays for the long run.", "city-golden-skyline", "finance"],
  ["b-huge", "Loud Matter", "Digital Experiences", "Creative agency", "New York", "United States", "Campaigns, sites and products for global brands.", "A creative agency of forty.", "", "studio"],
  ["b-unseen", "Quiet Room Studio", "Films, identities and digital work.", "Creative studio", "Berlin", "Germany", "Film, identity and digital.", "A small creative studio.", "", "studio"],
  ["b-phantom", "Blink & Co.", "Brand, digital and motion for curious companies.", "Creative agency", "Lisbon", "Portugal", "Brand, digital and motion design.", "An agency of twenty designers and animators.", "", "studio"],
  ["b-trionn", "Arcline Digital", "Digital products for ambitious companies.", "Digital agency", "Ahmedabad", "India", "Websites, apps and digital products.", "A team of thirty designers and engineers.", "", "studio"],
  ["b-twotone", "Second Light", "A studio for brands and the people behind them.", "Creative studio", "Vienna", "Austria", "Brand strategy and design.", "Second Light is a studio of eight.", "", "studio"],
  ["b-kode", "Copperline", "Websites and apps, designed and built in one place.", "Development studio", "Belgrade", "Serbia", "Design and development.", "A studio of fifteen developers and designers.", "", "studio"],
  ["b-editorial", "Design Council North", "Design that serves the public.", "Design organisation", "Montreal", "Canada", "Research, exhibitions and publications on design.", "A non-profit organisation promoting good design in public life.", "pro-reader-woman", "publishing"],
  ["b-report", "Tideline Institute", "The state of coastal towns, in seven short chapters.", "Research institute", "Plymouth", "United Kingdom", "Research and an annual report on coastal communities.", "Tideline publishes research on the economy and health of coastal towns.", "obj-book-pages", "publishing"],
  ["b-event", "Assembly Days", "Two days of ideas, in a factory.", "Conference", "Detroit", "United States", "A two-day festival of talks and workshops.", "Assembly Days brings together builders, artists and founders every May.", "", "events"],
  ["b-index", "Archive Press", "Books, prints and a small archive.", "Publisher", "Edinburgh", "United Kingdom", "Independent publisher of books and prints.", "A small press publishing four books a year.", "", "publishing"],
  ["b-poster", "Good Plate Foods", "Plant-based food that tastes like dinner", "Food brand", "Chicago", "United States", "Plant-based burgers, sausages and mince.", "Good Plate makes plant-based food in its own kitchens.", "home-dining", "food"],
];

/** Each business's own pictures; the first one stands beside its About text. */
const OWN_GALLERY: Record<string, string[]> = {
  "b-colorword": ["art-yellow-pencils", "plant-pink-jar", "food-plate-wall"],
  "b-ragged": ["make-workshop-lamps", "auto-motorcycle", "bag-pack-lantern"],
  "b-typeintro": ["room-white-desk", "plant-eucalyptus", "home-wood-chair"],
  "b-bigword": ["home-veranda", "biz-facade-bw", "city-glass-dome"],
  "b-headline": ["paper-notebook-coffee", "food-plate-wall", "food-street-cafe"],
  "b-dark3d": ["tech-lens-dial", "tech-headphones-copper", "frag-violet-bottle"],
  "b-marquee": ["work-drawing", "home-loft", "tech-speaker-ceramic"],
  "b-typing": ["tech-studio-desk", "room-coworking", "city-teal-bridge"],
  "b-objects": ["home-tulip-table", "home-brass-pendants", "home-wood-chair"],
  "b-devices": ["room-coworking", "food-street-cafe", "tech-studio-desk"],
  "b-founder": ["home-loft", "home-coffee-table", "biz-window-table"],
  "b-packshot": ["food-pasta-jar", "tea-loose-jar", "make-candle-tin"],
  "b-blackgrid": ["men-brogues", "jewel-halo-ring", "home-desk-lamp"],
  "b-friendly": ["biz-office", "obj-pencil-coffee", "biz-review"],
  "b-consult": ["tech-desk-overhead", "biz-office", "tech-marble-laptop"],
  "b-huge": ["photo-neon-silhouette", "city-singapore-night", "fashion-hero"],
  "b-unseen": ["photo-fog-lake", "auto-silhouette", "city-teal-bridge"],
  "b-phantom": ["plant-pink-jar", "city-yellow-facade", "art-banana"],
  "b-trionn": ["room-white-boardroom", "city-teal-bridge", "tech-studio-desk"],
  "b-twotone": ["room-minimal-studio", "plant-red-maple", "room-tall-windows"],
  "b-kode": ["city-teal-bridge", "room-coworking", "tech-studio-desk"],
  "b-blueprint": ["city-glass-dome", "biz-boardroom", "build-site-above"],
  "b-pixel": ["stay-lobby", "biz-dark-boardroom", "city-museum-stair"],
  "b-venture": ["biz-review", "city-golden-skyline", "room-white-boardroom"],
  "b-index": ["obj-page-wall", "obj-reading-list", "obj-open-book"],
  "b-editorial": ["city-museum-stair", "room-white-boardroom", "obj-reading-list"],
  "b-orbit": ["solar-field", "farm-grain", "tech-lenses"],
  "b-aerial": ["farm-greenhouse", "farm-grain", "beauty-soap-bars"],
  "b-silhouette": ["make-caliper", "build-crane", "biz-workshop"],
  "b-earth": ["build-digger", "trade-pipes", "photo-lake-louise"],
  "b-technical": ["solar-hillside", "trade-electrician", "auto-battery"],
  "b-grid": ["auto-engine", "build-digger", "trade-pipes"],
  "b-leather": ["make-apron", "bag-leather-pack", "home-leather-armchair"],
  "b-alliance": ["health-notes", "health-stethoscope", "biz-window-table"],
};

export const BUSINESS4_PERSONAS: Record<string, Persona> = Object.fromEntries(ROWS.map(([id, businessName, tagline, industry, city, country, description, about, hero, kit]) => {
  const base = KITS[kit];
  const k = OWN_GALLERY[id] ? { ...base, gallery: OWN_GALLERY[id].map((n) => st(n, `${businessName} at work`)) } : base;
  return [id, { answers: {
    businessName, tagline, industry, city, country, description, about, benefits: k.benefits,
    heroImage: st(hero || k.gallery[0].stock!, businessName), gallery: k.gallery, services: OWN_SERVICES[id] ?? k.services, faqs: k.faqs,
    email: "hello@example.com", primaryGoal: "form", quoteForm: true,
  } }];
}));
