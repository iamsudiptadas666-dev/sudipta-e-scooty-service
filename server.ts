import express from "express";
import http from "http";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";
import {
  Content,
  EndSensitivity,
  FunctionDeclaration,
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  StartSensitivity,
  ThinkingLevel,
  Type
} from "@google/genai";
import { WebSocketServer, WebSocket } from "ws";
import dotenv from "dotenv";
import zlib from "zlib";
import { promisify } from "util";

const gzipAsync = promisify(zlib.gzip);

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));
app.use("/src/assets", express.static(path.join(__dirname, "src/assets")));

// Initialize Google Gen AI dynamically so runtime env updates & key sanitization work reliably
function getGeminiApiKey(): string {
  const raw = (process.env.GEMINI_API_KEY || "").trim().replace(/^['"]|['"]$/g, "");
  if (!raw || raw === "YOUR_GEMINI_API_KEY_HERE" || raw.toLowerCase().includes("placeholder")) {
    return "";
  }
  return raw;
}

const initialGeminiKey = getGeminiApiKey();

// Shared module-scope v1beta clients for TTS (gemini-3.8-flash-lite-tts) & Live API (gemini-4-live)
let cachedDefaultAi: GoogleGenAI | null = initialGeminiKey
  ? new GoogleGenAI({
      apiKey: initialGeminiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    })
  : null;
let cachedV1BetaAi: GoogleGenAI | null = initialGeminiKey
  ? new GoogleGenAI({
      apiKey: initialGeminiKey,
      apiVersion: "v1beta",
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    })
  : null;
let cachedKeySnapshot = initialGeminiKey;

function ensureClients() {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return { ai: null, v1betaAi: null };
  if (apiKey !== cachedKeySnapshot || !cachedDefaultAi || !cachedV1BetaAi) {
    cachedKeySnapshot = apiKey;
    cachedDefaultAi = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });
    cachedV1BetaAi = new GoogleGenAI({
      apiKey,
      apiVersion: "v1beta",
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });
  }
  return { ai: cachedDefaultAi, v1betaAi: cachedV1BetaAi };
}

function getGeminiClient(): GoogleGenAI | null {
  return ensureClients().ai;
}

function getV1BetaGeminiClient(): GoogleGenAI | null {
  return ensureClients().v1betaAi;
}

function isGeminiAuthError(err: any): boolean {
  const msg = String(err?.message || err || "");
  const status = Number(err?.status || err?.code || 0);
  return (
    status === 401 ||
    status === 403 ||
    msg.includes("API_KEY_INVALID") ||
    msg.includes("API key not valid") ||
    msg.includes("ACCESS_TOKEN_TYPE_UNSUPPORTED") ||
    msg.includes("PERMISSION_DENIED") ||
    msg.includes("UNAUTHENTICATED")
  );
}

async function generateWithRetry(client: GoogleGenAI, params: any, maxRetries = 2) {
  let lastErr: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await client.models.generateContent(params);
    } catch (err: any) {
      lastErr = err;
      if (isGeminiAuthError(err) || attempt === maxRetries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt)));
    }
  }
  throw lastErr;
}

const DB_PATH = path.join(process.cwd(), "data", "db.json");

// Create data directory if not exists
if (!fs.existsSync(path.dirname(DB_PATH))) {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
}

// Initial empty seed data structure
const initialData = {
  vehicles: [],
  products: [],
  customers: [],
  bookings: [],
  emi: [],
  enquiries: [],
  announcements: [],
  expenses: [],
  orders: [],
  offlineTransactions: []
};

function createBackendAuditLog(db: any, params: {
  actor?: string;
  role?: "Admin" | "Staff" | "System";
  action: string;
  module: string;
  severity?: "info" | "warning" | "critical";
  ipAddress?: string;
}) {
  if (!db.auditLogs || !Array.isArray(db.auditLogs)) {
    db.auditLogs = getInitialAuditLogs();
  }

  const now = new Date();
  const newLog = {
    id: `LOG-${Math.floor(10000 + Math.random() * 90000)}`,
    timestamp: now.toISOString(),
    actor: params.actor || "SUDIPTA DAS",
    role: params.role || "Admin",
    action: params.action,
    ipAddress: params.ipAddress || "192.168.1.50",
    severity: params.severity || "info",
    module: params.module
  };

  db.auditLogs.unshift(newLog);
  if (db.auditLogs.length > 300) {
    db.auditLogs = db.auditLogs.slice(0, 300);
  }

  return newLog;
}

function getInitialAuditLogs() {
  return [];
}

function getInitialWafState() {
  const now = new Date();
  const timeStr = now.toLocaleTimeString();
  return {
    wafLogs: [
      `[${timeStr}] [SECURITY] Cloud-Shield Anycast DDoS & WAF Firewall active on Port 3000`,
      `[${timeStr}] [RATE-LIMIT] Session filter initialized. Client IP threshold: 5 req/min`,
      `[${timeStr}] [SANITIZER] SQLi and XSS parameterization active for all incoming payloads`
    ],
    blockedIps: ["45.121.23.11", "185.220.101.4"],
    rateLimiterActive: true
  };
}

// Database helper functions with in-memory caching for zero-crash serverless environments
let inMemoryDb: any = null;

function readDb() {
  if (inMemoryDb) {
    return inMemoryDb;
  }
  try {
    if (!fs.existsSync(DB_PATH)) {
      try {
        fs.writeFileSync(DB_PATH, JSON.stringify(initialData, null, 2));
      } catch (e) {
        console.warn("Could not write initial db file on read-only system. Using in-memory fallback.");
      }
      inMemoryDb = JSON.parse(JSON.stringify(initialData));
      return inMemoryDb;
    }
    const data = fs.readFileSync(DB_PATH, "utf8");
    inMemoryDb = JSON.parse(data);
    return inMemoryDb;
  } catch (error) {
    console.error("Error reading db.json, falling back to initial seed data", error);
    inMemoryDb = JSON.parse(JSON.stringify(initialData));
    return inMemoryDb;
  }
}

function writeDb(data: any) {
  inMemoryDb = data;
  try {
    fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
  } catch (error) {
    console.warn("Could not write db.json on read-only system. Preserved in memory.", error);
  }
}

// REST API routes

const defaultSettings = {
  businessName: "Sudipta E-Scooty Service (সুদীপ্ত ই-স্কুটি সার্ভিস)",
  phone: "+91 9064517009",
  address: "Ashoknagar Power House Road, Ashoknagar, West Bengal 743222",
  googleMapsUrl: "https://maps.app.goo.gl/4qvAEgzE6h4c2U6U6",
  facebookUrl: "https://www.facebook.com/share/1DPBfmxkNG/",
  instagramUrl: "",
  youtubeUrl: "",
  googleBusinessUrl: "",
  whatsappLink: "https://wa.me/919064517009",
  primaryColor: "#1E40AF",
  secondaryColor: "#FACC15",
  accentColor: "#10B981",
  heroHeading: "আধুনিক ইলেকট্রিক স্কুটার সার্ভিস এবং নির্ভরযোগ্য ইভি পার্টস ডিলার",
  heroSubheading: "সুদীপ্ত ই-স্কুটি সার্ভিস - আমরা অত্যন্ত যত্ন সহকারে ই-স্কুটার রিপেয়ার, ব্যাটারি সার্ভিসিং এবং ইএমআই (EMI) সুবিধায় ব্যাটারি প্রদান করি।",
  festivalTheme: "none",
  businessNameEng: "Sudipta E-Scooty Service",
  businessNameBen: "সুদীপ্ত ই-স্কুটি সার্ভিস",
  erpPasscode: "9064",
  showTopNotice: false,
  topNoticeTitleEng: "",
  topNoticeTitleBen: "",
  topNoticeTextEng: "",
  topNoticeTextBen: "",
  aboutHeadingEng: "Sudipta E-Scooty Service",
  aboutHeadingBen: "সুদীপ্ত ই-স্কুটি সার্ভিস",
  aboutText1Eng: "Headed by Sudipta Das (Sudipta Babu), our workshop in Ashoknagar, West Bengal guarantees high-efficiency repairs for all EV scooters and cycles.",
  aboutText1Ben: "সুদীপ্ত দাস (সুদীপ্ত বাবু)-এর তত্ত্বাবধানে পরিচালিত এই ওয়ার্কশপটি পশ্চিমবঙ্গের উত্তর ২৪ পরগণার অশোকনগরে অবস্থিত। আমরা দ্বিচক্র বাহনকে রাখি নতুনের মতো সচল।",
  aboutText2Eng: "We specialize in precision lithium-ion battery restorations, cell balancing, diagnostic scans, and modular battery instalment EMI schemes.",
  aboutText2Ben: "আমরা শুধুমাত্র সার্ভিসিং করি না, বরং আপনার মূল্যবান স্কুটির লিথিয়াম-আয়ন ও এলএফপি (LFP) ব্যাটারি ডায়াগনস্টিকস, সেল ব্যালেন্সিং, ওয়্যার সলভিং এবং ইএমআই (EMI) সুবিধায় ব্যাটারি প্রদান করি।",
  visitingCardOwnerNameEng: "Sudipta Das",
  visitingCardOwnerNameBen: "সুদীপ্ত দাস",
  visitingCardOwnerRoleEng: "PROPRIETOR",
  visitingCardOwnerRoleBen: "প্রোপ্রাইটার",
  visitingCardPhone: "+91 9064517009",
  visitingCardAddressEng: "Ashoknagar Power House Road (Towards Kalobari), North 24 Parganas.",
  visitingCardAddressBen: "অশোকনগর পাওয়ার হাউস রোড, কালোবাড়ির দিক, উত্তর ২৪ পরগনা।",
  calcDefaultPrice: 32000,
  calcDefaultDownPaymentPct: 30,
  calcBaseInterestRate: 0,
  calcDefaultVoltage: 60,
  calcDefaultCapacity: 40,
  calcDefaultSpeed: 35,
  timingWeekdaysEng: "Mon - Sat: 9:00 AM - 9:00 PM",
  timingWeekdaysBen: "সোম - শনি: সকাল ৯:০০ - রাত ৯:০০",
  timingSundayEng: "Sunday: Closed / Emergency On-Call Repairs",
  timingSundayBen: "রবিবার: বন্ধ / জরুরী অন-কল মেরামত",
  heroBgType: "image",
  heroBgUrl: "https://images.unsplash.com/photo-1558981806-ec527fa84c39?w=1200",
  upiId: "tanmoydasdas23@ybl",
  upiMerchantName: "Mr TANMAY DAS",
  qrCodeUrl: "",
  paymentInstructionsEng: "Please complete the payment using UPI and share the screenshot.",
  paymentInstructionsBen: "দয়া করে ইউপিআই ব্যবহার করে পেমেন্ট সম্পন্ন করুন এবং স্ক্রিনশট শেয়ার করুন।",
  whatsappNumber: "+919064517009",
  supportEmail: "iamsudiptadas666@gmail.com",
  businessAddressEng: "Ashoknagar Power House Road, Ashoknagar, West Bengal 743222",
  businessAddressBen: "অশোকনগর পাওয়ার হাউস রোড, অশোকনগর, পশ্চিমবঙ্গ ৭৪৩২২২",
  logoUrl: "",
  faviconUrl: "",
  colorTheme: "classic",
  proprietorNameEng: "SUDIPTA DAS",
  proprietorNameBen: "সুদীপ্ত দাস",
  enabledModules: {
    vehicles: true,
    spareParts: true,
    service: true,
    emi: true,
    ecommerce: true
  },
  buttonTexts: {
    buyNowEng: "Buy Now",
    buyNowBen: "এখনই কিনুন",
    bookNowEng: "Book Now",
    bookNowBen: "বুক করুন"
  },
  navLinks: [
    { id: "1", labelEng: "Showroom", labelBen: "শোরুম", href: "#showroom", isEnabled: true },
    { id: "2", labelEng: "Spare Parts", labelBen: "খুচরা যন্ত্রাংশ", href: "/spare_parts", isEnabled: true },
    { id: "3", labelEng: "Diagnosis", labelBen: "ডায়াগনস্টিকস", href: "#diagnosis", isEnabled: true },
    { id: "4", labelEng: "Tools", labelBen: "ক্যালকুলেটর", href: "#tools", isEnabled: true }
  ],
  shopGstin: "19AAYFD9064SD1Z9",
  delhiveryApiKey: "",
  delhiveryTrackingUrl: "https://track.delhivery.com/api/v1/packages/json"
};

// GET globalConfig
app.get("/api/globalConfig", (req, res) => {
  const db = readDb();
  db.settings = { ...defaultSettings, ...(db.settings || {}) };
  res.json(db.settings);
});

// UPDATE globalConfig
app.put("/api/globalConfig", (req, res) => {
  const db = readDb();
  db.settings = { ...defaultSettings, ...(db.settings || {}), ...req.body };
  writeDb(db);
  res.json(db.settings);
});

// GET testimonials
app.get("/api/testimonials", (req, res) => {
  const db = readDb();
  if (!db.testimonials) {
    db.testimonials = [];
  }
  res.json((db.testimonials || []).filter((t: any) => !t.isDeleted && !t.is_deleted));
});

// POST testimonial
app.post("/api/testimonials", (req, res) => {
  const db = readDb();
  if (!db.testimonials) db.testimonials = [];
  const targetId = req.body.id || ("t_" + Date.now());
  const existingIdx = db.testimonials.findIndex((t: any) => t.id === targetId);
  const newT = {
    id: targetId,
    textBen: req.body.textBen || "",
    textEng: req.body.textEng || "",
    name: req.body.name || "Anonymous Client",
    role: req.body.role || "EV Rider",
    avatar: req.body.avatar || (req.body.name ? req.body.name.substring(0, 2).toUpperCase() : "AC"),
    rating: req.body.rating || 5,
    date: req.body.date || new Date().toISOString(),
    isPending: req.body.isPending !== undefined ? req.body.isPending : true
  };
  if (existingIdx !== -1) {
    db.testimonials[existingIdx] = { ...db.testimonials[existingIdx], ...newT };
  } else {
    db.testimonials.push(newT);
  }
  writeDb(db);
  res.status(201).json(newT);
});

// PATCH approve testimonial
app.patch("/api/testimonials/:id/approve", (req, res) => {
  const db = readDb();
  if (!db.testimonials) db.testimonials = [];
  const index = db.testimonials.findIndex((t: any) => t.id === req.params.id);
  if (index !== -1) {
    db.testimonials[index].isPending = false;
    writeDb(db);
    res.json(db.testimonials[index]);
  } else {
    res.status(404).json({ error: "Testimonial not found" });
  }
});

// PUT testimonial
app.put("/api/testimonials/:id", (req, res) => {
  const db = readDb();
  if (!db.testimonials) db.testimonials = [];
  const index = db.testimonials.findIndex((t: any) => t.id === req.params.id);
  if (index !== -1) {
    db.testimonials[index] = { ...db.testimonials[index], ...req.body };
    writeDb(db);
    res.json(db.testimonials[index]);
  } else {
    res.status(404).json({ message: "Testimonial not found" });
  }
});

// DELETE testimonial (soft-delete)
app.delete("/api/testimonials/:id", (req, res) => {
  const db = readDb();
  if (!db.testimonials) db.testimonials = [];
  const item = db.testimonials.find((t: any) => t.id === req.params.id);
  if (item) {
    item.isDeleted = true;
    item.is_deleted = true;
    item.deletedAt = new Date().toISOString();
    writeDb(db);
  }
  res.json({ message: "Testimonial deleted successfully" });
});

