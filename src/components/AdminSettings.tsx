import React, { useState, useEffect, useRef } from "react";
import {
  ArrowLeft,
  Bell,
  Calculator,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  Database,
  Edit,
  Eye,
  EyeOff,
  Globe,
  Key,
  MapPin,
  MessageSquare,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Server,
  ShieldAlert,
  Sliders,
  Smartphone,
  Sparkles,
  Star,
  Trash,
  Truck,
  User,
  Video,
  X
} from "lucide-react";
import { Settings, Testimonial } from "../types";
import { Language, TranslationDict } from "../translations";
import { AdminOrders } from "./AdminOrders";
import {
  getSettingsFromSupabase,
  saveSettingsToSupabase,
  getTestimonialsFromSupabase,
  saveTestimonialToSupabase,
  approveTestimonialInSupabase,
  softDeleteTestimonialInSupabase,
  isSupabaseConfigured,
  getLastSupabaseError
} from "../lib/supabase";
import { useUI } from "../context/UIContext";

interface AdminSettingsProps {
  settings: Settings | null;
  onUpdate: (updatedSettings: Settings) => Promise<void>;
  lang: Language;
  t: TranslationDict;
}

type SettingsPageId =
  | "branding"
  | "hero"
  | "about"
  | "card"
  | "payment"
  | "calc"
  | "ui_ux"
  | "orders"
  | "contact"
  | "schedule"
  | "testimonials"
  | "pending_reviews"
  | "core"
  | "logistics"
  | "database";

const DEFAULT_COLORS = {
  primaryColor: "#1E40AF",
  secondaryColor: "#FACC15",
  accentColor: "#10B981",
  colorTheme: "classic" as const
};

const festivalOptions = [
  { value: "none", labelBen: "কোনো উৎসবের থিম নেই", labelEng: "No Active Festival Theme" },
  { value: "durga_puja", labelBen: "দূর্গাপূজা থিম (Durga Puja)", labelEng: "Durga Puja Theme" },
  { value: "kali_puja", labelBen: "কালীপূজা থিম (Kali Puja)", labelEng: "Kali Puja Theme" },
  { value: "diwali", labelBen: "দেওয়ালী থিম (Diwali / Deepavali)", labelEng: "Diwali Theme" },
  { value: "eid", labelBen: "ঈদ মুবারক থিম (Eid Mubarak)", labelEng: "Eid Theme" },
  { value: "christmas", labelBen: "বড়দিন থিম (Christmas Holiday)", labelEng: "Christmas Theme" },
  { value: "new_year", labelBen: "শুভ নববর্ষ থিম (Happy New Year)", labelEng: "New Year Theme" },
  { value: "independence_day", labelBen: "স্বাধীনতা দিবস থিম (Independence Day)", labelEng: "Independence Day Theme" },
  { value: "republic_day", labelBen: "প্রজাতন্ত্র দিবস থিম (Republic Day)", labelEng: "Republic Day Theme" }
];

const SUPABASE_SCHEMA_SQL = `-- SUDIPTA E-SCOOTY ERP - COMPLETE CLEAN SUPABASE SCHEMA (ALL 22 TABLES)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- SECTION 1: STOREFRONT & SHOWROOM (5 TABLES)
CREATE TABLE IF NOT EXISTS public.vehicles (
  id TEXT PRIMARY KEY,
  brand TEXT DEFAULT '',
  model TEXT DEFAULT '',
  name TEXT DEFAULT '',
  price NUMERIC DEFAULT 0,
  offer_price NUMERIC DEFAULT 0,
  emi_price NUMERIC DEFAULT 0,
  purchase_price NUMERIC DEFAULT 0,
  cost_price NUMERIC DEFAULT 0,
  stock INTEGER DEFAULT 0,
  stock_quantity INTEGER DEFAULT 0,
  stock_status TEXT DEFAULT 'In Stock',
  status TEXT DEFAULT 'Available',
  color TEXT DEFAULT '',
  colors_eng TEXT DEFAULT '',
  colors_ben TEXT DEFAULT '',
  battery TEXT DEFAULT '',
  battery_type_eng TEXT DEFAULT '',
  battery_type_ben TEXT DEFAULT '',
  motor TEXT DEFAULT '',
  motor_power TEXT DEFAULT '',
  range TEXT DEFAULT '',
  charging_time TEXT DEFAULT '4-5 Hours',
  top_speed TEXT DEFAULT '',
  warranty_eng TEXT DEFAULT '3 Years Battery Warranty',
  warranty_ben TEXT DEFAULT '৩ বছরের ব্যাটারি ওয়ারেন্টি',
  image TEXT DEFAULT '',
  images JSONB DEFAULT '[]'::jsonb,
  video_url TEXT DEFAULT '',
  video_promo_url TEXT DEFAULT '',
  spin360_url TEXT DEFAULT '',
  description TEXT DEFAULT '',
  description_eng TEXT DEFAULT '',
  description_ben TEXT DEFAULT '',
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.products (
  id TEXT PRIMARY KEY,
  name TEXT DEFAULT '',
  title TEXT DEFAULT '',
  title_eng TEXT DEFAULT '',
  title_ben TEXT DEFAULT '',
  category TEXT DEFAULT 'General',
  brand TEXT DEFAULT 'Sudipta Power',
  price NUMERIC DEFAULT 0,
  offer_price NUMERIC DEFAULT 0,
  purchase_price NUMERIC DEFAULT 0,
  cost_price NUMERIC DEFAULT 0,
  stock INTEGER DEFAULT 0,
  status TEXT DEFAULT 'Active',
  image TEXT DEFAULT '',
  images JSONB DEFAULT '[]'::jsonb,
  description TEXT DEFAULT '',
  description_eng TEXT DEFAULT '',
  description_ben TEXT DEFAULT '',
  delivery_charge NUMERIC DEFAULT 0,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.courses (
  id TEXT PRIMARY KEY,
  title_eng TEXT DEFAULT '',
  title_ben TEXT DEFAULT '',
  description_eng TEXT DEFAULT '',
  description_ben TEXT DEFAULT '',
  price NUMERIC DEFAULT 0,
  video_link TEXT DEFAULT '',
  status_badge TEXT DEFAULT 'Coming Soon',
  thumbnail_url TEXT DEFAULT '',
  status TEXT DEFAULT 'Active',
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.announcements (
  id TEXT PRIMARY KEY,
  title_eng TEXT DEFAULT '',
  title_ben TEXT DEFAULT '',
  content_eng TEXT DEFAULT '',
  content_ben TEXT DEFAULT '',
  date TEXT DEFAULT '',
  is_active BOOLEAN DEFAULT TRUE,
  status TEXT DEFAULT 'Active',
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.testimonials (
  id TEXT PRIMARY KEY,
  name TEXT DEFAULT '',
  location TEXT DEFAULT '',
  rating INTEGER DEFAULT 5,
  comment TEXT DEFAULT '',
  text_eng TEXT DEFAULT '',
  text_ben TEXT DEFAULT '',
  role TEXT DEFAULT 'Customer',
  avatar TEXT DEFAULT '',
  date TEXT DEFAULT '',
  vehicle TEXT DEFAULT '',
  is_pending BOOLEAN NOT NULL DEFAULT FALSE,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- SECTION 2: ORDERS, CUSTOMERS & SERVICE (5 TABLES)
CREATE TABLE IF NOT EXISTS public.orders (
  id TEXT PRIMARY KEY,
  order_id TEXT,
  customer_name TEXT DEFAULT '',
  customer_phone TEXT DEFAULT '',
  customer_email TEXT,
  customer_address TEXT DEFAULT '',
  items JSONB DEFAULT '[]'::jsonb,
  total_amount NUMERIC DEFAULT 0,
  status TEXT DEFAULT 'Pending',
  order_status TEXT DEFAULT '',
  previous_status TEXT,
  payment_method TEXT DEFAULT 'COD',
  shipping_address TEXT DEFAULT '',
  utr_number TEXT DEFAULT '',
  payment_phone TEXT DEFAULT '',
  payment_screenshot TEXT DEFAULT '',
  payment_proof TEXT DEFAULT '',
  expected_delivery_date TEXT DEFAULT '',
  expected_delivery_time TEXT DEFAULT '',
  delivery_partner_name TEXT DEFAULT '',
  delivery_partner_phone TEXT DEFAULT '',
  delivery_partner_info JSONB DEFAULT '{}'::jsonb,
  is_verified BOOLEAN DEFAULT FALSE,
  partner_assigned BOOLEAN DEFAULT FALSE,
  notes TEXT DEFAULT '',
  awb_number TEXT DEFAULT '',
  tracking_id TEXT DEFAULT '',
  carrier TEXT DEFAULT '',
  delivery_method TEXT DEFAULT 'Self',
  selected_carrier TEXT DEFAULT 'Delhivery',
  delivery_log_status TEXT DEFAULT 'Pending Assignment',
  shipping_label_url TEXT DEFAULT '',
  weight TEXT DEFAULT '',
  dimensions TEXT DEFAULT '',
  pickup_scheduled BOOLEAN DEFAULT FALSE,
  tracking_checkpoints JSONB DEFAULT '[]'::jsonb,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.customers (
  id TEXT PRIMARY KEY,
  name TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  address TEXT DEFAULT '',
  status TEXT DEFAULT 'Active',
  photo TEXT DEFAULT '',
  vehicle_details TEXT DEFAULT '',
  service_history JSONB DEFAULT '[]'::jsonb,
  payment_history JSONB DEFAULT '[]'::jsonb,
  emi_records JSONB DEFAULT '[]'::jsonb,
  call_status TEXT DEFAULT 'pending',
  call_logs JSONB DEFAULT '[]'::jsonb,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.bookings (
  id TEXT PRIMARY KEY,
  customer_name TEXT DEFAULT '',
  customer_phone TEXT DEFAULT '',
  vehicle_model TEXT DEFAULT '',
  vehicle_details TEXT DEFAULT '',
  vehicle_number TEXT DEFAULT '',
  booking_date TEXT DEFAULT '',
  service_type TEXT DEFAULT 'General Service',
  issue_description TEXT DEFAULT '',
  repair_details TEXT DEFAULT '',
  technician_name TEXT DEFAULT '',
  parts_used JSONB DEFAULT '[]'::jsonb,
  service_charge NUMERIC DEFAULT 0,
  estimated_cost NUMERIC DEFAULT 0,
  total_amount NUMERIC DEFAULT 0,
  payment_status TEXT DEFAULT 'Unpaid',
  customer_gstin TEXT DEFAULT '',
  status TEXT DEFAULT 'Pending',
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.enquiries (
  id TEXT PRIMARY KEY,
  name TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  vehicle_id TEXT DEFAULT '',
  type TEXT DEFAULT 'General Enquiry',
  message TEXT DEFAULT '',
  status TEXT DEFAULT 'New',
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.support_tickets (
  id TEXT PRIMARY KEY,
  customer_name TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  category TEXT DEFAULT 'general',
  description TEXT DEFAULT '',
  priority TEXT DEFAULT 'medium',
  status TEXT DEFAULT 'open',
  screenshot_url TEXT DEFAULT '',
  assigned_engineer TEXT DEFAULT '',
  chat_log JSONB DEFAULT '[]'::jsonb,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- SECTION 3: FINANCE, BILLING & PROMOS (7 TABLES)
CREATE TABLE IF NOT EXISTS public.emi_records (
  id TEXT PRIMARY KEY,
  customer_id TEXT DEFAULT '',
  customer_name TEXT DEFAULT '',
  customer_phone TEXT DEFAULT '',
  battery_or_vehicle_name TEXT DEFAULT '',
  total_price NUMERIC DEFAULT 0,
  down_payment NUMERIC DEFAULT 0,
  monthly_emi NUMERIC DEFAULT 0,
  remaining_balance NUMERIC DEFAULT 0,
  paid_amount NUMERIC DEFAULT 0,
  due_amount NUMERIC DEFAULT 0,
  next_due_date TEXT DEFAULT '',
  payment_history JSONB DEFAULT '[]'::jsonb,
  status TEXT DEFAULT 'Active',
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.invoices (
  id TEXT PRIMARY KEY,
  date TEXT DEFAULT '',
  customer_name TEXT DEFAULT '',
  customer_phone TEXT DEFAULT '',
  vehicle_model TEXT DEFAULT '',
  service_charge NUMERIC DEFAULT 0,
  parts JSONB DEFAULT '[]'::jsonb,
  grand_total NUMERIC DEFAULT 0,
  customer_gstin TEXT DEFAULT '',
  status TEXT DEFAULT 'Active',
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.expenses (
  id TEXT PRIMARY KEY,
  description TEXT DEFAULT '',
  amount NUMERIC DEFAULT 0,
  category TEXT DEFAULT 'General',
  date TEXT DEFAULT '',
  status TEXT DEFAULT 'Active',
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.offline_transactions (
  id TEXT PRIMARY KEY,
  date TEXT DEFAULT '',
  customer_name TEXT DEFAULT '',
  description TEXT DEFAULT '',
  amount NUMERIC DEFAULT 0,
  type TEXT DEFAULT 'income',
  product_id TEXT,
  status TEXT DEFAULT 'Active',
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id TEXT PRIMARY KEY,
  order_id TEXT DEFAULT '',
  customer_name TEXT DEFAULT '',
  amount NUMERIC DEFAULT 0,
  payment_method TEXT DEFAULT 'UPI_QR',
  gateway_status TEXT DEFAULT 'pending',
  timestamp TEXT DEFAULT '',
  ref_id TEXT DEFAULT '',
  status TEXT DEFAULT 'Active',
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.coupons (
  id TEXT PRIMARY KEY,
  code TEXT DEFAULT '',
  discount_type TEXT DEFAULT 'percentage',
  value NUMERIC DEFAULT 0,
  min_purchase NUMERIC DEFAULT 0,
  max_discount NUMERIC DEFAULT 0,
  expiry_date TEXT DEFAULT '',
  is_active BOOLEAN DEFAULT TRUE,
  usage_count INTEGER DEFAULT 0,
  max_usage INTEGER,
  description TEXT DEFAULT '',
  status TEXT DEFAULT 'Active',
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.offline_inventory (
  id TEXT PRIMARY KEY,
  item_type TEXT DEFAULT 'offline',
  name TEXT DEFAULT '',
  category TEXT DEFAULT '',
  sku TEXT DEFAULT '',
  location TEXT DEFAULT 'Rack A',
  cost NUMERIC DEFAULT 0,
  mrp NUMERIC DEFAULT 0,
  retail NUMERIC DEFAULT 0,
  b2b NUMERIC DEFAULT 0,
  fitting_charge NUMERIC DEFAULT 0,
  qty INTEGER DEFAULT 0,
  min_stock INTEGER DEFAULT 5,
  min_threshold INTEGER DEFAULT 5,
  selling_price NUMERIC DEFAULT 0,
  notes TEXT DEFAULT '',
  last_updated TEXT DEFAULT '',
  status TEXT DEFAULT 'Active',
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- SECTION 4: TEAM, DOCUMENTS, AUDIT & SETTINGS (5 TABLES)
CREATE TABLE IF NOT EXISTS public.staff_members (
  id TEXT PRIMARY KEY,
  name TEXT DEFAULT '',
  role TEXT DEFAULT 'Technician',
  email TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  password TEXT DEFAULT '',
  status TEXT DEFAULT 'active',
  assigned_tasks_count INTEGER DEFAULT 0,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.documents (
  id TEXT PRIMARY KEY,
  name TEXT DEFAULT '',
  type TEXT DEFAULT 'application/pdf',
  size BIGINT DEFAULT 0,
  data_url TEXT DEFAULT '',
  uploaded_at TEXT DEFAULT '',
  is_synced_to_drive BOOLEAN DEFAULT FALSE,
  drive_file_id TEXT DEFAULT '',
  drive_web_view_link TEXT DEFAULT '',
  status TEXT DEFAULT 'Active',
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id TEXT PRIMARY KEY,
  timestamp TEXT DEFAULT '',
  actor TEXT DEFAULT 'SUDIPTA DAS',
  role TEXT DEFAULT 'Admin',
  action TEXT DEFAULT '',
  ip_address TEXT DEFAULT '',
  severity TEXT DEFAULT 'info',
  module TEXT DEFAULT 'System',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.settings (
  id TEXT PRIMARY KEY DEFAULT 'global_settings',
  key TEXT UNIQUE DEFAULT 'global_settings',
  value JSONB DEFAULT '{}'::jsonb,
  data JSONB DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.app_settings (
  id TEXT PRIMARY KEY DEFAULT 'global_settings',
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- PATCH MISSING COLUMNS ON EXISTING TABLES
ALTER TABLE IF EXISTS public.vehicles ADD COLUMN IF NOT EXISTS name TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.vehicles ADD COLUMN IF NOT EXISTS purchase_price NUMERIC DEFAULT 0;
ALTER TABLE IF EXISTS public.vehicles ADD COLUMN IF NOT EXISTS cost_price NUMERIC DEFAULT 0;
ALTER TABLE IF EXISTS public.vehicles ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.vehicles ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.vehicles ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE IF EXISTS public.vehicles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE IF EXISTS public.products ADD COLUMN IF NOT EXISTS title TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.products ADD COLUMN IF NOT EXISTS purchase_price NUMERIC DEFAULT 0;
ALTER TABLE IF EXISTS public.products ADD COLUMN IF NOT EXISTS cost_price NUMERIC DEFAULT 0;
ALTER TABLE IF EXISTS public.products ADD COLUMN IF NOT EXISTS delivery_charge NUMERIC DEFAULT 0;
ALTER TABLE IF EXISTS public.products ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.products ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.products ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE IF EXISTS public.products ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS order_id TEXT;
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS customer_name TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS customer_phone TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS customer_email TEXT;
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS customer_address TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS items JSONB DEFAULT '[]'::jsonb;
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS total_amount NUMERIC DEFAULT 0;
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'Pending';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS order_status TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS previous_status TEXT;
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS payment_method TEXT DEFAULT 'COD';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS shipping_address TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS utr_number TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS payment_phone TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS payment_screenshot TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS payment_proof TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS expected_delivery_date TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS expected_delivery_time TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS delivery_partner_name TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS delivery_partner_phone TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS delivery_partner_info JSONB DEFAULT '{}'::jsonb;
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS partner_assigned BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS notes TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS awb_number TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS tracking_id TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS carrier TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS delivery_method TEXT DEFAULT 'Self';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS selected_carrier TEXT DEFAULT 'Delhivery';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS delivery_log_status TEXT DEFAULT 'Pending Assignment';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS shipping_label_url TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS weight TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS dimensions TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS pickup_scheduled BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS tracking_checkpoints JSONB DEFAULT '[]'::jsonb;
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE IF EXISTS public.orders ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE IF EXISTS public.customers ADD COLUMN IF NOT EXISTS name TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.customers ADD COLUMN IF NOT EXISTS phone TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.customers ADD COLUMN IF NOT EXISTS email TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.customers ADD COLUMN IF NOT EXISTS address TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.customers ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'Active';
ALTER TABLE IF EXISTS public.customers ADD COLUMN IF NOT EXISTS photo TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.customers ADD COLUMN IF NOT EXISTS vehicle_details TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.customers ADD COLUMN IF NOT EXISTS service_history JSONB DEFAULT '[]'::jsonb;
ALTER TABLE IF EXISTS public.customers ADD COLUMN IF NOT EXISTS payment_history JSONB DEFAULT '[]'::jsonb;
ALTER TABLE IF EXISTS public.customers ADD COLUMN IF NOT EXISTS emi_records JSONB DEFAULT '[]'::jsonb;
ALTER TABLE IF EXISTS public.customers ADD COLUMN IF NOT EXISTS call_status TEXT DEFAULT 'pending';
ALTER TABLE IF EXISTS public.customers ADD COLUMN IF NOT EXISTS call_logs JSONB DEFAULT '[]'::jsonb;
ALTER TABLE IF EXISTS public.customers ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.customers ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.customers ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE IF EXISTS public.customers ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE IF EXISTS public.bookings ADD COLUMN IF NOT EXISTS customer_phone TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.bookings ADD COLUMN IF NOT EXISTS customer_gstin TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.bookings ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.bookings ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.bookings ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE IF EXISTS public.bookings ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE IF EXISTS public.settings ADD COLUMN IF NOT EXISTS key TEXT;
ALTER TABLE IF EXISTS public.settings ADD COLUMN IF NOT EXISTS value JSONB DEFAULT '{}'::jsonb;
ALTER TABLE IF EXISTS public.settings ADD COLUMN IF NOT EXISTS data JSONB DEFAULT '{}'::jsonb;
ALTER TABLE IF EXISTS public.settings ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE IF EXISTS public.emi_records ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.emi_records ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.invoices ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.invoices ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.expenses ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.expenses ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.offline_transactions ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.offline_transactions ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.enquiries ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.enquiries ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.announcements ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.announcements ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.testimonials ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.testimonials ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.support_tickets ADD COLUMN IF NOT EXISTS chat_log JSONB DEFAULT '[]'::jsonb;
ALTER TABLE IF EXISTS public.support_tickets ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.support_tickets ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.staff_members ADD COLUMN IF NOT EXISTS assigned_tasks_count INTEGER DEFAULT 0;
ALTER TABLE IF EXISTS public.staff_members ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.staff_members ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.courses ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.courses ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.coupons ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.coupons ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.documents ADD COLUMN IF NOT EXISTS drive_file_id TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.documents ADD COLUMN IF NOT EXISTS drive_web_view_link TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.documents ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.documents ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.payment_transactions ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.payment_transactions ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.offline_inventory ADD COLUMN IF NOT EXISTS min_stock INTEGER DEFAULT 5;
ALTER TABLE IF EXISTS public.offline_inventory ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.offline_inventory ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- RELAX LEGACY NOT NULL CONSTRAINTS
ALTER TABLE IF EXISTS public.vehicles ALTER COLUMN model SET DEFAULT '', ALTER COLUMN model DROP NOT NULL;
ALTER TABLE IF EXISTS public.products ALTER COLUMN name SET DEFAULT '', ALTER COLUMN name DROP NOT NULL;
ALTER TABLE IF EXISTS public.orders ALTER COLUMN order_id DROP NOT NULL;
ALTER TABLE IF EXISTS public.orders ALTER COLUMN items SET DEFAULT '[]'::jsonb, ALTER COLUMN items DROP NOT NULL;
ALTER TABLE IF EXISTS public.orders ALTER COLUMN customer_name SET DEFAULT '', ALTER COLUMN customer_name DROP NOT NULL;
ALTER TABLE IF EXISTS public.orders ALTER COLUMN customer_phone SET DEFAULT '', ALTER COLUMN customer_phone DROP NOT NULL;
ALTER TABLE IF EXISTS public.orders ALTER COLUMN created_at SET DEFAULT NOW(), ALTER COLUMN created_at DROP NOT NULL;
ALTER TABLE IF EXISTS public.customers ALTER COLUMN name SET DEFAULT '', ALTER COLUMN name DROP NOT NULL;
ALTER TABLE IF EXISTS public.customers ALTER COLUMN phone SET DEFAULT '', ALTER COLUMN phone DROP NOT NULL;
ALTER TABLE IF EXISTS public.customers ALTER COLUMN email DROP NOT NULL;
ALTER TABLE IF EXISTS public.customers ALTER COLUMN address SET DEFAULT '', ALTER COLUMN address DROP NOT NULL;
ALTER TABLE IF EXISTS public.customers ALTER COLUMN is_deleted SET DEFAULT FALSE, ALTER COLUMN is_deleted DROP NOT NULL;
ALTER TABLE IF EXISTS public.customers ALTER COLUMN created_at SET DEFAULT NOW(), ALTER COLUMN created_at DROP NOT NULL;
ALTER TABLE IF EXISTS public.customers ALTER COLUMN updated_at SET DEFAULT NOW(), ALTER COLUMN updated_at DROP NOT NULL;
ALTER TABLE IF EXISTS public.bookings ALTER COLUMN customer_phone SET DEFAULT '', ALTER COLUMN customer_phone DROP NOT NULL;
ALTER TABLE IF EXISTS public.bookings ALTER COLUMN created_at SET DEFAULT NOW(), ALTER COLUMN created_at DROP NOT NULL;
ALTER TABLE IF EXISTS public.settings ALTER COLUMN key DROP NOT NULL;

-- PERFORMANCE INDEXES FOR ORDERS QUERIES (PREVENT STATEMENT TIMEOUT)
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON public.orders (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders (status);
CREATE INDEX IF NOT EXISTS idx_orders_is_deleted ON public.orders (is_deleted);

-- VIEW-SAFE RLS POLICIES (NO ERROR 42809 ON VIEWS LIKE recycle_bin)
DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', rec.relname);
    EXECUTE format('DROP POLICY IF EXISTS "allow_all_access" ON public.%I', rec.relname);
    EXECUTE format(
      'CREATE POLICY "allow_all_access" ON public.%I FOR ALL TO anon, authenticated USING (true) WITH CHECK (true)',
      rec.relname
    );
  END LOOP;

  FOR rec IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'v'
  LOOP
    BEGIN
      EXECUTE format('ALTER VIEW public.%I SET (security_invoker = true)', rec.relname);
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END LOOP;
END $$;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL ROUTINES IN SCHEMA public TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';`;

