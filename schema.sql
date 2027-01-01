-- ==============================================================================
-- SUDIPTA E-SCOOTY ERP - FINAL SUPABASE CLEAN SQL SCRIPT
-- ==============================================================================
-- Run this complete script in your Supabase SQL Editor to recreate or align all tables.
-- ==============================================================================

-- ১. আগের অসম্পূর্ণ বা পুরনো ডেমো টেবিলগুলো মুছে ফেলার কুয়েরি
DROP TABLE IF EXISTS audit_logs, documents_drive, courses, support_tickets, notices, staff_members, coupons, showroom_leads, expenses, payments, emi_ledgers, service_jobs, orders, customers, spare_parts, vehicles, app_settings CASCADE;

-- ২. Vehicles (Showroom Vehicles) টেবিল
CREATE TABLE vehicles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_model TEXT NOT NULL,
  sku_code TEXT UNIQUE,
  price NUMERIC NOT NULL DEFAULT 0,
  offer_price NUMERIC DEFAULT 0,
  cost_price NUMERIC DEFAULT 0,
  stock INTEGER NOT NULL DEFAULT 0,
  alert_limit INTEGER DEFAULT 5,
  image_url TEXT,
  specs JSONB DEFAULT '{}'::jsonb,
  is_deleted BOOLEAN DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ৩. Spare Parts Catalog টেবিল
CREATE TABLE spare_parts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  part_name TEXT NOT NULL,
  sku_code TEXT UNIQUE,
  category TEXT,
  price NUMERIC NOT NULL DEFAULT 0,
  offer_price NUMERIC DEFAULT 0,
  cost_price NUMERIC DEFAULT 0,
  stock INTEGER NOT NULL DEFAULT 0,
  alert_limit INTEGER DEFAULT 5,
  image_url TEXT,
  is_deleted BOOLEAN DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ৪. Customers (Database) টেবিল
CREATE TABLE customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  phone TEXT UNIQUE NOT NULL,
  address TEXT,
  vehicle_model TEXT,
  last_service_date DATE,
  next_service_due DATE,
  is_deleted BOOLEAN DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ৫. Orders & Quick Billing টেবিল
CREATE TABLE orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number TEXT UNIQUE NOT NULL,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT,
  delivery_address TEXT,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_amount NUMERIC NOT NULL DEFAULT 0,
  payment_status TEXT DEFAULT 'Pending',
  order_status TEXT DEFAULT 'Active',
  utr_number TEXT,
  delivery_partner TEXT,
  expected_delivery DATE,
  is_deleted BOOLEAN DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ৬. Service Job Cards টেবিল
CREATE TABLE service_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_number TEXT UNIQUE NOT NULL,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL,
  phone TEXT,
  vehicle_details TEXT,
  issue_description TEXT,
  parts_used JSONB DEFAULT '[]'::jsonb,
  service_charge NUMERIC DEFAULT 0,
  total_cost NUMERIC DEFAULT 0,
  status TEXT DEFAULT 'Open',
  is_deleted BOOLEAN DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ৭. EMI Management & Ledgers টেবিল
CREATE TABLE emi_ledgers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID REFERENCES customers(id) ON DELETE CASCADE,
  customer_name TEXT NOT NULL,
  total_loan_amount NUMERIC NOT NULL,
  down_payment NUMERIC DEFAULT 0,
  monthly_emi NUMERIC NOT NULL,
  tenure_months INTEGER NOT NULL,
  paid_months INTEGER DEFAULT 0,
  remaining_balance NUMERIC NOT NULL,
  next_due_date DATE,
  status TEXT DEFAULT 'Active',
  is_deleted BOOLEAN DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ৮. Payments & Receive Payment (Transactions) টেবিল
CREATE TABLE payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  txn_id TEXT UNIQUE NOT NULL,
  reference_id TEXT,
  customer_name TEXT,
  payment_type TEXT DEFAULT 'Incoming',
  method TEXT,
  amount NUMERIC NOT NULL DEFAULT 0,
  status TEXT DEFAULT 'SUCCESS',
  utr_or_ref TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ৯. Expenses টেবিল
CREATE TABLE expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  category TEXT,
  amount NUMERIC NOT NULL DEFAULT 0,
  payment_method TEXT,
  notes TEXT,
  expense_date DATE DEFAULT CURRENT_DATE,
  is_deleted BOOLEAN DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ১০. Showroom Leads & Test Rides টেবিল
CREATE TABLE showroom_leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  interested_model TEXT,
  test_ride_date DATE,
  status TEXT DEFAULT 'New',
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ১১. Coupons (Promo Engine) টেবিল
CREATE TABLE coupons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  discount_type TEXT DEFAULT 'Flat',
  discount_value NUMERIC NOT NULL,
  min_order_amount NUMERIC DEFAULT 0,
  expiry_date DATE,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ১২. অন্যান্য মডিউল (Staff, Notices, Support, Courses, Drive, Audit Logs, Settings)
CREATE TABLE staff_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  phone TEXT,
  permissions JSONB DEFAULT '{}'::jsonb,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE notices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_name TEXT,
  phone TEXT,
  subject TEXT NOT NULL,
  message TEXT,
  status TEXT DEFAULT 'Open',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE courses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT,
  fee NUMERIC DEFAULT 0,
  duration TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE documents_drive (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  file_name TEXT NOT NULL,
  file_url TEXT NOT NULL,
  category TEXT,
  uploaded_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action TEXT NOT NULL,
  module_name TEXT NOT NULL,
  details TEXT,
  performed_by TEXT DEFAULT 'Admin',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE app_settings (
  id INTEGER PRIMARY KEY DEFAULT 1,
  shop_name TEXT DEFAULT 'Sudipta E-Scooty Service',
  contact_phone TEXT,
  address TEXT,
  gst_number TEXT,
  upi_id TEXT,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ১৩. সব টেবিলের জন্য Full Access (RLS Disable) চালু করার কুয়েরি
DO $$ 
DECLARE 
  t text;
BEGIN 
  FOR t IN 
    SELECT table_name FROM information_schema.tables 
    WHERE table_schema = 'public' 
  LOOP 
    EXECUTE format('ALTER TABLE %I DISABLE ROW LEVEL SECURITY;', t); 
  END LOOP; 
END $$;

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
