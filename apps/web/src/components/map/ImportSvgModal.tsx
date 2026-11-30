import { type SvgImportResponse, formatAreaSqm } from '@intiva/shared';
import {
  AlertCircle,
  CheckCircle2,
  FileCode2,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { type ChangeEvent, type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/status-badge';
import { ApiClientError, api } from '@/lib/api';

interface ImportSvgModalProps {
  floorId: string;
  floorCode: string;
  floorName: string;
  buildingCode: string;
  onClose: () => void;
  onImported: (result: SvgImportResponse) => void;
}

const IGNORED_UNIT_ID_RE =
  /^(?:layer|master|background|bg|base|grid|frame|border|outline|wall|walls|corel|metadata|defs|clip|mask|guide|guides|canvas|sheet|titleblock)(?:[_-].*)?$/i;

function extractPreviewSvgUnitIds(svgXml: string): string[] {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgXml, 'image/svg+xml');
    const nodes = doc.querySelectorAll('polygon[id], rect[id], path[id]');
    const ids = Array.from(nodes)
      .map((el) => el.getAttribute('id')?.trim() ?? '')
      .filter((id) => Boolean(id) && !IGNORED_UNIT_ID_RE.test(id));
    return Array.from(new Set(ids)).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }),
    );
  } catch {
    return [];
  }
}

export function ImportSvgModal({
  floorId,
  floorCode,
  floorName,
  buildingCode,
  onClose,
  onImported,
}: ImportSvgModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [detectedIds, setDetectedIds] = useState<string[]>([]);
  const [replaceUnallocated, setReplaceUnallocated] = useState(true);
  const [defaultSubType, setDefaultSubType] = useState('OFFICE');
  const [defaultBasePriceIdr, setDefaultBasePriceIdr] = useState('25000000');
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
    setDetectedIds(extractPreviewSvgUnitIds(text));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setSubmitting(true);
    setError(null);
    try {
      const importRes = await api.importFloorSvg(floorId, {
        file,
        replaceUnallocated,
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
      <div className="flex max-h-[90vh] w-full max-w-[540px] flex-col rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-md">
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div>
            <p className="type-micro-label">Architectural SVG Floorplan Pipeline</p>
            <h2 className="mt-0.5 text-[16px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
              Import Floorplan SVG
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
                Imported {result.importedCount} room units ({result.createdCount} created,{' '}
                {result.updatedCount} updated
                {result.removedCount > 0 ? `, ${result.removedCount} replaced` : ''})
              </div>
              <div className="grid grid-cols-3 gap-2 font-mono-data text-[11px]">
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5">
                  <div className="text-[10px] text-[var(--text-muted)]">VIEWBOX</div>
                  <div className="font-semibold text-[var(--text-primary)]">
                    {Math.round(result.viewBox.width)}×{Math.round(result.viewBox.height)}
                  </div>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5">
                  <div className="text-[10px] text-[var(--text-muted)]">EST. AREA</div>
                  <div className="font-semibold text-[var(--text-primary)]">
                    {formatAreaSqm(result.totalAreaSqm)}
                  </div>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5">
                  <div className="text-[10px] text-[var(--text-muted)]">STORAGE</div>
                  <div className="truncate font-semibold text-[var(--text-primary)]">MinIO S3</div>
                </div>
              </div>
              <div className="truncate font-mono-data text-[10px] text-[var(--text-muted)]">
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
                    {(file.size / 1024).toFixed(1)} KB · {detectedIds.length} labeled room units
                    detected
                  </div>
                </>
              ) : (
                <>
                  <Upload className="size-5 text-[var(--text-muted)]" />
                  <div className="text-[13px] font-medium text-[var(--text-primary)]">
                    Select architectural SVG floorplan (.svg)
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Non-georeferenced CAD/CorelDRAW SVG — auto-detects room IDs (e.g. L2_R01..L2_R17)
                  </div>
                </>
              )}
            </label>

            {detectedIds.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {detectedIds.slice(0, 14).map((id) => (
                  <Badge key={id} variant="outline" className="font-mono-data text-[10px]">
                    #{id}
                  </Badge>
                ))}
                {detectedIds.length > 14 && (
                  <Badge variant="neutral" className="font-mono-data text-[10px]">
                    +{detectedIds.length - 14} more
                  </Badge>
                )}
              </div>
            )}
          </div>

          {/* Replace Unallocated Units Toggle */}
          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 transition-colors hover:border-[var(--border-strong)]">
            <input
              type="checkbox"
              checked={replaceUnallocated}
              onChange={(e) => setReplaceUnallocated(e.target.checked)}
              className="mt-0.5 size-4 rounded border-[var(--border-strong)] accent-[var(--brand-accent)] cursor-pointer"
            />
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-primary)]">
                <ShieldCheck className="size-3.5 text-[var(--brand-accent)]" />
                Replace unallocated units on this floor
              </div>
              <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                Automatically removes stale vacant units whose SVG IDs are absent in the new
                floorplan. Units linked to active or draft contracts are always preserved.
              </p>
            </div>
          </label>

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
            <Button type="submit" disabled={!file || submitting}>
              <Upload className="size-4" />
              {submitting ? 'Sanitizing & Syncing...' : 'Upload & Sync Floorplan'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
