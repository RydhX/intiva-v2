import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError } from './errors.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../../..');

function resolveSpatialPython(): string {
  const winVenv = path.join(REPO_ROOT, 'apps', 'spatial', '.venv', 'Scripts', 'python.exe');
  if (existsSync(winVenv)) return winVenv;
  const unixVenv = path.join(REPO_ROOT, 'apps', 'spatial', '.venv', 'bin', 'python');
  if (existsSync(unixVenv)) return unixVenv;
  return process.platform === 'win32' ? 'python' : 'python3';
}

export interface RenderedPdfResult {
  bytes: Uint8Array;
  filename: string;
  engine: string;
}

/**
 * Renders a Swiss-styled A4 PDF document via `apps/spatial` (`POST /documents/render`),
 * with a clean local Python fallback when the spatial HTTP daemon isn't running during tests.
 */
export async function renderDocumentPdf(
  docType: 'invoice' | 'contract',
  data: Record<string, unknown>,
  fallbackFilename: string,
): Promise<RenderedPdfResult> {
  const spatialBaseUrl = (process.env.SPATIAL_SERVICE_URL ?? 'http://localhost:8000').replace(
    /\/+$/,
    '',
  );

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    const res = await fetch(`${spatialBaseUrl}/documents/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ doc_type: docType, data }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const arrayBuf = await res.arrayBuffer();
      const bytes = new Uint8Array(arrayBuf);
      const disposition = res.headers.get('content-disposition') ?? '';
      const filenameMatch = disposition.match(/filename="([^"]+)"/);
      return {
        bytes,
        filename: filenameMatch?.[1] ?? fallbackFilename,
        engine: res.headers.get('x-pdf-engine') ?? 'spatial-http',
      };
    }

    const errText = await res.text().catch(() => '');
    throw new AppError(
      502,
      'PDF_RENDER_FAILED',
      `Spatial PDF engine responded with ${res.status}: ${errText || 'Render error'}`,
    );
  } catch (err) {
    if (err instanceof AppError) throw err;
    // Fallback to direct Python invocation of apps/spatial/app/services/pdf_renderer.py
  }

  try {
    const pythonBin = resolveSpatialPython();
    const spatialDir = path.join(REPO_ROOT, 'apps', 'spatial');
    const script = [
      'import base64, json, sys',
      'from app.services.pdf_renderer import render_document_pdf',
      'req = json.loads(sys.stdin.read())',
      'pdf_bytes, engine = render_document_pdf(req["doc_type"], req["data"])',
      'print(json.dumps({"engine": engine, "b64": base64.b64encode(pdf_bytes).decode("ascii")}))',
    ].join('; ');

    const stdout = execFileSync(pythonBin, ['-c', script], {
      cwd: spatialDir,
      input: JSON.stringify({ doc_type: docType, data }),
      encoding: 'utf8',
      maxBuffer: 25 * 1024 * 1024,
    });

    const parsed = JSON.parse(stdout) as { engine: string; b64: string };
    const buf = Buffer.from(parsed.b64, 'base64');
    return {
      bytes: new Uint8Array(buf),
      filename: fallbackFilename,
      engine: `${parsed.engine}-local`,
    };
  } catch (fallbackErr) {
    throw new AppError(
      502,
      'PDF_ENGINE_UNAVAILABLE',
      'PDF rendering service is unavailable',
      fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr),
    );
  }
}
