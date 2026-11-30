import {
  type GeoBbox,
  type SvgAnchorPoint,
  type SvgImportResponse,
  formatAreaSqm,
} from '@intiva/shared';
import {
  AlertCircle,
  CheckCircle2,
  FileCode2,
  MapPin,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { type ChangeEvent, type FormEvent, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/status-badge';
import { ApiClientError, api } from '@/lib/api';

interface ImportSvgModalProps {
  floorId: string;
  floorCode: string;
  floorName: string;
  buildingCode: string;
  defaultBbox: GeoBbox | null;
  onClose: () => void;
  onImported: (result: SvgImportResponse) => void;
}

type GeorefMode = 'bbox' | 'anchors';

function extractPreviewSvgIds(svgXml: string): string[] {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgXml, 'image/svg+xml');
    const nodes = doc.querySelectorAll('polygon[id], rect[id], path[id]');
    return Array.from(nodes)
      .map((el) => el.getAttribute('id')?.trim() ?? '')
      .filter(Boolean);
  } catch {
    return [];
  }
}

export function ImportSvgModal({
  floorId,
  floorCode,
  floorName,
  buildingCode,
  defaultBbox,
  onClose,
  onImported,
}: ImportSvgModalProps) {
  const initialBbox: GeoBbox = defaultBbox ?? [106.8225, -6.2091, 106.8231, -6.2087];

  const [file, setFile] = useState<File | null>(null);
  const [detectedIds, setDetectedIds] = useState<string[]>([]);
  const [mode, setMode] = useState<GeorefMode>('bbox');

  // Bounding Box state
  const [minLng, setMinLng] = useState(String(initialBbox[0]));
  const [minLat, setMinLat] = useState(String(initialBbox[1]));
  const [maxLng, setMaxLng] = useState(String(initialBbox[2]));
  const [maxLat, setMaxLat] = useState(String(initialBbox[3]));

  // Affine control points state
  const [anchors, setAnchors] = useState<SvgAnchorPoint[]>([
    { svg_x: 0, svg_y: 0, lon: initialBbox[0], lat: initialBbox[3] },
    { svg_x: 600, svg_y: 0, lon: initialBbox[2], lat: initialBbox[3] },
    { svg_x: 0, svg_y: 400, lon: initialBbox[0], lat: initialBbox[1] },
  ]);

  const [defaultSubType, setDefaultSubType] = useState('OFFICE');
  const [defaultBasePriceIdr, setDefaultBasePriceIdr] = useState('40000000');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SvgImportResponse | null>(null);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;
    setFile(selected);
    setError(null);
    setResult(null);
    const text = await selected.text();
    setDetectedIds(extractPreviewSvgIds(text));
  };

  const canSubmit = useMemo(() => {
    if (!file || submitting) return false;
    if (mode === 'bbox') {
      return (
        Number.isFinite(Number(minLng)) &&
        Number.isFinite(Number(minLat)) &&
        Number.isFinite(Number(maxLng)) &&
        Number.isFinite(Number(maxLat))
      );
    }
    return anchors.length >= 2;
  }, [file, submitting, mode, minLng, minLat, maxLng, maxLat, anchors]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setSubmitting(true);
    setError(null);
    try {
      const importRes = await api.importFloorSvg(floorId, {
        file,
        ...(mode === 'bbox'
          ? {
              bbox: [
                Number(minLng),
                Number(minLat),
                Number(maxLng),
                Number(maxLat),
              ] as GeoBbox,
            }
          : { anchors }),
        defaultSubType: defaultSubType.trim() || 'OFFICE',
        defaultBasePriceIdr: Math.max(0, Math.round(Number(defaultBasePriceIdr) || 0)),
      });
      setResult(importRes);
      onImported(importRes);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'SVG import pipeline failed. Check that apps/spatial is running.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Import SVG Floorplan"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--brand-primary)]/30 p-4 backdrop-blur-[2px]"
    >
      <div className="flex max-h-[90vh] w-full max-w-[580px] flex-col rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-md">
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div>
            <p className="type-micro-label">Python SVG → PostGIS Pipeline</p>
            <h2 className="mt-0.5 text-[16px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
              Import SVG Floorplan
            </h2>
            <p className="mt-0.5 font-mono-data text-[11px] text-[var(--text-muted)]">
              Target Floor: {buildingCode} · {floorName} ({floorCode})
            </p>
          </div>
          <Button variant="ghost" size="compactIcon" onClick={onClose} aria-label="Close modal">
            <X className="size-4" />
          </Button>
        </div>

        {/* Modal Body */}
        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {error && (
            <div className="flex items-start gap-2 rounded-md border border-[var(--brand-danger-border)] bg-[var(--brand-danger-surface)] px-3 py-2.5 text-[12px] text-[var(--brand-danger-text)]">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {result && (
            <div className="space-y-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-3.5">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text-primary)]">
                <CheckCircle2 className="size-4 text-[var(--brand-accent)]" />
                Imported {result.importedCount} polygons ({result.createdCount} created,{' '}
                {result.updatedCount} updated)
              </div>
              <div className="grid grid-cols-3 gap-2 font-mono-data text-[11px]">
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5">
                  <div className="text-[10px] text-[var(--text-muted)]">TOTAL AREA</div>
                  <div className="font-semibold text-[var(--text-primary)]">
                    {formatAreaSqm(result.totalAreaSqm)}
                  </div>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5">
                  <div className="text-[10px] text-[var(--text-muted)]">UTM PROJECTION</div>
                  <div className="font-semibold text-[var(--text-primary)]">
                    EPSG:{result.utmEpsg ?? 4326}
                  </div>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5">
                  <div className="text-[10px] text-[var(--text-muted)]">ARCHIVE</div>
                  <div className="truncate font-semibold text-[var(--text-primary)]">MinIO S3</div>
                </div>
              </div>
              <div className="font-mono-data text-[10px] text-[var(--text-muted)] truncate">
                {result.svgSourceUrl}
              </div>
            </div>
          )}

          {/* File Picker */}
          <div className="space-y-2">
            <label className="type-micro-label block">Architectural SVG File</label>
            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 py-5 text-center transition-colors hover:border-[var(--brand-accent)] hover:bg-[var(--bg-elevated)]/60">
              <input
                type="file"
                accept=".svg,image/svg+xml"
                onChange={(e) => void handleFileChange(e)}
                className="sr-only"
              />
              {file ? (
                <>
                  <FileCode2 className="size-6 text-[var(--brand-accent)]" />
                  <div className="text-[13px] font-medium text-[var(--text-primary)]">
                    {file.name}
                  </div>
                  <div className="font-mono-data text-[11px] text-[var(--text-muted)]">
                    {(file.size / 1024).toFixed(1)} KB · {detectedIds.length} labeled elements
                    detected
                  </div>
                </>
              ) : (
                <>
                  <Upload className="size-5 text-[var(--text-muted)]" />
                  <div className="text-[13px] font-medium text-[var(--text-primary)]">
                    Select SVG floorplan (.svg)
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Parses &lt;polygon&gt;, &lt;rect&gt;, and &lt;path&gt; elements with id
                    attributes
                  </div>
                </>
              )}
            </label>

            {detectedIds.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {detectedIds.slice(0, 12).map((id) => (
                  <Badge key={id} variant="outline" className="font-mono-data text-[10px]">
                    #{id}
                  </Badge>
                ))}
                {detectedIds.length > 12 && (
                  <Badge variant="neutral" className="font-mono-data text-[10px]">
                    +{detectedIds.length - 12} more
                  </Badge>
                )}
              </div>
            )}
          </div>

          {/* Georeferencing Mode Selector */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="type-micro-label flex items-center gap-1.5">
                <MapPin className="size-3.5" />
                WGS84 Georeferencing (EPSG:4326)
              </label>
              <div className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5">
                <button
                  type="button"
                  onClick={() => setMode('bbox')}
                  className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    mode === 'bbox'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Bounding Box
                </button>
                <button
                  type="button"
                  onClick={() => setMode('anchors')}
                  className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    mode === 'anchors'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Affine Anchors
                </button>
              </div>
            </div>

            {mode === 'bbox' ? (
              <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                <div>
                  <label className="type-micro-label mb-1 block">Min Longitude (West)</label>
                  <Input
                    type="number"
                    step="0.00001"
                    value={minLng}
                    onChange={(e) => setMinLng(e.target.value)}
                    className="font-mono-data"
                    required
                  />
                </div>
                <div>
                  <label className="type-micro-label mb-1 block">Min Latitude (South)</label>
                  <Input
                    type="number"
                    step="0.00001"
                    value={minLat}
                    onChange={(e) => setMinLat(e.target.value)}
                    className="font-mono-data"
                    required
                  />
                </div>
                <div>
                  <label className="type-micro-label mb-1 block">Max Longitude (East)</label>
                  <Input
                    type="number"
                    step="0.00001"
                    value={maxLng}
                    onChange={(e) => setMaxLng(e.target.value)}
                    className="font-mono-data"
                    required
                  />
                </div>
                <div>
                  <label className="type-micro-label mb-1 block">Max Latitude (North)</label>
                  <Input
                    type="number"
                    step="0.00001"
                    value={maxLat}
                    onChange={(e) => setMaxLat(e.target.value)}
                    className="font-mono-data"
                    required
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                <div className="grid grid-cols-[1fr_1fr_1fr_1fr_32px] gap-1.5 text-[10px] font-medium uppercase tracking-[0.05em] text-[var(--text-muted)]">
                  <span>SVG X</span>
                  <span>SVG Y</span>
                  <span>Longitude</span>
                  <span>Latitude</span>
                  <span />
                </div>
                {anchors.map((pt, idx) => (
                  <div key={idx} className="grid grid-cols-[1fr_1fr_1fr_1fr_32px] gap-1.5">
                    <Input
                      type="number"
                      step="any"
                      value={pt.svg_x}
                      onChange={(e) => {
                        const next = [...anchors];
                        next[idx] = { ...pt, svg_x: Number(e.target.value) };
                        setAnchors(next);
                      }}
                      className="h-8 px-2 font-mono-data text-[11px]"
                    />
                    <Input
                      type="number"
                      step="any"
                      value={pt.svg_y}
                      onChange={(e) => {
                        const next = [...anchors];
                        next[idx] = { ...pt, svg_y: Number(e.target.value) };
                        setAnchors(next);
                      }}
                      className="h-8 px-2 font-mono-data text-[11px]"
                    />
                    <Input
                      type="number"
                      step="0.00001"
                      value={pt.lon}
                      onChange={(e) => {
                        const next = [...anchors];
                        next[idx] = { ...pt, lon: Number(e.target.value) };
                        setAnchors(next);
                      }}
                      className="h-8 px-2 font-mono-data text-[11px]"
                    />
                    <Input
                      type="number"
                      step="0.00001"
                      value={pt.lat}
                      onChange={(e) => {
                        const next = [...anchors];
                        next[idx] = { ...pt, lat: Number(e.target.value) };
                        setAnchors(next);
                      }}
                      className="h-8 px-2 font-mono-data text-[11px]"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="compactIcon"
                      disabled={anchors.length <= 2}
                      onClick={() => setAnchors(anchors.filter((_, i) => i !== idx))}
                      aria-label="Remove anchor"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  size="compact"
                  onClick={() =>
                    setAnchors([
                      ...anchors,
                      { svg_x: 600, svg_y: 400, lon: initialBbox[2], lat: initialBbox[1] },
                    ])
                  }
                >
                  <Plus className="size-3.5" />
                  Add Control Point
                </Button>
              </div>
            )}
          </div>

          {/* Defaults for newly created space units */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="type-micro-label mb-1 block">Default Sub-Type</label>
              <Input
                value={defaultSubType}
                onChange={(e) => setDefaultSubType(e.target.value)}
                placeholder="OFFICE"
              />
            </div>
            <div>
              <label className="type-micro-label mb-1 block">Default Base Rate (IDR)</label>
              <Input
                type="number"
                min="0"
                step="500000"
                value={defaultBasePriceIdr}
                onChange={(e) => setDefaultBasePriceIdr(e.target.value)}
                className="font-mono-data"
              />
            </div>
          </div>

          {/* Footer Buttons */}
          <div className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] pt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              {result ? 'Done' : 'Cancel'}
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              <Upload className="size-4" />
              {submitting ? 'Processing Geometry...' : 'Georeference & Upsert'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
