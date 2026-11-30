# INTIVA v2 — Spatial Asset Management System

Sistem Manajemen Aset dan Penyewaan Komersial berbasis WebGIS untuk **Kawasan Pusat PT INTI (Bandung)**. Menggabungkan peta kawasan PostGIS, denah lantai SVG interaktif, manajemen kontrak & tagihan Rupiah, serta portal *onboarding* tenant dalam satu monorepo.

---

## 1. Alur Penggunaan

### A. Eksplorasi Peta & Denah (`/map`)
1. **Mode 1 — Peta Kawasan:** Menampilkan lokasi dan *footprint* gedung PT INTI Bandung di atas peta dasar.
2. **Mode 2 — Denah Lantai Interaktif:** Klik salah satu gedung (misalnya **GKP**) untuk membuka denah lantai SVG (`L1`, `L2`, `L3`, `L11`). Warna ruangan menunjukkan status aktual (`Available`, `Occupied`, `Expiring Soon`, `Maintenance`).
3. **Spatial Cart (Khusus Admin):** Aktifkan tombol **Select Units** (atau tahan `Shift + Click`) pada beberapa ruangan kosong lintas lantai, lalu klik **Create Contract** untuk langsung membuat draf kontrak.

### B. Kontrak & Tagihan (`/tenants`, `/contracts`, `/billing`)
1. Daftarkan data penyewa di menu **Tenants**.
2. Buat kontrak baru di menu **Contracts** (atau langsung dari *Spatial Cart*), pilih skema pembayaran (`LUNAS`, `TERMIN`, atau `DP`).
3. Klik **Activate** pada kontrak: sistem otomatis mengunci ruangan agar tidak terjadi *double-booking*, mengubah status ruangan di peta menjadi `Occupied`, dan menerbitkan tagihan (*invoice*).
4. Catat pembayaran di menu **Billing** (`Issued` → `Partial` → `Paid`) serta unduh dokumen kontrak atau *invoice* dalam format **PDF A4**.

### C. Onboarding Tenant & Portal Client (`/onboarding`, `/portal`)
1. Calon tenant mengisi formulir 5 tahap dan mengunggah dokumen legalitas (data sensitif dienkripsi AES-256-GCM dan dokumen disimpan ke MinIO).
2. Admin meninjau data, memverifikasi dokumen, lalu menyiapkan hingga mengaktifkan kontrak.
3. Tenant dengan role `client` memiliki akses terisolasi di `/portal` untuk memantau unit, kontrak, dan tagihan miliknya sendiri.

---

## 2. Tech Stack

| Bagian | Teknologi |
| :--- | :--- |
| **Frontend (`apps/web`)** | React, TypeScript, Vite, Tailwind CSS, MapLibre GL JS, Framer Motion, Recharts |
| **Backend API (`apps/api`)** | Node.js, Hono, TypeScript, Zod, AES-256-GCM |
| **Spatial & PDF (`apps/spatial`)** | Python, FastAPI, GeoPandas, Shapely, Jinja2, WeasyPrint / `xhtml2pdf` |
| **Database & Storage** | PostgreSQL + PostGIS, MinIO (S3-compatible) |
| **Monorepo & Testing** | pnpm Workspaces, Docker Compose, Vitest, Pytest |

### Struktur Folder Utama
- `apps/web` — Aplikasi antarmuka pengguna (React + Vite).
- `apps/api` — Layanan API utama, autentikasi, kontrak, billing, dan enkripsi.
- `apps/spatial` — Layanan mikro Python untuk parsing Shapefile/SVG dan cetak PDF.
- `packages/shared` — Skema validasi, kalkulasi billing, dan token status bersama.

---

## 3. Panduan Instalasi di Desktop Baru

### Prasyarat
Pastikan perangkat baru sudah terpasang:
- **Git**
- **Node.js** versi `>= 20` & **pnpm** versi `>= 9` (`npm install -g pnpm`)
- **Python** versi `>= 3.11`
- **Docker Desktop** (pastikan dalam kondisi menyala)

### Langkah 1: Clone Repository
```bash
git clone https://github.com/RydhX/intiva-v2.git
cd intiva-v2
```

### Langkah 2: Jalankan Database (PostGIS) & Storage (MinIO)
```bash
docker compose up -d
```

### Langkah 3: Konfigurasi Environment & Install Dependensi
Salin file `.env` contoh untuk API, lalu install dependensi Node.js:
```bash
cp apps/api/.env.example apps/api/.env
pnpm install
```
*(Catatan: Pastikan variabel `TENANT_DATA_ENCRYPTION_KEY` di `apps/api/.env` sudah terisi sebelum menjalankan server).*

Selanjutnya, siapkan *virtual environment* Python untuk layanan spasial & PDF:
```bash
cd apps/spatial
python -m venv .venv
```
Aktifkan *virtual environment* dan install dependensi Python:
- **Windows (PowerShell):**
  ```powershell
  .\.venv\Scripts\activate
  pip install -r requirements.txt
  cd ../..
  ```
- **macOS / Linux:**
  ```bash
  source .venv/bin/activate
  pip install -r requirements.txt
  cd ../..
  ```

### Langkah 4: Isi Data Awal (Seed)
Jalankan perintah ini untuk mengisi data kawasan PT INTI Bandung, denah GKP, dan akun demo ke database:
```bash
pnpm db:seed
```

### Langkah 5: Jalankan Aplikasi
Buka **3 tab terminal** di folder root `intiva-v2` dan jalankan masing-masing perintah berikut:

**Terminal 1 — Python Spatial & PDF Engine (Port 8000)**
```powershell
cd apps/spatial
.\.venv\Scripts\activate
uvicorn app.main:app --reload --port 8000
```

**Terminal 2 — Core API (Port 4000)**
```bash
pnpm --filter @intiva/api dev
```

**Terminal 3 — Frontend Web (Port 5173 / 5174)**
```bash
pnpm dev:web
```
Buka alamat `http://localhost:5173` (atau port yang tampil di Terminal 3) melalui browser.

---

## 4. Akun Demo

| Role | Email | Password | Hak Akses |
| :--- | :--- | :--- | :--- |
| **Admin** | `admin@intiva.id` | `Admin123!` | Akses penuh (Peta, Spatial Cart, Kontrak, Billing, Onboarding, Akun) |
| **Internal** | `ops@intiva.id` | `Internal123!` | Akses operasional & peta (*read-only*) |
| **Client** | `client@nusantaratech.co.id` | `Client123!` | Portal Client terisolasi (`/portal`) |

---

## 5. Verifikasi & Pengujian (Opsional)

Untuk memastikan seluruh sistem berjalan normal setelah instalasi:
```bash
pnpm typecheck
pnpm build
pnpm test
```
Untuk menjalankan pengujian layanan Python:
```bash
cd apps/spatial
pytest -v
```
