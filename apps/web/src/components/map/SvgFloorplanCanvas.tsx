import {
  type FloorplanAssetItem,
  STATUS_TOKENS,
  type SvgViewBox,
  formatAreaSqm,
} from '@intiva/shared';
import {
  Check,
  FileCode2,
  Maximize2,
  Minus,
  Plus,
  Upload,
} from 'lucide-react';
import {
  type MouseEvent as ReactMouseEvent,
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
  cartAssetIds?: ReadonlySet<string>;
  selectMode?: boolean;
  drawerOpen: boolean;
  isAdmin: boolean;
  onSelectAsset: (assetId: string, modifiers?: { shiftKey: boolean }) => void;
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
  cartAssetIds,
  selectMode = false,
  drawerOpen,
  isAdmin,
  onSelectAsset,
  onOpenImportModal,
}: SvgFloorplanCanvasProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const svgHostRef = useRef<HTMLDivElement | null>(null);
  const lastPointerHandledAtRef = useRef<number>(0);
  const lastWasPanRef = useRef<boolean>(false);

  const [transform, setTransform] = useState<CanvasTransform>({ x: 0, y: 0, scale: 1 });
  const [fitBaselineScale, setFitBaselineScale] = useState(1);
  const [isPanning, setIsPanning] = useState(false);
  const [hoveredAssetId, setHoveredAssetId] = useState<string | null>(null);
  const [tooltip, setTooltip] = useState<HoverTooltipState | null>(null);

  const dragStateRef = useRef<{
    active: boolean;
    didMove: boolean;
    shiftKey: boolean;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
  }>({
    active: false,
    didMove: false,
    shiftKey: false,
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

  // Compute ideal fit-to-viewport transform accounting for top bar, bottom legend, and optional 460px floating drawer
  const computeFitTransform = useCallback(
    (withDrawer: boolean): CanvasTransform => {
      const vp = viewportRef.current;
      if (!vp) return { x: 44, y: 88, scale: 1 };

      const vpW = vp.clientWidth;
      const vpH = vp.clientHeight;
      const padLeft = 44;
      const padRight = withDrawer ? 496 : 44;
      const padTop = 92;
      const padBottom = 124;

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
      svgEl.style.webkitUserSelect = 'none';
      svgEl.classList.add('select-none');
      svgEl.setAttribute('data-testid', 'floorplan-svg-root');

      // Prevent SVG text/tspan labels from capturing pointer clicks or Shift+Click selection
      svgEl.querySelectorAll<SVGElement>('text, tspan').forEach((textEl) => {
        textEl.style.userSelect = 'none';
        textEl.style.webkitUserSelect = 'none';
        textEl.style.pointerEvents = 'none';
      });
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

    const allShapes = svgEl.querySelectorAll<SVGElement>('polygon[id], rect[id], path[id]');
    allShapes.forEach((el) => {
      if (el.closest('defs, clipPath, mask, pattern, symbol')) return;
      const elemId = (el.getAttribute('id') ?? '').trim();
      if (!elemId || IGNORED_STRUCTURAL_ID_RE.test(elemId)) return;
      el.removeAttribute('data-asset-id');
      el.removeAttribute('data-asset-code');
      el.removeAttribute('data-display-status');
      el.removeAttribute('data-cart-selected');
      el.style.fill = '#94A3B8';
      el.style.fillOpacity = '0.14';
      el.style.stroke = '#64748B';
      el.style.strokeWidth = '1px';
      el.style.filter = '';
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
      const isCartSelected = Boolean(cartAssetIds?.has(asset.id));
      const isSelected = asset.id === selectedAssetId;
      const isHovered = asset.id === hoveredAssetId;
      const isEligibleForCart =
        asset.category === 'SPACE' &&
        asset.status === 'AVAILABLE' &&
        asset.displayStatus === 'AVAILABLE';

      target.setAttribute('data-asset-id', asset.id);
      target.setAttribute('data-asset-code', asset.code);
      target.setAttribute('data-display-status', asset.displayStatus);
      target.setAttribute('data-cart-selected', isCartSelected ? 'true' : 'false');
      target.setAttribute('role', 'button');
      target.setAttribute(
        'aria-label',
        `${asset.code} ${asset.name} (${token.label})${isCartSelected ? ' — Selected in cart' : ''}`,
      );

      target.style.fill = token.map.fill;
      target.style.fillOpacity = isCartSelected
        ? isHovered
          ? '0.68'
          : '0.58'
        : isSelected
          ? '0.62'
          : selectMode && !isEligibleForCart
            ? isHovered
              ? '0.28'
              : '0.22'
            : isHovered
              ? '0.50'
              : '0.35';
      target.style.stroke = isCartSelected
        ? '#0E0F12'
        : isSelected
          ? '#2E5BFF'
          : token.map.stroke;
      target.style.strokeWidth = isCartSelected
        ? '3px'
        : isSelected
          ? '3.5px'
          : isHovered
            ? '2.5px'
            : '2px';
      target.style.filter = isCartSelected
        ? 'drop-shadow(0 2px 6px rgba(14, 15, 18, 0.24))'
        : '';
      target.style.vectorEffect = 'non-scaling-stroke';
      target.style.cursor = selectMode && !isEligibleForCart ? 'not-allowed' : 'pointer';
      target.style.transition =
        'fill-opacity 140ms ease, stroke-width 140ms ease, stroke 140ms ease';
    }
  }, [svgContent, assets, hoveredAssetId, selectedAssetId, cartAssetIds, selectMode]);

  // 3. Smooth cursor-centered wheel zoom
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
    const centerX = (vp.clientWidth - (drawerOpen ? 472 : 0)) / 2;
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

  const handleMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (e.shiftKey) {
      e.preventDefault();
    }
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !svgContent) return;
    lastWasPanRef.current = false;
    dragStateRef.current = {
      active: true,
      didMove: false,
      shiftKey: e.shiftKey,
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
        lastWasPanRef.current = true;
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
    const shiftKey = Boolean(e.shiftKey || drag.shiftKey);
    drag.active = false;
    drag.didMove = false;
    drag.shiftKey = false;
    setIsPanning(false);

    if (wasClick) {
      const assetId = findAssetIdFromEventTarget(e.target);
      if (assetId) {
        lastPointerHandledAtRef.current = performance.now();
        onSelectAsset(assetId, { shiftKey });
      }
    }
  };

  const handleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (lastWasPanRef.current) {
      lastWasPanRef.current = false;
      return;
    }
    if (performance.now() - lastPointerHandledAtRef.current < 120) {
      return;
    }
    const assetId = findAssetIdFromEventTarget(e.target);
    if (assetId) {
      onSelectAsset(assetId, { shiftKey: e.shiftKey });
    }
  };

  const handlePointerLeave = () => {
    dragStateRef.current.active = false;
    dragStateRef.current.didMove = false;
    dragStateRef.current.shiftKey = false;
    setIsPanning(false);
    setHoveredAssetId(null);
    setTooltip(null);
  };

  const zoomPercent = Math.round((transform.scale / Math.max(0.01, fitBaselineScale)) * 100);

  return (
    <div
      ref={viewportRef}
      data-testid="svg-floorplan-canvas"
      onMouseDown={handleMouseDown}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onClick={handleClick}
      onPointerLeave={handlePointerLeave}
      className={cn(
        'relative h-full w-full overflow-hidden select-none',
        isPanning ? 'cursor-grabbing' : svgContent ? 'cursor-grab' : 'cursor-default',
      )}
      style={{
        userSelect: 'none',
        WebkitUserSelect: 'none',
        backgroundColor: '#F4F4F1',
        backgroundImage: 'radial-gradient(rgba(14, 15, 18, 0.12) 1px, transparent 1px)',
        backgroundSize: '22px 22px',
      }}
    >
      {/* Loading Overlay */}
      {loading && !svgContent && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="rounded-full border border-black/[0.08] bg-white/92 px-5 py-3 text-[13px] font-medium text-[var(--text-secondary)] shadow-[0_12px_32px_rgba(14,15,18,0.08)] backdrop-blur-xl">
            Loading {floorCode} architectural floorplan...
          </div>
        </div>
      )}

      {/* Empty State when a floor has no SVG uploaded yet */}
      {!loading && !svgContent && (
        <div className="absolute inset-0 flex items-center justify-center p-6">
          <div className="w-full max-w-[420px] rounded-[20px] border border-black/[0.08] bg-white/92 p-7 text-center shadow-[0_16px_44px_rgba(14,15,18,0.08)] backdrop-blur-xl">
            <div className="mx-auto flex size-12 items-center justify-center rounded-full border border-black/[0.06] bg-[var(--canvas)] text-[var(--text-secondary)]">
              <FileCode2 className="size-5" />
            </div>
            <p className="type-micro-label mt-4">{floorCode}</p>
            <h3 className="mt-1 text-[17px] font-semibold tracking-[-0.02em] text-[var(--ink)]">
              No Floorplan SVG Uploaded for {floorName}
            </h3>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
              Upload a non-georeferenced architectural SVG floorplan (with room polygon IDs) to
              activate interactive room status coloring and unit inspection on this floor.
            </p>
            {isAdmin && (
              <Button className="mt-5" onClick={onOpenImportModal}>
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
          <div className="h-full w-full select-none rounded-[20px] border border-black/[0.08] bg-white p-4 shadow-[0_14px_40px_rgba(14,15,18,0.06)]">
            <div ref={svgHostRef} className="h-full w-full select-none" />
          </div>
        </div>
      )}

      {/* Bottom-Right Frosted Pill Zoom & Fit Controls (20px edge margin) */}
      {svgContent && (
        <div
          className={cn(
            'pointer-events-auto absolute bottom-5 z-10 flex items-center gap-1 rounded-full border border-black/[0.08] bg-white/88 p-1.5 shadow-[0_10px_32px_rgba(14,15,18,0.08)] backdrop-blur-xl transition-[right] duration-200',
            drawerOpen ? 'right-[488px]' : 'right-5',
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
            className="min-w-[48px] text-center font-mono-data text-[11.5px] font-semibold text-[var(--ink)]"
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
          <div className="mx-0.5 h-4 w-px bg-black/[0.08]" />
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

      {/* Floating Frosted Room Hover Tooltip */}
      {tooltip && !isPanning && (
        <div
          className="pointer-events-none absolute z-30 w-60 rounded-[18px] border border-black/[0.10] bg-white/94 px-4 py-3 shadow-[0_16px_40px_rgba(14,15,18,0.12)] backdrop-blur-xl"
          style={{
            left: Math.min(tooltip.x + 16, (viewportRef.current?.clientWidth ?? 900) - 256),
            top: Math.max(tooltip.y - 14, 14),
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono-data text-[12.5px] font-semibold text-[var(--ink)]">
              {tooltip.asset.code}
            </span>
            <StatusBadge status={tooltip.asset.displayStatus} />
          </div>
          <div className="mt-1 truncate text-[13px] font-medium text-[var(--text-secondary)]">
            {tooltip.asset.name}
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-black/[0.06] pt-2 font-mono-data text-[11.5px]">
            <span className="text-[var(--text-muted)]">Area</span>
            <span className="font-semibold text-[var(--ink)]">
              {tooltip.asset.areaSqm !== null ? formatAreaSqm(tooltip.asset.areaSqm) : '—'}
            </span>
          </div>
          {tooltip.asset.tenantName && (
            <div className="mt-1 truncate text-[11.5px] text-[var(--text-muted)]">
              Tenant:{' '}
              <span className="font-medium text-[var(--ink)]">
                {tooltip.asset.tenantName}
              </span>
            </div>
          )}
          {isAdmin && cartAssetIds?.has(tooltip.asset.id) && (
            <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-[#0E0F12] px-2.5 py-0.5 text-[10.5px] font-semibold text-white">
              <Check className="size-3" />
              <span>Selected in Cart</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
