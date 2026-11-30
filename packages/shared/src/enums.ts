/**
 * INTIVA v2 — Domain Enums (Single Source of Truth synced with docs/DB_SCHEMA.sql)
 */

export const USER_ROLES = ['admin', 'internal', 'client'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const LOCATION_TYPES = ['SITE', 'BUILDING', 'FLOOR', 'ZONE'] as const;
export type LocationType = (typeof LOCATION_TYPES)[number];

export const ASSET_CATEGORIES = ['SPACE', 'FACILITY', 'EQUIPMENT'] as const;
export type AssetCategory = (typeof ASSET_CATEGORIES)[number];

export const ASSET_STATUSES = [
  'AVAILABLE',
  'OCCUPIED',
  'MAINTENANCE',
  'RETIRED',
] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];

/**
 * UI & MapLibre GL semantic display statuses.
 * Extends database `asset_status` with computed `EXPIRING_SOON` (0–30d contract expiry)
 * and generic `INACTIVE` alias.
 */
export const SPATIAL_STATUSES = [
  'AVAILABLE',
  'OCCUPIED',
  'EXPIRING_SOON',
  'MAINTENANCE',
  'RETIRED',
  'INACTIVE',
] as const;
export type SpatialStatus = (typeof SPATIAL_STATUSES)[number];

export const CONTRACT_STATUSES = [
  'DRAFT',
  'ACTIVE',
  'COMPLETED',
  'TERMINATED',
] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

export const PAYMENT_SCHEMES = ['LUNAS', 'TERMIN', 'DP'] as const;
export type PaymentScheme = (typeof PAYMENT_SCHEMES)[number];

export const INVOICE_STATUSES = [
  'DRAFT',
  'ISSUED',
  'PARTIAL',
  'PAID',
  'OVERDUE',
  'VOID',
] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const APPLICATION_STATUSES = [
  'DRAFT',
  'INQUIRY',
  'CONTRACT_PENDING_SIGNATURE',
  'ACTIVE',
  'REJECTED',
  'CANCELLED',
  'PAUSED',
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const DOC_VERIFICATION_STATUSES = [
  'PENDING',
  'VALID',
  'REVISION_REQUIRED',
] as const;
export type DocVerificationStatus = (typeof DOC_VERIFICATION_STATUSES)[number];

export const LEGAL_ENTITY_TYPES = ['PT', 'CV', 'PERORANGAN'] as const;
export type LegalEntityType = (typeof LEGAL_ENTITY_TYPES)[number];

export const PAYMENT_METHODS = ['BANK_TRANSFER', 'VA', 'CASH'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const ASSET_ACTIVITY_TYPES = [
  'HANDOVER',
  'MAINTENANCE',
  'INSPECTION',
  'STATUS_CHANGE',
] as const;
export type AssetActivityType = (typeof ASSET_ACTIVITY_TYPES)[number];

export const AUDIT_ENTITY_TYPES = [
  'CONTRACT',
  'INVOICE',
  'PAYMENT',
  'APPLICATION',
  'USER',
  'ASSET',
  'LOCATION',
  'TENANT',
] as const;
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

export const ALLOWED_DOCUMENT_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
] as const;
export type AllowedDocumentMimeType =
  (typeof ALLOWED_DOCUMENT_MIME_TYPES)[number];
