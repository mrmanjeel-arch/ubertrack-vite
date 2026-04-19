-- ============================================================
-- UberTrack AU v5 Schema additions
-- Run in Supabase → SQL Editor after v3/v4 schemas
-- ============================================================

-- Add platform earnings breakdown to income table
ALTER TABLE income ADD COLUMN IF NOT EXISTS gross_fares     NUMERIC(10,2);
ALTER TABLE income ADD COLUMN IF NOT EXISTS service_fee     NUMERIC(10,2);
ALTER TABLE income ADD COLUMN IF NOT EXISTS service_fee_gst NUMERIC(10,2);
ALTER TABLE income ADD COLUMN IF NOT EXISTS gst_on_fares    NUMERIC(10,2);
ALTER TABLE income ADD COLUMN IF NOT EXISTS net_payout      NUMERIC(10,2);
ALTER TABLE income ADD COLUMN IF NOT EXISTS entry_type      TEXT DEFAULT 'manual'; -- 'manual' | 'cashout' | 'statement_scan'
ALTER TABLE income ADD COLUMN IF NOT EXISTS week_ending     DATE;
ALTER TABLE income ADD COLUMN IF NOT EXISTS statement_path  TEXT;

-- Platform summary view (optional, for reporting)
-- DROP VIEW IF EXISTS income_by_platform;
-- CREATE VIEW income_by_platform AS
--   SELECT platform, SUM(amount) as total, SUM(gst_on_fares) as total_gst
--   FROM income GROUP BY platform;

-- Ensure RLS still covers new columns
DROP POLICY IF EXISTS "Users see own income" ON income;
CREATE POLICY "Users see own income" ON income
  FOR ALL USING (auth.uid() = user_id);
