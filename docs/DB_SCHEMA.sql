-- INTIVA v2 — PostgreSQL 16 + PostGIS Core Schema
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "postgis";

-- ==========================================
-- 1. NATIVE ENUMS (Single Source of Truth)
-- ==========================================
CREATE TYPE user_role AS ENUM ('admin', 'internal', 'client');
CREATE TYPE location_type AS ENUM ('SITE', 'BUILDING', 'FLOOR', 'ZONE');
CREATE TYPE asset_category AS ENUM ('SPACE', 'FACILITY', 'EQUIPMENT');
CREATE TYPE asset_status AS ENUM ('AVAILABLE', 'OCCUPIED', 'MAINTENANCE', 'RETIRED');
CREATE TYPE contract_status AS ENUM ('DRAFT', 'ACTIVE', 'COMPLETED', 'TERMINATED');
CREATE TYPE payment_scheme AS ENUM ('LUNAS', 'TERMIN', 'DP');
CREATE TYPE invoice_status AS ENUM ('DRAFT', 'ISSUED', 'PARTIAL', 'PAID', 'OVERDUE', 'VOID');
CREATE TYPE application_status AS ENUM (
  'DRAFT', 'INQUIRY', 'CONTRACT_PENDING_SIGNATURE',
  'ACTIVE', 'REJECTED', 'CANCELLED', 'PAUSED'
);
CREATE TYPE doc_verification_status AS ENUM ('PENDING', 'VALID', 'REVISION_REQUIRED');

-- ==========================================
-- 2. AUTH, RBAC & USERS (Provider-Independent)
-- ==========================================
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role user_role NOT NULL DEFAULT 'internal',
  is_suspended BOOLEAN NOT NULL DEFAULT FALSE,
  tenant_id UUID NULL, -- Linked later via FK for 'client' role
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==========================================
-- 3. SPATIAL HIERARCHY & POLYMORPHIC ASSETS
-- ==========================================
CREATE TABLE locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id UUID NULL REFERENCES locations(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  type location_type NOT NULL,
  level_order INT NOT NULL DEFAULT 0, -- Floor number for FLOOR type
  address TEXT NULL,
  svg_source_url TEXT NULL,           -- Original uploaded SVG reference in S3/MinIO
  geom GEOMETRY(MultiPolygon, 4326) NULL, -- Building footprint or floor boundary
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_locations_parent ON locations(parent_id);
CREATE INDEX idx_locations_geom ON locations USING GIST(geom);

CREATE TABLE assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id UUID NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category asset_category NOT NULL DEFAULT 'SPACE',
  sub_type TEXT NULL,                 -- e.g., 'OFFICE', 'RETAIL', 'HVAC', 'GENERATOR'
  status asset_status NOT NULL DEFAULT 'AVAILABLE',
  area_sqm NUMERIC(10, 2) NULL,       -- Indexed regular column for fast KPI aggregation
  base_price_idr BIGINT NOT NULL DEFAULT 0,
  svg_polygon_id TEXT NULL,           -- Traceability to original SVG element ID
  geom GEOMETRY(Polygon, 4326) NULL,  -- Actual PostGIS polygon for MapLibre GL
  specs JSONB NOT NULL DEFAULT '{}'::jsonb, -- Extensible attributes per category
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_assets_location ON assets(location_id);
CREATE INDEX idx_assets_category_status ON assets(category, status);
CREATE INDEX idx_assets_geom ON assets USING GIST(geom);

-- Future-proof maintenance, handover, and inspection log for any asset
CREATE TABLE asset_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id UUID NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  activity_type TEXT NOT NULL,        -- 'HANDOVER', 'MAINTENANCE', 'INSPECTION', 'STATUS_CHANGE'
  description TEXT NOT NULL,
  performed_by UUID NULL REFERENCES users(id),
  performed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- ==========================================
-- 4. TENANTS, CONTRACTS & ALLOCATION
-- ==========================================
CREATE TABLE tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  legal_entity_type TEXT NULL,        -- 'PT', 'CV', 'PERORANGAN'
  pic_name TEXT NOT NULL,
  pic_email TEXT NOT NULL,
  pic_phone TEXT NOT NULL,
  npwp TEXT NULL,
  address TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE users
  ADD CONSTRAINT fk_users_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE SET NULL;

CREATE TABLE tenant_contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_number TEXT NOT NULL UNIQUE,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  total_value_idr BIGINT NOT NULL CHECK (total_value_idr >= 0),
  scheme payment_scheme NOT NULL,
  installment_count INT NOT NULL CHECK (installment_count BETWEEN 1 AND 24),
  dp_percentage NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (dp_percentage >= 0 AND dp_percentage <= 100),
  utilities_included BOOLEAN NOT NULL DEFAULT FALSE,
  status contract_status NOT NULL DEFAULT 'DRAFT',
  notes TEXT NULL,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_contract_dates CHECK (end_date >= start_date),
  CONSTRAINT chk_payment_scheme_rules CHECK (
    (scheme = 'LUNAS' AND installment_count = 1 AND dp_percentage = 0) OR
    (scheme = 'TERMIN' AND installment_count BETWEEN 2 AND 24 AND dp_percentage = 0) OR
    (scheme = 'DP' AND installment_count BETWEEN 1 AND 24 AND dp_percentage > 0 AND dp_percentage < 100)
  )
);
CREATE INDEX idx_contracts_tenant_status ON tenant_contracts(tenant_id, status);
CREATE INDEX idx_contracts_end_date ON tenant_contracts(end_date) WHERE status = 'ACTIVE';