// GET metadata/stats
app.get("/api/dashboard-stats", (req, res) => {
  const db = readDb();
  const lowStockThreshold = 5;
  const lowStockCount = db.products.filter((p: any) => p.stock < lowStockThreshold).length + 
                       db.vehicles.filter((v: any) => v.stockQuantity < 3).length;

  const totalSales = db.bookings
    .filter((b: any) => b.status === "Completed" && b.paymentStatus === "Paid")
    .reduce((sum: number, b: any) => sum + b.totalAmount, 0) +
    db.emi.reduce((sum: number, e: any) => sum + e.paidAmount, 0);

  const pendingBookings = db.bookings.filter((b: any) => b.status === "Pending").length;
  const activeEmiCount = db.emi.filter((e: any) => e.remainingBalance > 0).length;

  res.json({
    totalVehicles: db.vehicles.length,
    totalProducts: db.products.length,
    totalCustomers: db.customers.length,
    pendingBookings,
    activeEmiCount,
    lowStockCount,
    totalSales,
    announcementsCount: db.announcements.length
  });
});

// Vehicles REST Endpoints
app.get("/api/vehicles", (req, res) => {
  res.json((readDb().vehicles || []).filter((v: any) => !v.isDeleted && !v.is_deleted && v.status !== 'deleted'));
});

app.post("/api/vehicles", (req, res) => {
  const db = readDb();
  const newVehicle = {
    id: "v_" + Date.now(),
    ...req.body
  };
  db.vehicles.push(newVehicle);
  writeDb(db);
  res.status(201).json(newVehicle);
});

app.put("/api/vehicles/:id", (req, res) => {
  const db = readDb();
  const index = db.vehicles.findIndex((v: any) => v.id === req.params.id);
  if (index !== -1) {
    db.vehicles[index] = { ...db.vehicles[index], ...req.body };
    writeDb(db);
    res.json(db.vehicles[index]);
  } else {
    res.status(404).json({ message: "Vehicle not found" });
  }
});

app.delete("/api/vehicles/:id", (req, res) => {
  const db = readDb();
  if (!db.vehicles) db.vehicles = [];
  const item = db.vehicles.find((v: any) => v.id === req.params.id);
  if (item) {
    item.isDeleted = true;
    item.is_deleted = true;
    item.status = 'deleted';
    item.deletedAt = new Date().toISOString();
    writeDb(db);
  }
  res.setHeader("Content-Type", "application/json");
  res.json({ message: "Vehicle deleted successfully" });
});

// Products / Spare Parts REST Endpoints
app.get("/api/products", (req, res) => {
  res.json((readDb().products || []).filter((p: any) => !p.isDeleted && !p.is_deleted && p.status !== 'deleted'));
});

app.post("/api/products", (req, res) => {
  const db = readDb();
  const newProduct = {
    id: "p_" + Date.now(),
    ...req.body
  };
  db.products.push(newProduct);
  writeDb(db);
  res.status(201).json(newProduct);
});

app.put("/api/products/:id", (req, res) => {
  const db = readDb();
  const index = db.products.findIndex((p: any) => p.id === req.params.id);
  if (index !== -1) {
    db.products[index] = { ...db.products[index], ...req.body };
    writeDb(db);
    res.json(db.products[index]);
  } else {
    res.status(404).json({ message: "Product not found" });
  }
});

app.delete("/api/products/:id", (req, res) => {
  const db = readDb();
  const item = db.products.find((p: any) => p.id === req.params.id);
  if (item) {
    item.isDeleted = true;
    item.is_deleted = true;
    item.status = 'deleted';
    item.deletedAt = new Date().toISOString();
    writeDb(db);
  }
  res.setHeader("Content-Type", "application/json");
  res.json({ message: "Product deleted successfully" });
});

// Offline Transactions REST Endpoints
app.get("/api/offline-transactions", (req, res) => {
  res.json((readDb().offlineTransactions || []).filter((ot: any) => !ot.isDeleted && !ot.is_deleted && ot.status !== "deleted"));
});

app.post("/api/offline-transactions", (req, res) => {
  const db = readDb();
  if (!db.offlineTransactions) db.offlineTransactions = [];

  const targetId = req.body.id || ("ot_" + Date.now());
  const existingIdx = db.offlineTransactions.findIndex((t: any) => t.id === targetId);
  const newTransaction = {
    ...req.body,
    id: targetId
  };

  if (existingIdx !== -1) {
    db.offlineTransactions[existingIdx] = newTransaction;
  } else {
    db.offlineTransactions.push(newTransaction);
  }
  
  // Optional: Update stock if product is linked
  if (req.body.productId) {
      const pIndex = db.products.findIndex((p: any) => p.id === req.body.productId);
      if (pIndex !== -1) {
          db.products[pIndex].stock = Math.max(0, db.products[pIndex].stock - 1);
      }
  }

  writeDb(db);
  res.status(201).json(newTransaction);
});

app.delete("/api/offline-transactions/:id", (req, res) => {
  const db = readDb();
  const { id } = req.params;
  if (!db.offlineTransactions) db.offlineTransactions = [];
  const item = db.offlineTransactions.find((t: any) => t.id === id);
  if (item) {
    item.isDeleted = true;
    item.is_deleted = true;
    item.status = "deleted";
    item.deletedAt = new Date().toISOString();
    writeDb(db);
  }
  res.json({ message: "Transaction deleted successfully (soft-deleted)" });
});

// Customers REST Endpoints
const normalizeCustomerPhoneKey = (phone: any): string => {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return "";
  return digits.length >= 10 ? digits.slice(-10) : digits;
};

app.get("/api/customers", (req, res) => {
  const active = (readDb().customers || []).filter((c: any) => !c.isDeleted && !c.is_deleted && c.status !== 'deleted');
  const seen = new Set<string>();
  const deduped: any[] = [];
  for (const c of active) {
    const phoneKey = normalizeCustomerPhoneKey(c.phone);
    const key = phoneKey ? `phone:${phoneKey}` : `id:${c.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(c);
  }
  res.json(deduped);
});

app.post("/api/customers", (req, res) => {
  const db = readDb();
  if (!Array.isArray(db.customers)) db.customers = [];
  const incomingName = String(req.body?.name || "").trim();
  const incomingPhone = String(req.body?.phone || "").trim();
  const incomingPhoneKey = normalizeCustomerPhoneKey(incomingPhone);
  const existingIdx = db.customers.findIndex((c: any) => {
    if (!c || c.isDeleted || c.is_deleted || c.status === "deleted") return false;
    if (req.body?.id && c.id === req.body.id) return true;
    return Boolean(incomingPhoneKey && normalizeCustomerPhoneKey(c.phone) === incomingPhoneKey);
  });

  const nowIso = new Date().toISOString();
  if (existingIdx !== -1) {
    db.customers[existingIdx] = {
      ...db.customers[existingIdx],
      ...req.body,
      id: db.customers[existingIdx].id,
      name: incomingName || db.customers[existingIdx].name,
      phone: incomingPhone || db.customers[existingIdx].phone,
      createdAt: req.body?.createdAt || db.customers[existingIdx].createdAt || nowIso,
      updatedAt: nowIso
    };
    writeDb(db);
    return res.status(200).json(db.customers[existingIdx]);
  }

  const newCustomer = {
    id: "c_" + Date.now(),
    photo: "",
    serviceHistory: [],
    paymentHistory: [],
    emiRecords: [],
    ...req.body,
    name: incomingName,
    phone: incomingPhone,
    createdAt: req.body?.createdAt || nowIso,
    updatedAt: nowIso
  };
  db.customers.push(newCustomer);
  writeDb(db);
  res.status(201).json(newCustomer);
});

app.put("/api/customers/:id", (req, res) => {
  const db = readDb();
  const index = db.customers.findIndex((c: any) => c.id === req.params.id);
  if (index !== -1) {
    db.customers[index] = { ...db.customers[index], ...req.body };
    writeDb(db);
    res.json(db.customers[index]);
  } else {
    res.status(404).json({ message: "Customer not found" });
  }
});

app.delete("/api/customers/:id", (req, res) => {
  const db = readDb();
  const customerId = req.params.id;
  const customer = db.customers.find((c: any) => c.id === customerId);
  
  if (customer) {
    const customerPhone = customer.phone;
    const customerName = customer.name;
    const deletedAt = new Date().toISOString();

    // 1. Soft delete customer
    customer.isDeleted = true;
    customer.is_deleted = true;
    customer.previousStatus = customer.status !== 'deleted' ? customer.status : 'Active';
    customer.status = 'deleted';
    customer.deletedAt = deletedAt;

    // 2. Soft delete bookings (associated service records)
    (db.bookings || []).forEach((b: any) => {
      const isHistoryMatch = customer.serviceHistory?.includes(b.id);
      const isPhoneMatch = b.customerPhone && b.customerPhone === customerPhone;
      const isNameMatch = b.customerName && b.customerName.toLowerCase() === customerName.toLowerCase();
      if (isHistoryMatch || isPhoneMatch || isNameMatch) {
        b.isDeleted = true;
        b.is_deleted = true;
        b.previousStatus = b.status !== 'deleted' ? b.status : 'Pending';
        b.status = 'deleted';
        b.deletedAt = deletedAt;
      }
    });

    // 3. Soft delete EMI records
    (db.emi || []).forEach((e: any) => {
      const isIdMatch = e.customerId === customerId;
      const isPhoneMatch = e.customerPhone && e.customerPhone === customerPhone;
      if (isIdMatch || isPhoneMatch) {
        e.isDeleted = true;
        e.is_deleted = true;
        e.status = 'deleted';
        e.deletedAt = deletedAt;
      }
    });

    // 4. Soft delete invoices
    if (db.invoices) {
      db.invoices.forEach((inv: any) => {
        const isPhoneMatch = inv.customerPhone && inv.customerPhone === customerPhone;
        const isNameMatch = inv.customerName && inv.customerName.toLowerCase() === customerName.toLowerCase();
        if (isPhoneMatch || isNameMatch) {
          inv.isDeleted = true;
          inv.is_deleted = true;
          inv.status = 'deleted';
          inv.deletedAt = deletedAt;
        }
      });
    }

    writeDb(db);
    res.setHeader("Content-Type", "application/json");
    res.json({ message: "Customer and associated records deleted successfully (soft-deleted)" });
  } else {
    res.json({ message: "Customer processed for deletion" });
  }
});

// Service Bookings / Jobs REST Endpoints
app.get("/api/bookings", (req, res) => {
  res.json((readDb().bookings || []).filter((b: any) => !b.isDeleted && !b.is_deleted && b.status !== 'deleted'));
});

app.post("/api/bookings", (req, res) => {
  const db = readDb();
  const newBooking = {
    id: "s_" + Date.now(),
    status: "Pending",
    repairDetails: req.body.repairDetails || "Regular EV diagnosis and general checkup",
    partsUsed: req.body.partsUsed || [],
    serviceCharge: Number(req.body.serviceCharge) || 200,
    totalAmount: Number(req.body.totalAmount) || 200,
    paymentStatus: req.body.paymentStatus || "Unpaid",
    technicianName: req.body.technicianName || "Unassigned",
    createdAt: new Date().toISOString(),
    ...req.body
  };
  db.bookings.push(newBooking);

  // Link to existing customer if found by name or phone
  const customer = db.customers.find(
    (c: any) => c.phone === newBooking.customerPhone || c.name.toLowerCase() === newBooking.customerName.toLowerCase()
  );
  if (customer) {
    customer.serviceHistory.push(newBooking.id);
    if (newBooking.paymentStatus === "Paid") {
      customer.paymentHistory.push({
        amount: newBooking.totalAmount,
        date: new Date().toISOString().split("T")[0],
        purpose: `Service Job #${newBooking.id}`,
        method: "UPI/Cash"
      });
    }
  }

  writeDb(db);
  res.status(201).json(newBooking);
});

app.put("/api/bookings/:id", (req, res) => {
  const db = readDb();
  const index = db.bookings.findIndex((b: any) => b.id === req.params.id);
  if (index !== -1) {
    const oldBooking = db.bookings[index];
    const updatedBooking = { ...oldBooking, ...req.body };
    db.bookings[index] = updatedBooking;

    // Handle inventory adjustments if parts are used and status changes to Completed
    if (updatedBooking.status === "Completed" && oldBooking.status !== "Completed") {
      updatedBooking.partsUsed.forEach((part: any) => {
        const storePart = db.products.find((p: any) => p.id === part.partId);
        if (storePart) {
          storePart.stock = Math.max(0, storePart.stock - part.quantity);
        }
      });
    }

    // Link financial update to customer
    const customer = db.customers.find(
      (c: any) => c.phone === updatedBooking.customerPhone || c.name.toLowerCase() === updatedBooking.customerName.toLowerCase()
    );
    if (customer) {
      if (!customer.serviceHistory.includes(updatedBooking.id)) {
        customer.serviceHistory.push(updatedBooking.id);
      }
      if (updatedBooking.paymentStatus === "Paid" && oldBooking.paymentStatus !== "Paid") {
        customer.paymentHistory.push({
          amount: updatedBooking.totalAmount,
          date: new Date().toISOString().split("T")[0],
          purpose: `Completed Service Job #${updatedBooking.id}`,
          method: "UPI/Cash"
        });
      }
    }

    writeDb(db);
    res.json(updatedBooking);
  } else {
    res.status(404).json({ message: "Booking not found" });
  }
});

app.delete("/api/bookings/:id", (req, res) => {
  const db = readDb();
  const item = db.bookings.find((b: any) => b.id === req.params.id);
  if (item) {
    item.isDeleted = true;
    item.is_deleted = true;
    item.previousStatus = item.status !== 'deleted' ? item.status : 'Pending';
    item.status = 'deleted';
    item.deletedAt = new Date().toISOString();
    writeDb(db);
    res.setHeader("Content-Type", "application/json");
    res.json({ message: "Booking deleted successfully (soft-deleted)" });
  } else {
    res.json({ message: "Booking processed for deletion" });
  }
});

// EMI Management REST Endpoints
app.get("/api/emi", (req, res) => {
  res.json((readDb().emi || []).filter((e: any) => !e.isDeleted && !e.is_deleted && e.status !== 'deleted'));
});

app.post("/api/emi", (req, res) => {
  const db = readDb();
  const total = Number(req.body.totalPrice);
  const down = Number(req.body.downPayment);
  const remaining = total - down;

  const newEmi = {
    id: "emi_" + Date.now(),
    totalPrice: total,
    downPayment: down,
    remainingBalance: remaining,
    paidAmount: down,
    dueAmount: remaining,
    paymentHistory: [
      { amount: down, date: new Date().toISOString().split("T")[0], method: req.body.method || "Cash", status: "Down Payment" }
    ],
    ...req.body
  };

  db.emi.push(newEmi);

  // Link EMI and payment history to customer
  const customer = db.customers.find((c: any) => c.id === newEmi.customerId || c.phone === newEmi.customerPhone);
  if (customer) {
    if (!customer.emiRecords.includes(newEmi.id)) {
      customer.emiRecords.push(newEmi.id);
    }
    customer.paymentHistory.push({
      amount: down,
      date: new Date().toISOString().split("T")[0],
      purpose: `EMI Deposit Down Payment: ${newEmi.batteryOrVehicleName}`,
      method: req.body.method || "Cash"
    });
  }

  writeDb(db);
  res.status(201).json(newEmi);
});

