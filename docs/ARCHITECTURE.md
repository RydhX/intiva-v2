# INTIVA v2 — Spatial Asset Management System Architecture

## 1. Core Architectural Principles
- **Strict Separation of Concerns:** Zero database SDK calls in frontend. 100% business logic, validation, and RBAC live in `apps/api`. Database handles relational integrity, constraints, and PostGIS spatial queries only (no business logic in SQL RPCs or RLS).
- **End-to-End Type Safety:** All Zod schemas, domain enums, and API DTOs are defined once in `packages/shared` and consumed by both `apps/web` and `apps/api`.
- **Schema-First, Zero Hardcoded Demo Data:** UI must never contain hardcoded dummy metrics. All dev/testing figures must come from PostgreSQL via deterministic seeders.
- **Future-Proof Asset Model:** Spatial hierarchy (`locations`) is decoupled from polymorphic `assets` (`SPACE`, `FACILITY`, `EQUIPMENT`) with PostGIS geometry and structured `JSONB` specs.

## 2. Monorepo Structure (`pnpm workspaces`)
```text
intiva-v2/
├── docs/
│   ├── ARCHITECTURE.md
│   ├── DESIGN_SYSTEM.md
│   └── DB_SCHEMA.sql
├── docker-compose.yml              # Local Postgres+PostGIS & MinIO (S3)
├── packages/
│   └── shared/                     # Shared Zod schemas, TS enums, formatters (IDR, m2), OpenAPI types
├── apps/
│   ├── web/                        # Vite + React 19 + TypeScript + Tailwind v4 + shadcn/ui + MapLibre GL + Framer Motion
│   ├── api/                        # Hono + TypeScript + Drizzle ORM + PostgreSQL + Zod OpenAPI + Vitest
│   └── spatial/                    # Python 3.12 + FastAPI + Shapely + GeoPandas + WeasyPrint (SVG->GeoJSON & PDF Engine)
└── package.json