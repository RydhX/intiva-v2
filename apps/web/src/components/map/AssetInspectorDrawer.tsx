import {
  ASSET_ACTIVITY_TYPES,
  ASSET_STATUSES,
  type AssetActivityType,
  type AssetDetailResponse,
  type AssetStatus,
  type FloorFeatureProperties,
  type FloorplanAssetItem,
  STATUS_TOKENS,
  formatAreaSqm,
  formatDateShort,
  formatIdr,
} from '@intiva/shared';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  Check,
  Clock,
  Edit3,
  FileText,
  History,
  Plus,
  User,
  X,
} from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge, StatusBadge } from '@/components/ui/status-badge';
import { useAuth } from '@/contexts/AuthContext';
import { ApiClientError, api } from '@/lib/api';
import { ARCHITECTURAL_TRANSITION } from '@/lib/utils';

interface AssetInspectorDrawerProps {
  assetId: string;
  previewFeature?: FloorFeatureProperties | FloorplanAssetItem | null;
  onClose: () => void;
  onAssetUpdated: () => void;
}

function formatSpecKey(key: string): string {
  return key
    .replace(/([A-Z])/g, ' $1')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function formatSpecValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function AssetInspectorDrawer({
  assetId,
  previewFeature,
  onClose,
  onAssetUpdated,
}: AssetInspectorDrawerProps) {
  const { user } = useAuth();
  const canEdit = user?.role === 'admin' || user?.role === 'internal';

  const [detail, setDetail] = useState<AssetDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Quick status change
  const [updatingStatus, setUpdatingStatus] = useState(false);

  // Inline edit mode
  const [editMode, setEditMode] = useState(false);
  const [editName, setEditName] = useState('');
  const [editSubType, setEditSubType] = useState('');
  const [editAreaSqm, setEditAreaSqm] = useState('');
  const [editBasePriceIdr, setEditBasePriceIdr] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Activity logger
  const [showActivityForm, setShowActivityForm] = useState(false);
  const [activityType, setActivityType] = useState<AssetActivityType>('INSPECTION');
  const [activityDesc, setActivityDesc] = useState('');
  const [savingActivity, setSavingActivity] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setEditMode(false);
    setShowActivityForm(false);

    api
      .getAsset(assetId)
      .then(({ asset }) => {
        if (cancelled) return;
        setDetail(asset);
        setEditName(asset.name);
        setEditSubType(asset.subType ?? '');
        setEditAreaSqm(asset.areaSqm !== null ? String(asset.areaSqm) : '');
        setEditBasePriceIdr(String(asset.basePriceIdr));
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof ApiClientError ? err.message : 'Failed to load asset details');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [assetId]);

  const handleStatusChange = async (newStatus: AssetStatus) => {
    if (!detail || detail.status === newStatus) return;
    setUpdatingStatus(true);
    setError(null);
    try {
      const { asset } = await api.updateAsset(detail.id, { status: newStatus });
      setDetail(asset);
      onAssetUpdated();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update status');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setSavingEdit(true);
    setError(null);
    try {
      const parsedArea = editAreaSqm.trim() === '' ? null : Number(editAreaSqm);
      const parsedPrice = Math.max(0, Math.round(Number(editBasePriceIdr) || 0));
      const { asset } = await api.updateAsset(detail.id, {
        name: editName.trim(),
        subType: editSubType.trim() || null,
        areaSqm: parsedArea,
        basePriceIdr: parsedPrice,
      });
      setDetail(asset);
      setEditMode(false);
      onAssetUpdated();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to save changes');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleAddActivity = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || activityDesc.trim().length < 3) return;
    setSavingActivity(true);
    setError(null);
    try {
      const { activity } = await api.addAssetActivity(detail.id, {
        activityType,
        description: activityDesc.trim(),
        metadata: {},
      });
      setDetail((prev) =>
        prev ? { ...prev, activities: [activity, ...prev.activities] } : prev,
      );
      setActivityDesc('');
      setShowActivityForm(false);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to log activity');
    } finally {
      setSavingActivity(false);
    }
  };

  const code = detail?.code ?? previewFeature?.code ?? '—';
  const name = detail?.name ?? previewFeature?.name ?? 'Loading unit...';
  const displayStatus = detail?.displayStatus ?? previewFeature?.displayStatus ?? 'AVAILABLE';
  const category = detail?.category ?? previewFeature?.category ?? 'SPACE';
  const subType = detail?.subType ?? previewFeature?.subType ?? null;
  const areaSqm = detail?.areaSqm ?? previewFeature?.areaSqm ?? null;
  const basePriceIdr = detail?.basePriceIdr ?? previewFeature?.basePriceIdr ?? 0;
  const svgPolygonId = detail?.svgPolygonId ?? previewFeature?.svgPolygonId ?? null;
  const specs = detail?.specs ?? previewFeature?.specs ?? {};
  const specEntries = Object.entries(specs);

  const expiringToken = STATUS_TOKENS.EXPIRING_SOON;

  return (
    <motion.aside
      key="inspector-drawer"
      initial={{ x: '100%' }}
      animate={{ x: 0 }}
      exit={{ x: '100%' }}
      transition={ARCHITECTURAL_TRANSITION}
      aria-label="Unit Inspector Drawer"
      className="absolute right-0 top-0 bottom-0 z-20 flex w-full max-w-[420px] flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-md"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
        <div className="min-w-0 space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono-data text-[12px] font-semibold text-[var(--text-primary)] rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-0.5">
              {code}
            </span>
            <StatusBadge status={displayStatus} />
            <Badge variant="neutral" className="font-mono-data text-[10px]">
              {category}
              {subType ? ` · ${subType}` : ''}
            </Badge>
          </div>
          <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text-primary)] truncate">
            {name}
          </h2>
          {detail && (
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
              <Building2 className="size-3.5 shrink-0" />
              <span className="truncate">
                {detail.buildingName ? `${detail.buildingName} · ` : ''}
                {detail.locationName} ({detail.locationCode})
              </span>
            </div>
          )}
        </div>

        <Button
          variant="ghost"
          size="compactIcon"
          onClick={onClose}
          aria-label="Close inspector"
        >
          <X className="size-4" />
        </Button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
        {error && (
          <div className="rounded-md border border-[var(--brand-danger-border)] bg-[var(--brand-danger-surface)] px-3 py-2 text-[12px] text-[var(--brand-danger-text)]">
            {error}
          </div>
        )}

        {/* Primary Telemetry Metrics */}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5">
            <div className="type-micro-label">Floor Area</div>
            <div className="mt-1 font-mono-data text-[16px] font-semibold text-[var(--text-primary)]">
              {areaSqm !== null ? formatAreaSqm(areaSqm) : '—'}
            </div>
          </div>
          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5">
            <div className="type-micro-label">Base Rate / Mo</div>
            <div className="mt-1 font-mono-data text-[15px] font-semibold text-[var(--text-primary)]">
              {basePriceIdr > 0 ? formatIdr(basePriceIdr) : '—'}
            </div>
          </div>
        </div>

        {/* Active Tenant & Contract Countdown */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="type-micro-label">Occupancy & Contract</span>
            {svgPolygonId && (
              <span className="font-mono-data text-[10px] text-[var(--text-muted)]">
                SVG #{svgPolygonId}
              </span>
            )}
          </div>

          {loading && !detail ? (
            <div className="h-24 animate-pulse rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]" />
          ) : detail?.activeContract ? (
            <div
              className="rounded-lg border p-3.5 space-y-2.5"
              style={
                displayStatus === 'EXPIRING_SOON'
                  ? {
                      backgroundColor: expiringToken.badge.bg,
                      borderColor: expiringToken.badge.border,
                    }
                  : undefined
              }
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-[var(--text-primary)] truncate">
                    {detail.activeContract.tenantName}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 font-mono-data text-[11px] text-[var(--text-secondary)]">
                    <FileText className="size-3 shrink-0" />
                    <span>{detail.activeContract.contractNumber}</span>
                    <span>·</span>
                    <span>{detail.activeContract.scheme}</span>
                  </div>
                </div>

                <span
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 font-mono-data text-[11px] font-semibold"
                  style={
                    displayStatus === 'EXPIRING_SOON'
                      ? {
                          backgroundColor: expiringToken.badge.bg,
                          color: expiringToken.badge.text,
                          borderColor: expiringToken.badge.border,
                        }
                      : {
                          backgroundColor: STATUS_TOKENS.OCCUPIED.badge.bg,
                          color: STATUS_TOKENS.OCCUPIED.badge.text,
                          borderColor: STATUS_TOKENS.OCCUPIED.badge.border,
                        }
                  }
                >
                  {displayStatus === 'EXPIRING_SOON' ? (
                    <AlertTriangle className="size-3" />
                  ) : (
                    <CalendarClock className="size-3" />
                  )}
                  {detail.activeContract.daysUntilExpiry >= 0
                    ? `${detail.activeContract.daysUntilExpiry}d left`
                    : `${Math.abs(detail.activeContract.daysUntilExpiry)}d overdue`}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 border-t border-[var(--border-subtle)]/80 pt-2.5 text-[12px]">
                <div>
                  <div className="text-[10px] uppercase tracking-[0.05em] text-[var(--text-muted)]">
                    Term Period
                  </div>
                  <div className="font-mono-data text-[11px] text-[var(--text-primary)] mt-0.5">
                    {formatDateShort(detail.activeContract.startDate)} →{' '}
                    {formatDateShort(detail.activeContract.endDate)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-[0.05em] text-[var(--text-muted)]">
                    Agreed Value
                  </div>
                  <div className="font-mono-data text-[11px] font-medium text-[var(--text-primary)] mt-0.5">
                    {formatIdr(detail.activeContract.agreedPriceIdr)}
                  </div>
                </div>
              </div>

              {detail.activeContract.picName && (
                <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                  <span className="flex items-center gap-1">
                    <User className="size-3 text-[var(--text-muted)]" />
                    PIC: {detail.activeContract.picName}
                  </span>
                  {detail.activeContract.picPhone && (
                    <span className="font-mono-data">{detail.activeContract.picPhone}</span>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-3 text-[12px] text-[var(--text-secondary)]">
              {displayStatus === 'AVAILABLE'
                ? 'Unit is vacant and available for lease allocation.'
                : displayStatus === 'MAINTENANCE'
                  ? 'Unit is currently under maintenance hold.'
                  : displayStatus === 'RETIRED'
                    ? 'Unit is retired from active commercial inventory.'
                    : 'Active tenant details are restricted for this account role.'}
            </div>
          )}
        </section>

        {/* Quick Status & Edit Actions (Admin / Internal) */}
        {canEdit && detail && (
          <section className="space-y-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
            <div className="flex items-center justify-between">
              <span className="type-micro-label">Quick Actions</span>
              <Button
                variant="outline"
                size="compact"
                onClick={() => setEditMode((v) => !v)}
              >
                <Edit3 className="size-3.5" />
                {editMode ? 'Cancel Edit' : 'Edit Unit'}
              </Button>
            </div>

            {!editMode ? (
              <div className="grid grid-cols-2 gap-1.5">
                {ASSET_STATUSES.map((st) => {
                  const isCurrent = detail.status === st;
                  const token = STATUS_TOKENS[st];
                  return (
                    <button
                      key={st}
                      type="button"
                      disabled={updatingStatus || isCurrent}
                      onClick={() => void handleStatusChange(st)}
                      className="flex h-8 items-center justify-between rounded-md border px-2.5 text-[11px] font-medium transition-colors cursor-pointer disabled:cursor-default"
                      style={
                        isCurrent
                          ? {
                              backgroundColor: token.badge.bg,
                              color: token.badge.text,
                              borderColor: token.badge.border,
                            }
                          : {
                              backgroundColor: 'var(--bg-surface)',
                              color: 'var(--text-secondary)',
                              borderColor: 'var(--border-subtle)',
                            }
                      }
                    >
                      <span className="flex items-center gap-1.5">
                        <span
                          className="size-1.5 rounded-full"
                          style={{ backgroundColor: token.map.stroke }}
                        />
                        {token.label}
                      </span>
                      {isCurrent && <Check className="size-3" />}
                    </button>
                  );
                })}
              </div>
            ) : (
              <form onSubmit={handleSaveEdit} className="space-y-2.5 pt-1">
                <div>
                  <label className="type-micro-label mb-1 block">Unit Name</label>
                  <Input
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="type-micro-label mb-1 block">Sub-Type</label>
                    <Input
                      value={editSubType}
                      onChange={(e) => setEditSubType(e.target.value)}
                      placeholder="OFFICE, RETAIL..."
                    />
                  </div>
                  <div>
                    <label className="type-micro-label mb-1 block">Area (m²)</label>
                    <Input
                      type="number"
                      step="0.01"
                      value={editAreaSqm}
                      onChange={(e) => setEditAreaSqm(e.target.value)}
                      className="font-mono-data"
                    />
                  </div>
                </div>
                <div>
                  <label className="type-micro-label mb-1 block">Base Rate (IDR)</label>
                  <Input
                    type="number"
                    min="0"
                    step="100000"
                    value={editBasePriceIdr}
                    onChange={(e) => setEditBasePriceIdr(e.target.value)}
                    className="font-mono-data"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="compact"
                    onClick={() => setEditMode(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" size="compact" disabled={savingEdit}>
                    {savingEdit ? 'Saving...' : 'Save Changes'}
                  </Button>
                </div>
              </form>
            )}
          </section>
        )}

        {/* Technical Specifications (JSONB specs) */}
        <section className="space-y-2">
          <div className="type-micro-label">Unit Specifications</div>
          {specEntries.length === 0 ? (
            <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5 text-[12px] text-[var(--text-muted)]">
              No extended technical specifications recorded.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              {specEntries.map(([k, v]) => (
                <div
                  key={k}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-[12px]"
                >
                  <span className="text-[var(--text-secondary)]">{formatSpecKey(k)}</span>
                  <span className="font-mono-data text-right text-[var(--text-primary)] truncate max-w-[200px]">
                    {formatSpecValue(v)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Asset Activity History */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="type-micro-label flex items-center gap-1.5">
              <History className="size-3.5" />
              Activity Log ({detail?.activities.length ?? 0})
            </span>
            {canEdit && (
              <Button
                variant="outline"
                size="compact"
                onClick={() => setShowActivityForm((v) => !v)}
              >
                <Plus className="size-3.5" />
                Log Activity
              </Button>
            )}
          </div>

          {showActivityForm && (
            <form
              onSubmit={handleAddActivity}
              className="space-y-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-3"
            >
              <Select
                value={activityType}
                onChange={(e) => setActivityType(e.target.value as AssetActivityType)}
              >
                {ASSET_ACTIVITY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t.replace('_', ' ')}
                  </option>
                ))}
              </Select>
              <Input
                value={activityDesc}
                onChange={(e) => setActivityDesc(e.target.value)}
                placeholder="Describe inspection, handover, or maintenance work..."
                required
                minLength={3}
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="compact"
                  onClick={() => setShowActivityForm(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="compact" disabled={savingActivity}>
                  {savingActivity ? 'Saving...' : 'Record'}
                </Button>
              </div>
            </form>
          )}

          {loading && !detail ? (
            <div className="space-y-2">
              <div className="h-12 animate-pulse rounded-md bg-[var(--bg-elevated)]" />
              <div className="h-12 animate-pulse rounded-md bg-[var(--bg-elevated)]" />
            </div>
          ) : !detail || detail.activities.length === 0 ? (
            <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-3 text-[12px] text-[var(--text-muted)]">
              No activities logged for this asset yet.
            </div>
          ) : (
            <div className="space-y-2">
              {detail.activities.map((act) => (
                <div
                  key={act.id}
                  className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="outline" className="font-mono-data text-[10px]">
                      {act.activityType}
                    </Badge>
                    <span className="flex items-center gap-1 font-mono-data text-[10px] text-[var(--text-muted)]">
                      <Clock className="size-3" />
                      {formatDateShort(act.performedAt)}
                    </span>
                  </div>
                  <p className="text-[12px] leading-relaxed text-[var(--text-primary)]">
                    {act.description}
                  </p>
                  {act.performedByName && (
                    <div className="text-[11px] text-[var(--text-muted)]">
                      By {act.performedByName}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </motion.aside>
  );
}