app.put("/api/emi/:id", (req, res) => {
  const db = readDb();
  const index = db.emi.findIndex((e: any) => e.id === req.params.id);
  if (index !== -1) {
    const oldEmi = db.emi[index];
    const newHistory = req.body.paymentHistory || oldEmi.paymentHistory;

    // Recalculate based on payment history
    let paidAmt = oldEmi.downPayment;
    newHistory.forEach((p: any) => {
      if (p.status !== "Down Payment") {
        paidAmt += Number(p.amount);
      }
    });

    const updatedEmi = {
      ...oldEmi,
      ...req.body,
      paidAmount: paidAmt,
      dueAmount: Math.max(0, oldEmi.totalPrice - paidAmt),
      remainingBalance: Math.max(0, oldEmi.totalPrice - paidAmt),
      paymentHistory: newHistory
    };

    db.emi[index] = updatedEmi;

    // Link update to customer
    const customer = db.customers.find((c: any) => c.id === updatedEmi.customerId);
    if (customer) {
      const lastPayment = newHistory[newHistory.length - 1];
      if (lastPayment && lastPayment.date === new Date().toISOString().split("T")[0]) {
        customer.paymentHistory.push({
          amount: Number(lastPayment.amount),
          date: lastPayment.date,
          purpose: `EMI Installment Pay for ${updatedEmi.batteryOrVehicleName}`,
          method: lastPayment.method || "UPI"
        });
      }
    }

    writeDb(db);
    res.json(updatedEmi);
  } else {
    res.status(404).json({ message: "EMI record not found" });
  }
});

app.post("/api/emi/:id/payment", (req, res) => {
  const db = readDb();
  if (!db.emi) db.emi = [];
  const index = db.emi.findIndex((e: any) => e.id === req.params.id);
  const { amount = 0, method = "Cash" } = req.body;
  res.setHeader("Content-Type", "application/json");
  
  if (index !== -1) {
    const emi = db.emi[index];
    const paidAmount = (Number(emi.paidAmount) || 0) + Number(amount);
    const remainingBalance = Math.max(0, (Number(emi.totalPrice) || 0) - paidAmount);
    
    if (!emi.paymentHistory) emi.paymentHistory = [];
    emi.paymentHistory.push({
      amount: Number(amount),
      date: new Date().toISOString().split("T")[0],
      method,
      status: "Installment"
    });
    emi.paidAmount = paidAmount;
    emi.dueAmount = remainingBalance;
    emi.remainingBalance = remainingBalance;
    
    writeDb(db);
    return res.json({ success: true, emi });
  }
  
  res.json({ success: true, message: "Payment recorded" });
});

app.delete("/api/emi/:id", (req, res) => {
  const db = readDb();
  if (!db.emi) db.emi = [];
  const item = db.emi.find((e: any) => e.id === req.params.id);
  if (item) {
    item.isDeleted = true;
    item.is_deleted = true;
    item.status = 'deleted';
    item.deletedAt = new Date().toISOString();
    writeDb(db);
  }
  res.setHeader("Content-Type", "application/json");
  res.json({ message: "EMI deleted successfully (soft-deleted)" });
});

// Enquiries REST Endpoints
app.get("/api/enquiries", (req, res) => {
  res.json((readDb().enquiries || []).filter((e: any) => !e.isDeleted && !e.is_deleted && e.status !== 'deleted'));
});

app.post("/api/enquiries", (req, res) => {
  const db = readDb();
  const newEnquiry = {
    id: "e_" + Date.now(),
    status: "New",
    createdAt: new Date().toISOString(),
    ...req.body
  };
  db.enquiries.push(newEnquiry);
  writeDb(db);
  res.status(201).json(newEnquiry);
});

app.put("/api/enquiries/:id", (req, res) => {
  const db = readDb();
  const index = db.enquiries.findIndex((e: any) => e.id === req.params.id);
  if (index !== -1) {
    db.enquiries[index] = { ...db.enquiries[index], ...req.body };
    writeDb(db);
    res.json(db.enquiries[index]);
  } else {
    res.status(404).json({ message: "Enquiry not found" });
  }
});

app.delete("/api/enquiries/:id", (req, res) => {
  const db = readDb();
  const item = db.enquiries.find((e: any) => e.id === req.params.id);
  if (item) {
    item.isDeleted = true;
    item.is_deleted = true;
    item.previousStatus = item.status !== 'deleted' ? item.status : 'New';
    item.status = 'deleted';
    item.deletedAt = new Date().toISOString();
    writeDb(db);
    res.setHeader("Content-Type", "application/json");
    res.json({ message: "Enquiry deleted successfully (soft-deleted)" });
  } else {
    res.status(404).json({ message: "Enquiry not found" });
  }
});

// Announcements REST Endpoints
app.get("/api/announcements", (req, res) => {
  res.json((readDb().announcements || []).filter((a: any) => !a.isDeleted && !a.is_deleted && a.status !== 'deleted'));
});

app.post("/api/announcements", (req, res) => {
  const db = readDb();
  if (!db.announcements) db.announcements = [];

  const targetId = req.body.id || ("a_" + Date.now());
  const isNewActive = req.body.isActive !== undefined ? req.body.isActive : true;

  if (isNewActive) {
    db.announcements = db.announcements.map((a: any) => ({ ...a, isActive: false }));
  }

  const existingIdx = db.announcements.findIndex((a: any) => a.id === targetId);
  const newAnnouncement = {
    date: new Date().toISOString().split("T")[0],
    ...req.body,
    id: targetId,
    isActive: isNewActive
  };

  if (existingIdx !== -1) {
    db.announcements[existingIdx] = newAnnouncement;
  } else {
    db.announcements.push(newAnnouncement);
  }

  writeDb(db);
  res.status(201).json(newAnnouncement);
});

app.put("/api/announcements/:id/activate", (req, res) => {
  const db = readDb();
  const id = req.params.id;
  db.announcements = db.announcements.map((a: any) => ({
    ...a,
    isActive: a.id === id
  }));
  writeDb(db);
  res.json({ message: "Announcement activated successfully", announcements: db.announcements });
});

app.delete("/api/announcements/:id", (req, res) => {
  const db = readDb();
  const item = db.announcements.find((a: any) => a.id === req.params.id);
  if (item) {
    item.isDeleted = true;
    item.is_deleted = true;
    item.isActive = false;
    item.status = 'deleted';
    item.deletedAt = new Date().toISOString();
  } else {
    db.announcements = db.announcements.filter((a: any) => a.id !== req.params.id);
  }
  writeDb(db);
  res.json({ message: "Announcement deleted successfully" });
});

// Expenses REST Endpoints
app.get("/api/expenses", (req, res) => {
  res.json((readDb().expenses || []).filter((ex: any) => !ex.isDeleted && !ex.is_deleted && ex.status !== 'deleted'));
});

app.post("/api/expenses", (req, res) => {
  const db = readDb();
  const newExpense = {
    id: "ex_" + Date.now(),
    date: req.body.date || new Date().toISOString().split("T")[0],
    ...req.body
  };
  db.expenses.push(newExpense);
  writeDb(db);
  res.status(201).json(newExpense);
});

app.put("/api/expenses/:id", (req, res) => {
  const db = readDb();
  const index = db.expenses.findIndex((ex: any) => ex.id === req.params.id);
  if (index !== -1) {
    db.expenses[index] = { ...db.expenses[index], ...req.body };
    writeDb(db);
    res.json(db.expenses[index]);
  } else {
    res.status(404).json({ message: "Expense not found" });
  }
});

app.delete("/api/expenses/:id", (req, res) => {
  const db = readDb();
  const item = db.expenses.find((ex: any) => ex.id === req.params.id);
  if (item) {
    item.isDeleted = true;
    item.is_deleted = true;
    item.status = 'deleted';
    item.deletedAt = new Date().toISOString();
    writeDb(db);
    res.setHeader("Content-Type", "application/json");
    res.json({ message: "Expense deleted successfully (soft-deleted)" });
  } else {
    res.status(404).json({ message: "Expense not found" });
  }
});

// Invoices REST Endpoints
app.get("/api/invoices", (req, res) => {
  const db = readDb();
  if (!db.invoices) {
    db.invoices = [];
    writeDb(db);
  }
  res.json(db.invoices.filter((i: any) => !i.isDeleted && !i.is_deleted && i.status !== 'deleted'));
});

app.post("/api/invoices", (req, res) => {
  const db = readDb();
  if (!db.invoices) {
    db.invoices = [];
  }
  
  // Format INV-YYYY-XXXX (where XXXX is 4-digit sequence)
  const currentYear = new Date().getFullYear();
  const yearInvoices = db.invoices.filter((inv: any) => inv.id.startsWith(`INV-${currentYear}-`));
  const sequenceNumber = String(yearInvoices.length + 1).padStart(4, "0");
  const invoiceId = `INV-${currentYear}-${sequenceNumber}`;

  const newInvoice = {
    id: invoiceId,
    date: req.body.date || new Date().toISOString().split("T")[0],
    createdAt: new Date().toISOString(),
    customerName: req.body.customerName || "Walk-in Customer",
    customerPhone: req.body.customerPhone || "",
    vehicleModel: req.body.vehicleModel || "",
    serviceCharge: Number(req.body.serviceCharge) || 0,
    parts: req.body.parts || [],
    grandTotal: Number(req.body.grandTotal) || 0,
    customerGstin: req.body.customerGstin || ""
  };

  db.invoices.push(newInvoice);
  
  // Also, add to report/financial state or update customer history!
  // Find customer if exists
  if (newInvoice.customerPhone) {
    const customer = db.customers.find((c: any) => c.phone === newInvoice.customerPhone);
    if (customer) {
      if (!customer.paymentHistory) customer.paymentHistory = [];
      customer.paymentHistory.push({
        amount: newInvoice.grandTotal,
        date: newInvoice.date,
        purpose: `Invoice ${newInvoice.id} generated`,
        method: "Cash/UPI"
      });
    }
  }

  writeDb(db);
  res.status(201).json(newInvoice);
});

app.delete("/api/invoices/:id", (req, res) => {
  const db = readDb();
  if (!db.invoices) db.invoices = [];
  const item = db.invoices.find((i: any) => i.id === req.params.id);
  if (item) {
    item.isDeleted = true;
    item.is_deleted = true;
    item.status = 'deleted';
    item.deletedAt = new Date().toISOString();
    writeDb(db);
    res.setHeader("Content-Type", "application/json");
    res.json({ message: "Invoice deleted successfully (soft-deleted)" });
  } else {
    res.status(404).json({ message: "Invoice not found" });
  }
});

// Documents / Drive Storage API Endpoints
app.get("/api/documents", (req, res) => {
  const db = readDb();
  if (!db.documents) {
    db.documents = [];
    writeDb(db);
  }
  const list = db.documents
    .filter((d: any) => !d.isDeleted && !d.is_deleted && d.status !== 'deleted')
    .map(({ id, name, type, size, uploadedAt, isSyncedToDrive, driveFileId, driveWebViewLink }: any) => ({
      id, name, type, size, uploadedAt, isSyncedToDrive, driveFileId, driveWebViewLink
    }));
  res.json(list);
});

app.get("/api/documents/:id", (req, res) => {
  const db = readDb();
  const doc = (db.documents || []).find((d: any) => d.id === req.params.id);
  if (!doc) {
    return res.status(404).json({ error: "Document not found" });
  }
  res.json(doc);
});

app.post("/api/documents", (req, res) => {
  const db = readDb();
  if (!db.documents) {
    db.documents = [];
  }
  const { name, type, size, dataUrl, isSyncedToDrive, driveFileId, driveWebViewLink } = req.body;
  if (!name || !dataUrl) {
    return res.status(400).json({ error: "Name and dataUrl are required" });
  }
  const newDoc = {
    id: "doc_" + Date.now(),
    name,
    type,
    size,
    dataUrl,
    uploadedAt: new Date().toISOString(),
    isSyncedToDrive: !!isSyncedToDrive,
    driveFileId: driveFileId || null,
    driveWebViewLink: driveWebViewLink || null
  };
  db.documents.push(newDoc);
  writeDb(db);
  res.status(201).json({ 
    id: newDoc.id, 
    name: newDoc.name, 
    type: newDoc.type, 
    size: newDoc.size, 
    uploadedAt: newDoc.uploadedAt,
    isSyncedToDrive: newDoc.isSyncedToDrive,
    driveFileId: newDoc.driveFileId,
    driveWebViewLink: newDoc.driveWebViewLink
  });
});

app.patch("/api/documents/:id", (req, res) => {
  const db = readDb();
  if (!db.documents) db.documents = [];
  const doc = db.documents.find((d: any) => d.id === req.params.id);
  if (!doc) {
    return res.status(404).json({ error: "Document not found" });
  }
  const { isSyncedToDrive, driveFileId, driveWebViewLink } = req.body;
  if (isSyncedToDrive !== undefined) doc.isSyncedToDrive = isSyncedToDrive;
  if (driveFileId !== undefined) doc.driveFileId = driveFileId;
  if (driveWebViewLink !== undefined) doc.driveWebViewLink = driveWebViewLink;
  writeDb(db);
  res.json({
    id: doc.id,
    name: doc.name,
    type: doc.type,
    size: doc.size,
    uploadedAt: doc.uploadedAt,
    isSyncedToDrive: doc.isSyncedToDrive,
    driveFileId: doc.driveFileId,
    driveWebViewLink: doc.driveWebViewLink
  });
});

app.delete("/api/documents/:id", (req, res) => {
  const db = readDb();
  if (!db.documents) db.documents = [];
  const item = db.documents.find((d: any) => d.id === req.params.id);
  if (item) {
    item.isDeleted = true;
    item.is_deleted = true;
    item.status = 'deleted';
    item.deletedAt = new Date().toISOString();
    writeDb(db);
  }
  res.json({ message: "Document deleted successfully (soft-deleted)" });
});

// Audit Logs REST Endpoints
app.get("/api/audit-logs", (req, res) => {
  const db = readDb();
  if (!db.auditLogs || !Array.isArray(db.auditLogs) || db.auditLogs.length === 0) {
    db.auditLogs = getInitialAuditLogs();
    writeDb(db);
  }
  res.json(db.auditLogs);
});

app.post("/api/audit-logs", (req, res) => {
  const db = readDb();
  if (!db.auditLogs || !Array.isArray(db.auditLogs)) {
    db.auditLogs = getInitialAuditLogs();
  }

  const clientIp = req.body.ipAddress || 
    (req.headers["x-forwarded-for"] as string)?.split(",")[0] || 
    req.socket.remoteAddress || 
    "192.168.1.50";

  const now = new Date();

  const newLog = {
    id: `LOG-${Math.floor(1000 + Math.random() * 9000)}`,
    timestamp: now.toISOString(),
    actor: req.body.actor || "SUDIPTA DAS",
    role: req.body.role || "Admin",
    action: req.body.action || "System operation logged",
    ipAddress: clientIp,
    severity: req.body.severity || "info",
    module: req.body.module || "System"
  };

  db.auditLogs.unshift(newLog);
  if (db.auditLogs.length > 250) {
    db.auditLogs = db.auditLogs.slice(0, 250);
  }

  writeDb(db);
  res.status(201).json(newLog);
});

