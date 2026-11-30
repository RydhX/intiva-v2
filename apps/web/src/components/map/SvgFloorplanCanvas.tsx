import {
  type FloorplanAssetItem,
  STATUS_TOKENS,
  type SvgViewBox,
  formatAreaSqm,
} from '@intiva/shared';
import {
  FileCode2,
  Maximize2,
  Minus,
  Plus,
  Upload,
} from 'lucide-react';
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/status-badge';
import { cn } from '@/lib/utils';

interface SvgFloorplanCanvasProps {
  floorId: string;
  floorCode: string;
  floorName: string;
  svgContent: string | null;
  viewBox: SvgViewBox | null;
  assets: FloorplanAssetItem[];
  loading: boolean;
  selectedAssetId: string | null;
  drawerOpen: boolean;
  isAdmin: boolean;
  onSelectAsset: (assetId: string) => void;
  onOpenImportModal: () => void;
}

interface CanvasTransform {
  x: number;
  y: number;
  scale: number;
}

interface HoverTooltipState {
  x: number;
  y: number;
  asset: FloorplanAssetItem;
}

const MIN_SCALE = 0.35;
const MAX_SCALE = 8;
const BASE_STAGE_WIDTH = 1000;
const IGNORED_STRUCTURAL_ID_RE =
  /^(?:layer|master|background|bg|base|grid|frame|border|outline|wall|walls|corel|metadata|defs|clip|mask|guide|guides|canvas|sheet|titleblock)(?:[_-].*)?$/i;

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function SvgFloorplanCanvas({
  floorId,
  floorCode,
  floorName,
  svgContent,
  viewBox,
  assets,
  loading,
  selectedAssetId,
  drawerOpen,
  isAdmin,
  onSelectAsset,
  onOpenImportModal,
}: SvgFloorplanCanvasProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const svgHostRef = useRef<HTMLDivElement | null>(null);

  const [transform, setTransform] = useState<CanvasTransform>({ x: 0, y: 0, scale: 1 });
  const [fitBaselineScale, setFitBaselineScale] = useState(1);
  const [isPanning, setIsPanning] = useState(false);
  const [hoveredAssetId, setHoveredAssetId] = useState<string | null>(null);
  const [tooltip, setTooltip] = useState<HoverTooltipState | null>(null);

  const dragStateRef = useRef<{
    active: boolean;
    didMove: boolean;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
  }>({
    active: false,
    didMove: false,
    pointerId: -1,
    startClientX: 0,
    startClientY: 0,
    originX: 0,
    originY: 0,
  });

  const stageDims = useMemo(() => {
    const vbW = viewBox?.width && viewBox.width > 0 ? viewBox.width : 6000;
    const vbH = viewBox?.height && viewBox.height > 0 ? viewBox.height : 3500;
    const ratio = vbH / vbW;
    return {
      width: BASE_STAGE_WIDTH,
      height: Math.round(BASE_STAGE_WIDTH * ratio),
    };
  }, [viewBox]);

  const assetById = useMemo(() => {
    const map = new Map<string, FloorplanAssetItem>();
    for (const a of assets) {
      map.set(a.id, a);
    }
    return map;
  }, [assets]);

  // Compute ideal fit-to-viewport transform accounting for top bar, bottom legend, and optional 420px drawer
  const computeFitTransform = useCallback(
    (withDrawer: boolean): CanvasTransform => {
      const vp = viewportRef.current;
      if (!vp) return { x: 40, y: 80, scale: 1 };

      const vpW = vp.clientWidth;
      const vpH = vp.clientHeight;
      const padLeft = 40;
      const padRight = withDrawer ? 452 : 40;
      const padTop = 84;
      const padBottom = 108;

      const usableW = Math.max(200, vpW - padLeft - padRight);
      const usableH = Math.max(200, vpH - padTop - padBottom);

      const fitScale = clamp(
        Math.min(usableW / stageDims.width, usableH / stageDims.height) * 0.96,
        MIN_SCALE,
        3,
      );

      const renderedW = stageDims.width * fitScale;
      const renderedH = stageDims.height * fitScale;

      const x = padLeft + (usableW - renderedW) / 2;
      const y = padTop + (usableH - renderedH) / 2;

      return { x, y, scale: fitScale };
    },
    [stageDims],
  );

  const resetFitView = useCallback(() => {
    const next = computeFitTransform(drawerOpen);
    setFitBaselineScale(next.scale);
    setTransform(next);
  }, [computeFitTransform, drawerOpen]);

  // 1. Inject sanitized SVG into DOM only when floor / svgContent changes
  useEffect(() => {
    const host = svgHostRef.current;
    if (!host) return;

    if (!svgContent) {
      host.innerHTML = '';
      return;
    }

    host.innerHTML = svgContent;
    const svgEl = host.querySelector('svg');
    if (svgEl) {
      svgEl.style.width = '100%';
      svgEl.style.height = '100%';
      svgEl.style.display = 'block';
      svgEl.style.userSelect = 'none';
      svgEl.setAttribute('data-testid', 'floorplan-svg-root');
    }

    // Fit cleanly after SVG mounts
    const fit = computeFitTransform(drawerOpen);
    setFitBaselineScale(fit.scale);
    setTransform(fit);
    setHoveredAssetId(null);
    setTooltip(null);
  }, [floorId, svgContent, computeFitTransform]);

  // Refit smoothly when viewport resizes
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp || !svgContent) return;
    const ro = new ResizeObserver(() => {
      const fit = computeFitTransform(drawerOpen);
      setFitBaselineScale(fit.scale);
      setTransform(fit);
    });
    ro.observe(vp);
    return () => ro.disconnect();
  }, [svgContent, drawerOpen, computeFitTransform]);

  // 2. Dynamically bind STATUS_TOKENS fill/stroke + hover/selection highlights onto SVG room IDs
  useEffect(() => {
    const host = svgHostRef.current;
    if (!host || !svgContent) return;
    const svgEl = host.querySelector('svg');
    if (!svgEl) return;

    // Neutralize any unmapped CorelDRAW unit shapes so raw neon yellow never leaks,
    // while leaving <defs>/<clipPath>/<mask> and structural background shapes untouched.
    const allShapes = svgEl.querySelectorAll<SVGElement>('polygon[id], rect[id], path[id]');
    allShapes.forEach((el) => {
      if (el.closest('defs, clipPath, mask, pattern, symbol')) return;
      const elemId = (el.getAttribute('id') ?? '').trim();
      if (!elemId || IGNORED_STRUCTURAL_ID_RE.test(elemId)) return;
      el.removeAttribute('data-asset-id');
      el.removeAttribute('data-asset-code');
      el.removeAttribute('data-display-status');
      el.style.fill = '#94A3B8';
      el.style.fillOpacity = '0.14';
      el.style.stroke = '#64748B';
      el.style.strokeWidth = '1px';
      el.style.vectorEffect = 'non-scaling-stroke';
      el.style.cursor = 'default';
    });

    for (const asset of assets) {
      if (!asset.svgPolygonId) continue;
      let target: SVGElement | null = null;
      try {
        target = svgEl.querySelector<SVGElement>(`#${CSS.escape(asset.svgPolygonId)}`);
      } catch {
        target = svgEl.querySelector<SVGElement>(`[id="${asset.svgPolygonId}"]`);
      }
      if (!target) continue;

      const token = STATUS_TOKENS[asset.displayStatus] ?? STATUS_TOKENS.INACTIVE;
      const isSelected = asset.id === selectedAssetId;
      const isHovered = asset.id === hoveredAssetId;

      target.setAttribute('data-asset-id', asset.id);
      target.setAttribute('data-asset-code', asset.code);
      target.setAttribute('data-display-status', asset.displayStatus);
      target.setAttribute('role', 'button');
      target.setAttribute('aria-label', `${asset.code} ${asset.name} (${token.label})`);

      target.style.fill = token.map.fill;
      target.style.fillOpacity = isSelected ? '0.62' : isHovered ? '0.52' : '0.36';
      target.style.stroke = isSelected ? '#2563EB' : token.map.stroke;
      target.style.strokeWidth = isSelected ? '3.5px' : isHovered ? '2.5px' : '2px';
      target.style.vectorEffect = 'non-scaling-stroke';
      target.style.cursor = 'pointer';
      target.style.transition = 'fill-opacity 140ms ease, stroke-width 140ms ease';
    }
  }, [svgContent, assets, hoveredAssetId, selectedAssetId]);

  // 3. Smooth cursor-centered wheel zoom (non-passive so preventDefault works cleanly)
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;

    const handleWheel = (e: WheelEvent) => {
      if (!svgContent) return;
      e.preventDefault();

      const rect = vp.getBoundingClientRect();
      const cursorX = e.clientX - rect.left;
      const cursorY = e.clientY - rect.top;
      const zoomFactor = e.deltaY < 0 ? 1.14 : 1 / 1.14;

      setTransform((prev) => {
        const nextScale = clamp(prev.scale * zoomFactor, MIN_SCALE, MAX_SCALE);
        const ratio = nextScale / prev.scale;
        return {
          scale: nextScale,
          x: cursorX - (cursorX - prev.x) * ratio,
          y: cursorY - (cursorY - prev.y) * ratio,
        };
      });
    };

    vp.addEventListener('wheel', handleWheel, { passive: false });
    return () => vp.removeEventListener('wheel', handleWheel);
  }, [svgContent]);

  const zoomByButton = (factor: number) => {
    const vp = viewportRef.current;
    if (!vp) return;
    const centerX = (vp.clientWidth - (drawerOpen ? 420 : 0)) / 2;
    const centerY = vp.clientHeight / 2;
    setTransform((prev) => {
      const nextScale = clamp(prev.scale * factor, MIN_SCALE, MAX_SCALE);
      const ratio = nextScale / prev.scale;
      return {
        scale: nextScale,
        x: centerX - (centerX - prev.x) * ratio,
        y: centerY - (centerY - prev.y) * ratio,
      };
    });
  };

  const findAssetIdFromEventTarget = (target: EventTarget | null): string | null => {
    if (!(target instanceof Element)) return null;
    const matched = target.closest('[data-asset-id]');
    return matched?.getAttribute('data-asset-id') ?? null;
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !svgContent) return;
    dragStateRef.current = {
      active: true,
      didMove: false,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: transform.x,
      originY: transform.y,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (drag.active) {
      const dx = e.clientX - drag.startClientX;
      const dy = e.clientY - drag.startClientY;
      if (!drag.didMove && Math.hypot(dx, dy) > 4) {
        drag.didMove = true;
        setIsPanning(true);
        setTooltip(null);
      }
      if (drag.didMove) {
        setTransform((prev) => ({
          ...prev,
          x: drag.originX + dx,
          y: drag.originY + dy,
        }));
        return;
      }
    }

    // Hover detection over SVG room polygons
    const assetId = findAssetIdFromEventTarget(e.target);
    if (assetId) {
      const asset = assetById.get(assetId);
      setHoveredAssetId(assetId);
      if (asset && viewportRef.current) {
        const rect = viewportRef.current.getBoundingClientRect();
        setTooltip({
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
          asset,
        });
      }
    } else if (hoveredAssetId !== null) {
      setHoveredAssetId(null);
      setTooltip(null);
    }
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    const wasClick = drag.active && !drag.didMove;
    drag.active = false;
    drag.didMove = false;
    setIsPanning(false);

    if (wasClick) {
      const assetId = findAssetIdFromEventTarget(e.target);
      if (assetId) {
        onSelectAsset(assetId);
      }
    }
  };

  const handlePointerLeave = () => {
    dragStateRef.current.active = false;
    dragStateRef.current.didMove = false;
    setIsPanning(false);
    setHoveredAssetId(null);
    setTooltip(null);
  };

  const zoomPercent = Math.round((transform.scale / Math.max(0.01, fitBaselineScale)) * 100);

  return (
    <div
      ref={viewportRef}
      data-testid="svg-floorplan-canvas"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerLeave}
      className={cn(
        'relative h-full w-full overflow-hidden select-none',
        isPanning ? 'cursor-grabbing' : svgContent ? 'cursor-grab' : 'cursor-default',
      )}
      style={{
        backgroundColor: '#F7F8FA',
        backgroundImage: 'radial-gradient(#CBD5E1 1px, transparent 1px)',
        backgroundSize: '20px 20px',
      }}
    >
      {/* Loading Overlay */}
      {loading && !svgContent && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-4 py-3 text-[12px] font-medium text-[var(--text-secondary)] shadow-sm">
            Loading {floorCode} architectural floorplan...
          </div>
        </div>
      )}

      {/* Empty State when a floor has no SVG uploaded yet (e.g., L11 or GD-B1) */}
      {!loading && !svgContent && (
        <div className="absolute inset-0 flex items-center justify-center p-6">
          <div className="w-full max-w-[400px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-center shadow-sm">
            <div className="mx-auto flex size-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
              <FileCode2 className="size-5" />
            </div>
            <p className="type-micro-label mt-3">{floorCode}</p>
            <h3 className="mt-1 text-[15px] font-semibold text-[var(--text-primary)]">
              No Floorplan SVG Uploaded for {floorName}
            </h3>
            <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--text-secondary)]">
              Upload a non-georeferenced architectural SVG floorplan (with room polygon IDs) to
              activate interactive room status coloring and unit inspection on this floor.
            </p>
            {isAdmin && (
              <Button className="mt-4" onClick={onOpenImportModal}>
                <Upload className="size-4" />
                Import SVG Floorplan
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Interactive Pan/Zoom SVG Stage */}
      {svgContent && (
        <div
          className="absolute left-0 top-0 origin-top-left will-change-transform"
          style={{
            width: `${stageDims.width}px`,
            height: `${stageDims.height}px`,
            transform: `translate3d(${transform.x}px, ${transform.y}px, 0) scale(${transform.scale})`,
          }}
        >
          <div className="h-full w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 shadow-sm">
            <div ref={svgHostRef} className="h-full w-full" />
          </div>
        </div>
      )}

      {/* Bottom-Right CAD Zoom & Fit Controls */}
      {svgContent && (
        <div
          className={cn(
            'pointer-events-auto absolute bottom-4 z-10 flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 p-1 shadow-sm backdrop-blur-md transition-[right] duration-200',
            drawerOpen ? 'right-[436px]' : 'right-4',
          )}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            type="button"
            variant="ghost"
            size="compactIcon"
            onClick={() => zoomByButton(1 / 1.25)}
            title="Zoom out"
            aria-label="Zoom out"
          >
            <Minus className="size-3.5" />
          </Button>
          <span
            data-testid="zoom-readout"
            className="min-w-[44px] text-center font-mono-data text-[11px] font-medium text-[var(--text-secondary)]"
          >
            {zoomPercent}%
          </span>
          <Button
            type="button"
            variant="ghost"
            size="compactIcon"
            onClick={() => zoomByButton(1.25)}
            title="Zoom in"
            aria-label="Zoom in"
          >
            <Plus className="size-3.5" />
          </Button>
          <div className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />
          <Button
            type="button"
            variant="ghost"
            size="compactIcon"
            onClick={resetFitView}
            title="Reset & fit floorplan"
            aria-label="Reset & fit floorplan"
          >
            <Maximize2 className="size-3.5" />
          </Button>
        </div>
      )}

      {/* Crisp Floating Room Hover Tooltip */}
      {tooltip && !isPanning && (
        <div
          className="pointer-events-none absolute z-30 w-56 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 px-3 py-2.5 shadow-md backdrop-blur-sm"
          style={{
            left: Math.min(tooltip.x + 16, (viewportRef.current?.clientWidth ?? 900) - 244),
            top: Math.max(tooltip.y - 14, 14),
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono-data text-[12px] font-semibold text-[var(--text-primary)]">
              {tooltip.asset.code}
            </span>
            <StatusBadge status={tooltip.asset.displayStatus} />
          </div>
          <div className="mt-1 truncate text-[12px] text-[var(--text-secondary)]">
            {tooltip.asset.name}
          </div>
          <div className="mt-1.5 flex items-center justify-between border-t border-[var(--border-subtle)] pt-1.5 font-mono-data text-[11px]">
            <span className="text-[var(--text-muted)]">Area</span>
            <span className="font-medium text-[var(--text-primary)]">
              {tooltip.asset.areaSqm !== null ? formatAreaSqm(tooltip.asset.areaSqm) : '—'}
            </span>
          </div>
          {tooltip.asset.tenantName && (
            <div className="mt-1 truncate text-[11px] text-[var(--text-muted)]">
              Tenant:{' '}
              <span className="font-medium text-[var(--text-primary)]">
                {tooltip.asset.tenantName}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
