-- ============================================================
-- UberTrack AU v4 — Full Schema (run after v3 schema)
-- Supabase → SQL Editor → New Query → Run
-- ============================================================

-- ── Already exists from v3 (skip if you see errors) ──────────
-- income, expenses, vehicle_profile, logbook, licences, tax_settings

-- ── New: Receipt storage references ──────────────────────────
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS receipt_url TEXT;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS receipt_path TEXT;

-- ── New: Bank import log ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS bank_imports (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  imported_at TIMESTAMPTZ DEFAULT NOW(),
  filename TEXT,
  row_count INTEGER,
  matched_count INTEGER
);

-- ── Storage bucket for receipts ───────────────────────────────
-- Run this in Supabase → Storage → Create bucket
-- Name: receipts
-- Public: false (private, authenticated only)
-- Or run via SQL:
INSERT INTO storage.buckets (id, name, public)
VALUES ('receipts', 'receipts', false)
ON CONFLICT (id) DO NOTHING;

-- Storage policy: users can only access their own receipts
DROP POLICY IF EXISTS "Users manage own receipts" ON storage.objects;
CREATE POLICY "Users manage own receipts" ON storage.objects
  FOR ALL USING (
    bucket_id = 'receipts' AND
    auth.uid()::text = (storage.foldername(name))[1]
  );

-- ── Refresh RLS for new columns ───────────────────────────────
DROP POLICY IF EXISTS "Users see own expenses" ON expenses;
CREATE POLICY "Users see own expenses" ON expenses
  FOR ALL USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users see own bank imports" ON bank_imports;
ALTER TABLE bank_imports ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users see own bank imports" ON bank_imports
  FOR ALL USING (auth.uid() = user_id);