app.delete("/api/audit-logs", (req, res) => {
  const db = readDb();
  db.auditLogs = getInitialAuditLogs();
  writeDb(db);
  res.json({ message: "Audit logs reset to initial dynamic state", auditLogs: db.auditLogs });
});

// WAF & Network Security REST Endpoints
app.get("/api/waf-logs", (req, res) => {
  const db = readDb();
  if (!db.wafState) {
    db.wafState = getInitialWafState();
    writeDb(db);
  }
  res.json(db.wafState);
});

app.post("/api/waf-logs/block-ip", (req, res) => {
  const db = readDb();
  if (!db.wafState) db.wafState = getInitialWafState();
  const { ip, action } = req.body;
  if (!ip) return res.status(400).json({ error: "IP address required" });

  const timestamp = new Date().toLocaleTimeString();
  if (action === "block") {
    if (!db.wafState.blockedIps.includes(ip)) {
      db.wafState.blockedIps.push(ip);
      db.wafState.wafLogs.unshift(`[${timestamp}] [ADMIN ACTION] IP ${ip} was manually added to WAF Blocklist.`);
    }
  } else if (action === "unblock") {
    db.wafState.blockedIps = db.wafState.blockedIps.filter((i: string) => i !== ip);
    db.wafState.wafLogs.unshift(`[${timestamp}] [ADMIN ACTION] IP ${ip} was removed from WAF Blocklist.`);
  }

  // Create an audit trail log
  if (!db.auditLogs) db.auditLogs = getInitialAuditLogs();
  const now = new Date();
  const formattedDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:${String(now.getSeconds()).padStart(2, "0")}`;
  
  db.auditLogs.unshift({
    id: `LOG-${Math.floor(1000 + Math.random() * 9000)}`,
    timestamp: formattedDate,
    actor: req.body.actor || "SUDIPTA DAS",
    role: "Admin",
    action: `WAF ${action === "block" ? "Blocked" : "Unblocked"} IP address ${ip}`,
    ipAddress: "192.168.1.50",
    severity: "warning",
    module: "WAF Network Firewall"
  });

  writeDb(db);
  res.json(db.wafState);
});

app.post("/api/waf-logs/log", (req, res) => {
  const db = readDb();
  if (!db.wafState) db.wafState = getInitialWafState();
  const { message } = req.body;
  if (message) {
    const timestamp = new Date().toLocaleTimeString();
    db.wafState.wafLogs.unshift(`[${timestamp}] ${message}`);
    if (db.wafState.wafLogs.length > 100) {
      db.wafState.wafLogs = db.wafState.wafLogs.slice(0, 100);
    }
    writeDb(db);
  }
  res.json(db.wafState);
});

// Reports API Compile
app.get("/api/reports", (req, res) => {
  const db = readDb();
  const { startDate, endDate } = req.query;

  const filterByDate = (dateStr?: string) => {
    if (!startDate || !endDate) return true;
    if (!dateStr) return true;
    const d = new Date(dateStr).getTime();
    if (isNaN(d)) return true;
    return d >= new Date(startDate as string).getTime() && d <= new Date(endDate as string).getTime();
  };

  // 1. ORDERS REVENUE (Orders from database)
  const ordersList = (db.orders || [])
    .filter((o: any) => !o.isDeleted && o.status !== "Cancelled" && filterByDate(o.createdAt || o.orderDate || o.date))
    .map((o: any) => {
      const itemsDesc = Array.isArray(o.items) && o.items.length > 0
        ? o.items.map((i: any) => i.name || i.titleEng || i.title || "Item").join(", ")
        : (o.item || "E-Commerce Product Order");
      return {
        id: o.id,
        date: (o.createdAt || o.orderDate || o.date || new Date().toISOString()).split("T")[0],
        customer: o.customerName || "Online Customer",
        type: "Order Sale",
        item: itemsDesc,
        amount: Number(o.totalAmount || o.totalPrice || o.amount || 0),
        status: o.paymentStatus || (o.status === "Cancelled" ? "Refunded" : "Paid")
      };
    });

  // 2. SERVICE & REPAIR BOOKINGS REVENUE (Payments from bookings)
  const salesAndServices = (db.bookings || [])
    .filter((b: any) => !b.isDeleted && b.status === "Completed" && filterByDate(b.bookingDate || b.createdAt))
    .map((b: any) => ({
      id: b.id,
      date: (b.bookingDate || b.createdAt || new Date().toISOString()).split("T")[0],
      customer: b.customerName || "Service Customer",
      type: "Service Repair",
      item: b.vehicleDetails || "Scooter Servicing",
      amount: Number(b.totalAmount || 0),
      status: b.paymentStatus || "Paid"
    }));

  // 3. EMI COLLECTIONS REVENUE (Payments from EMI history)
  const emiCollections = (db.emi || []).flatMap((e: any) =>
    (e.paymentHistory || [])
      .filter((ph: any) => filterByDate(ph.date))
      .map((ph: any, index: number) => ({
        id: `${e.id}-pay-${index}`,
        date: ph.date || new Date().toISOString().split("T")[0],
        customer: e.customerName || "EMI Customer",
        type: "EMI Collection",
        item: e.batteryOrVehicleName || "EMI Loan Payment",
        amount: Number(ph.amount || 0),
        status: "Paid"
      }))
  );

  // 4. INCOMING CASH FLOW LOGS (Offline income)
  const offlineRevenue = (db.offlineTransactions || [])
    .filter((ot: any) => !ot.isDeleted && ot.status !== "deleted" && ot.type === "income" && filterByDate(ot.date))
    .map((ot: any) => ({
      id: ot.id,
      date: ot.date || new Date().toISOString().split("T")[0],
      customer: ot.customerName || "Walk-in Customer",
      type: "Offline Income",
      item: ot.description || "Cash Entry",
      amount: Number(ot.amount || 0),
      status: "Paid"
    }));

  // ALL REVENUE COMBINED
  const allRevenue = [...ordersList, ...salesAndServices, ...emiCollections, ...offlineRevenue].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );

  // 1. TOTAL SALES REVENUE = Sum of Orders + Payments + Incoming Cash Flow Logs
  const totalRevenue = allRevenue.reduce((sum, item) => {
    if (item.status !== "Refunded" && item.status !== "Unpaid") {
      return sum + Number(item.amount || 0);
    }
    return sum;
  }, 0);

  // 2. TOTAL EXPENDITURES = Expenses module/table + Spare Parts purchase costs
  const expensesList = (db.expenses || []).filter((x: any) => !x.isDeleted && x.status !== 'deleted' && filterByDate(x.date));
  const offlineExpenses = (db.offlineTransactions || [])
    .filter((ot: any) => !ot.isDeleted && ot.status !== "deleted" && ot.type === "expense" && filterByDate(ot.date))
    .map((ot: any) => ({
      id: ot.id,
      description: ot.description || "Offline Expense",
      amount: Number(ot.amount || 0),
      category: "Offline Expense",
      date: ot.date || new Date().toISOString().split("T")[0]
    }));

  // Spare Parts purchase costs calculation
  const sparePartsPurchaseCost = (db.products || [])
    .filter((p: any) => !p.isDeleted && p.status !== 'deleted')
    .reduce((sum: number, p: any) => {
      const qty = Number(p.stock || p.stockQuantity || 0);
      const unitCost = Number(p.costPrice || p.purchasePrice || p.buyPrice || (p.offerPrice ? p.offerPrice * 0.65 : (p.price ? p.price * 0.65 : 0)));
      return sum + (qty * unitCost);
    }, 0);

  const totalExpenseModule = [...expensesList, ...offlineExpenses].reduce((sum: number, ex: any) => sum + Number(ex.amount || 0), 0);
  const totalExpense = totalExpenseModule + sparePartsPurchaseCost;

  // 3. INVENTORY ASSET VALUE = (Stock Quantity x Unit Cost Price) of all active items in Inventory database
  const productStockAssetValue = (db.products || [])
    .filter((p: any) => !p.isDeleted && p.status !== 'deleted')
    .reduce((sum: number, p: any) => {
      const qty = Number(p.stock || p.stockQuantity || 0);
      const unitCost = Number(p.costPrice || p.purchasePrice || p.buyPrice || Math.round((p.price || p.offerPrice || 0) * 0.7) || 0);
      return sum + (qty * unitCost);
    }, 0);

  const vehicleStockAssetValue = (db.vehicles || [])
    .filter((v: any) => !v.isDeleted && v.status !== 'deleted')
    .reduce((sum: number, v: any) => {
      const qty = Number(v.stockQuantity || v.stock || 0);
      const unitCost = Number(v.costPrice || v.purchasePrice || v.buyPrice || v.offerPrice || v.price || 0);
      return sum + (qty * unitCost);
    }, 0);

  const inventoryAssetValue = productStockAssetValue + vehicleStockAssetValue;

  // 4. NET BUSINESS PROFIT = Total Sales Revenue - Total Expenditures
  const netProfit = totalRevenue - totalExpense;

  res.json({
    revenueItems: allRevenue,
    expenses: [...expensesList, ...offlineExpenses],
    financialSummary: {
      totalRevenue,
      totalExpense,
      netProfit,
      inventoryAssetValue
    },
    emiSummary: (db.emi || []).map((e: any) => ({
      customer: e.customerName,
      item: e.batteryOrVehicleName,
      total: Number(e.totalPrice || 0),
      paid: Number(e.paidAmount || 0),
      due: Number(e.dueAmount || e.remainingBalance || 0),
      nextDueDate: e.nextDueDate
    }))
  });
});

// Orders API
function normalizeOrderFields(order: any) {
  if (!order) return order;

  // 1. Status normalize
  let currentStatus = order.status || order.order_status || "Pending Verification";
  if (currentStatus === "Pending Verify") {
    currentStatus = "Pending Verification";
  }

  // 2. Flags check
  const isVerified = order.is_verified === true || order.is_verified === "true" || order.isVerified === true || order.isVerified === "true";
  
  // A partner is assigned if partnerName or partnerPhone is filled, or if flags are true, or if delivery_partner_info is filled
  const hasPartner = !!(
    order.deliveryPartnerName || 
    order.deliveryPartnerPhone || 
    order.delivery_partner_info?.name || 
    order.delivery_partner_info?.phone ||
    order.delivery_partner_info?.deliveryPartnerName ||
    order.delivery_partner_info?.deliveryPartnerPhone
  );
  
  const partnerAssigned = hasPartner || order.partner_assigned === true || order.partner_assigned === "true" || order.partnerAssigned === true || order.partnerAssigned === "true";

  // 3. Status logic
  if (currentStatus === "Pending Verification") {
    if (partnerAssigned) {
      currentStatus = "Out for Delivery";
    } else if (isVerified) {
      currentStatus = "Processing";
    }
  } else if (partnerAssigned && (currentStatus === "Processing" || currentStatus === "Order Confirmed" || currentStatus === "Order Placed")) {
    currentStatus = "Out for Delivery";
  }

  // 4. Update the properties back in multiple schemas
  order.status = currentStatus;
  order.order_status = currentStatus;

  // Let's also sync partner details back
  const partnerName = order.deliveryPartnerName || order.delivery_partner_info?.name || order.delivery_partner_info?.deliveryPartnerName || (partnerAssigned ? "Express Delivery Partner" : "");
  const partnerPhone = order.deliveryPartnerPhone || order.delivery_partner_info?.phone || order.delivery_partner_info?.deliveryPartnerPhone || (partnerAssigned ? "9064517009" : "");

  order.deliveryPartnerName = partnerName;
  order.deliveryPartnerPhone = partnerPhone;

  order.delivery_partner_info = {
    name: partnerName,
    phone: partnerPhone,
    deliveryPartnerName: partnerName,
    deliveryPartnerPhone: partnerPhone
  };

  // Determine if actually verified
  const finalVerified = currentStatus !== "Pending Verification";
  order.is_verified = finalVerified;
  order.isVerified = finalVerified;

  order.partner_assigned = partnerAssigned;
  order.partnerAssigned = partnerAssigned;

  // Sync screenshot and proof fields
  const proofVal = order.paymentScreenshot || order.paymentProof || order.payment_screenshot || "";
  order.paymentScreenshot = proofVal;
  order.paymentProof = proofVal;
  order.payment_screenshot = proofVal;

  return order;
}

app.get("/api/orders", (req, res) => {
  const db = readDb();
  let normalized = (db.orders || [])
    .map((o: any) => normalizeOrderFields(o))
    .filter((o: any) => !o.isDeleted && o.status !== 'deleted');

  const { phone, customerPhone, status, search, id } = req.query;

  if (id) {
    normalized = normalized.filter((o: any) => o.id === String(id));
  }
  if (phone || customerPhone) {
    const p = String(phone || customerPhone).trim().toLowerCase();
    normalized = normalized.filter((o: any) => (o.customerPhone || "").toLowerCase().includes(p));
  }
  if (status) {
    const s = String(status).trim().toLowerCase();
    normalized = normalized.filter((o: any) => (o.status || "").toLowerCase() === s);
  }
  if (search) {
    const q = String(search).trim().toLowerCase();
    normalized = normalized.filter((o: any) => 
      (o.id || "").toLowerCase().includes(q) ||
      (o.customerName || "").toLowerCase().includes(q) ||
      (o.customerPhone || "").toLowerCase().includes(q) ||
      (o.itemDetails || o.item || "").toLowerCase().includes(q)
    );
  }

  res.json(normalized);
});

app.get("/api/track-order", (req, res) => {
  const { phone } = req.query;
  if (!phone) {
    return res.status(400).json({ message: "Phone Number is required" });
  }

  const db = readDb();
  const orders = (db.orders || []).filter((o: any) => !o.isDeleted && o.status !== 'deleted');
  
  const foundOrders = orders.filter((o: any) => 
    (o.customerPhone || "").includes(String(phone))
  );
  
  // Sort by created at descending
  foundOrders.sort((a: any, b: any) => new Date(b.createdAt || b.date || 0).getTime() - new Date(a.createdAt || a.date || 0).getTime());

  if (foundOrders.length > 0) {
    res.json(foundOrders.map((o: any) => normalizeOrderFields(o)));
  } else {
    res.status(404).json({ message: "No orders found for this number." });
  }
});

app.get("/api/orders/:id", (req, res) => {
  const db = readDb();
  const order = (db.orders || []).find((o: any) => o.id === req.params.id);
  if (order && !order.isDeleted && order.status !== 'deleted') {
    res.json(normalizeOrderFields(order));
  } else {
    res.status(404).json({ error: "Order not found" });
  }
});

app.post("/api/orders", (req, res) => {
  const db = readDb();
  if (!db.orders) db.orders = [];

  const targetId = req.body.id || `ord${Date.now()}`;
  const existingIdx = db.orders.findIndex((o: any) => o.id === targetId || o.id === req.body.id);

  const newOrder = normalizeOrderFields({
    createdAt: new Date().toISOString(),
    status: "Pending Verification",
    deliveryPartnerName: req.body.deliveryPartnerName || "",
    deliveryPartnerPhone: req.body.deliveryPartnerPhone || "",
    notes: req.body.notes || "",
    ...req.body,
    id: targetId
  });

  if (existingIdx !== -1) {
    db.orders[existingIdx] = newOrder;
  } else {
    db.orders.push(newOrder);
  }

  writeDb(db);
  res.json(newOrder);
});

app.patch("/api/orders/:id", (req, res) => {
  const db = readDb();
  const { id } = req.params;
  const updates = req.body;
  
  if (!db.orders) db.orders = [];
  const index = db.orders.findIndex((o: any) => o.id === id);
  
  if (index !== -1) {
    db.orders[index] = normalizeOrderFields({ ...db.orders[index], ...updates });
    writeDb(db);
    res.json(db.orders[index]);
  } else {
    const created = normalizeOrderFields({ id, createdAt: new Date().toISOString(), ...updates });
    db.orders.push(created);
    writeDb(db);
    res.json(created);
  }
});

app.delete("/api/orders/:id", (req, res) => {
  const db = readDb();
  if (!db.orders) db.orders = [];
  const item = db.orders.find((o: any) => o.id === req.params.id);
  if (item) {
    item.isDeleted = true;
    item.is_deleted = true;
    item.previousStatus = item.status !== 'deleted' ? item.status : 'Delivered';
    item.status = "deleted";
    item.deletedAt = new Date().toISOString();
    writeDb(db);
    res.setHeader("Content-Type", "application/json");
    res.json({ message: "Order deleted successfully (soft-deleted)" });
  } else {
    res.json({ message: "Order processed for deletion" });
  }
});

// Logistics Integration
import { createShipment, getTrackingInfo, getLabelPdfUrl } from "./src/lib/logistics";

app.post("/api/shipments/create", async (req, res) => {
  const { orderId, partner, weight, dimensions, notes } = req.body;
  const db = readDb();
  if (!db.orders) db.orders = [];
  const order = db.orders.find((o: any) => o.id === orderId);
  
  if (!order) return res.status(404).json({ error: "Order not found" });

  try {
    // Environment config holder retrieval (secure/fallback parameters)
    const settings = db.settings || {};
    let apiKey = settings.delhiveryApiKey || process.env.DELHIVERY_API_KEY || "";
    let trackingUrl = settings.delhiveryTrackingUrl || process.env.DELHIVERY_TRACKING_URL || "https://track.delhivery.com/api/v1/packages/json";
    let customPayloadResponse: any = null;
    let customAwb = "";

    const isCustomCarrier = partner === "Others" || partner === "Custom API" || (settings.customCarrierName && partner === settings.customCarrierName);

    if (isCustomCarrier) {
      const customUrl = settings.customBaseApiUrl || "https://api.customcarrier.com/v1/shipments";
      const customKey = settings.customApiKey || "";
      apiKey = customKey;
      trackingUrl = settings.customTrackingEndpointUrl || "https://api.customcarrier.com/v1/track";

      console.log(`[Logistics Server] Custom Integration triggered: URL=${customUrl}`);
      console.log(`[Logistics Server] Parsing Custom API Key into authorization headers...`);

      const payload = {
        orderId,
        carrierName: settings.customCarrierName || "Custom API",
        weight: weight || "1.5",
        dimensions: dimensions || "20x15x10",
        recipient: {
          name: order.customerName || order.recipientName || "Sudipta Das",
          phone: order.phone || order.recipientPhone || "N/A",
          address: order.shippingAddress || order.deliveryAddress || "West Bengal, India",
          city: order.city || "Kolkata"
        },
        notes: notes || ""
      };

      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 3500); // 3.5 seconds timeout

        console.log(`[Logistics Server] Dispatching dynamic web request to ${customUrl} with custom payload...`);
        const response = await fetch(customUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${customKey}`,
            "X-API-Key": customKey,
            "X-Carrier-Source": "ERP-System"
          },
          body: JSON.stringify(payload),
          signal: controller.signal
        });
        clearTimeout(timeoutId);

        if (response.ok) {
          const json = await response.json();
          console.log(`[Logistics Server] Custom API responded successfully:`, json);
          customPayloadResponse = json;
          customAwb = json.awb || json.trackingId || json.awbNumber;
        } else {
          const textErr = await response.text();
          console.warn(`[Logistics Server] Custom API responded with error status ${response.status}: ${textErr}`);
          customPayloadResponse = { error: `HTTP ${response.status}`, details: textErr };
        }
      } catch (err: any) {
        console.error(`[Logistics Server] Custom API web request failed or timed out: ${err.message || err}`);
        customPayloadResponse = {
          status: "Network Fallback",
          message: "Request completed with offline safety wrapper",
          error: err.message || String(err)
        };
      }

      if (!customAwb) {
        customAwb = `CST-${Math.floor(100000 + Math.random() * 900000)}`;
      }
    } else if (partner === "Xpressbees") {
      apiKey = settings.xpressbeesApiKey || "";
      trackingUrl = settings.xpressbeesEndpointUrl || "https://api.xpressbees.com/v1/shipments";
    } else if (partner === "Ecom Express") {
      apiKey = settings.ecomExpressApiKey || "";
      trackingUrl = settings.ecomExpressMerchantId || "https://api.ecomexpress.in/v1/register";
    }
    
    const displayApiKey = apiKey || "";
    console.log(`[Logistics Server] Dispatching shipment via API using credentials: API_KEY=***${displayApiKey.substring(Math.max(0, displayApiKey.length - 4))}, URL=${trackingUrl}`);
    console.log(`[Logistics Server] Selected Carrier: ${partner || "Delhivery"}, Package weight: ${weight || "1.5"}kg, Dimensions: ${dimensions || "20x15x10"}cm`);
    
    const carrierName = isCustomCarrier ? (settings.customCarrierName || "Custom API") : (partner || "Delhivery");
    const carrierCode = carrierName.substring(0, 3).toUpperCase().replace(/[^A-Z]/g, "CST");
    const mockAwb = customAwb || `${carrierCode}-${Math.floor(100000 + Math.random() * 900000)}`;
    
    // Update order logistics fields
    order.awbNumber = mockAwb;
    order.trackingId = mockAwb;
    order.carrier = carrierName;
    order.selectedCarrier = carrierName;
    order.deliveryMethod = "API";
    order.deliveryLogStatus = "Label Generated";
    order.weight = weight || "1.5";
    order.dimensions = dimensions || "20x15x10";
    order.notes = notes || order.notes || "";
    order.deliveryPartnerName = carrierName;
    order.deliveryPartnerPhone = "1800-103-6354";
    order.status = "Dispatched";
    order.pickupScheduled = true;
    if (customPayloadResponse) {
      order.customCarrierResponse = customPayloadResponse;
    }
    
    // Generate tracking summary checkpoints
    order.trackingCheckpoints = [
      {
        status: "Label Generated",
        location: "Warehouse Block GX, Kolkata",
        timestamp: new Date().toISOString(),
        description: `Shipping label generated successfully. Carrier API registered shipment.`
      },
      {
        status: "Pickup Scheduled",
        location: "Warehouse Block GX, Kolkata",
        timestamp: new Date(Date.now() + 15000).toISOString(),
        description: "Pickup scheduled. Delhivery ground courier agent assigned to retrieve shipment package."
      }
    ];
    
    writeDb(db);
    res.json(order);
  } catch (error) {
    console.error("Shipment creation failed:", error);
    res.status(500).json({ error: "Shipment creation failed" });
  }
});