export default function AdminSettings({ settings, onUpdate, lang }: AdminSettingsProps) {
  const isBng = lang === "bn";
  const panelTopRef = useRef<HTMLDivElement | null>(null);
  const hasLoadedDbRef = useRef(false);

  const [activeSubPage, setActiveSubPage] = useState<SettingsPageId | null>(null);
  const [navDirection, setNavDirection] = useState<"none" | "forward" | "back">("none");
  const [settingsSearch, setSettingsSearch] = useState("");

  const [copiedSql, setCopiedSql] = useState(false);
  const [activeCarrier, setActiveCarrier] = useState<"delhivery" | "xpressbees" | "ecom" | "custom">("delhivery");
  const [showDelhiveryKey, setShowDelhiveryKey] = useState(false);
  const [showXpressbeesKey, setShowXpressbeesKey] = useState(false);
  const [showEcomKey, setShowEcomKey] = useState(false);
  const [showCustomKey, setShowCustomKey] = useState(false);

  const [formData, setFormData] = useState<Settings>({
    businessName: "Sudipta E-Scooty Service (সুদীপ্ত ই-স্কুটি সার্ভিস)",
    phone: "+91 9064517009",
    businessPhone: "+91 9064517009",
    address: "Ashoknagar Power House Road, Ashoknagar, West Bengal 743222",
    googleMapsUrl: "https://maps.app.goo.gl/4qvAEgzE6h4c2U6U6",
    facebookUrl: "https://www.facebook.com/share/1DPBfmxkNG/",
    instagramUrl: "",
    youtubeUrl: "",
    googleBusinessUrl: "",
    whatsappLink: "https://wa.me/919064517009",
    primaryColor: DEFAULT_COLORS.primaryColor,
    secondaryColor: DEFAULT_COLORS.secondaryColor,
    accentColor: DEFAULT_COLORS.accentColor,
    heroHeading: "",
    heroSubheading: "",
    heroTitleEng: "",
    heroTitleBen: "",
    heroSubtitleEng: "",
    heroSubtitleBen: "",
    festivalTheme: "none",
    erpPasscode: "",
    showTopNotice: false,
    topNoticeTitleEng: "",
    topNoticeTitleBen: "",
    topNoticeTextEng: "",
    topNoticeTextBen: "",
    aboutHeadingEng: "",
    aboutHeadingBen: "",
    aboutText1Eng: "",
    aboutText1Ben: "",
    aboutText2Eng: "",
    aboutText2Ben: "",
    visitingCardOwnerNameEng: "",
    visitingCardOwnerNameBen: "",
    visitingCardOwnerRoleEng: "",
    visitingCardOwnerRoleBen: "",
    visitingCardPhone: "",
    visitingCardAddressEng: "",
    visitingCardAddressBen: "",
    calcDefaultPrice: 32000,
    calcDefaultDownPaymentPct: 30,
    calcBaseInterestRate: 0,
    calcDefaultVoltage: 60,
    calcDefaultCapacity: 40,
    calcDefaultSpeed: 35,
    timingWeekdaysEng: "",
    timingWeekdaysBen: "",
    timingSundayEng: "",
    timingSundayBen: "",
    heroBgType: "image",
    heroBgUrl: "https://images.unsplash.com/photo-1558981806-ec527fa84c39?w=1200",
    upiId: "tanmoydasdas23@ybl",
    upiMerchantName: "Mr TANMAY DAS",
    shopGstin: "",
    businessNameEng: "Sudipta E-Scooty Service",
    businessNameBen: "সুদীপ্ত ই-স্কুটি সার্ভিস",
    proprietorNameEng: "SUDIPTA DAS",
    proprietorNameBen: "সুদীপ্ত দাস",
    logoUrl: "",
    faviconUrl: "",
    colorTheme: "classic",
    qrCodeUrl: "",
    paymentInstructionsEng: "",
    paymentInstructionsBen: "",
    whatsappNumber: "+919064517009",
    supportEmail: "iamsudiptadas666@gmail.com",
    businessAddressEng: "",
    businessAddressBen: "",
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
    navLinks: []
  });

  const { confirmDelete, showToast } = useUI();
  const [saving, setSaving] = useState(false);
  const [isDbSettingsLoaded, setIsDbSettingsLoaded] = useState<boolean>(
    () => !isSupabaseConfigured || Boolean(settings?.erpPasscode)
  );
  const [resettingColors, setResettingColors] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [saveErrorMsg, setSaveErrorMsg] = useState<string | null>(null);

  const [testimonials, setTestimonials] = useState<Testimonial[]>([]);
  const [loadingT, setLoadingT] = useState(false);
  const [editingTId, setEditingTId] = useState<string | null>(null);

  const [tTextBen, setTTextBen] = useState("");
  const [tTextEng, setTTextEng] = useState("");
  const [tName, setTName] = useState("");
  const [tRole, setTRole] = useState("");
  const [tAvatar, setTAvatar] = useState("");

  useEffect(() => {
    if (!successMessage) return;
    const timer = setTimeout(() => {
      setSuccessMessage(null);
    }, 3500);
    return () => clearTimeout(timer);
  }, [successMessage]);

  // Sync incoming settings prop cleanly without clobbering on every save
  useEffect(() => {
    if (settings && Object.keys(settings).length > 0) {
      setFormData(prev => ({
        ...prev,
        ...settings,
        erpPasscode: settings.erpPasscode || prev.erpPasscode || "",
        primaryColor: settings.primaryColor || prev.primaryColor || DEFAULT_COLORS.primaryColor,
        secondaryColor: settings.secondaryColor || prev.secondaryColor || DEFAULT_COLORS.secondaryColor,
        accentColor: settings.accentColor || prev.accentColor || DEFAULT_COLORS.accentColor
      }));
    } else {
      const saved = localStorage.getItem("sudipta_cms_settings") || localStorage.getItem("sudipta_global_config");
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          setFormData(prev => ({ ...prev, ...parsed }));
        } catch (e) {
          console.error("Failed to parse saved settings", e);
        }
      }
    }
  }, [settings]);

  // Load Supabase settings and testimonials once on mount
  useEffect(() => {
    let mounted = true;
    if (!hasLoadedDbRef.current) {
      hasLoadedDbRef.current = true;
      getSettingsFromSupabase()
        .then(dbSettings => {
          if (mounted && dbSettings && Object.keys(dbSettings).length > 0) {
            setFormData(prev => ({ ...prev, ...dbSettings }));
          }
        })
        .catch(err => console.error("Supabase settings fetch notice:", err))
        .finally(() => {
          if (mounted) setIsDbSettingsLoaded(true);
        });
      fetchTestimonials();
    }
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (activeSubPage === "testimonials" || activeSubPage === "pending_reviews") {
      fetchTestimonials();
    }
  }, [activeSubPage]);

  const openSubPage = (pageId: SettingsPageId) => {
    setNavDirection("forward");
    setActiveSubPage(pageId);
    setSaveErrorMsg(null);
    panelTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const goBackToHub = () => {
    setNavDirection("back");
    setActiveSubPage(null);
    setSaveErrorMsg(null);
    panelTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const fetchTestimonials = async () => {
    setLoadingT(true);
    try {
      if (isSupabaseConfigured) {
        const dbData = await getTestimonialsFromSupabase();
        if (Array.isArray(dbData)) {
          setTestimonials(dbData);
          return;
        }
      }
      const res = await fetch("/api/testimonials");
      if (res.ok) {
        const data = await res.json();
        setTestimonials((data || []).filter((item: any) => !item.isDeleted && !item.is_deleted));
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingT(false);
    }
  };

  const handleApproveTestimonial = async (id: string) => {
    try {
      const target = testimonials.find(tItem => tItem.id === id);
      if (isSupabaseConfigured) {
        const ok = await approveTestimonialInSupabase(id, target);
        if (!ok) {
          setSaveErrorMsg(getLastSupabaseError() || (isBng ? "রিভিউ অ্যাপ্রুভ করতে ব্যর্থ হয়েছে" : "Failed to approve review in Supabase"));
          return;
        }
      }
      const response = await fetch(`/api/testimonials/${id}/approve`, { method: "PATCH" }).catch(() => null);
      if (isSupabaseConfigured || response?.ok) {
        await fetchTestimonials();
        setSuccessMessage(isBng ? "গ্রাহক রিভিউ সফলভাবে অনুমোদিত হয়েছে!" : "Review approved and published!");
      }
    } catch (err) {
      console.error("Error approving testimonial:", err);
    }
  };

  const handleAddTestimonial = async () => {
    if (!tName.trim() || !tTextBen.trim()) {
      setSaveErrorMsg(isBng ? "গ্রাহকের নাম এবং বাংলা রিভিউ লিখুন।" : "Please provide customer name and review text.");
      return;
    }

    try {
      const payload = {
        id: "t_" + Date.now(),
        textBen: tTextBen,
        textEng: tTextEng || tTextBen,
        name: tName,
        role: tRole || (isBng ? "গ্রাহক" : "Verified Customer"),
        avatar: tAvatar || tName.substring(0, 2).toUpperCase(),
        isPending: false,
        rating: 5,
        date: new Date().toISOString()
      };

      if (isSupabaseConfigured) {
        const ok = await saveTestimonialToSupabase(payload);
        if (!ok) {
          setSaveErrorMsg(getLastSupabaseError() || (isBng ? "সুপাবেসে রিভিউ সেভ করতে ব্যর্থ হয়েছে" : "Failed to save testimonial in Supabase"));
          return;
        }
      }

      const res = await fetch("/api/testimonials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      }).catch(() => null);

      if (isSupabaseConfigured || res?.ok) {
        setTTextBen("");
        setTTextEng("");
        setTName("");
        setTRole("");
        setTAvatar("");
        await fetchTestimonials();
        setSuccessMessage(isBng ? "নতুন রিভিউ সফলভাবে যোগ করা হয়েছে!" : "New testimonial added!");
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleStartEditTestimonial = (tItem: Testimonial) => {
    setEditingTId(tItem.id);
    setTTextBen(tItem.textBen);
    setTTextEng(tItem.textEng);
    setTName(tItem.name);
    setTRole(tItem.role);
    setTAvatar(tItem.avatar);
  };

  const handleUpdateTestimonial = async (id: string) => {
    try {
      const existing = testimonials.find(tItem => tItem.id === id);
      const updatedPayload = {
        ...(existing || {}),
        id,
        textBen: tTextBen,
        textEng: tTextEng,
        name: tName,
        role: tRole,
        avatar: tAvatar
      };

      if (isSupabaseConfigured) {
        const ok = await saveTestimonialToSupabase(updatedPayload);
        if (!ok) {
          setSaveErrorMsg(getLastSupabaseError() || (isBng ? "সুপাবেসে রিভিউ আপডেট ব্যর্থ হয়েছে" : "Failed to update testimonial in Supabase"));
          return;
        }
      }

      const res = await fetch(`/api/testimonials/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          textBen: tTextBen,
          textEng: tTextEng,
          name: tName,
          role: tRole,
          avatar: tAvatar
        })
      }).catch(() => null);

      if (isSupabaseConfigured || res?.ok) {
        setEditingTId(null);
        setTTextBen("");
        setTTextEng("");
        setTName("");
        setTRole("");
        setTAvatar("");
        await fetchTestimonials();
        setSuccessMessage(isBng ? "রিভিউ আপডেট সম্পন্ন হয়েছে!" : "Testimonial updated!");
      }
    } catch (err) {
      console.error(err);
    }
  };

  const requestDeleteTestimonial = (tItem: Testimonial) => {
    confirmDelete({
      lang,
      title: isBng ? "গ্রাহক রিভিউ মুছে ফেলুন?" : "Delete Testimonial?",
      itemName: tItem.name,
      message: isBng
        ? "আপনি কি নিশ্চিতভাবে এই গ্রাহক রিভিউটি রিসাইকেল বিনে পাঠাতে চান?"
        : "Are you sure you want to move this customer feedback testimonial to the Recycle Bin?",
      confirmLabel: isBng ? "ডিলিট করুন" : "Delete",
      onConfirm: async () => {
        try {
          if (isSupabaseConfigured) {
            const ok = await softDeleteTestimonialInSupabase(tItem.id, tItem);
            if (!ok) {
              const msg = getLastSupabaseError() || (isBng ? "সুপাবেস থেকে রিভিউ ডিলিট ব্যর্থ হয়েছে" : "Failed to delete testimonial in Supabase");
              setSaveErrorMsg(msg);
              showToast(msg, "error");
              return false;
            }
          }

          const res = await fetch(`/api/testimonials/${encodeURIComponent(tItem.id)}`, { method: "DELETE" }).catch(() => null);
          if (isSupabaseConfigured || res?.ok) {
            await fetchTestimonials();
          }
          showToast(isBng ? "রিভিউ রিসাইকেল বিনে পাঠানো হয়েছে!" : "Testimonial moved to Recycle Bin!", "success");
          return true;
        } catch (err) {
          console.error(err);
          showToast(isBng ? "রিভিউ ডিলিট করতে ব্যর্থ হয়েছে" : "Failed to delete testimonial", "error");
          return false;
        }
      }
    });
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;

    if (type === "checkbox") {
      const checked = (e.target as HTMLInputElement).checked;
      setFormData(prev => ({ ...prev, [name]: checked }));
      return;
    }

    let finalValue: any = value;
    if (name.startsWith("calc")) {
      if (value === "") {
        finalValue = "";
      } else {
        const cleaned = value.replace(/^0+(?=\d)/, "");
        finalValue = cleaned === "" ? 0 : Number(cleaned);
      }
    }

    setFormData(prev => {
      const next: Settings = { ...prev, [name]: finalValue };
      // Keep synchronized alias fields consistent
      if (name === "phone") next.businessPhone = String(finalValue);
      if (name === "heroHeading") {
        next.heroTitleBen = String(finalValue);
      }
      if (name === "heroSubheading") {
        next.heroSubtitleBen = String(finalValue);
      }
      if (name === "businessAddressBen") next.addressBen = String(finalValue);
      if (name === "businessAddressEng") next.addressEng = String(finalValue);
      if (name === "businessNameEng" || name === "businessNameBen") {
        const eng = name === "businessNameEng" ? String(finalValue) : (prev.businessNameEng || "Sudipta E-Scooty Service");
        const ben = name === "businessNameBen" ? String(finalValue) : (prev.businessNameBen || "সুদীপ্ত ই-স্কুটি সার্ভিস");
        next.businessName = `${eng} (${ben})`;
      }
      return next;
    });
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    if (name.startsWith("calc") && value === "") {
      setFormData(prev => ({ ...prev, [name]: 0 }));
    }
  };

  const normalizeForSave = (source: Settings): Settings => ({
    ...source,
    businessPhone: source.phone || source.businessPhone || "+91 9064517009",
    phone: source.phone || source.businessPhone || "+91 9064517009",
    addressBen: source.businessAddressBen || source.addressBen || source.address || "",
    addressEng: source.businessAddressEng || source.addressEng || source.address || "",
    heroTitleBen: source.heroTitleBen || source.heroHeading || "",
    heroTitleEng: source.heroTitleEng || source.heroHeading || "",
    heroSubtitleBen: source.heroSubtitleBen || source.heroSubheading || "",
    heroSubtitleEng: source.heroSubtitleEng || source.heroSubheading || "",
    calcDefaultPrice: Number(source.calcDefaultPrice) || 0,
    calcDefaultDownPaymentPct: Number(source.calcDefaultDownPaymentPct) || 0,
    calcBaseInterestRate: Number(source.calcBaseInterestRate) || 0,
    calcDefaultVoltage: Number(source.calcDefaultVoltage) || 0,
    calcDefaultCapacity: Number(source.calcDefaultCapacity) || 0,
    calcDefaultSpeed: Number(source.calcDefaultSpeed) || 0
  });

  const persistSettings = async (payloadToSave: Settings, customToast?: string) => {
    const normalized = normalizeForSave(payloadToSave);
    setSaving(true);
    setSaveErrorMsg(null);
    try {
      // Wait for Supabase + server update BEFORE caching locally
      await onUpdate(normalized);

      if (isSupabaseConfigured) {
        const sbErr = getLastSupabaseError();
        if (sbErr && sbErr.includes("settings")) {
          setSaveErrorMsg(sbErr);
        }
      }

      try {
        localStorage.setItem("sudipta_cms_settings", JSON.stringify(normalized));
        localStorage.setItem("sudipta_global_config", JSON.stringify(normalized));
      } catch (_) {}

      setSuccessMessage(
        customToast ||
          (isBng
            ? "অভিনন্দন! আপনার পরিবর্তনগুলি সফলভাবে সেভ ও লাইভ আপডেট হয়েছে।"
            : "Saved! Your website changes are now live.")
      );
      panelTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err: any) {
      console.error(err);
      setSaveErrorMsg(
        err?.message ||
          (isBng ? "সেটিংস সেভ করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।" : "Failed to save settings. Please try again.")
      );
    } finally {
      setSaving(false);
    }
  };

  const handleColorPreset = async (primary: string, secondary: string, accent: string, themeStyle?: Settings["colorTheme"]) => {
    const nextData: Settings = {
      ...formData,
      primaryColor: primary,
      secondaryColor: secondary,
      accentColor: accent,
      colorTheme: themeStyle || formData.colorTheme || "classic"
    };
    setFormData(nextData);
    await persistSettings(
      nextData,
      isBng ? "নতুন কালার থিম সফলভাবে সেট এবং সেভ হয়েছে!" : "Color palette applied and saved live!"
    );
  };

  const resetToDefaultPreset = async () => {
    setResettingColors(true);
    const resetData: Settings = {
      ...formData,
      primaryColor: DEFAULT_COLORS.primaryColor,
      secondaryColor: DEFAULT_COLORS.secondaryColor,
      accentColor: DEFAULT_COLORS.accentColor,
      colorTheme: DEFAULT_COLORS.colorTheme
    };
    setFormData(resetData);
    await persistSettings(
      resetData,
      isBng
        ? "ডিফল্ট থিম কালার সফলভাবে রিসেট এবং সেভ হয়েছে!"
        : "Default theme colors restored and applied live!"
    );
    setResettingColors(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await persistSettings(formData);
  };

  const pendingReviewsCount = testimonials.filter(item => item.isPending).length;

  const settingsGroups: Array<{
    id: string;
    title: string;
    items: Array<{
      id: SettingsPageId;
      title: string;
      subtitle: string;
      icon: React.ReactNode;
      iconBg: string;
      badge?: string | number;
      showColors?: boolean;
      keywords: string;
    }>;
  }> = [
    {
      id: "appearance",
      title: isBng ? "ব্র্যান্ডিং ও ডিজাইন" : "Appearance & Brand",
      items: [
        {
          id: "branding",
          title: isBng ? "ব্র্যান্ড, লোগো ও কালার থিম" : "Brand, Logo & Color Theme",
          subtitle: `${formData.primaryColor || DEFAULT_COLORS.primaryColor} • ${formData.colorTheme || "classic"}`,
          icon: <Palette className="w-4.5 h-4.5 text-indigo-600 dark:text-indigo-400" />,
          iconBg: "bg-indigo-50 dark:bg-indigo-950/60",
          showColors: true,
          keywords: "brand logo favicon color theme palette reset default classic modern কালার থিম লোগো ব্র্যান্ড"
        },
        {
          id: "hero",
          title: isBng ? "হিরো ব্যানার ও জরুরি নোটিশ" : "Hero Banner & Alert Notice",
          subtitle: formData.showTopNotice
            ? (isBng ? "টপ নোটিশ চালু আছে" : "Top alert banner active")
            : (formData.heroTitleEng || formData.heroHeading || (isBng ? "হিরো টেক্সট ও ব্যাকগ্রাউন্ড" : "Headline, media & notices")),
          icon: <Sparkles className="w-4.5 h-4.5 text-amber-600 dark:text-amber-400" />,
          iconBg: "bg-amber-50 dark:bg-amber-950/60",
          keywords: "hero banner video image alert notice heading হিরো ব্যানার নোটিশ ভিডিও"
        },
        {
          id: "about",
          title: isBng ? "পরিচিতি ও কাজের নমুনা ভিডিও" : "About Us & Showcase Video",
          subtitle: formData.aboutHeadingEng || (isBng ? "আমাদের সম্পর্কে টেক্সট ও ভিডিও" : "Workshop story & YouTube/Reels link"),
          icon: <Video className="w-4.5 h-4.5 text-rose-600 dark:text-rose-400" />,
          iconBg: "bg-rose-50 dark:bg-rose-950/60",
          keywords: "about video youtube instagram facebook পরিচিতি ভিডিও"
        },
        {
          id: "card",
          title: isBng ? "ডিজিটাল ভিজিটিং কার্ড" : "Digital Visiting Card",
          subtitle: formData.visitingCardOwnerNameEng || formData.proprietorNameEng || "Sudipta Das",
          icon: <User className="w-4.5 h-4.5 text-sky-600 dark:text-sky-400" />,
          iconBg: "bg-sky-50 dark:bg-sky-950/60",
          keywords: "visiting card proprietor phone address ভিজিটিং কার্ড"
        }
      ]
    },
    {
      id: "business",
      title: isBng ? "ব্যবসা, পেমেন্ট ও মডিউল" : "Storefront, Finance & Modules",
      items: [
        {
          id: "payment",
          title: isBng ? "পেমেন্ট গেটওয়ে ও ইউপিআই" : "Payment Gateway & UPI",
          subtitle: formData.upiId || "tanmoydasdas23@ybl",
          icon: <CreditCard className="w-4.5 h-4.5 text-emerald-600 dark:text-emerald-400" />,
          iconBg: "bg-emerald-50 dark:bg-emerald-950/60",
          keywords: "payment upi qr merchant pay পেমেন্ট ইউপিআই কিউআর"
        },
        {
          id: "calc",
          title: isBng ? "ইএমআই ও ব্যাটারি ক্যালকুলেটর" : "EMI & Battery Calculators",
          subtitle: `₹${formData.calcDefaultPrice || 32000} • ${formData.calcDefaultVoltage || 60}V ${formData.calcDefaultCapacity || 40}Ah`,
          icon: <Calculator className="w-4.5 h-4.5 text-teal-600 dark:text-teal-400" />,
          iconBg: "bg-teal-50 dark:bg-teal-950/60",
          keywords: "calculator emi battery voltage speed ক্যালকুলেটর ইএমআই"
        },
        {
          id: "ui_ux",
          title: isBng ? "ওয়েবসাইট মডিউল ও বাটন টেক্সট" : "Modules, CTA Buttons & Nav",
          subtitle: isBng ? "শোরুম, পার্টস, সার্ভিস ও নেভিগেশন" : "Toggle modules, CTA labels & menu links",
          icon: <Sliders className="w-4.5 h-4.5 text-slate-700 dark:text-slate-300" />,
          iconBg: "bg-slate-100 dark:bg-slate-800",
          keywords: "modules ui ux button nav menu মডিউল বাটন মেনু"
        },
        {
          id: "orders",
          title: isBng ? "অর্ডার ট্র্যাকিং ও ম্যানেজমেন্ট" : "Order Management (ERP)",
          subtitle: isBng ? "গ্রাহকের অনলাইন অর্ডার দেখুন ও আপডেট করুন" : "Review and dispatch customer orders",
          icon: <Truck className="w-4.5 h-4.5 text-blue-600 dark:text-blue-400" />,
          iconBg: "bg-blue-50 dark:bg-blue-950/60",
          keywords: "orders dispatch tracking অর্ডার"
        }
      ]
    },
    {
      id: "communication",
      title: isBng ? "যোগাযোগ ও গ্রাহক রিভিউ" : "Contact, Hours & Reviews",
      items: [
        {
          id: "contact",
          title: isBng ? "কন্টাক্ট, হোয়াটসঅ্যাপ ও ঠিকানা" : "Contact, WhatsApp & Social",
          subtitle: formData.whatsappNumber || formData.phone || "+919064517009",
          icon: <Smartphone className="w-4.5 h-4.5 text-emerald-600 dark:text-emerald-400" />,
          iconBg: "bg-emerald-50 dark:bg-emerald-950/60",
          keywords: "contact phone whatsapp email address map social কন্টাক্ট ফোন হোয়াটসঅ্যাপ ঠিকানা"
        },
        {
          id: "schedule",
          title: isBng ? "কাজের সময় ও গুগল ম্যাপস" : "Workshop Timings & Maps",
          subtitle: formData.timingWeekdaysEng || "Mon - Sat Schedule & Location",
          icon: <Clock className="w-4.5 h-4.5 text-orange-600 dark:text-orange-400" />,
          iconBg: "bg-orange-50 dark:bg-orange-950/60",
          keywords: "schedule timing hours sunday map সময় ঠিকানা"
        },
        {
          id: "testimonials",
          title: isBng ? "প্রকাশিত গ্রাহক রিভিউ" : "Approved Customer Reviews",
          subtitle: isBng
            ? `${testimonials.filter(item => !item.isPending).length} টি প্রকাশিত রিভিউ`
            : `${testimonials.filter(item => !item.isPending).length} published testimonials`,
          icon: <MessageSquare className="w-4.5 h-4.5 text-indigo-600 dark:text-indigo-400" />,
          iconBg: "bg-indigo-50 dark:bg-indigo-950/60",
          keywords: "reviews testimonials feedback রিভিউ"
        },
        {
          id: "pending_reviews",
          title: isBng ? "অপেক্ষমান (Pending) রিভিউ" : "Pending Review Approvals",
          subtitle: pendingReviewsCount > 0
            ? (isBng ? `${pendingReviewsCount} টি রিভিউ অনুমোদনের অপেক্ষায়` : `${pendingReviewsCount} waiting for approval`)
            : (isBng ? "কোনো পেন্ডিং রিভিউ নেই" : "All caught up"),
          icon: <ShieldAlert className="w-4.5 h-4.5 text-amber-600 dark:text-amber-400" />,
          iconBg: "bg-amber-50 dark:bg-amber-950/60",
          badge: pendingReviewsCount > 0 ? pendingReviewsCount : undefined,
          keywords: "pending reviews approve পেন্ডিং রিভিউ"
        }
      ]
    },
    {
      id: "system",
      title: isBng ? "সিস্টেম, কুরিয়ার ও ডাটাবেস" : "System, Logistics & Cloud",
      items: [
        {
          id: "core",
          title: isBng ? "ERP পাসকোড ও উৎসব থিম" : "Security Passcode & Festival Theme",
          subtitle: isBng ? `পাসকোড সেট • উৎসব: ${formData.festivalTheme || "none"}` : `Passcode • Festival: ${formData.festivalTheme || "none"}`,
          icon: <Key className="w-4.5 h-4.5 text-slate-700 dark:text-slate-300" />,
          iconBg: "bg-slate-100 dark:bg-slate-800",
          keywords: "passcode password erp security gstin festival পাসওয়ার্ড পাসকোড উৎসব"
        },
        {
          id: "logistics",
          title: isBng ? "কুরিয়ার API ইন্টিগ্রেশন" : "Courier & Logistics APIs",
          subtitle: "Delhivery • Xpressbees • Ecom Express",
          icon: <Globe className="w-4.5 h-4.5 text-cyan-600 dark:text-cyan-400" />,
          iconBg: "bg-cyan-50 dark:bg-cyan-950/60",
          keywords: "logistics delhivery xpressbees ecom api courier কুরিয়ার"
        },
        {
          id: "database",
          title: isBng ? "সুপাবেস ডাটাবেস ও SQL স্কিমা" : "Supabase Cloud & SQL Setup",
          subtitle: isSupabaseConfigured
            ? (isBng ? "ক্লাউড ডাটাবেস সংযুক্ত" : "Cloud connected")
            : (isBng ? "লোকাল মোড সক্রিয়" : "Local fallback mode"),
          icon: <Database className="w-4.5 h-4.5 text-emerald-600 dark:text-emerald-400" />,
          iconBg: "bg-emerald-50 dark:bg-emerald-950/60",
          keywords: "supabase database sql vercel ডাটাবেস সুপাবেস"
        }
      ]
    }
  ];

  const flatPages = settingsGroups.flatMap(g => g.items);
  const currentPageMeta = flatPages.find(item => item.id === activeSubPage) || null;
  const normalizedSearch = settingsSearch.trim().toLowerCase();

  const filteredGroups = settingsGroups
    .map(group => ({
      ...group,
      items: group.items.filter(item => {
        if (!normalizedSearch) return true;
        return (
          item.title.toLowerCase().includes(normalizedSearch) ||
          item.subtitle.toLowerCase().includes(normalizedSearch) ||
          item.keywords.toLowerCase().includes(normalizedSearch)
        );
      })
    }))
    .filter(group => group.items.length > 0);

  const isFormSubPage =
    activeSubPage !== null &&
    activeSubPage !== "testimonials" &&
    activeSubPage !== "pending_reviews" &&
    activeSubPage !== "orders" &&
    activeSubPage !== "database";

  return (
    <div
      ref={panelTopRef}
      id="admin-settings-panel"
      className="bg-slate-50/70 dark:bg-slate-950/70 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden"
    >
      {/* Feedback Banners */}
      {(successMessage || saveErrorMsg) && (
        <div className="px-4 sm:px-6 pt-4 space-y-2">
          {successMessage && (
            <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 rounded-2xl text-xs flex items-center justify-between gap-2 font-semibold">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                {successMessage}
              </span>
              <button
                type="button"
                onClick={() => setSuccessMessage(null)}
                className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900 cursor-pointer"
                aria-label="Dismiss"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {saveErrorMsg && (
            <div className="p-3.5 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 rounded-2xl text-xs flex items-center justify-between gap-2 font-semibold">
              <span className="flex items-center gap-2">
                <ShieldAlert className="w-4.5 h-4.5 text-rose-600 dark:text-rose-400 shrink-0" />
                {saveErrorMsg}
              </span>
              <button
                type="button"
                onClick={() => setSaveErrorMsg(null)}
                className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg hover:bg-rose-100 dark:hover:bg-rose-900 cursor-pointer"
                aria-label="Dismiss"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* =========================================================
          VIEW 1: PHONE-STYLE SETTINGS HUB
          ========================================================= */}
      {activeSubPage === null ? (
        <div
          key="settings-hub"
          className={`p-4 sm:p-6 md:p-8 space-y-6 ${navDirection === "back" ? "animate-settings-hub-in" : ""}`}
        >
          {/* Top Hub Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-display font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <Sliders className="w-4.5 h-4.5" />
                </span>
                <span>{isBng ? "ওয়েবসাইট কন্ট্রোল ও সেটিংস" : "Website Control & Settings"}</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {isBng
                  ? "যেকোনো সেটিংস অপশনে ট্যাপ করলে আলাদা সেটিংস পেজ খুলে যাবে।"
                  : "Tap any category below to open its dedicated settings page."}
              </p>
            </div>

            <button
              type="button"
              disabled={resettingColors || saving}
              onClick={resetToDefaultPreset}
              className="min-h-[44px] px-4 py-2 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer active:scale-95 shrink-0 disabled:opacity-60"
            >
              <RotateCcw className={`w-4 h-4 text-emerald-600 ${resettingColors ? "animate-spin" : ""}`} />
              <span>{resettingColors ? (isBng ? "রিসেট হচ্ছে..." : "Resetting...") : (isBng ? "রিসেট ডিফল্ট কালার" : "Reset Default Colors")}</span>
            </button>
          </div>

          {/* Search Bar */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={settingsSearch}
              onChange={(e) => setSettingsSearch(e.target.value)}
              placeholder={isBng ? "সেটিংস খুঁজুন (যেমন: কালার, ইউপিআই, হিরো, পাসকোড)..." : "Search settings (e.g. colors, UPI, hero, passcode)..."}
              className="w-full min-h-[44px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl pl-10 pr-10 py-2.5 text-xs font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:ring-2 focus:ring-emerald-500 outline-none"
            />
            {settingsSearch && (
              <button
                type="button"
                onClick={() => setSettingsSearch("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 min-w-[32px] min-h-[32px] flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Active Theme Summary Strip */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex items-center -space-x-1.5 shrink-0">
                <span
                  className="w-6 h-6 rounded-full border-2 border-white dark:border-slate-900"
                  style={{ backgroundColor: formData.primaryColor || DEFAULT_COLORS.primaryColor }}
                />
                <span
                  className="w-6 h-6 rounded-full border-2 border-white dark:border-slate-900"
                  style={{ backgroundColor: formData.secondaryColor || DEFAULT_COLORS.secondaryColor }}
                />
                <span
                  className="w-6 h-6 rounded-full border-2 border-white dark:border-slate-900"
                  style={{ backgroundColor: formData.accentColor || DEFAULT_COLORS.accentColor }}
                />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  {isBng ? (formData.businessNameBen || "সুদীপ্ত ই-স্কুটি সার্ভিস") : (formData.businessNameEng || "Sudipta E-Scooty Service")}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {isBng ? `সক্রিয় কালার থিম: ${formData.colorTheme || "classic"}` : `Active color theme: ${formData.colorTheme || "classic"}`}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => openSubPage("branding")}
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer transition active:scale-95"
            >
              <span>{isBng ? "কালার পরিবর্তন" : "Customize Colors"}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Phone-Style Grouped List Sections */}
          <div className="space-y-5">
            {filteredGroups.map((group) => (
              <div key={group.id} className="space-y-2">
                <h3 className="px-1 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {group.title}
                </h3>
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                  {group.items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => openSubPage(item.id)}
                      className="w-full min-h-[64px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 active:scale-[0.99] transition-all cursor-pointer group"
                    >
                      <div className="flex items-center gap-3.5 min-w-0 flex-1">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${item.iconBg}`}>
                          {item.icon}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                              {item.title}
                            </span>
                            {item.badge !== undefined && (
                              <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold">
                                {item.badge}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 mt-0.5">
                            {item.showColors && (
                              <span className="flex items-center gap-1 shrink-0">
                                <span
                                  className="w-2.5 h-2.5 rounded-full border border-slate-200 dark:border-slate-700"
                                  style={{ backgroundColor: formData.primaryColor || DEFAULT_COLORS.primaryColor }}
                                />
                                <span
                                  className="w-2.5 h-2.5 rounded-full border border-slate-200 dark:border-slate-700"
                                  style={{ backgroundColor: formData.secondaryColor || DEFAULT_COLORS.secondaryColor }}
                                />
                                <span
                                  className="w-2.5 h-2.5 rounded-full border border-slate-200 dark:border-slate-700"
                                  style={{ backgroundColor: formData.accentColor || DEFAULT_COLORS.accentColor }}
                                />
                              </span>
                            )}
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {item.subtitle}
                            </p>
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 group-hover:translate-x-0.5 group-hover:text-emerald-600 transition-transform shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            ))}

            {filteredGroups.length === 0 && (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-2">
                <Search className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  {isBng ? "কোনো সেটিংস পাওয়া যায়নি" : "No matching settings found"}
                </p>
                <p className="text-xs text-slate-400">
                  {isBng ? "অন্য কোনো শব্দ দিয়ে সার্চ করে দেখুন।" : "Try searching with a different keyword."}
                </p>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* =========================================================
           VIEW 2: PHONE-STYLE ANIMATED SETTINGS SUB-PAGE
           ========================================================= */
        <div
          key={activeSubPage}
          className={navDirection === "forward" ? "animate-settings-page-in" : "animate-fade-in"}
        >
          {/* Sticky Smartphone Sub-Page Top Bar */}
          <div className="sticky top-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 sm:px-6 py-3 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={goBackToHub}
              className="min-h-[44px] px-2.5 sm:px-3 rounded-xl flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 font-bold text-xs sm:text-sm cursor-pointer transition active:scale-95 shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{isBng ? "সেটিংস" : "Settings"}</span>
            </button>

            <div className="flex items-center gap-2 min-w-0">
              {currentPageMeta && (
                <div className={`w-7 h-7 rounded-lg hidden sm:flex items-center justify-center shrink-0 ${currentPageMeta.iconBg}`}>
                  {currentPageMeta.icon}
                </div>
              )}
              <h3 className="text-sm sm:text-base font-display font-extrabold text-slate-900 dark:text-white truncate">
                {currentPageMeta?.title}
              </h3>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {(activeSubPage === "branding" || activeSubPage === "core") && (
                <button
                  type="button"
                  disabled={resettingColors || saving}
                  onClick={resetToDefaultPreset}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition active:scale-95 disabled:opacity-60"
                >
                  <RotateCcw className={`w-3.5 h-3.5 text-emerald-600 ${resettingColors ? "animate-spin" : ""}`} />
                  <span className="hidden md:inline">{isBng ? "রিসেট ডিফল্ট কালার" : "Reset Colors"}</span>
                </button>
              )}

              {isFormSubPage && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => persistSettings(formData)}
                  className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition active:scale-95"
                >
                  {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  <span>{isBng ? "সেভ" : "Save"}</span>
                </button>
              )}
            </div>
          </div>

          <form onSubmit={handleSubmit} noValidate className="p-4 sm:p-6 md:p-8 space-y-6">
            {/* =========================================
                SUB-PAGE: BRANDING, LOGO & COLOR THEME
                ========================================= */}
            {activeSubPage === "branding" && (
              <div className="space-y-6">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <Palette className="w-4 h-4 text-emerald-600" />
                        {isBng ? "কালার থিম এবং প্যালেট" : "Color Theme & Live Palette"}
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {isBng ? "এক ক্লিকে প্রিসেট বেছে নিন অথবা ডিফল্ট কালার রিসেট করুন।" : "Pick a preset or customize your global storefront palette."}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={resettingColors || saving}
                      onClick={resetToDefaultPreset}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold flex items-center gap-2 cursor-pointer transition active:scale-95 disabled:opacity-60"
                    >
                      <RotateCcw className={`w-4 h-4 text-emerald-600 ${resettingColors ? "animate-spin" : ""}`} />
                      <span>{isBng ? "ডিফল্ট কালার রিসেট করুন" : "Reset Default Colors"}</span>
                    </button>
                  </div>

                  {/* Quick Color Presets */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <button
                      type="button"
                      onClick={() => handleColorPreset("#1E40AF", "#FACC15", "#10B981", "classic")}
                      className={`min-h-[48px] flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-950 border rounded-xl px-3.5 py-2.5 text-xs font-bold cursor-pointer transition active:scale-[0.99] ${
                        formData.primaryColor === "#1E40AF" && formData.accentColor === "#10B981"
                          ? "border-emerald-500 ring-2 ring-emerald-500/20"
                          : "border-slate-200 dark:border-slate-800 hover:border-slate-300"
                      }`}
                    >
                      <span className="text-slate-800 dark:text-slate-200">{isBng ? "ডিফল্ট (Royal Blue)" : "Classic Default"}</span>
                      <span className="flex items-center gap-1">
                        <span className="w-3.5 h-3.5 rounded-full bg-[#1E40AF]" />
                        <span className="w-3.5 h-3.5 rounded-full bg-[#FACC15]" />
                        <span className="w-3.5 h-3.5 rounded-full bg-[#10B981]" />
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleColorPreset("#0F172A", "#38BDF8", "#F43F5E", "modern")}
                      className={`min-h-[48px] flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-950 border rounded-xl px-3.5 py-2.5 text-xs font-bold cursor-pointer transition active:scale-[0.99] ${
                        formData.primaryColor === "#0F172A" && formData.accentColor === "#F43F5E"
                          ? "border-emerald-500 ring-2 ring-emerald-500/20"
                          : "border-slate-200 dark:border-slate-800 hover:border-slate-300"
                      }`}
                    >
                      <span className="text-slate-800 dark:text-slate-200">Cosmic Cyber</span>
                      <span className="flex items-center gap-1">
                        <span className="w-3.5 h-3.5 rounded-full bg-[#0F172A]" />
                        <span className="w-3.5 h-3.5 rounded-full bg-[#38BDF8]" />
                        <span className="w-3.5 h-3.5 rounded-full bg-[#F43F5E]" />
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleColorPreset("#047857", "#FEF08A", "#059669", "vibrant")}
                      className={`min-h-[48px] flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-950 border rounded-xl px-3.5 py-2.5 text-xs font-bold cursor-pointer transition active:scale-[0.99] ${
                        formData.primaryColor === "#047857" && formData.accentColor === "#059669"
                          ? "border-emerald-500 ring-2 ring-emerald-500/20"
                          : "border-slate-200 dark:border-slate-800 hover:border-slate-300"
                      }`}
                    >
                      <span className="text-slate-800 dark:text-slate-200">Mint Eco Green</span>
                      <span className="flex items-center gap-1">
                        <span className="w-3.5 h-3.5 rounded-full bg-[#047857]" />
                        <span className="w-3.5 h-3.5 rounded-full bg-[#FEF08A]" />
                        <span className="w-3.5 h-3.5 rounded-full bg-[#059669]" />
                      </span>
                    </button>
                  </div>

                  {/* Manual Color Pickers */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block">
                        {isBng ? "প্রাথমিক রঙ (Primary)" : "Primary Color"}
                      </label>
                      <div className="flex gap-2 items-center">
                        <input
                          type="color"
                          name="primaryColor"
                          value={formData.primaryColor || DEFAULT_COLORS.primaryColor}
                          onChange={handleChange}
                          className="w-11 h-11 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer p-0.5 bg-white"
                        />
                        <input
                          type="text"
                          name="primaryColor"
                          value={formData.primaryColor || DEFAULT_COLORS.primaryColor}
                          onChange={handleChange}
                          className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block">
                        {isBng ? "সেকেন্ডারি রঙ (Secondary)" : "Secondary Color"}
                      </label>
                      <div className="flex gap-2 items-center">
                        <input
                          type="color"
                          name="secondaryColor"
                          value={formData.secondaryColor || DEFAULT_COLORS.secondaryColor}
                          onChange={handleChange}
                          className="w-11 h-11 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer p-0.5 bg-white"
                        />
                        <input
                          type="text"
                          name="secondaryColor"
                          value={formData.secondaryColor || DEFAULT_COLORS.secondaryColor}
                          onChange={handleChange}
                          className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block">
                        {isBng ? "অ্যাকসেন্ট রঙ (Accent)" : "Accent Color"}
                      </label>
                      <div className="flex gap-2 items-center">
                        <input
                          type="color"
                          name="accentColor"
                          value={formData.accentColor || DEFAULT_COLORS.accentColor}
                          onChange={handleChange}
                          className="w-11 h-11 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer p-0.5 bg-white"
                        />
                        <input
                          type="text"
                          name="accentColor"
                          value={formData.accentColor || DEFAULT_COLORS.accentColor}
                          onChange={handleChange}
                          className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Brand Identity Fields */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    {isBng ? "ব্র্যান্ড নাম ও লোগো সেটআপ" : "Brand Name, Proprietor & Logo"}
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "ব্যবসার নাম (English)" : "Website Name (English)"}</label>
                      <input
                        type="text"
                        name="businessNameEng"
                        value={formData.businessNameEng || ""}
                        onChange={handleChange}
                        className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "ব্যবসার নাম (বাংলা)" : "Website Name (Bengali)"}</label>
                      <input
                        type="text"
                        name="businessNameBen"
                        value={formData.businessNameBen || ""}
                        onChange={handleChange}
                        className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "প্রোপ্রাইটর নাম (English)" : "Proprietor Name (English)"}</label>
                      <input
                        type="text"
                        name="proprietorNameEng"
                        value={formData.proprietorNameEng || ""}
                        onChange={handleChange}
                        className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "প্রোপ্রাইটর নাম (বাংলা)" : "Proprietor Name (Bengali)"}</label>
                      <input
                        type="text"
                        name="proprietorNameBen"
                        value={formData.proprietorNameBen || ""}
                        onChange={handleChange}
                        className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "লোগো ইউআরএল (Logo URL)" : "Website Logo URL"}</label>
                      <input
                        type="text"
                        name="logoUrl"
                        value={formData.logoUrl || ""}
                        onChange={handleChange}
                        placeholder="https://example.com/logo.png"
                        className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "ফেভিকন ইউআরএল (Favicon URL)" : "Favicon Icon URL"}</label>
                      <input
                        type="text"
                        name="faviconUrl"
                        value={formData.faviconUrl || ""}
                        onChange={handleChange}
                        placeholder="https://example.com/favicon.ico"
                        className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                      />
                    </div>
                    <div className="space-y-1 md:col-span-2">
                      <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "ভিজ্যুয়াল থিম স্টাইল" : "Visual Theme Style"}</label>
                      <select
                        name="colorTheme"
                        value={formData.colorTheme || "classic"}
                        onChange={handleChange}
                        className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none cursor-pointer"
                      >
                        <option value="classic">Classic Professional (Royal Blue & Emerald)</option>
                        <option value="modern">Modern Minimal (Slate & Cyan)</option>
                        <option value="vibrant">Vibrant & Bold (Eco Green & Amber)</option>
                        <option value="minimal">Ultra Clean (Monochrome)</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* =========================================
                SUB-PAGE: CORE IDENTITY & SECURITY
                ========================================= */}
            {activeSubPage === "core" && (
              <div className="space-y-6">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                  <div className="space-y-1">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <Key className="w-4 h-4 text-emerald-600" />
                      {isBng ? "ERP পাসকোড ও জিএসটি সেটিংস" : "ERP Passcode & Core Business Security"}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isBng ? "নিরাপত্তার স্বার্থে যেকোনো সময় ইআরপি ড্যাশবোর্ডে লগইন করার পাসকোড পরিবর্তন করতে পারেন। ডিফল্ট: 9064" : "Modify the security passcode required to access the ERP admin panel."}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "ERP লগইন পাসকোড" : "Security ERP Passcode"}</label>
                      <input
                        type="text"
                        name="erpPasscode"
                        disabled={!isDbSettingsLoaded}
                        value={formData.erpPasscode ?? ""}
                        onChange={handleChange}
                        placeholder={isDbSettingsLoaded ? (isBng ? "নতুন পাসকোড লিখুন" : "Enter ERP passcode") : (isBng ? "লোড হচ্ছে..." : "Loading...")}
                        className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none disabled:opacity-60"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "বিজনেস জিএসটি নম্বর" : "Business GSTIN (Shop GSTIN)"}</label>
                      <input
                        type="text"
                        name="shopGstin"
                        value={formData.shopGstin || ""}
                        onChange={handleChange}
                        className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                      />
                    </div>
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
                  <label className="text-sm font-bold text-slate-900 dark:text-white block">
                    {isBng ? "উৎসবের থিম নির্বাচন (Holiday Theme)" : "Active Festival / Holiday Theme"}
                  </label>
                  <select
                    name="festivalTheme"
                    value={formData.festivalTheme || "none"}
                    onChange={handleChange}
                    className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 rounded-xl px-4 py-2.5 text-xs font-semibold focus:ring-2 focus:ring-emerald-500 outline-none cursor-pointer"
                  >
                    {festivalOptions.map(opt => (
                      <option key={opt.value} value={opt.value}>
                        {isBng ? opt.labelBen : opt.labelEng}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* =========================================
                SUB-PAGE: HERO BANNER & ALERTS
                ========================================= */}
            {activeSubPage === "hero" && (
              <div className="space-y-6">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-emerald-600" />
                    {isBng ? "হিরো ল্যান্ডিং সেকশন টেক্সট" : "Hero Headline & Description"}
                  </h4>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "হিরো হেডিং (বাংলা)" : "Hero Headline (Bengali)"}</label>
                      <input
                        type="text"
                        name="heroTitleBen"
                        value={formData.heroTitleBen || formData.heroHeading || ""}
                        onChange={(e) => {
                          const val = e.target.value;
                          setFormData(prev => ({ ...prev, heroTitleBen: val, heroHeading: val }));
                        }}
                        className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "হিরো হেডিং (English)" : "Hero Headline (English)"}</label>
                      <input
                        type="text"
                        name="heroTitleEng"
                        value={formData.heroTitleEng || formData.heroHeading || ""}
                        onChange={handleChange}
                        className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "হিরো সাব-টাইটেল (বাংলা)" : "Hero Subtitle (Bengali)"}</label>
                      <textarea
                        name="heroSubtitleBen"
                        value={formData.heroSubtitleBen || formData.heroSubheading || ""}
                        onChange={(e) => {
                          const val = e.target.value;
                          setFormData(prev => ({ ...prev, heroSubtitleBen: val, heroSubheading: val }));
                        }}
                        rows={3}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-medium text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none resize-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "হিরো সাব-টাইটেল (English)" : "Hero Subtitle (English)"}</label>
                      <textarea
                        name="heroSubtitleEng"
                        value={formData.heroSubtitleEng || formData.heroSubheading || ""}
                        onChange={handleChange}
                        rows={3}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-medium text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none resize-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Hero Background Media */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-indigo-500" />
                    {isBng ? "হিরো ব্যাকগ্রাউন্ড মিডিয়া" : "Hero Background Media Control"}
                  </h4>
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => setFormData(prev => ({ ...prev, heroBgType: "image" }))}
                      className={`flex-1 min-h-[44px] flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                        formData.heroBgType === "image" || !formData.heroBgType
                          ? "bg-indigo-50 dark:bg-indigo-950/40 border-2 border-indigo-600 text-indigo-700 dark:text-indigo-300"
                          : "bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-500"
                      }`}
                    >
                      <Smartphone className="w-4 h-4" />
                      {isBng ? "ছবি (Image)" : "Background Image"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData(prev => ({ ...prev, heroBgType: "video" }))}
                      className={`flex-1 min-h-[44px] flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                        formData.heroBgType === "video"
                          ? "bg-indigo-50 dark:bg-indigo-950/40 border-2 border-indigo-600 text-indigo-700 dark:text-indigo-300"
                          : "bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-500"
                      }`}
                    >
                      <Video className="w-4 h-4" />
                      {isBng ? "ভিডিও (Video)" : "Background Video"}
                    </button>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">
                      {formData.heroBgType === "video"
                        ? (isBng ? "ভিডিও ইউআরএল (YouTube/Vimeo/MP4)" : "Video URL (YouTube/Vimeo/Direct MP4)")
                        : (isBng ? "ব্যাকগ্রাউন্ড ইমেজ ইউআরএল" : "Background Image URL")}
                    </label>
                    <input
                      type="text"
                      name="heroBgUrl"
                      value={formData.heroBgUrl || ""}
                      onChange={handleChange}
                      placeholder={formData.heroBgType === "video" ? "https://..." : "https://images.unsplash.com/..."}
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>

                  {formData.heroBgUrl && (
                    <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 aspect-video bg-slate-900 relative">
                      {formData.heroBgType === "video" ? (
                        <div className="w-full h-full flex items-center justify-center">
                          <Video className="w-8 h-8 text-white/30" />
                          <span className="absolute bottom-2 left-2 text-[10px] text-white/60 font-mono truncate max-w-[260px]">{formData.heroBgUrl}</span>
                        </div>
                      ) : (
                        <img src={formData.heroBgUrl} className="w-full h-full object-cover" alt="Hero Preview" />
                      )}
                    </div>
                  )}
                </div>

                {/* Top Alert Notice */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <Bell className="w-4 h-4 text-amber-500" />
                        {isBng ? "শীর্ষ জরুরি ঘোষণা ব্যানার" : "Top Alert Announcement Banner"}
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {isBng ? "হোমপেজের সবার উপরে রানিং নোটিশ দেখাতে এটি চালু করুন।" : "Pin a high-visibility offer or alert bar at the top of the storefront."}
                      </p>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        name="showTopNotice"
                        checked={formData.showTopNotice || false}
                        onChange={(e) => setFormData(prev => ({ ...prev, showTopNotice: e.target.checked }))}
                        className="sr-only peer"
                      />
                      <div className="w-12 h-7 bg-slate-200 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-5 peer-checked:after:border-white after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5.5 after:w-5.5 after:transition-all peer-checked:bg-amber-500" />
                    </label>
                  </div>

                  {formData.showTopNotice && (
                    <div className="space-y-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-1">
                          <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block">{isBng ? "ঘোষণা শিরোনাম (বাংলা)" : "Notice Title (Bengali)"}</label>
                          <input
                            type="text"
                            name="topNoticeTitleBen"
                            value={formData.topNoticeTitleBen || ""}
                            onChange={handleChange}
                            placeholder="যেমন: বিশেষ বর্ষাকালীন সার্ভিসিং অফারঃ"
                            className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2 text-xs font-bold text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-amber-500 outline-none"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block">{isBng ? "ঘোষণা শিরোনাম (English)" : "Notice Title (English)"}</label>
                          <input
                            type="text"
                            name="topNoticeTitleEng"
                            value={formData.topNoticeTitleEng || ""}
                            onChange={handleChange}
                            placeholder="e.g. Special Monsoon Service Offer:"
                            className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2 text-xs font-bold text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-amber-500 outline-none"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block">{isBng ? "ঘোষণা বর্ণনা (বাংলা)" : "Notice Description (Bengali)"}</label>
                          <textarea
                            name="topNoticeTextBen"
                            value={formData.topNoticeTextBen || ""}
                            onChange={handleChange}
                            rows={2}
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-3 text-xs text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-amber-500 outline-none"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block">{isBng ? "ঘোষণা বর্ণনা (English)" : "Notice Description (English)"}</label>
                          <textarea
                            name="topNoticeTextEng"
                            value={formData.topNoticeTextEng || ""}
                            onChange={handleChange}
                            rows={2}
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-3 text-xs text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-amber-500 outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* =========================================
                SUB-PAGE: ABOUT US & WORK VIDEO
                ========================================= */}
            {activeSubPage === "about" && (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-5">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Video className="w-4 h-4 text-emerald-600" />
                  {isBng ? "আমাদের সম্পর্কে বিবরণী ও ভিডিও" : "About Us Copy & Showcase Video"}
                </h4>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "পরিচিতি হেডিং (ইংরেজি)" : "About Header Copy (Eng)"}</label>
                    <input
                      type="text"
                      name="aboutHeadingEng"
                      value={formData.aboutHeadingEng || ""}
                      onChange={handleChange}
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "পরিচিতি হেডিং (বাংলা)" : "About Header Copy (Ben)"}</label>
                    <input
                      type="text"
                      name="aboutHeadingBen"
                      value={formData.aboutHeadingBen || ""}
                      onChange={handleChange}
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "পরিচিতি প্যারাগ্রাফ ১ (ইংরেজি)" : "Intro Paragraph 1 (Eng)"}</label>
                    <textarea
                      name="aboutText1Eng"
                      value={formData.aboutText1Eng || ""}
                      onChange={handleChange}
                      rows={3}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none resize-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "পরিচিতি প্যারাগ্রাফ ১ (বাংলা)" : "Intro Paragraph 1 (Ben)"}</label>
                    <textarea
                      name="aboutText1Ben"
                      value={formData.aboutText1Ben || ""}
                      onChange={handleChange}
                      rows={3}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-medium text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none resize-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "পরিচিতি প্যারাগ্রাফ ২ (ইংরেজি)" : "Intro Paragraph 2 (Eng)"}</label>
                    <textarea
                      name="aboutText2Eng"
                      value={formData.aboutText2Eng || ""}
                      onChange={handleChange}
                      rows={3}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none resize-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "পরিচিতি প্যারাগ্রাফ ২ (বাংলা)" : "Intro Paragraph 2 (Ben)"}</label>
                    <textarea
                      name="aboutText2Ben"
                      value={formData.aboutText2Ben || ""}
                      onChange={handleChange}
                      rows={3}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-medium text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none resize-none"
                    />
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-1">
                  <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">
                    {isBng ? "কাজের নমুনা শোকেস ভিডিও লিংক" : "Showcase Video Link (YouTube / Facebook / Instagram)"}
                  </label>
                  <input
                    type="text"
                    name="youtubeUrl"
                    value={formData.youtubeUrl || ""}
                    onChange={handleChange}
                    placeholder="Paste YouTube, Facebook or Instagram video link..."
                    className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                </div>
              </div>
            )}

            {/* =========================================
                SUB-PAGE: DIGITAL VISITING CARD
                ========================================= */}
            {activeSubPage === "card" && (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <User className="w-4 h-4 text-emerald-600" />
                  {isBng ? "ডিজিটাল ভিজিটিং কার্ড সেটিংস" : "Digital Visiting Card Customizer"}
                </h4>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "প্রোপ্রাইটার নাম (ইংরেজি)" : "Proprietor Name (Eng)"}</label>
                    <input
                      type="text"
                      name="visitingCardOwnerNameEng"
                      value={formData.visitingCardOwnerNameEng || ""}
                      onChange={handleChange}
                      placeholder="e.g. Sudipta Das"
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "প্রোপ্রাইটার নাম (বাংলা)" : "Proprietor Name (Ben)"}</label>
                    <input
                      type="text"
                      name="visitingCardOwnerNameBen"
                      value={formData.visitingCardOwnerNameBen || ""}
                      onChange={handleChange}
                      placeholder="যেমন: সুদীপ্ত দাস"
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "পদবী (ইংরেজি)" : "Owner Role (Eng)"}</label>
                    <input
                      type="text"
                      name="visitingCardOwnerRoleEng"
                      value={formData.visitingCardOwnerRoleEng || ""}
                      onChange={handleChange}
                      placeholder="e.g. PROPRIETOR"
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "পদবী (বাংলা)" : "Owner Role (Ben)"}</label>
                    <input
                      type="text"
                      name="visitingCardOwnerRoleBen"
                      value={formData.visitingCardOwnerRoleBen || ""}
                      onChange={handleChange}
                      placeholder="যেমন: প্রোপ্রাইটার"
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "যোগাযোগ ফোন নম্বর" : "Visiting Card Phone Contact"}</label>
                    <input
                      type="text"
                      name="visitingCardPhone"
                      value={formData.visitingCardPhone || ""}
                      onChange={handleChange}
                      placeholder="+91 90645 17009"
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="space-y-1 md:col-span-2">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "কার্ডের ঠিকানা (ইংরেজি)" : "Card Display Address (Eng)"}</label>
                    <input
                      type="text"
                      name="visitingCardAddressEng"
                      value={formData.visitingCardAddressEng || ""}
                      onChange={handleChange}
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="space-y-1 md:col-span-2">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "কার্ডের ঠিকানা (বাংলা)" : "Card Display Address (Ben)"}</label>
                    <input
                      type="text"
                      name="visitingCardAddressBen"
                      value={formData.visitingCardAddressBen || ""}
                      onChange={handleChange}
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-medium text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* =========================================
                SUB-PAGE: PAYMENT GATEWAY
                ========================================= */}
            {activeSubPage === "payment" && (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-emerald-600" />
                  {isBng ? "পেমেন্ট গেটওয়ে ও ইউপিআই সেটিংস" : "Payment Gateway & UPI Configurations"}
                </h4>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "ইউপিআই আইডি (UPI ID)" : "Primary UPI VPA ID"}</label>
                    <input
                      type="text"
                      name="upiId"
                      value={formData.upiId || ""}
                      onChange={handleChange}
                      placeholder="e.g. tanmoydasdas23@ybl"
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "মার্চেন্ট নাম (Payee Name)" : "Merchant / Payee Name"}</label>
                    <input
                      type="text"
                      name="upiMerchantName"
                      value={formData.upiMerchantName || ""}
                      onChange={handleChange}
                      placeholder="e.g. Mr TANMAY DAS"
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="space-y-1 md:col-span-2">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "কিউআর কোড ইমেজ ইউআরএল (QR URL)" : "Payment QR Code Image URL"}</label>
                    <input
                      type="text"
                      name="qrCodeUrl"
                      value={formData.qrCodeUrl || ""}
                      onChange={handleChange}
                      placeholder="https://example.com/qr-code.jpg"
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                    <p className="text-[11px] text-slate-400">{isBng ? "খালি রাখলে UPI ID অনুযায়ী অটো QR কোড তৈরি হবে।" : "Leave empty to auto-generate standard UPI QR."}</p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "পেমেন্ট নির্দেশাবলী (বাংলা)" : "Payment Instructions (Bengali)"}</label>
                    <textarea
                      name="paymentInstructionsBen"
                      value={formData.paymentInstructionsBen || ""}
                      onChange={handleChange}
                      rows={3}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-medium text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none resize-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "পেমেন্ট নির্দেশাবলী (English)" : "Payment Instructions (English)"}</label>
                    <textarea
                      name="paymentInstructionsEng"
                      value={formData.paymentInstructionsEng || ""}
                      onChange={handleChange}
                      rows={3}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-medium text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none resize-none"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* =========================================
                SUB-PAGE: CALCULATOR PARAMETERS
                ========================================= */}
            {activeSubPage === "calc" && (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Calculator className="w-4 h-4 text-emerald-600" />
                  {isBng ? "ক্যালকুলেটর বেস প্যারামিটারস" : "Smart Estimator Baseline Parameters"}
                </h4>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "ডিফল্ট ব্যাটারি/স্কুটার মূল্য (₹)" : "Default Baseline Price (₹)"}</label>
                    <input
                      type="number"
                      name="calcDefaultPrice"
                      value={formData.calcDefaultPrice ?? 32000}
                      onChange={handleChange}
                      onBlur={handleBlur}
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "ডিফল্ট ডাউনপেমেন্ট (%)" : "Default Downpayment (%)"}</label>
                    <input
                      type="number"
                      name="calcDefaultDownPaymentPct"
                      value={formData.calcDefaultDownPaymentPct ?? 30}
                      onChange={handleChange}
                      onBlur={handleBlur}
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "ইএমআই বার্ষিক সুদের হার (%)" : "Annual Interest Rate (%)"}</label>
                    <input
                      type="number"
                      name="calcBaseInterestRate"
                      value={formData.calcBaseInterestRate ?? 0}
                      onChange={handleChange}
                      onBlur={handleBlur}
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "ব্যাটারি ভোল্টেজ প্রিসেট (V)" : "Battery Voltage (V)"}</label>
                    <input
                      type="number"
                      name="calcDefaultVoltage"
                      value={formData.calcDefaultVoltage ?? 60}
                      onChange={handleChange}
                      onBlur={handleBlur}
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "ব্যাটারি ক্যাপাসিটি (Ah)" : "Battery Capacity (Ah)"}</label>
                    <input
                      type="number"
                      name="calcDefaultCapacity"
                      value={formData.calcDefaultCapacity ?? 40}
                      onChange={handleChange}
                      onBlur={handleBlur}
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "গড় গতি প্রিসেট (km/h)" : "Average Speed (km/h)"}</label>
                    <input
                      type="number"
                      name="calcDefaultSpeed"
                      value={formData.calcDefaultSpeed ?? 35}
                      onChange={handleChange}
                      onBlur={handleBlur}
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* =========================================
                SUB-PAGE: UI/UX MODULES & BUTTONS
                ========================================= */}
            {activeSubPage === "ui_ux" && (
              <div className="space-y-6">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    {isBng ? "ওয়েবসাইট মডিউল চালু / বন্ধ করুন" : "Enable / Disable Storefront Modules"}
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {[
                      { id: "vehicles", label: isBng ? "শোরুম (Vehicles)" : "Showroom Vehicles" },
                      { id: "spareParts", label: isBng ? "খুচরা যন্ত্রাংশ (Spare Parts)" : "Spare Parts" },
                      { id: "service", label: isBng ? "রিপেয়ার সার্ভিস (Service)" : "Repair Service" },
                      { id: "emi", label: isBng ? "ইএমআই ক্যালকুলেটর (EMI)" : "EMI & Financing" },
                      { id: "ecommerce", label: isBng ? "ই-কমার্স শপ (Shop)" : "E-Commerce Cart" }
                    ].map((mod) => {
                      const enabled = formData.enabledModules?.[mod.id as keyof typeof formData.enabledModules] !== false;
                      return (
                        <label
                          key={mod.id}
                          className="min-h-[48px] flex items-center justify-between gap-3 bg-slate-50 dark:bg-slate-950 px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer"
                        >
                          <span className="text-xs font-bold text-slate-700 dark:text-slate-200">{mod.label}</span>
                          <input
                            type="checkbox"
                            checked={enabled}
                            onChange={(e) => {
                              setFormData(prev => ({
                                ...prev,
                                enabledModules: {
                                  ...(prev.enabledModules || { vehicles: true, spareParts: true, service: true, emi: true, ecommerce: true }),
                                  [mod.id]: e.target.checked
                                }
                              }));
                            }}
                            className="w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500"
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    {isBng ? "অ্যাকশন বাটন টেক্সট (CTA Labels)" : "Dynamic CTA Button Text"}
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-3 bg-slate-50 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
                      <p className="text-xs font-bold text-indigo-600 dark:text-indigo-400">"Buy Now" / Showroom CTA</p>
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-slate-500">English</label>
                        <input
                          type="text"
                          value={formData.buttonTexts?.buyNowEng || ""}
                          onChange={(e) => setFormData(prev => ({ ...prev, buttonTexts: { ...prev.buttonTexts, buyNowEng: e.target.value } }))}
                          className="w-full min-h-[40px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-slate-500">Bengali</label>
                        <input
                          type="text"
                          value={formData.buttonTexts?.buyNowBen || ""}
                          onChange={(e) => setFormData(prev => ({ ...prev, buttonTexts: { ...prev.buttonTexts, buyNowBen: e.target.value } }))}
                          className="w-full min-h-[40px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                    </div>

                    <div className="space-y-3 bg-slate-50 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
                      <p className="text-xs font-bold text-indigo-600 dark:text-indigo-400">"Book Now" / Service CTA</p>
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-slate-500">English</label>
                        <input
                          type="text"
                          value={formData.buttonTexts?.bookNowEng || ""}
                          onChange={(e) => setFormData(prev => ({ ...prev, buttonTexts: { ...prev.buttonTexts, bookNowEng: e.target.value } }))}
                          className="w-full min-h-[40px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-slate-500">Bengali</label>
                        <input
                          type="text"
                          value={formData.buttonTexts?.bookNowBen || ""}
                          onChange={(e) => setFormData(prev => ({ ...prev, buttonTexts: { ...prev.buttonTexts, bookNowBen: e.target.value } }))}
                          className="w-full min-h-[40px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Nav Links */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    {isBng ? "নেভিগেশন লিঙ্ক ম্যানেজমেন্ট" : "Navigation Links Management"}
                  </h4>
                  {(formData.navLinks || []).length === 0 ? (
                    <p className="text-xs text-slate-400">{isBng ? "কোনো কাস্টম নেভিগেশন লিঙ্ক কনফিগার করা নেই।" : "Default storefront navigation links are active."}</p>
                  ) : (
                    <div className="space-y-3">
                      {(formData.navLinks || []).map((link, idx) => (
                        <div key={link.id} className="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-slate-50 dark:bg-slate-950 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
                          <div className="space-y-1.5">
                            <label className="text-[10px] font-bold text-slate-400 uppercase">English Label</label>
                            <input
                              type="text"
                              value={link.labelEng}
                              onChange={(e) => {
                                const newLinks = [...(formData.navLinks || [])];
                                newLinks[idx] = { ...newLinks[idx], labelEng: e.target.value };
                                setFormData(prev => ({ ...prev, navLinks: newLinks }));
                              }}
                              className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs font-semibold outline-none focus:ring-1 focus:ring-emerald-500"
                            />
                          </div>
                          <div className="space-y-1.5">
                            <label className="text-[10px] font-bold text-slate-400 uppercase">Bengali Label</label>
                            <input
                              type="text"
                              value={link.labelBen}
                              onChange={(e) => {
                                const newLinks = [...(formData.navLinks || [])];
                                newLinks[idx] = { ...newLinks[idx], labelBen: e.target.value };
                                setFormData(prev => ({ ...prev, navLinks: newLinks }));
                              }}
                              className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs font-semibold outline-none focus:ring-1 focus:ring-emerald-500"
                            />
                          </div>
                          <div className="space-y-1.5">
                            <label className="text-[10px] font-bold text-slate-400 uppercase">Target Href</label>
                            <input
                              type="text"
                              value={link.href}
                              onChange={(e) => {
                                const newLinks = [...(formData.navLinks || [])];
                                newLinks[idx] = { ...newLinks[idx], href: e.target.value };
                                setFormData(prev => ({ ...prev, navLinks: newLinks }));
                              }}
                              className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs font-mono outline-none focus:ring-1 focus:ring-emerald-500"
                            />
                          </div>
                          <label className="flex items-center gap-2 self-end min-h-[38px] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={link.isEnabled}
                              onChange={(e) => {
                                const newLinks = [...(formData.navLinks || [])];
                                newLinks[idx] = { ...newLinks[idx], isEnabled: e.target.checked };
                                setFormData(prev => ({ ...prev, navLinks: newLinks }));
                              }}
                              className="w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500"
                            />
                            <span className="text-xs font-bold text-slate-600 dark:text-slate-300">{isBng ? "সক্রিয়" : "Enabled"}</span>
                          </label>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* =========================================
                SUB-PAGE: CONTACT INFORMATION
                ========================================= */}
            {activeSubPage === "contact" && (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-emerald-600" />
                  {isBng ? "যোগাযোগ, হোয়াটসঅ্যাপ ও ঠিকানা" : "Global Contact & Social Links"}
                </h4>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "প্রাথমিক ফোন নম্বর" : "Primary Phone Number"}</label>
                    <input
                      type="text"
                      name="phone"
                      value={formData.phone || ""}
                      onChange={handleChange}
                      placeholder="+91 90645 17009"
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "হোয়াটসঅ্যাপ নম্বর" : "Global WhatsApp Number"}</label>
                    <input
                      type="text"
                      name="whatsappNumber"
                      value={formData.whatsappNumber || ""}
                      onChange={handleChange}
                      placeholder="+919064517009"
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "হোয়াটসঅ্যাপ চ্যাট লিংক" : "WhatsApp Chat URL"}</label>
                    <input
                      type="text"
                      name="whatsappLink"
                      value={formData.whatsappLink || ""}
                      onChange={handleChange}
                      placeholder="https://wa.me/919064517009"
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "সাপোর্ট ইমেল" : "Official Support Email"}</label>
                    <input
                      type="email"
                      name="supportEmail"
                      value={formData.supportEmail || ""}
                      onChange={handleChange}
                      placeholder="iamsudiptadas666@gmail.com"
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "ব্যবসার ঠিকানা (English)" : "Full Business Address (Eng)"}</label>
                    <textarea
                      name="businessAddressEng"
                      value={formData.businessAddressEng || ""}
                      onChange={handleChange}
                      rows={2}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none resize-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "ব্যবসার ঠিকানা (বাংলা)" : "Full Business Address (Ben)"}</label>
                    <textarea
                      name="businessAddressBen"
                      value={formData.businessAddressBen || ""}
                      onChange={handleChange}
                      rows={2}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none resize-none"
                    />
                  </div>
                  <div className="space-y-1 md:col-span-2">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "গুগল ম্যাপস লিঙ্ক" : "Google Maps Link"}</label>
                    <input
                      type="text"
                      name="googleMapsUrl"
                      value={formData.googleMapsUrl || ""}
                      onChange={handleChange}
                      placeholder="https://maps.app.goo.gl/..."
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">Facebook Page URL</label>
                    <input
                      type="text"
                      name="facebookUrl"
                      value={formData.facebookUrl || ""}
                      onChange={handleChange}
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">Instagram URL</label>
                    <input
                      type="text"
                      name="instagramUrl"
                      value={formData.instagramUrl || ""}
                      onChange={handleChange}
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* =========================================
                SUB-PAGE: SCHEDULES & MAP
                ========================================= */}
            {activeSubPage === "schedule" && (
              <div className="space-y-6">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Clock className="w-4 h-4 text-emerald-600" />
                    {isBng ? "কর্মদিবস ও সময়সূচী" : "Workshop Working Hours"}
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "সোম - শনি কাজের সময় (বাংলা)" : "Mon - Sat Schedule (Ben)"}</label>
                      <input
                        type="text"
                        name="timingWeekdaysBen"
                        value={formData.timingWeekdaysBen || ""}
                        onChange={handleChange}
                        placeholder="যেমন: সোম - শনি: সকাল ৯:০০ - রাত ৯:০০"
                        className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "সোম - শনি কাজের সময় (ইংরেজি)" : "Mon - Sat Schedule (Eng)"}</label>
                      <input
                        type="text"
                        name="timingWeekdaysEng"
                        value={formData.timingWeekdaysEng || ""}
                        onChange={handleChange}
                        placeholder="e.g. Mon - Sat: 9:00 AM - 9:00 PM"
                        className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "রবিবার কাজের সময় (বাংলা)" : "Sunday Schedule (Ben)"}</label>
                      <input
                        type="text"
                        name="timingSundayBen"
                        value={formData.timingSundayBen || ""}
                        onChange={handleChange}
                        placeholder="যেমন: রবিবার: বন্ধ / জরুরী মেরামত অন-কল"
                        className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "রবিবার কাজের সময় (ইংরেজি)" : "Sunday Schedule (Eng)"}</label>
                      <input
                        type="text"
                        name="timingSundayEng"
                        value={formData.timingSundayEng || ""}
                        onChange={handleChange}
                        placeholder="e.g. Sunday: Closed / Emergency On-Call repairs"
                        className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                      />
                    </div>
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-emerald-600" />
                    {isBng ? "গুগল ম্যাপস ও ফুটার ঠিকানা" : "Location & Google Maps Routing"}
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "সম্পূর্ণ শোরুমের ঠিকানা" : "Workshop Address"}</label>
                      <textarea
                        name="address"
                        value={formData.address || ""}
                        onChange={handleChange}
                        rows={2}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none resize-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{isBng ? "গুগল ম্যাপ নেভিগেশন লিঙ্ক" : "Google Maps URL"}</label>
                      <input
                        type="text"
                        name="googleMapsUrl"
                        value={formData.googleMapsUrl || ""}
                        onChange={handleChange}
                        placeholder="https://maps.app.goo.gl/..."
                        className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* =========================================
                SUB-PAGE: TESTIMONIALS CRUD
                ========================================= */}
            {activeSubPage === "testimonials" && (
              <div className="space-y-6">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    {editingTId ? <Edit className="w-4 h-4 text-emerald-600" /> : <Plus className="w-4 h-4 text-emerald-600" />}
                    {editingTId ? (isBng ? "রিভিউ এডিট করুন" : "Edit Customer Testimonial") : (isBng ? "নতুন রিভিউ যুক্ত করুন" : "Add New Client Quote")}
                  </h4>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 block">{isBng ? "গ্রাহকের নাম" : "Customer Name"}</label>
                      <input
                        type="text"
                        value={tName}
                        onChange={(e) => setTName(e.target.value)}
                        placeholder="e.g. Joydeb Shikdar"
                        className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2 text-xs font-semibold outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 block">{isBng ? "ঠিকানা / রোল" : "Location or Designation"}</label>
                      <input
                        type="text"
                        value={tRole}
                        onChange={(e) => setTRole(e.target.value)}
                        placeholder="e.g. Ashoknagar Local"
                        className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2 text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 block">{isBng ? "আদ্যক্ষর (Avatar)" : "Initials / Avatar"}</label>
                      <input
                        type="text"
                        value={tAvatar}
                        onChange={(e) => setTAvatar(e.target.value)}
                        placeholder="e.g. JS"
                        maxLength={3}
                        className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2 text-xs font-bold text-center outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 block">{isBng ? "রিভিউ (বাংলায়)" : "Testimonial (Bengali)"}</label>
                      <textarea
                        value={tTextBen}
                        onChange={(e) => setTTextBen(e.target.value)}
                        rows={2}
                        placeholder="গ্রাহকের রিভিউ বাংলায় লিখুন..."
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-3 text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 block">{isBng ? "রিভিউ (ইংরেজিতে)" : "Testimonial (English)"}</label>
                      <textarea
                        value={tTextEng}
                        onChange={(e) => setTTextEng(e.target.value)}
                        rows={2}
                        placeholder="Customer review in English..."
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-3 text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2.5 pt-2">
                    {editingTId ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTId(null);
                            setTTextBen("");
                            setTTextEng("");
                            setTName("");
                            setTRole("");
                            setTAvatar("");
                          }}
                          className="min-h-[44px] px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition cursor-pointer"
                        >
                          {isBng ? "বাতিল" : "Cancel"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateTestimonial(editingTId)}
                          className="min-h-[44px] px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition cursor-pointer"
                        >
                          {isBng ? "আপডেট রিভিউ" : "Save Update"}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={handleAddTestimonial}
                        className="min-h-[44px] px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5"
                      >
                        <Plus className="w-4 h-4" />
                        {isBng ? "রিভিউ সেভ করুন" : "Add Testimonial"}
                      </button>
                    )}
                  </div>
                </div>

                {loadingT ? (
                  <div className="text-center py-8 text-slate-400 text-xs flex items-center justify-center gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    {isBng ? "রিভিউ লোড হচ্ছে..." : "Syncing testimonials..."}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {testimonials.filter(item => !item.isPending).map((tItem) => (
                      <div key={tItem.id} className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 flex gap-3">
                        <div className="w-10 h-10 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-100 dark:border-indigo-900 shrink-0 text-indigo-700 dark:text-indigo-300 text-xs font-bold flex items-center justify-center">
                          {tItem.avatar || "C"}
                        </div>
                        <div className="space-y-1 flex-1 min-w-0">
                          <div className="flex justify-between gap-2">
                            <div className="min-w-0">
                              <strong className="text-slate-900 dark:text-white text-xs font-bold block truncate">{tItem.name}</strong>
                              <span className="text-[10px] text-slate-400 font-semibold uppercase">{tItem.role}</span>
                            </div>
                            <div className="flex gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleStartEditTestimonial(tItem)}
                                className="min-w-[36px] min-h-[36px] flex items-center justify-center bg-slate-50 dark:bg-slate-800 hover:bg-indigo-50 text-indigo-600 rounded-lg transition cursor-pointer"
                                title="Edit"
                              >
                                <Edit className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => requestDeleteTestimonial(tItem)}
                                className="min-w-[36px] min-h-[36px] flex items-center justify-center bg-slate-50 dark:bg-slate-800 hover:bg-rose-50 text-rose-600 rounded-lg transition cursor-pointer"
                                title="Delete"
                              >
                                <Trash className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 italic mt-1 leading-relaxed">
                            “{isBng ? tItem.textBen : tItem.textEng}”
                          </p>
                        </div>
                      </div>
                    ))}
                    {testimonials.filter(item => !item.isPending).length === 0 && (
                      <div className="md:col-span-2 text-center py-8 text-slate-400 text-xs">
                        {isBng ? "কোনো পাবলিশ করা রিভিউ পাওয়া যায়নি।" : "No approved feedback quotes found."}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* =========================================
                SUB-PAGE: PENDING REVIEWS
                ========================================= */}
            {activeSubPage === "pending_reviews" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">{isBng ? "পেন্ডিং কাস্টমার রিভিউ" : "Pending Customer Reviews"}</h4>
                    <p className="text-xs text-slate-500">{isBng ? "রিভিউ অ্যাপ্রুভ করলে তা পাবলিক ওয়েবসাইটে দেখা যাবে।" : "Approve reviews to make them visible on the storefront."}</p>
                  </div>
                  <button
                    type="button"
                    onClick={fetchTestimonials}
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-indigo-600 transition cursor-pointer"
                  >
                    <RefreshCw className={`w-4 h-4 ${loadingT ? "animate-spin" : ""}`} />
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4">
                  {testimonials.filter(item => item.isPending).map((tItem) => (
                    <div key={tItem.id} className="p-5 bg-white dark:bg-slate-900 rounded-2xl border border-amber-200 dark:border-amber-800 flex flex-col md:flex-row gap-4">
                      <div className="flex gap-3 flex-1">
                        <div className="w-11 h-11 rounded-full bg-amber-50 dark:bg-amber-950 border border-amber-100 dark:border-amber-900 shrink-0 text-amber-700 dark:text-amber-300 text-sm font-bold flex items-center justify-center">
                          {tItem.avatar || "C"}
                        </div>
                        <div className="space-y-2 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <strong className="text-slate-900 dark:text-white text-xs font-bold">{tItem.name}</strong>
                            <span className="text-[10px] px-2 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded font-bold">{tItem.role}</span>
                            <div className="flex gap-0.5 text-amber-400">
                              {[...Array(tItem.rating || 5)].map((_, i) => (
                                <Star key={i} className="w-3 h-3 fill-current" />
                              ))}
                            </div>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 italic leading-relaxed bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-100 dark:border-slate-800">
                            “{tItem.textBen || tItem.textEng}”
                          </p>
                          {tItem.date && (
                            <span className="text-[11px] text-slate-400 flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {new Date(tItem.date).toLocaleDateString()}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex md:flex-col gap-2 justify-center md:border-l border-slate-100 dark:border-slate-800 md:pl-4">
                        <button
                          type="button"
                          onClick={() => handleApproveTestimonial(tItem.id)}
                          className="min-h-[44px] flex-1 md:flex-none flex items-center justify-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          {isBng ? "অ্যাপ্রুভ" : "Approve"}
                        </button>
                        <button
                          type="button"
                          onClick={() => requestDeleteTestimonial(tItem)}
                          className="min-h-[44px] flex-1 md:flex-none flex items-center justify-center gap-1.5 px-4 py-2 bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 text-rose-600 dark:text-rose-300 rounded-xl text-xs font-bold transition cursor-pointer"
                        >
                          <Trash className="w-4 h-4" />
                          {isBng ? "ডিলিট" : "Delete"}
                        </button>
                      </div>
                    </div>
                  ))}

                  {testimonials.filter(item => item.isPending).length === 0 && (
                    <div className="text-center py-14 bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
                      <MessageSquare className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                      <h5 className="text-slate-800 dark:text-white font-bold text-sm">{isBng ? "কোনো পেন্ডিং রিভিউ নেই" : "All Caught Up"}</h5>
                      <p className="text-xs text-slate-400 mt-1">{isBng ? "নতুন রিভিউ আসলে এখানে দেখতে পাবেন।" : "No customer reviews waiting for approval."}</p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* =========================================
                SUB-PAGE: LOGISTICS APIs
                ========================================= */}
            {activeSubPage === "logistics" && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    { id: "delhivery", title: "Delhivery API" },
                    { id: "xpressbees", title: "Xpressbees API" },
                    { id: "ecom", title: "Ecom Express API" },
                    { id: "custom", title: "Custom API" }
                  ].map((carrier) => (
                    <button
                      key={carrier.id}
                      type="button"
                      onClick={() => setActiveCarrier(carrier.id as any)}
                      className={`min-h-[56px] p-3.5 rounded-2xl border text-center transition-all cursor-pointer ${
                        activeCarrier === carrier.id
                          ? "border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/30 ring-2 ring-emerald-500/20"
                          : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50"
                      }`}
                    >
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100">{carrier.title}</p>
                    </button>
                  ))}
                </div>

                <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
                  {activeCarrier === "delhivery" && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-500 block">Delhivery API Key</label>
                        <div className="relative">
                          <input
                            type={showDelhiveryKey ? "text" : "password"}
                            name="delhiveryApiKey"
                            value={formData.delhiveryApiKey || ""}
                            onChange={handleChange}
                            className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl pl-4 pr-11 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowDelhiveryKey(!showDelhiveryKey)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            {showDelhiveryKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-500 block">Delhivery Tracking Endpoint</label>
                        <input
                          type="text"
                          name="delhiveryTrackingUrl"
                          value={formData.delhiveryTrackingUrl || ""}
                          onChange={handleChange}
                          placeholder="https://track.delhivery.com/api/v1/packages/json"
                          className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                        />
                      </div>
                    </div>
                  )}

                  {activeCarrier === "xpressbees" && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-500 block">Xpressbees API Key</label>
                        <div className="relative">
                          <input
                            type={showXpressbeesKey ? "text" : "password"}
                            name="xpressbeesApiKey"
                            value={formData.xpressbeesApiKey || ""}
                            onChange={handleChange}
                            className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl pl-4 pr-11 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowXpressbeesKey(!showXpressbeesKey)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            {showXpressbeesKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-500 block">Xpressbees Endpoint URL</label>
                        <input
                          type="text"
                          name="xpressbeesEndpointUrl"
                          value={formData.xpressbeesEndpointUrl || ""}
                          onChange={handleChange}
                          placeholder="https://api.xpressbees.com/v1/shipments"
                          className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                        />
                      </div>
                    </div>
                  )}

                  {activeCarrier === "ecom" && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-500 block">Ecom Express API Key</label>
                        <div className="relative">
                          <input
                            type={showEcomKey ? "text" : "password"}
                            name="ecomExpressApiKey"
                            value={formData.ecomExpressApiKey || ""}
                            onChange={handleChange}
                            className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl pl-4 pr-11 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowEcomKey(!showEcomKey)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            {showEcomKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-500 block">Ecom Express Merchant ID</label>
                        <input
                          type="text"
                          name="ecomExpressMerchantId"
                          value={formData.ecomExpressMerchantId || ""}
                          onChange={handleChange}
                          className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                        />
                      </div>
                    </div>
                  )}

                  {activeCarrier === "custom" && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-500 block">Custom Carrier Name</label>
                        <input
                          type="text"
                          name="customCarrierName"
                          value={formData.customCarrierName || ""}
                          onChange={handleChange}
                          placeholder="e.g. Porter, Borzo"
                          className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-500 block">Custom Base API URL</label>
                        <input
                          type="text"
                          name="customBaseApiUrl"
                          value={formData.customBaseApiUrl || ""}
                          onChange={handleChange}
                          className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-500 block">Custom API Key</label>
                        <div className="relative">
                          <input
                            type={showCustomKey ? "text" : "password"}
                            name="customApiKey"
                            value={formData.customApiKey || ""}
                            onChange={handleChange}
                            className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl pl-4 pr-11 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowCustomKey(!showCustomKey)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            {showCustomKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-500 block">Custom Tracking Endpoint URL</label>
                        <input
                          type="text"
                          name="customTrackingEndpointUrl"
                          value={formData.customTrackingEndpointUrl || ""}
                          onChange={handleChange}
                          className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 outline-none"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* =========================================
                SUB-PAGE: DATABASE & VERCEL CONFIGURATION
                ========================================= */}
            {activeSubPage === "database" && (
              <div className="space-y-6">
                <div className="p-5 bg-slate-900 text-white rounded-2xl border border-slate-800 flex items-center gap-3.5">
                  <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${isSupabaseConfigured ? "bg-emerald-500/20 text-emerald-400" : "bg-amber-500/20 text-amber-400"}`}>
                    <Database className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold flex items-center gap-2">
                      <span>{isBng ? "সুপাবেস ডাটাবেস স্ট্যাটাস" : "Supabase Database Status"}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${isSupabaseConfigured ? "bg-emerald-500 text-white" : "bg-amber-500 text-slate-950"}`}>
                        {isSupabaseConfigured ? (isBng ? "সক্রিয়" : "Connected") : (isBng ? "লোকাল মোড" : "Local Mode")}
                      </span>
                    </h4>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {isSupabaseConfigured
                        ? (isBng ? "ডাটাবেস সংযুক্ত আছে। সমস্ত পরিবর্তন স্থায়ীভাবে সেভ হচ্ছে।" : "Live connected! Changes persist permanently across devices.")
                        : (isBng ? "Vercel Environment Variables এ VITE_SUPABASE_URL এবং VITE_SUPABASE_ANON_KEY যোগ করুন।" : "Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to activate persistent storage.")}
                    </p>
                  </div>
                </div>

                <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-4">
                  <h5 className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider flex items-center gap-2">
                    <Server className="w-4 h-4" />
                    {isBng ? "ভার্সেল এনভায়রনমেন্ট ভেরিয়েবলস নির্দেশিকা" : "Vercel Environment Variables Guide"}
                  </h5>
                  <div className="space-y-2 font-mono text-xs">
                    <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl flex items-center justify-between gap-2">
                      <span className="truncate"><strong>VITE_SUPABASE_URL</strong> = https://your-project.supabase.co</span>
                      <button
                        type="button"
                        onClick={() => navigator.clipboard.writeText("VITE_SUPABASE_URL")}
                        className="min-h-[36px] px-2.5 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 rounded-lg flex items-center gap-1 font-sans text-xs font-bold cursor-pointer shrink-0"
                      >
                        <Copy className="w-3.5 h-3.5" /> Copy
                      </button>
                    </div>
                    <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl flex items-center justify-between gap-2">
                      <span className="truncate"><strong>VITE_SUPABASE_ANON_KEY</strong> = eyJhbGciOiJIUzI1NiIsIn...</span>
                      <button
                        type="button"
                        onClick={() => navigator.clipboard.writeText("VITE_SUPABASE_ANON_KEY")}
                        className="min-h-[36px] px-2.5 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 rounded-lg flex items-center gap-1 font-sans text-xs font-bold cursor-pointer shrink-0"
                      >
                        <Copy className="w-3.5 h-3.5" /> Copy
                      </button>
                    </div>
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h5 className="text-xs font-extrabold text-slate-700 dark:text-slate-200 uppercase tracking-wider flex items-center gap-2">
                      <Database className="w-4 h-4 text-emerald-600" />
                      {isBng ? "সুপাবেস SQL টেবিল স্ক্রিপ্ট" : "Supabase Complete SQL Schema Script"}
                    </h5>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(SUPABASE_SCHEMA_SQL);
                        setCopiedSql(true);
                        setTimeout(() => setCopiedSql(false), 3000);
                      }}
                      className="min-h-[40px] px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedSql ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                      {copiedSql ? (isBng ? "কপি হয়েছে!" : "Copied!") : (isBng ? "SQL কোড কপি করুন" : "Copy SQL Script")}
                    </button>
                  </div>
                  <pre className="p-4 bg-slate-900 text-emerald-400 font-mono text-[11px] rounded-xl overflow-x-auto max-h-56 border border-slate-800">
{`-- SUDIPTA E-SCOOTY ERP - 22 TABLES + VIEW-SAFE RLS
-- Section 1 (Storefront): vehicles, products, courses, announcements, testimonials
-- Section 2 (Operations): orders, customers, bookings, enquiries, support_tickets
-- Section 3 (Finance & Promos): emi_records, invoices, expenses, offline_transactions, payment_transactions, coupons, offline_inventory
-- Section 4 (Team & System): staff_members, documents, audit_logs, settings, app_settings

-- Click "Copy SQL Script" above to copy the complete runnable SQL!`}
                  </pre>
                </div>
              </div>
            )}

            {/* =========================================
                SUB-PAGE: ORDERS (ERP)
                ========================================= */}
            {activeSubPage === "orders" && (
              <div>
                <AdminOrders lang={lang} />
              </div>
            )}

            {/* Bottom Sticky Save Bar for Editable Settings Pages */}
            {isFormSubPage && (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={goBackToHub}
                  className="min-h-[44px] px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-xl transition cursor-pointer flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>{isBng ? "সেটিংস মেনুতে ফিরুন" : "Back to Settings"}</span>
                </button>

                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white font-bold text-xs rounded-xl transition cursor-pointer flex items-center gap-2 active:scale-95"
                >
                  {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  <span>{isBng ? "সমস্ত পরিবর্তন সেভ করুন" : "Save Changes"}</span>
                </button>
              </div>
            )}
          </form>
        </div>
      )}
    </div>
  );
}
