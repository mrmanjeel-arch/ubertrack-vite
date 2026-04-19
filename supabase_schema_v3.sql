-- ============================================================
-- UberTrack AU v3 — Full Schema
-- Run this in Supabase → SQL Editor → New Query
-- If you already ran v1/v2 schema, run the ALTER sections only
-- ============================================================

-- ── Core tables (skip if already exist) ──────────────────────

CREATE TABLE IF NOT EXISTS income (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  date DATE NOT NULL,
  amount NUMERIC(10,2) NOT NULL,
  description TEXT,
  platform TEXT DEFAULT 'uber',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expenses (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  date DATE NOT NULL,
  amount NUMERIC(10,2) NOT NULL,
  category TEXT NOT NULL,
  description TEXT,
  business_pct NUMERIC(5,2) DEFAULT 100,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── New: Vehicle Profile ──────────────────────────────────────

CREATE TABLE IF NOT EXISTS vehicle_profile (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  vehicle_type TEXT NOT NULL DEFAULT 'owned',
  make TEXT,
  model TEXT,
  year INTEGER,
  purchase_price NUMERIC(10,2),
  purchase_date DATE,
  fuel_type TEXT DEFAULT 'petrol',
  weekly_rent NUMERIC(10,2),
  logbook_business_pct NUMERIC(5,2) DEFAULT 0,
  claim_method TEXT DEFAULT 'logbook',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── New: Logbook trips ────────────────────────────────────────

CREATE TABLE IF NOT EXISTS logbook (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  date DATE NOT NULL,
  start_odo NUMERIC(10,1),
  end_odo NUMERIC(10,1),
  km NUMERIC(10,1),
  purpose TEXT DEFAULT 'Uber driving',
  is_business BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── New: CPV / Accreditation ──────────────────────────────────

CREATE TABLE IF NOT EXISTS licences (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  licence_type TEXT NOT NULL,
  state TEXT,
  issue_date DATE,
  expiry_date DATE,
  cost NUMERIC(10,2),
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── New: Tax set-aside settings ───────────────────────────────

CREATE TABLE IF NOT EXISTS tax_settings (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL UNIQUE,
  setaside_pct NUMERIC(5,2) DEFAULT 30,
  payg_quarterly BOOLEAN DEFAULT false,
  payg_amount NUMERIC(10,2) DEFAULT 0,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── Row Level Security ────────────────────────────────────────

ALTER TABLE income ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE vehicle_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE logbook ENABLE ROW LEVEL SECURITY;
ALTER TABLE licences ENABLE ROW LEVEL SECURITY;
ALTER TABLE tax_settings ENABLE ROW LEVEL SECURITY;

-- Drop existing policies if re-running
DROP POLICY IF EXISTS "Users see own income" ON income;
DROP POLICY IF EXISTS "Users see own expenses" ON expenses;
DROP POLICY IF EXISTS "Users see own vehicle" ON vehicle_profile;
DROP POLICY IF EXISTS "Users see own logbook" ON logbook;
DROP POLICY IF EXISTS "Users see own licences" ON licences;
DROP POLICY IF EXISTS "Users see own tax settings" ON tax_settings;

CREATE POLICY "Users see own income" ON income FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Users see own expenses" ON expenses FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Users see own vehicle" ON vehicle_profile FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Users see own logbook" ON logbook FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Users see own licences" ON licences FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Users see own tax settings" ON tax_settings FOR ALL USING (auth.uid() = user_id);