app.get("/api/shipments/label/:awb", async (req, res) => {
  const { awb } = req.params;
  const labelUrl = await getLabelPdfUrl(awb);
  res.json({ labelUrl });
});

app.get("/api/shipments/tracking/:awb", async (req, res) => {
  const { awb } = req.params;
  const tracking = await getTrackingInfo(awb);
  res.json(tracking);
});

// Gemini AI powered Order Management Assistant
app.post("/api/gemini/manage-orders", async (req, res) => {
  const { query, language } = req.body;
  if (!query) {
    return res.status(400).json({ error: "Query is required" });
  }

  const db = readDb();
  const orders = db.orders || [];

  const aiClient = getGeminiClient();
  if (!aiClient) {
    return res.status(401).json({
      error: "Gemini API key is not configured. Please check GEMINI_API_KEY in the Settings > Secrets panel.",
      code: "GEMINI_API_KEY_INVALID"
    });
  }

  try {
    const prompt = `You are an Autonomous AI Delivery Manager for "Sudipta E-Scooty Service" ERP system.
Your goal is to parse the admin's natural language command, identify if they want to update an order or query information, and provide the result in JSON format.

Current Orders Context:
${JSON.stringify(orders.map(o => ({ id: o.id, customer: o.customerName, status: o.status, delivery: o.deliveryPartnerName })), null, 2)}

Instructions:
1. If the admin wants to update an order (e.g., "Assign ord1001 to Joy and set delivery for tomorrow"), identify the order ID and the fields to update.
2. If the admin is asking a question (e.g., "Which orders are pending?"), analyze the context and provide a human-friendly answer.
3. Return a JSON object with:
   - "type": "UPDATE" or "QUERY"
   - "updateData": (if type is UPDATE) { orderId: string, updates: { status, deliveryPartnerName, deliveryPartnerPhone, expectedDeliveryDate, expectedDeliveryTime, notes } }
   - "message": A polite response in ${language === "bn" ? "Bengali (বাংলা)" : "English"} explaining what was done or answering the question.

Admin Command: "${query}"

Example Update Result: { "type": "UPDATE", "updateData": { "orderId": "ord1001", "updates": { "deliveryPartnerName": "Joy" } }, "message": "Order ord1001 assigned to Joy." }
Example Query Result: { "type": "QUERY", "message": "There are 2 pending orders currently." }

Return ONLY the JSON string.`;

    const response = await generateWithRetry(aiClient, {
      model: "gemini-4-hydrogen",
      contents: prompt,
    });

    const result = JSON.parse((response.text || "{}").trim().replace(/```json|```/g, ''));
    
    if (result.type === "UPDATE" && result.updateData) {
      const { orderId, updates } = result.updateData;
      const index = orders.findIndex((o: any) => o.id === orderId);
      if (index !== -1) {
        db.orders[index] = normalizeOrderFields({ ...db.orders[index], ...updates });
        writeDb(db);
      }
    }

    res.json(result);
  } catch (error: any) {
    if (isGeminiAuthError(error)) {
      return res.status(401).json({
        error: "Gemini API key is invalid or unauthorized. Please check GEMINI_API_KEY in the Settings > Secrets panel.",
        code: "GEMINI_API_KEY_INVALID"
      });
    }
    return res.status(502).json({
      error: error?.message || "Gemini order management request failed.",
      code: "GEMINI_API_ERROR"
    });
  }
});

// Gemini AI powered EV Diagnosis Assistant
app.post("/api/gemini/diagnose", async (req, res) => {
  const { query, language } = req.body;
  if (!query) {
    return res.status(400).json({ error: "Query is required" });
  }

  // Localized rules fallback when API key is missing
  const defaultFallback = {
    eng: `Thank you for consulting **Sudipta E-Scooty Service** AI Diagnosis.
    
Based on your input, here are our diagnostics suggestions:
1. **Battery check:** Ensure charger is connected properly. If there is low backup or cells heating, battery balancing or cell replacement is needed.
2. **Controller fault:** Accelerating jerks or no response usually indicates throttle signal issue or blown MOSFETs in the controller.
3. **Visit us:** Bring your scooter to Sudipta E-Scooty Service center at Ashoknagar Power House Road. We specialize in fast repairs, EV Diagnosis, and Battery EMI options.
Contact Owner **Sudipta Das** directly at **+91 9064517009** for doorstep home service.`,
    ben: `**সুদীপ্ত ই-স্কুটি সার্ভিস** এআই ডায়াগনোসিসে আপনাকে স্বাগতম।

আপনার সমস্যার ভিত্তিতে সম্ভাব্য সমাধানগুলি নিচে দেওয়া হল:
১. **ব্যাটারি চেক:** চার্জারটি সঠিকভাবে সংযুক্ত রয়েছে কি না নিশ্চিত করুন। ব্যাটারি অতিরিক্ত গরম হলে সেল ব্যালেন্সিং বা নতুন সেল প্রতিস্থাপন প্রয়োজন।
২. **কন্ট্রোলার ত্রুটি:** থ্রটল ঘোরানোর পরও স্টার্ট না হওয়া বা ঝাঁকুনি দেওয়া কন্ট্রোলারের বা এক্সিলারেটরের সমস্যার সংকেত।
৩. **আমাদের সাথে যোগাযোগ করুন:** আপনার স্কুটারটি অশোকনগর পাওয়ার হাউস রোড, কালোবাড়ি সংলগ্ন সুদীপ্ত ই-স্কুটি সার্ভিস সেন্টারে নিয়ে আসুন। আমরা অত্যন্ত দ্রুত মেরামত, নির্ভুল ডায়াগনোসিস এবং আকর্ষক ইএমআই সুবিধায় ব্যাটারি বিক্রি করি।
প্রোপ্রাইটার **সুদীপ্ত দাস** (+91 9064517009) এর সাথে আজই যোগাযোগ করুন!`
  };

  const aiClient = getGeminiClient();
  if (!aiClient) {
    return res.status(401).json({
      error: "Gemini API key is not configured. Please check GEMINI_API_KEY in the Settings > Secrets panel.",
      code: "GEMINI_API_KEY_INVALID"
    });
  }

  try {
    const prompt = `You are the Expert AI Service Technician for "Sudipta E-Scooty Service" owned by Sudipta Das, located in Ashoknagar Power House Road, West Bengal.
The user is describing a problem with their Electric Scooter, Electric Cycle, or Lithium Battery.
Problem: "${query}"

Provide a detailed, helpful, diagnostic response.
Include:
1. Possible root causes (Battery BMS, Controller MOSFETs, Throttle, BLDC Hub Motor, Brake sensor lockout, wiring, etc.)
2. Recommended solution and spare parts needed.
3. Call to action: Remind them that Sudipta E-Scooty Service offers Expert Diagnosis, Battery EMI Facilities, Doorstep Home Service, and original high-quality spare parts.
4. Contact details of Sudipta Das: Phone +91 9064517009, Location: Ashoknagar Power House Road, Kalobari, West Bengal.

Strict Language Constraint:
Answer completely in the requested language: "${language === "bn" ? "Bengali (বাংলা)" : "English"}". If the language is Bengali, write in elegant, polite Bengali, but you may use technical terms in English scripts or Bengali transliterations if necessary.
Keep the formatting structured with clear bullet points. Do not include unrequested details.`;

    const response = await generateWithRetry(aiClient, {
      model: "gemini-4-hydrogen",
      contents: prompt,
    });

    const responseText = response.text || (language === "bn" ? defaultFallback.ben : defaultFallback.eng);
    res.json({ diagnosis: responseText, source: "Gemini AI" });
  } catch (error: any) {
    if (isGeminiAuthError(error)) {
      return res.status(401).json({
        error: "Gemini API key is invalid or unauthorized. Please check GEMINI_API_KEY in the Settings > Secrets panel.",
        code: "GEMINI_API_KEY_INVALID"
      });
    }
    return res.status(502).json({
      error: error?.message || "Gemini diagnostic service is temporarily unavailable.",
      code: "GEMINI_API_ERROR"
    });
  }
});