CREATE TABLE contract_assets (
  contract_id UUID NOT NULL REFERENCES tenant_contracts(id) ON DELETE CASCADE,
  asset_id UUID NOT NULL REFERENCES assets(id) ON DELETE RESTRICT,
  agreed_price_idr BIGINT NOT NULL DEFAULT 0,
  is_active_allocation BOOLEAN NOT NULL DEFAULT FALSE, -- Set TRUE only when contract is ACTIVE
  PRIMARY KEY (contract_id, asset_id)
);
-- Database-level guard: 1 asset can only belong to 1 ACTIVE contract at a time
CREATE UNIQUE INDEX uq_active_asset_allocation
  ON contract_assets(asset_id) WHERE is_active_allocation = TRUE;

-- ==========================================
-- 5. BILLING: INVOICES & PAYMENT LEDGER
-- ==========================================
CREATE TABLE invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number TEXT NOT NULL UNIQUE,
  contract_id UUID NOT NULL REFERENCES tenant_contracts(id) ON DELETE RESTRICT,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  installment_no INT NOT NULL DEFAULT 1,
  issue_date DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date DATE NOT NULL,
  subtotal_idr BIGINT NOT NULL CHECK (subtotal_idr >= 0),
  tax_idr BIGINT NOT NULL DEFAULT 0 CHECK (tax_idr >= 0),
  total_idr BIGINT NOT NULL CHECK (total_idr >= 0),
  paid_idr BIGINT NOT NULL DEFAULT 0 CHECK (paid_idr >= 0),
  status invoice_status NOT NULL DEFAULT 'ISSUED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  quantity NUMERIC(10, 2) NOT NULL DEFAULT 1,
  unit_price_idr BIGINT NOT NULL,
  amount_idr BIGINT NOT NULL
);

CREATE TABLE payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  amount_idr BIGINT NOT NULL CHECK (amount_idr > 0),
  payment_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payment_method TEXT NOT NULL,       -- 'BANK_TRANSFER', 'VA', 'CASH'
  reference_no TEXT NULL,
  receipt_url TEXT NULL,
  recorded_by UUID REFERENCES users(id),
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==========================================
-- 6. 5-STAGE TENANT ONBOARDING & DOCUMENTS
-- ==========================================
CREATE TABLE tenant_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NULL REFERENCES tenants(id) ON DELETE SET NULL,
  contract_id UUID NULL REFERENCES tenant_contracts(id) ON DELETE SET NULL,
  status application_status NOT NULL DEFAULT 'DRAFT',
  current_stage SMALLINT NOT NULL DEFAULT 1 CHECK (current_stage BETWEEN 1 AND 5),
  -- AES-256-GCM encrypted stage payloads managed by apps/api
  encrypted_stage_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  requested_asset_ids UUID[] NOT NULL DEFAULT '{}',
  consent_accepted_at TIMESTAMPTZ NULL,
  submitted_at TIMESTAMPTZ NULL,
  reviewed_by UUID NULL REFERENCES users(id),
  review_notes TEXT NULL,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE tenant_application_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES tenant_applications(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes INT NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
  verification_status doc_verification_status NOT NULL DEFAULT 'PENDING',
  reviewer_notes TEXT NULL,
  uploaded_by UUID NOT NULL REFERENCES users(id),
  reviewed_by UUID NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE tenant_onboarding_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value JSONB NOT NULL,
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE upload_rate_limits (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  window_start TIMESTAMPTZ NOT NULL,
  upload_count INT NOT NULL DEFAULT 0
);

-- ==========================================
-- 7. CENTRALIZED IMMUTABLE AUDIT LOG
-- ==========================================
CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL,          -- 'CONTRACT', 'INVOICE', 'PAYMENT', 'APPLICATION', 'USER', 'ASSET'
  entity_id UUID NOT NULL,
  action TEXT NOT NULL,               -- 'CREATED', 'ACTIVATED', 'SUSPENDED', 'DOC_VERIFIED', etc.
  actor_id UUID NULL REFERENCES users(id),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_audit_entity ON audit_logs(entity_type, entity_id, created_at DESC);