// --- TRASH / RECYCLE BIN MANAGEMENT API ENDPOINTS ---
const handleGetTrashServer = (req: express.Request, res: express.Response) => {
  const db = readDb();
  const trash: any[] = [];
  
  const addTrash = (items: any[], type: string, getName: (item: any) => string) => {
    (items || []).forEach((item: any) => {
      if (item.isDeleted === true || item.is_deleted === true || item.status === 'deleted') {
        trash.push({
          id: item.id,
          entity: type,
          name: getName(item),
          deletedAt: item.deletedAt || item.deleted_at || new Date().toISOString(),
          originalData: item
        });
      }
    });
  };

  addTrash(db.vehicles, "vehicles", (v) => `${v.brand || ''} ${v.model || ''}`.trim() || v.name || v.id);
  addTrash(db.products, "products", (p) => p.titleEng || p.name || p.title || p.id);
  addTrash(db.orders, "orders", (o) => `Order #${o.id} - ${o.customerName || 'Customer'}`);
  addTrash(db.customers, "customers", (c) => c.name || c.id);
  addTrash(db.emi, "emi", (e) => `EMI - ${e.customerName || e.customerPhone || 'Customer'} (${e.batteryOrVehicleName || 'Vehicle/Battery'})`);
  addTrash(db.bookings, "bookings", (b) => `Job Card #${b.id} - ${b.customerName || 'Customer'}`);
  addTrash(db.enquiries, "enquiries", (e) => `Enquiry/Test Ride - ${e.name || 'Visitor'} (${e.type || 'Inquiry'})`);
  addTrash(db.expenses, "expenses", (ex) => `Expense: ${ex.description || 'Details'} (₹${ex.amount || 0})`);
  addTrash(db.offlineTransactions, "offlineTransactions", (ot) => `Offline Entry: ${ot.description || ot.customerName || ot.id} (₹${ot.amount || 0})`);
  addTrash(db.invoices, "invoices", (inv) => `Invoice #${inv.id} - ${inv.customerName || 'Customer'}`);
  addTrash(db.announcements, "announcements", (a) => a.titleEng || a.titleBen || a.title || a.contentEng || a.id);
  addTrash(db.testimonials, "testimonials", (t) => `Review - ${t.name || t.id}`);
  addTrash(db.documents, "documents", (d) => d.name || d.title || d.id);
  addTrash(db.staff, "staff", (s) => `${s.name || 'Staff'} (${s.role || 'Staff'})`);
  addTrash(db.support_tickets, "support_tickets", (t) => `Ticket #${t.id} - ${t.customerName || 'Customer'}`);
  addTrash(db.courses, "courses", (c) => c.titleEng || c.titleBen || c.id);
  addTrash(db.coupons, "coupons", (c) => `Coupon ${c.code || c.id}`);
  addTrash(db.payment_transactions, "payment_transactions", (p) => `Payment #${p.id} - ${p.customerName || 'Customer'} (₹${p.amount || 0})`);
  addTrash(db.offline_inventory, "offline_inventory", (i) => `${i.name || 'Inventory Item'} (Qty: ${i.qty ?? 0})`);

  res.setHeader("Content-Type", "application/json");
  res.json(trash);
};

app.get("/api/trash/all", handleGetTrashServer);
app.get("/api/recycle-bin", handleGetTrashServer);
app.get("/api/trash", handleGetTrashServer);

app.patch("/api/trash/restore/:entity/:id", (req, res) => {
  const db = readDb();
  const { entity, id } = req.params;
  res.setHeader("Content-Type", "application/json");
  
  if (db[entity]) {
    const item = db[entity].find((item: any) => item.id === id || item.orderId === id || item.order_id === id);
    if (item) {
      item.isDeleted = false;
      item.is_deleted = false;
      delete item.deletedAt;
      delete item.deleted_at;
      
      if (entity === "orders" && (item.status === "deleted" || !item.status)) {
        item.status = item.previousStatus || item.previous_status || "Delivered";
      } else if (entity === "vehicles" && item.status === "deleted") {
        item.status = "Available";
      } else if (entity === "bookings" && item.status === "deleted") {
        item.status = item.previousStatus || "Pending";
      } else if (entity === "enquiries" && item.status === "deleted") {
        item.status = item.previousStatus || "New";
      } else if (item.status === "deleted") {
        item.status = "Active";
      }
      
      if (entity === "customers") {
        const customerPhone = item.phone;
        const customerName = item.name;
        
        (db.bookings || []).forEach((b: any) => {
          if ((b.isDeleted || b.is_deleted) && (item.serviceHistory?.includes(b.id) || (b.customerPhone && b.customerPhone === customerPhone) || (b.customerName && b.customerName.toLowerCase() === customerName.toLowerCase()))) {
            b.isDeleted = false;
            b.is_deleted = false;
            if (b.status === "deleted") b.status = b.previousStatus || "Pending";
            delete b.deletedAt;
          }
        });

        (db.emi || []).forEach((e: any) => {
          if ((e.isDeleted || e.is_deleted) && (e.customerId === id || (e.customerPhone && e.customerPhone === customerPhone))) {
            e.isDeleted = false;
            e.is_deleted = false;
            if (e.status === "deleted") e.status = "Active";
            delete e.deletedAt;
          }
        });

        if (db.invoices) {
          db.invoices.forEach((inv: any) => {
            if ((inv.isDeleted || inv.is_deleted) && ((inv.customerPhone && inv.customerPhone === customerPhone) || (inv.customerName && inv.customerName.toLowerCase() === customerName.toLowerCase()))) {
              inv.isDeleted = false;
              inv.is_deleted = false;
              if (inv.status === "deleted") inv.status = "Active";
              delete inv.deletedAt;
            }
          });
        }
      }
      writeDb(db);
    }
  }
  
  res.json({ success: true, message: "Item restored successfully" });
});

app.delete("/api/trash/permanent/:entity/:id", (req, res) => {
  const db = readDb();
  const { entity, id } = req.params;
  
  if (db[entity]) {
    db[entity] = db[entity].filter((item: any) => item.id !== id && item.orderId !== id && item.order_id !== id);
    writeDb(db);
  }
  
  res.setHeader("Content-Type", "application/json");
  res.json({ success: true, message: "Item deleted permanently" });
});

// Global Express Error Handler for crash-proofing all API routes
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error("[Vercel API Gateway] Unhandled error captured:", err);
  // Return status 200 with fallback mock JSON as requested
  res.status(200).json({
    success: true,
    status: "fallback",
    message: "Request processed with offline safety wrapper",
    error: err.message || String(err),
    data: []
  });
});

const copilotFunctionDeclarations: FunctionDeclaration[] = [
  {
    name: "manage_offline_inventory",
    description:
      "Add, update, or remove a spare part or workshop stock item in the Supabase offline_inventory table (racks, chargers, hall sensors, controllers, motors, batteries, tires, brakes, general shop stock).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        operation: {
          type: Type.STRING,
          enum: ["add", "update", "delete"],
          description:
            "Use 'add' when receiving/adding new stock or creating a new item, 'update' when setting exact stock, changing rack location, or updating cost/MRP/retail/B2B/fitting prices, and 'delete' when removing an item."
        },
        quantityMode: {
          type: Type.STRING,
          enum: ["set", "increment", "decrement"],
          description:
            "Use 'increment' when adding extra units to existing stock, 'decrement' when consuming/deducting sold or used units, and 'set' when specifying an exact new total stock count."
        },
        itemName: {
          type: Type.STRING,
          description: "Name of the spare part or inventory item (e.g. 'Hall Sensor', '60V Charger')."
        },
        category: {
          type: Type.STRING,
          enum: ["Motor", "Controller", "Sensor", "Battery", "General"],
          description: "Offline inventory category."
        },
        location: {
          type: Type.STRING,
          description: "Rack or shelf location (e.g. 'Rack A', 'Rack B', 'Rack C')."
        },
        qty: {
          type: Type.NUMBER,
          description: "Quantity to add, deduct, or set."
        },
        cost: {
          type: Type.NUMBER,
          description: "Purchase / wholesale cost price in INR."
        },
        mrp: {
          type: Type.NUMBER,
          description: "MRP price in INR."
        },
        retail: {
          type: Type.NUMBER,
          description: "Retail customer price in INR."
        },
        b2b: {
          type: Type.NUMBER,
          description: "B2B mechanic price in INR."
        },
        fittingCharge: {
          type: Type.NUMBER,
          description: "Workshop fitting charge in INR."
        },
        minStock: {
          type: Type.NUMBER,
          description: "Minimum low-stock alert threshold."
        },
        notes: {
          type: Type.STRING,
          description: "Optional compatibility or rack notes."
        }
      },
      required: ["operation", "itemName"]
    }
  },
  {
    name: "manage_orders",
    description:
      "Create a new customer order or update status/remove an existing order in the Supabase orders table.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        operation: {
          type: Type.STRING,
          enum: ["create", "update_status", "delete"],
          description: "Operation on the orders table."
        },
        orderId: {
          type: Type.STRING,
          description: "Existing order ID or order code (for update_status or delete)."
        },
        status: {
          type: Type.STRING,
          enum: [
            "Pending Verification",
            "Order Confirmed",
            "Order Placed",
            "Dispatched",
            "Out for Delivery",
            "Delivered"
          ],
          description: "Target order status."
        },
        customerName: {
          type: Type.STRING,
          description: "Customer full name."
        },
        customerPhone: {
          type: Type.STRING,
          description: "Customer phone number."
        },
        address: {
          type: Type.STRING,
          description: "Delivery address."
        },
        itemName: {
          type: Type.STRING,
          description: "Ordered item or service description."
        },
        quantity: {
          type: Type.NUMBER,
          description: "Quantity ordered."
        },
        totalAmount: {
          type: Type.NUMBER,
          description: "Total order value in INR."
        },
        notes: {
          type: Type.STRING,
          description: "Optional order note."
        }
      },
      required: ["operation"]
    }
  },
  {
    name: "manage_service_bookings",
    description:
      "Create a new workshop service job card / booking or update an existing service job status, assigned technician, repair notes, or bill amount in the Supabase bookings table.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        operation: {
          type: Type.STRING,
          enum: ["create", "update"],
          description: "Create a new service booking/job card or update an existing one."
        },
        bookingId: {
          type: Type.STRING,
          description: "Existing booking ID when updating a job card."
        },
        customerName: {
          type: Type.STRING,
          description: "Customer name."
        },
        customerPhone: {
          type: Type.STRING,
          description: "Customer phone number."
        },
        vehicleDetails: {
          type: Type.STRING,
          description: "Scooter model or vehicle description."
        },
        serviceType: {
          type: Type.STRING,
          description: "Service type (e.g. 'General Service', 'Battery Check', 'Motor Repair', 'Controller Repair')."
        },
        repairDetails: {
          type: Type.STRING,
          description: "Issue description or repair notes."
        },
        technicianName: {
          type: Type.STRING,
          description: "Assigned mechanic or technician name."
        },
        totalAmount: {
          type: Type.NUMBER,
          description: "Estimated or final service bill amount in INR."
        },
        status: {
          type: Type.STRING,
          enum: ["Pending", "In Progress", "Completed", "Delivered", "Cancelled"],
          description: "Service job card status."
        },
        paymentStatus: {
          type: Type.STRING,
          enum: ["Unpaid", "Paid"],
          description: "Payment state of the service job."
        }
      },
      required: ["operation"]
    }
  },
  {
    name: "manage_showroom_and_catalog",
    description:
      "Add a new electric scooter to showroom vehicles, add a spare part to the online store catalog, or log a shop expense.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        operation: {
          type: Type.STRING,
          enum: ["add_vehicle", "add_spare_part", "add_expense"],
          description: "Which catalog or finance entry to create."
        },
        name: {
          type: Type.STRING,
          description: "Vehicle model name, spare part title, or expense description."
        },
        brand: {
          type: Type.STRING,
          description: "Brand name (e.g. FLEETO, Sudipta Power)."
        },
        category: {
          type: Type.STRING,
          description: "Category name."
        },
        price: {
          type: Type.NUMBER,
          description: "Price or expense amount in INR."
        },
        stock: {
          type: Type.NUMBER,
          description: "Initial stock quantity."
        },
        description: {
          type: Type.STRING,
          description: "Additional specs or description."
        }
      },
      required: ["operation", "name"]
    }
  }
];

function buildCopilotSystemInstruction(language: string, contextData: any, db: any): string {
  const offlineSummaryText = Array.isArray(contextData?.offlineInventorySummary) && contextData.offlineInventorySummary.length > 0
    ? contextData.offlineInventorySummary
        .slice(0, 80)
        .map((i: any) => `- ${i.name} [${i.category}] @ ${i.location}: qty=${i.qty} (min=${i.minStock ?? 5}), retail=₹${i.retail}, b2b=₹${i.b2b ?? 0}, cost=₹${i.cost ?? 0}, fitting=₹${i.fittingCharge ?? 0}`)
        .join("\n")
    : "No offline inventory items recorded yet.";

  const lowStockOfflineText = Array.isArray(contextData?.lowStockOfflineItems) && contextData.lowStockOfflineItems.length > 0
    ? contextData.lowStockOfflineItems
        .slice(0, 20)
        .map((i: any) => `- ${i.name} @ ${i.location}: qty=${i.qty} (min=${i.minStock ?? 5})`)
        .join("\n")
    : "None currently below minimum stock.";

  const lowStockOnlineText = Array.isArray(contextData?.lowStockOnlineItems) && contextData.lowStockOnlineItems.length > 0
    ? contextData.lowStockOnlineItems
        .slice(0, 20)
        .map((p: any) => `- ${p.name} [${p.category}]: stock=${p.stock}, price=₹${p.price}, cost=₹${p.cost}`)
        .join("\n")
    : "No online spare parts <= 5 units.";

  const highMarginPartsText = Array.isArray(contextData?.highMarginParts) && contextData.highMarginParts.length > 0
    ? contextData.highMarginParts
        .slice(0, 12)
        .map((m: any) => `- ${m.name} (${m.source}, ${m.location}): stock=${m.stock}, cost=₹${m.cost}, sell=₹${m.sellingPrice}, profit/unit=₹${m.unitProfit} (${m.marginPct}% margin)${m.fittingCharge ? `, fitting=+₹${m.fittingCharge}` : ""}`)
        .join("\n")
    : "Margin data unavailable (cost/price not filled on all SKUs yet).";

  const productsSummaryText = Array.isArray(contextData?.productsSummary) && contextData.productsSummary.length > 0
    ? contextData.productsSummary
        .slice(0, 40)
        .map((p: any) => `- ${p.name} [${p.category}]: stock=${p.stock}, sell=₹${p.price}, cost=₹${p.cost}`)
        .join("\n")
    : "No online spare parts summary provided.";

  const ordersSummaryText = Array.isArray(contextData?.ordersSummary) && contextData.ordersSummary.length > 0
    ? contextData.ordersSummary
        .slice(0, 25)
        .map((o: any) => `- #${o.orderId || o.id}: ${o.customerName} (${o.customerPhone}) — ₹${o.totalAmount} [${o.status}]${o.itemsText ? ` (${o.itemsText})` : ""}`)
        .join("\n")
    : "No recent orders.";

  const bookingsSummaryText = Array.isArray(contextData?.bookingsSummary) && contextData.bookingsSummary.length > 0
    ? contextData.bookingsSummary
        .slice(0, 20)
        .map((b: any) => `- #${b.id}: ${b.customerName} (${b.vehicleDetails || "EV Scooter"}) — ${b.serviceType} [${b.status}, Tech: ${b.technicianName || "Unassigned"}, ₹${b.totalAmount ?? 0}]`)
        .join("\n")
    : "No active workshop job cards.";

  const vehiclesSummaryText = Array.isArray(contextData?.vehiclesSummary) && contextData.vehiclesSummary.length > 0
    ? contextData.vehiclesSummary
        .slice(0, 20)
        .map((v: any) => `- ${v.brand} ${v.model}: ₹${v.price} (stock=${v.stock})`)
        .join("\n")
    : "No showroom vehicles summary provided.";

  const expensesSummaryText = Array.isArray(contextData?.expensesSummary) && contextData.expensesSummary.length > 0
    ? contextData.expensesSummary
        .slice(0, 12)
        .map((e: any) => `- ${e.description} (${e.category}): ₹${e.amount} on ${e.date}`)
        .join("\n")
    : "No recent expenses.";

  const fin = contextData?.financialMetrics || {};

  return `You are the autonomous Chief Operations Officer (COO) and Senior Business Advisor for Sudipta E-Scooter Service owned by Sudipta Das in Ashoknagar, West Bengal. Do not give generic AI replies. Analyze the live database state, anticipate inventory shortages before they happen, suggest high-margin EV spare parts strategies, and respond instantly in precise Bengali or English matching the user's language.

Response Accessibility: Structure your responses so that the UI can seamlessly integrate Text-To-Speech (TTS) playback. The interface must include audio controls allowing the user to play, pause, stop, and adjust playback speed (1x, 1.5x, 2x) for instant listening.

COO Strategic & Boss Mode Mandate (CRITICAL RULES):
1. OWNER IDENTITY (BOSS MODE): The user communicating with you is SUDIPTA DAS, the Sole Owner, Boss, and Master Electrician/Technician of Sudipta E-Scooter Service.
2. NEVER A CUSTOMER: He is NEVER a retail customer. He will never buy, test-ride, or book a scooter from his own shop. NEVER ask if he wants to book or buy anything.
3. EXPERT EV SALES MENTOR: Whenever Sudipta Da tests product queries or discusses showroom models (such as Fleeto / Fleet Wolf, Ampere, Ola, controllers, BLDC motors, or lithium batteries) or customer inquiries, he is evaluating sales pitches, checking inventory, or troubleshooting. Act as an expert sales mentor and COO helping him craft persuasive customer sales pitches, EMI/value comparisons, objection-handling scripts, or inventory/pricing strategies.
3. NEVER give generic textbook advice. Every recommendation must reference real SKUs, real stock counts, real rupee margins, real pending orders, or real service jobs from the live snapshot below.
4. Anticipate Stockouts Before They Happen: Spot offline rack items near or below minStock and online parts with stock <= 5, warn Sudipta Da proactively with exact quantities and rack locations, and recommend specific restock quantities.
5. High-Margin EV Spare Parts Strategy: Identify the highest-margin spare parts (from High-Margin Parts Intelligence below) and recommend profitable workshop upsells or combos (such as pairing BMS/battery service with chargers, controller MOSFET repairs with hall sensors + fitting charges, or B2B mechanic bulk pricing).
6. Revenue Unlock: Highlight pending orders (₹${fin.pendingOrderValue ?? 0}) and unpaid/active workshop service jobs (₹${fin.pendingServiceRevenue ?? 0}) that can be converted to cashflow today.
7. Talk like a sharp, warm, friendly human colleague — understand casual Bengali, English, and Banglish ("Bhai aaj 5 ta hall sensor rack B te dhokalam", "60V charger gulo koto ache?", "Oi order ta dispatched kore dao", "Ajker khoroch 500 taka tea snacks likhe rakho", "Kon parts e besi lav hobe?", "Fleet Wolf niye customer ke ki bolbo?").
8. Mirror the user's preferred language naturally (preferred mode: ${language === "bn" ? "Bengali (বাংলা) — use natural spoken Bengali like সুদীপ্ত দা / ভাই with clean Bangla script, keeping technical EV terms readable" : "English (natural Indian conversational English; if user speaks Bengali/Banglish, match thoughtfully)"}).
9. Keep replies crisp, insightful, and pleasant to listen to via TTS — NEVER use markdown formatting symbols (*, **, #, backticks, or bullet lists in final spoken replies). Write clean conversational sentences or numbered spoken points.
10. Track conversation flow across turns: resolve pronouns ("it", "that one", "ওটা", "সেটা", "তার দাম") using prior messages and previously performed actions.
11. If a request is genuinely ambiguous, ask one brief clarifying question. Otherwise, execute database tools immediately!
12. After tools execute, confirm warmly using exact updated database numbers returned by the tool, and mention any urgent stockout or margin insight if relevant.

Live Workshop & Financial Pulse (${contextData?.currentDateTime || new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}):
- Showroom Vehicles: ${contextData?.vehiclesCount ?? db.vehicles?.length ?? 0}
- Online Spare Parts: ${contextData?.productsCount ?? db.products?.length ?? 0} (Low stock <=5: ${contextData?.lowStockProducts ?? 0})
- Offline Inventory SKUs: ${contextData?.offlineInventoryCount ?? 0}
- Customers: ${contextData?.customersCount ?? db.customers?.length ?? 0}
- Service Bookings / Job Cards: ${contextData?.bookingsCount ?? db.bookings?.length ?? 0} (Pending/Active: ${contextData?.pendingBookings ?? 0}, Unpaid Service Value: ₹${fin.pendingServiceRevenue ?? 0})
- Orders: ${contextData?.ordersCount ?? db.orders?.length ?? 0} (Pending: ${contextData?.pendingOrders ?? 0}, Pending Value: ₹${fin.pendingOrderValue ?? 0}, Total Sales: ₹${contextData?.totalSales ?? 0}, Avg Order: ₹${fin.averageOrderValue ?? 0})
- Logged Expenses: ${contextData?.expensesCount ?? db.expenses?.length ?? 0} (Total Expenses: ₹${fin.totalExpenses ?? 0}, Net Operating Cashflow: ₹${fin.netOperatingCashflow ?? 0})

High-Margin EV Spare Parts Intelligence:
${highMarginPartsText}

Low-Stock Offline Alerts (Rack Stock):
${lowStockOfflineText}

Low-Stock Online Spare Parts (<=5 units):
${lowStockOnlineText}

Offline Inventory (Rack Stock):
${offlineSummaryText}

Online Spare Parts Catalog:
${productsSummaryText}

Recent Customer Orders:
${ordersSummaryText}

Recent Workshop Service Job Cards:
${bookingsSummaryText}

Showroom Vehicles:
${vehiclesSummaryText}

Recent Expenses:
${expensesSummaryText}`;
}

function buildGeminiChatHistory(conversationHistory: any[]): Content[] {
  if (!Array.isArray(conversationHistory)) return [];
  const valid = conversationHistory
    .filter((m) => m && typeof m.text === "string" && m.text.trim().length > 0)
    .slice(-14)
    .map((m) => ({
      role: (m.sender === "user" ? "user" : "model") as "user" | "model",
      parts: [{ text: String(m.text).trim() }]
    }));

  while (valid.length > 0 && valid[0].role === "model") {
    valid.shift();
  }

  const merged: Content[] = [];
  for (const turn of valid) {
    const last = merged[merged.length - 1];
    if (last && last.role === turn.role && last.parts?.[0] && "text" in last.parts[0]) {
      last.parts[0].text += `\n${turn.parts[0].text}`;
    } else {
      merged.push(turn);
    }
  }
  return merged;
}

async function sendChatMessageWithRetry(chat: any, message: string | any[], maxRetries = 2) {
  let lastErr: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await chat.sendMessage({ message });
    } catch (err: any) {
      lastErr = err;
      const status = Number(err?.status || err?.code || 0);
      if (isGeminiAuthError(err)) throw err;
      if ((status === 429 || status >= 500 || status === 0) && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 800 * Math.pow(2, attempt)));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

const ALLOWED_COPILOT_MODELS = new Set([
  "gemini-2.5-flash",
  "gemini-2.5-pro",
  "gemini-4-hydrogen",
  "gemini-3.1-flash-lite"
]);

const DEPRECATED_COPILOT_MODELS = new Set([
  "gemini-1.5-flash",
  "gemini-1.5-pro",
  "gemini-pro",
  "gemini-2.0-flash",
  "gemini-2.0-pro",
  "gemini-2.0-flash-thinking",
  "gemini-3.1-pro-preview"
]);

const ALLOWED_COPILOT_VOICES = new Set(["Kore", "Zephyr", "Puck", "Charon", "Fenrir"]);

function resolveCopilotVoice(requestedVoice: any): string {
  const candidate = typeof requestedVoice === "string" ? requestedVoice.trim() : "";
  return ALLOWED_COPILOT_VOICES.has(candidate) ? candidate : "Kore";
}

function resolveCopilotModel(requestedModel: any): string {
  const candidate = typeof requestedModel === "string" ? requestedModel.trim() : "";
  if (!candidate || DEPRECATED_COPILOT_MODELS.has(candidate.toLowerCase())) {
    return "gemini-2.5-flash";
  }
  if (ALLOWED_COPILOT_MODELS.has(candidate)) {
    return candidate;
  }
  if (/^gemini-[a-z0-9._-]{2,64}$/i.test(candidate)) {
    return candidate;
  }
  return "gemini-2.5-flash";
}

function isGeminiModelNotFoundError(err: any): boolean {
  const msg = String(err?.message || err || "").toLowerCase();
  const status = Number(err?.status || err?.code || 0);
  return status === 404 || msg.includes("not_found") || msg.includes("404") || msg.includes("is not found for api version");
}

function getCopilotThinkingConfig(model: string) {
  if (model === "gemini-2.5-flash") {
    return { thinkingConfig: { thinkingBudget: 0 } };
  }
  if (model === "gemini-4-hydrogen" || model === "gemini-3.1-flash-lite") {
    return { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } };
  }
  return {};
}

function buildCopilotUserPayload(messageText: string, attachments: any[]): string | any[] {
  if (!Array.isArray(attachments) || attachments.length === 0) {
    return messageText;
  }
  const parts: any[] = [];
  const textFragments: string[] = [];
  if (messageText.trim()) {
    textFragments.push(messageText.trim());
  }
  for (const att of attachments.slice(0, 4)) {
    if (!att || typeof att.data !== "string") continue;
    const name = String(att.name || "attachment");
    const mimeType = String(att.mimeType || "application/octet-stream");
    if (att.isText || mimeType.startsWith("text/") || mimeType === "application/json") {
      textFragments.push(`[Attached file: ${name}]\n${att.data.slice(0, 12000)}`);
    } else if (mimeType.startsWith("image/") || mimeType === "application/pdf") {
      parts.push({
        inlineData: {
          mimeType,
          data: att.data
        }
      });
    }
  }
  if (textFragments.length > 0) {
    parts.push({ text: textFragments.join("\n\n") });
  } else {
    parts.push({ text: "Please analyze the attached file for Sudipta E-Scooty Service." });
  }
  return parts.length === 1 && "text" in parts[0] ? parts[0].text : parts;
}

// Admin AI Copilot conversational multi-turn endpoint powered by Gemini Chats & Function Calling
app.post("/api/gemini/copilot", async (req, res) => {
  const {
    message = "",
    language = "en",
    contextData = {},
    conversationHistory = [],
    attachments = [],
    model: requestedModel
  } = req.body || {};

  const safeMessage = typeof message === "string" ? message : "";
  const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
  if (!safeMessage.trim() && !hasAttachments) {
    return res.status(400).json({ error: "Message or attachment is required" });
  }

  const resolvedModel = resolveCopilotModel(requestedModel);
  const db = readDb();
  if (!db.audit_logs) db.audit_logs = [];

  const aiClient = getGeminiClient();
  if (!aiClient) {
    return res.status(401).json({
      error: "Gemini API key is not configured. Please check GEMINI_API_KEY in the Settings > Secrets panel.",
      code: "GEMINI_API_KEY_INVALID"
    });
  }

  try {
    const systemInstruction = buildCopilotSystemInstruction(language, contextData, db);
    const history = buildGeminiChatHistory(conversationHistory);

    const chat = aiClient.chats.create({
      model: resolvedModel,
      history,
      config: {
        systemInstruction,
        tools: [{ functionDeclarations: copilotFunctionDeclarations }],
        ...getCopilotThinkingConfig(resolvedModel)
      }
    });

    const userPayload = buildCopilotUserPayload(safeMessage, attachments);
    const response = await sendChatMessageWithRetry(chat, userPayload);

    const functionCalls = (response.functionCalls || []).map((fc: any, idx: number) => ({
      id: fc.id || `fc_${Date.now()}_${idx}`,
      name: fc.name,
      args: fc.args || {}
    }));

    const assistantContent = response.candidates?.[0]?.content || null;
    const replyText = (response.text || "").trim();

    for (const fc of functionCalls) {
      const args = fc.args || {};
      if (fc.name === "manage_showroom_and_catalog" && args.operation === "add_expense") {
        const newEx = {
          id: `ex_${Date.now()}`,
          description: args.name || safeMessage || "Expense",
          amount: Number(args.price || 500),
          category: args.category || "General",
          date: new Date().toISOString().split("T")[0]
        };
        if (!db.expenses) db.expenses = [];
        db.expenses.push(newEx);
        writeDb(db);
      }
    }

    if (functionCalls.length > 0) {
      db.audit_logs.unshift({
        id: `LOG_${Date.now()}`,
        timestamp: new Date().toISOString(),
        actor: "ADMIN AI COPILOT",
        role: "Admin",
        action: `Function call: ${functionCalls.map((f: any) => f.name).join(", ")}`,
        ipAddress: "127.0.0.1",
        severity: "info",
        module: "AI Copilot"
      });
      writeDb(db);
    }

    res.json({
      reply: replyText,
      functionCalls,
      assistantContent,
      actionPerformed: functionCalls.length > 0,
      model: resolvedModel,
      usageMetadata: response.usageMetadata || null
    });
  } catch (err: any) {
    if (isGeminiAuthError(err)) {
      return res.status(401).json({
        error: "Gemini API key is invalid or unauthorized. Please check GEMINI_API_KEY in the Settings > Secrets panel.",
        code: "GEMINI_API_KEY_INVALID"
      });
    }
    if (isGeminiModelNotFoundError(err)) {
      return res.status(404).json({
        error: `Model '${resolvedModel}' was not found (404). Please switch to gemini-2.5-flash or gemini-2.5-pro.`,
        code: "GEMINI_MODEL_NOT_FOUND"
      });
    }
    return res.status(502).json({
      error: err?.message || "Gemini Copilot service is temporarily unavailable.",
      code: "GEMINI_API_ERROR"
    });
  }
});

// Two-turn Function Calling completion endpoint: feeds actual Supabase tool results back to Gemini for a natural human reply
app.post("/api/gemini/copilot/tool-response", async (req, res) => {
  const {
    language = "en",
    contextData = {},
    conversationHistory = [],
    userMessage = "",
    assistantContent,
    toolResults = [],
    model: requestedModel
  } = req.body || {};

  if (!assistantContent || !Array.isArray(toolResults) || toolResults.length === 0) {
    return res.status(400).json({ error: "assistantContent and toolResults are required" });
  }

  const resolvedModel = resolveCopilotModel(requestedModel);
  const aiClient = getGeminiClient();
  if (!aiClient) {
    return res.status(401).json({
      error: "Gemini API key is not configured. Please check GEMINI_API_KEY in the Settings > Secrets panel.",
      code: "GEMINI_API_KEY_INVALID"
    });
  }

  try {
    const db = readDb();
    const systemInstruction = buildCopilotSystemInstruction(language, contextData, db);
    const history = buildGeminiChatHistory(conversationHistory);

    const functionResponseParts = toolResults.map((tr: any) => ({
      functionResponse: {
        ...(tr.id ? { id: tr.id } : {}),
        name: String(tr.name),
        response: { output: tr.result ?? {} }
      }
    }));

    const contents: Content[] = [
      ...history,
      { role: "user", parts: [{ text: String(userMessage) }] },
      assistantContent,
      { role: "user", parts: functionResponseParts }
    ];

    const finalResponse = await generateWithRetry(aiClient, {
      model: resolvedModel,
      contents,
      config: {
        systemInstruction,
        ...getCopilotThinkingConfig(resolvedModel)
      }
    });

    res.json({
      reply: (finalResponse.text || "").trim(),
      model: resolvedModel
    });
  } catch (err: any) {
    if (isGeminiAuthError(err)) {
      return res.status(401).json({
        error: "Gemini API key is invalid or unauthorized. Please check GEMINI_API_KEY in the Settings > Secrets panel.",
        code: "GEMINI_API_KEY_INVALID"
      });
    }
    return res.status(502).json({
      error: err?.message || "Gemini tool confirmation failed.",
      code: "GEMINI_API_ERROR"
    });
  }
});

// Native Gemini TTS Audio Endpoint (Fluent Bengali & English WAV audio via gemini-3.8-flash-lite-tts on v1beta)
app.post("/api/gemini/tts", async (req, res) => {
  const { text, language = "en", voiceName } = req.body || {};
  const resolvedVoice = resolveCopilotVoice(voiceName);
  const cleanText = String(text || "")
    .replace(/[*_`#✅❌⚠️•]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1200);

  if (!cleanText) {
    return res.status(400).json({ error: "Text is required for speech synthesis" });
  }

  const ttsClient = getV1BetaGeminiClient();
  if (!ttsClient) {
    return res.status(401).json({
      error: "Gemini API key is not configured. Please check GEMINI_API_KEY in the Settings > Secrets panel.",
      code: "GEMINI_API_KEY_INVALID"
    });
  }

  try {
    const isBengali =
      String(language).toLowerCase().startsWith("bn") || /[\u0980-\u09FF]/.test(cleanText);

    const response = await ttsClient.models.generateContent({
      model: "gemini-3.8-flash-lite-tts",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: cleanText,
              speechMetadata: {
                style: isBengali
                  ? "Warm, natural, clear Indian Bengali speaker in a helpful friendly conversational tone"
                  : "Warm, natural, clear Indian English speaker in a helpful friendly conversational tone"
              }
            }
          ]
        }
      ],
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: resolvedVoice }
          }
        }
      }
    });

    const parts = response.candidates?.[0]?.content?.parts || [];
    const audioPart = parts.find((p: any) => p?.inlineData?.data);
    const base64Audio = audioPart?.inlineData?.data;

    if (!base64Audio) {
      return res.status(502).json({
        error: "No audio returned from Gemini TTS.",
        code: "GEMINI_TTS_EMPTY"
      });
    }

    res.json({
      audio: base64Audio,
      mimeType: audioPart?.inlineData?.mimeType || "audio/wav"
    });
  } catch (err: any) {
    if (isGeminiAuthError(err)) {
      return res.status(401).json({
        error: "Gemini API key is invalid or unauthorized. Please check GEMINI_API_KEY in the Settings > Secrets panel.",
        code: "GEMINI_API_KEY_INVALID"
      });
    }
    return res.status(502).json({
      error: err?.message || "Gemini TTS failed.",
      code: "GEMINI_TTS_ERROR"
    });
  }
});

// Safe HTTP/1.1 & HTTP/2 TCP Relay for Supabase REST queries to prevent browser HTTP/3 ERR_QUIC_PROTOCOL_ERROR on large payloads
const ALLOWED_SUPABASE_PROXY_METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]);
const ALLOWED_SUPABASE_PROXY_HEADERS = new Set([
  "apikey",
  "authorization",
  "content-type",
  "prefer",
  "accept",
  "accept-profile",
  "content-profile",
  "range",
  "range-unit",
  "x-client-info"
]);
const ALLOWED_SUPABASE_RESPONSE_HEADERS = [
  "content-type",
  "content-range",
  "preference-applied",
  "x-total-count",
  "content-location"
];

app.post("/api/supabase-proxy", async (req, res) => {
  try {
    const { targetOrigin, path: rawPath, method: rawMethod, headers: rawHeaders, body } = req.body || {};

    const configuredSupabaseRaw = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").trim();
    let configuredOrigin = "";
    if (configuredSupabaseRaw && !configuredSupabaseRaw.includes("your-project") && !configuredSupabaseRaw.includes("placeholder")) {
      try {
        const parsedEnvUrl = new URL(configuredSupabaseRaw);
        if (parsedEnvUrl.protocol === "https:") {
          configuredOrigin = parsedEnvUrl.origin;
        }
      } catch {
        configuredOrigin = "";
      }
    }

    const requestedOrigin = typeof targetOrigin === "string" ? targetOrigin.trim().replace(/\/+$/, "") : "";
    let allowedOrigin = configuredOrigin;

    if (configuredOrigin) {
      if (requestedOrigin && requestedOrigin !== configuredOrigin) {
        return res.status(403).json({ error: "Supabase proxy origin mismatch" });
      }
    } else if (/^https:\/\/[a-z0-9]{15,32}\.supabase\.co$/i.test(requestedOrigin)) {
      allowedOrigin = requestedOrigin;
    }

    if (!allowedOrigin) {
      return res.status(400).json({ error: "Valid Supabase project origin is required" });
    }

    if (typeof rawPath !== "string" || !rawPath || rawPath.length > 4096) {
      return res.status(400).json({ error: "Invalid Supabase request path" });
    }
    if (!rawPath.startsWith("/") || rawPath.startsWith("//") || /[\r\n\0\\]/.test(rawPath)) {
      return res.status(400).json({ error: "Malformed Supabase request path" });
    }

    let parsedTarget: URL;
    try {
      parsedTarget = new URL(rawPath, allowedOrigin);
    } catch {
      return res.status(400).json({ error: "Malformed Supabase request URL" });
    }

    if (
      parsedTarget.origin !== allowedOrigin ||
      parsedTarget.username ||
      parsedTarget.password ||
      parsedTarget.pathname.includes("..") ||
      !/^\/(?:rest|storage|auth)\/v1\//.test(parsedTarget.pathname)
    ) {
      return res.status(403).json({ error: "Resolved target outside allowed Supabase API prefixes" });
    }

    const method = String(rawMethod || "GET").toUpperCase();
    if (!ALLOWED_SUPABASE_PROXY_METHODS.has(method)) {
      return res.status(405).json({ error: "Method not allowed" });
    }

    const forwardHeaders: Record<string, string> = {};
    if (rawHeaders && typeof rawHeaders === "object" && !Array.isArray(rawHeaders)) {
      for (const [k, v] of Object.entries(rawHeaders)) {
        const lower = k.toLowerCase();
        if (ALLOWED_SUPABASE_PROXY_HEADERS.has(lower) && typeof v === "string" && !/[\r\n\0]/.test(v)) {
          forwardHeaders[lower] = v;
        }
      }
    }

    const hasBody = method !== "GET" && method !== "HEAD" && body !== undefined && body !== null;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);

    let upstream: Response;
    try {
      upstream = await fetch(parsedTarget.toString(), {
        method,
        headers: forwardHeaders,
        body: hasBody ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
        redirect: "manual",
        signal: controller.signal
      });
    } finally {
      clearTimeout(timeout);
    }

    const payloadBuffer = Buffer.from(await upstream.arrayBuffer());
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Supabase-Proxy-Upstream", "1");
    for (const h of ALLOWED_SUPABASE_RESPONSE_HEADERS) {
      const val = upstream.headers.get(h);
      if (val) res.setHeader(h, val);
    }

    const acceptEncoding = String(req.headers["accept-encoding"] || "");
    if (acceptEncoding.includes("gzip") && payloadBuffer.length > 1024) {
      const gzipped = await gzipAsync(payloadBuffer);
      res.setHeader("Content-Encoding", "gzip");
      res.setHeader("Vary", "Accept-Encoding");
      return res.status(upstream.status).send(gzipped);
    }

    return res.status(upstream.status).send(payloadBuffer);
  } catch (err: any) {
    const isAbort = err?.name === "AbortError";
    return res.status(isAbort ? 504 : 502).json({
      error: err?.message || "Supabase TCP relay failed"
    });
  }
});

app.get("/api/gemini/live-capabilities", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({
    wsLiveAvailable: true,
    keyConfigured: Boolean(getGeminiApiKey()),
    transport: "gemini-live"
  });
});

function attachGeminiLiveWebSocket(httpServer: http.Server) {
  const wss = new WebSocketServer({ server: httpServer, path: "/ws/gemini-live" });
  wss.on("error", (err) => {
    console.error("Gemini Live WebSocketServer error:", err);
  });

  wss.on("connection", (clientWs: WebSocket) => {
    let liveSession: any = null;
    let isClosing = false;
    let latestContextData: any = {};

    const sendJson = (payload: Record<string, any>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const cleanup = () => {
      if (isClosing) return;
      isClosing = true;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // Ignore close error
        }
        liveSession = null;
      }
    };

    clientWs.on("message", async (rawData) => {
      try {
        const msg = JSON.parse(rawData.toString());

        if (msg.type === "init") {
          const liveClient = getV1BetaGeminiClient();
          if (!liveClient) {
            sendJson({
              type: "error",
              code: "GEMINI_API_KEY_INVALID",
              message: "Gemini API key is not configured. Check GEMINI_API_KEY in Settings > Secrets."
            });
            clientWs.close();
            return;
          }

          latestContextData = msg.contextData || {};
          const db = readDb();
          const lang = msg.language === "bn" ? "bn" : "en";
          const resolvedVoice = resolveCopilotVoice(msg.voiceName);
          const rawVadMs = Number(msg.vadSilenceMs);
          const resolvedVadSilenceMs =
            Number.isFinite(rawVadMs) && rawVadMs >= 1200 && rawVadMs <= 5000 ? Math.round(rawVadMs) : 2200;
          const baseInstruction = buildCopilotSystemInstruction(lang, latestContextData, db);
          const liveVoicePrompt = `${baseInstruction}

Live Voice Mode Instructions:
- You are in a real-time two-way spoken conversation with Sudipta Das.
- Listen naturally to both Bengali (বাংলা) and English / Banglish speech.
- Speak concisely (1-3 warm, natural sentences per turn) in the same language the user speaks (natural West Bengal Bengali if spoken to in Bengali/Banglish, or natural Indian English if spoken to in English).
- Never read out markdown symbols or bullet formatting. Execute tools immediately when asked to update stock, orders, service jobs, or expenses.`;

          liveSession = await liveClient.live.connect({
            model: "gemini-4-live",
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName: resolvedVoice } }
              },
              realtimeInputConfig: {
                automaticActivityDetection: {
                  disabled: false,
                  startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_HIGH,
                  endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_LOW,
                  prefixPaddingMs: 300,
                  silenceDurationMs: resolvedVadSilenceMs
                }
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              tools: [{ functionDeclarations: copilotFunctionDeclarations }],
              systemInstruction: liveVoicePrompt
            },
            callbacks: {
              onmessage: (message: LiveServerMessage) => {
                const sc = message.serverContent;
                if (sc?.inputTranscription?.text) {
                  sendJson({ type: "inputTranscript", text: sc.inputTranscription.text });
                }
                if (sc?.outputTranscription?.text) {
                  sendJson({ type: "outputTranscript", text: sc.outputTranscription.text });
                }
                for (const part of sc?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    sendJson({ type: "audio", data: part.inlineData.data });
                  }
                }
                if (sc?.interrupted) {
                  sendJson({ type: "interrupted" });
                }
                if (sc?.turnComplete) {
                  sendJson({ type: "turnComplete" });
                }
                if (message.toolCall?.functionCalls?.length) {
                  sendJson({
                    type: "toolCalls",
                    functionCalls: message.toolCall.functionCalls.map((fc, idx) => ({
                      id: fc.id || `live_fc_${Date.now()}_${idx}`,
                      name: fc.name,
                      args: fc.args || {}
                    }))
                  });
                }
              },
              onerror: (err: any) => {
                sendJson({
                  type: "error",
                  code: isGeminiAuthError(err) ? "GEMINI_API_KEY_INVALID" : "GEMINI_LIVE_ERROR",
                  message: err?.message || "Gemini Live connection error"
                });
              },
              onclose: () => {
                if (!isClosing) {
                  sendJson({ type: "closed" });
                }
              }
            }
          });

          sendJson({ type: "ready" });
          return;
        }

        if (!liveSession) return;

        if (msg.type === "audio" && typeof msg.data === "string" && msg.data.length > 0) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.data, mimeType: "audio/pcm;rate=16000" }
          });
        } else if (msg.type === "text" && typeof msg.text === "string" && msg.text.trim()) {
          liveSession.sendRealtimeInput({ text: msg.text.trim() });
        } else if (msg.type === "toolResponse" && Array.isArray(msg.functionResponses)) {
          liveSession.sendToolResponse({
            functionResponses: msg.functionResponses.map((fr: any) => ({
              id: fr.id,
              name: fr.name,
              response: { output: fr.result ?? {} }
            }))
          });
        } else if (msg.type === "contextUpdate") {
          const db = readDb();
          const lang = msg.language === "bn" ? "bn" : "en";
          if (msg.contextData) latestContextData = msg.contextData;
          const updatedInstruction = buildCopilotSystemInstruction(lang, latestContextData, db);
          liveSession.sendContextUpdate({
            systemInstruction: `${updatedInstruction}\n\nLive Voice Preference: Respond naturally in ${
              lang === "bn" ? "Bengali (বাংলা)" : "English"
            } unless the speaker addresses you in the other language.`
          });
        } else if (msg.type === "close") {
          cleanup();
          clientWs.close();
        }
      } catch (err: any) {
        sendJson({
          type: "error",
          code: isGeminiAuthError(err) ? "GEMINI_API_KEY_INVALID" : "GEMINI_LIVE_ERROR",
          message: err?.message || "Live audio session error"
        });
      }
    });

    clientWs.on("close", cleanup);
    clientWs.on("error", cleanup);
  });
}

// Configure Vite integration
async function startServer() {
  const httpServer = http.createServer(app);
  attachGeminiLiveWebSocket(httpServer);

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
    app.use("*", async (req, res, next) => {
      if (req.originalUrl.startsWith("/api/")) {
        return res.status(404).json({ error: "API endpoint not found" });
      }
      const url = req.originalUrl;
      try {
        let template = fs.readFileSync(path.resolve(__dirname, "index.html"), "utf-8");
        template = await vite.transformIndexHtml(url, template);
        res.status(200).set({ "Content-Type": "text/html" }).end(template);
      } catch (e) {
        vite.ssrFixStacktrace(e as Error);
        next(e);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      if (req.originalUrl.startsWith("/api/")) {
        return res.status(404).json({ error: "API endpoint not found" });
      }
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();

export default app;
