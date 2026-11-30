import {
  type AssetListItem,
  type ContractDetailResponse,
  PAYMENT_SCHEMES,
  type PaymentScheme,
  type TenantListItem,
  computeInstallmentSchedule,
  formatAreaSqm,
  formatDateShort,
  formatIdr,
} from '@intiva/shared';
import { motion } from 'framer-motion';
import { AlertCircle, Calendar, Check, Search, X } from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/status-badge';
import { ApiClientError, api } from '@/lib/api';
import { ARCHITECTURAL_TRANSITION } from '@/lib/utils';

interface ContractFormDrawerProps {
  mode: 'create' | 'edit';
  contract?: ContractDetailResponse | null;
  initialAssetIds?: string[];
  onClose: () => void;
  onSaved: () => void;
}

function defaultIsoOffset(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function generateDefaultContractNumber(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const suffix = String(Math.floor(100 + Math.random() * 900));
  return `CTR/GKP-BDG/${y}/${suffix}`;
}

export function ContractFormDrawer({
  mode,
  contract,
  initialAssetIds,
  onClose,
  onSaved,
}: ContractFormDrawerProps) {
  const [tenants, setTenants] = useState<TenantListItem[]>([]);
  const [availableRooms, setAvailableRooms] = useState<AssetListItem[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(true);
  const [roomSearch, setRoomSearch] = useState('');
  const didApplyInitialAssetsRef = useRef(false);
  const initialAssetSet = useMemo(() => new Set(initialAssetIds ?? []), [initialAssetIds]);

  const [contractNumber, setContractNumber] = useState(
    contract?.contractNumber ?? generateDefaultContractNumber(),
  );
  const [tenantId, setTenantId] = useState(contract?.tenantId ?? '');
  const [startDate, setStartDate] = useState(contract?.startDate ?? defaultIsoOffset(0));
  const [endDate, setEndDate] = useState(contract?.endDate ?? defaultIsoOffset(365));
  const [scheme, setScheme] = useState<PaymentScheme>(contract?.scheme ?? 'TERMIN');
  const [installmentCount, setInstallmentCount] = useState(
    contract?.installmentCount ?? (contract?.scheme === 'LUNAS' ? 1 : 4),
  );
  const [dpPercentage, setDpPercentage] = useState(contract?.dpPercentage ?? 0);
  const [utilitiesIncluded, setUtilitiesIncluded] = useState(
    contract?.utilitiesIncluded ?? false,
  );
  const [notes, setNotes] = useState(contract?.notes ?? '');

  // Selected rooms map: assetId -> agreedPriceIdr
  const [selectedMap, setSelectedMap] = useState<Record<string, number>>(() => {
    if (!contract) return {};
    const initial: Record<string, number> = {};
    for (const a of contract.assets) {
      initial[a.assetId] = a.agreedPriceIdr;
    }
    return initial;
  });

  const [totalValueIdr, setTotalValueIdr] = useState(contract?.totalValueIdr ?? 0);
  const [manualTotalOverride, setManualTotalOverride] = useState(Boolean(contract));

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadRefs = async () => {
      setLoadingRefs(true);
      try {
        const [tenantsRes, assetsRes] = await Promise.all([
          api.listTenants({ pageSize: 200 }),
          api.listAssets({ category: 'SPACE', status: 'AVAILABLE', pageSize: 200 }),
        ]);
        if (!active) return;
        setTenants(tenantsRes.items);
        setAvailableRooms(assetsRes.items);
        if (!contract && tenantsRes.items[0] && !tenantId) {
          setTenantId(tenantsRes.items[0].id);
        }
        if (
          mode === 'create' &&
          !contract &&
          !didApplyInitialAssetsRef.current &&
          initialAssetIds &&
          initialAssetIds.length > 0
        ) {
          didApplyInitialAssetsRef.current = true;
          const byId = new Map(assetsRes.items.map((a) => [a.id, a]));
          const preselected: Record<string, number> = {};
          for (const id of initialAssetIds) {
            const matched = byId.get(id);
            if (matched) {
              preselected[matched.id] = Math.max(0, Math.round(matched.basePriceIdr * 12));
            }
          }
          if (Object.keys(preselected).length > 0) {
            setSelectedMap(preselected);
          }
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof ApiClientError ? err.message : 'Failed to load tenants and rooms',
          );
        }
      } finally {
        if (active) setLoadingRefs(false);
      }
    };
    void loadRefs();
    return () => {
      active = false;
    };
  }, [contract]);

  // Combine available rooms with any already-attached rooms in edit mode
  const selectableRooms = useMemo(() => {
    const byId = new Map<string, { id: string; code: string; name: string; locationLabel: string; areaSqm: number | null; basePriceIdr: number }>();
    for (const r of availableRooms) {
      byId.set(r.id, {
        id: r.id,
        code: r.code,
        name: r.name,
        locationLabel: r.buildingCode ? `${r.buildingCode} · ${r.locationName}` : r.locationName,
        areaSqm: r.areaSqm,
        basePriceIdr: r.basePriceIdr,
      });
    }
    if (contract) {
      for (const a of contract.assets) {
        if (!byId.has(a.assetId)) {
          byId.set(a.assetId, {
            id: a.assetId,
            code: a.code,
            name: a.name,
            locationLabel: a.buildingCode ? `${a.buildingCode} · ${a.locationName}` : a.locationName,
            areaSqm: a.areaSqm,
            basePriceIdr: a.agreedPriceIdr,
          });
        }
      }
    }
    const all = Array.from(byId.values()).sort((a, b) => {
      const aInitial = initialAssetSet.has(a.id) ? 1 : 0;
      const bInitial = initialAssetSet.has(b.id) ? 1 : 0;
      if (aInitial !== bInitial) return bInitial - aInitial;
      return a.code.localeCompare(b.code);
    });
    const q = roomSearch.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (r) =>
        r.code.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.locationLabel.toLowerCase().includes(q),
    );
  }, [availableRooms, contract, initialAssetSet, roomSearch]);

  const selectedIds = Object.keys(selectedMap);
  const sumOfSelectedPrices = useMemo(
    () => Object.values(selectedMap).reduce((sum, v) => sum + (Number.isFinite(v) ? v : 0), 0),
    [selectedMap],
  );

  useEffect(() => {
    if (!manualTotalOverride) {
      setTotalValueIdr(sumOfSelectedPrices);
    }
  }, [sumOfSelectedPrices, manualTotalOverride]);

  const handleSchemeChange = (next: PaymentScheme) => {
    setScheme(next);
    if (next === 'LUNAS') {
      setInstallmentCount(1);
      setDpPercentage(0);
    } else if (next === 'TERMIN') {
      setInstallmentCount((prev) => (prev < 2 ? 4 : prev));
      setDpPercentage(0);
    } else if (next === 'DP') {
      setInstallmentCount((prev) => (prev < 1 ? 3 : prev));
      setDpPercentage((prev) => (prev <= 0 || prev >= 100 ? 30 : prev));
    }
  };

  const toggleRoom = (roomId: string, suggestedAnnualPrice: number) => {
    setSelectedMap((prev) => {
      const next = { ...prev };
      if (roomId in next) {
        delete next[roomId];
      } else {
        // Default agreed lease value = 12x base monthly rate (or basePriceIdr if already annual)
        next[roomId] = Math.max(0, Math.round(suggestedAnnualPrice * 12));
      }
      return next;
    });
  };

  const updateRoomPrice = (roomId: string, val: string) => {
    const parsed = Math.max(0, Math.round(Number(val) || 0));
    setSelectedMap((prev) => ({ ...prev, [roomId]: parsed }));
  };

  // Live preview using the exact same @intiva/shared calculator as backend activation
  const schedulePreview = useMemo(() => {
    if (totalValueIdr <= 0 || !startDate || !endDate || endDate < startDate) {
      return { items: [], error: null as string | null };
    }
    try {
      const items = computeInstallmentSchedule({
        totalValueIdr,
        scheme,
        installmentCount,
        dpPercentage,
        startDate,
        endDate,
        contractNumber: contractNumber.trim() || undefined,
      });
      return { items, error: null as string | null };
    } catch (err) {
      return {
        items: [],
        error: err instanceof Error ? err.message : 'Invalid payment scheme parameters',
      };
    }
  }, [totalValueIdr, scheme, installmentCount, dpPercentage, startDate, endDate, contractNumber]);

  const scheduleSum = useMemo(
    () => schedulePreview.items.reduce((s, it) => s + it.totalIdr, 0),
    [schedulePreview.items],
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (selectedIds.length === 0) {
      setError('Select at least one AVAILABLE room/space to allocate.');
      return;
    }
    if (!tenantId) {
      setError('Select a tenant for this lease contract.');
      return;
    }

    setSubmitting(true);
    try {
      const assetsPayload = selectedIds.map((assetId) => ({
        assetId,
        agreedPriceIdr: selectedMap[assetId] ?? 0,
      }));

      const payload = {
        contractNumber: contractNumber.trim(),
        tenantId,
        startDate,
        endDate,
        totalValueIdr: Math.round(totalValueIdr),
        scheme,
        installmentCount,
        dpPercentage: scheme === 'DP' ? dpPercentage : 0,
        utilitiesIncluded,
        status: 'DRAFT' as const,
        notes: notes.trim() || null,
        assets: assetsPayload,
      };

      if (mode === 'create') {
        await api.createContract(payload);
      } else if (contract) {
        await api.updateContract(contract.id, payload);
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to save contract');
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end p-3">
      <div
        className="fixed inset-0 bg-[#0E0F12]/28 backdrop-blur-[3px]"
        onClick={onClose}
      />
      <motion.aside
        data-testid="contract-form-drawer"
        initial={{ x: '104%' }}
        animate={{ x: 0 }}
        exit={{ x: '104%' }}
        transition={ARCHITECTURAL_TRANSITION}
        className="relative z-10 flex h-full w-full max-w-[600px] flex-col overflow-hidden rounded-[20px] border border-black/[0.08] bg-white/95 shadow-[0_24px_70px_rgba(14,15,18,0.20)] backdrop-blur-2xl"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-black/[0.06] p-6">
          <div>
            <h2 className="type-section-header">
              {mode === 'create' ? 'Create Draft Lease Contract' : `Edit Draft · ${contract?.contractNumber}`}
            </h2>
            <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              Draft contracts reserve zero locks until activated via transactional row lock.
            </p>
          </div>
          <Button variant="outline" size="compactIcon" onClick={onClose} aria-label="Close drawer">
            <X className="size-4" />
          </Button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 space-y-6 overflow-y-auto p-6">
            {error && (
              <div className="flex items-start gap-2 rounded-md border border-[var(--brand-danger-border)] bg-[var(--brand-danger-surface)] p-3 text-[12px] text-[var(--brand-danger-text)]">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Contract Number & Tenant */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="type-micro-label block" htmlFor="ctr-number">
                  Contract Number *
                </label>
                <Input
                  id="ctr-number"
                  className="font-mono-data"
                  value={contractNumber}
                  onChange={(e) => setContractNumber(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="type-micro-label block" htmlFor="ctr-tenant">
                  Commercial Tenant *
                </label>
                <Select
                  id="ctr-tenant"
                  value={tenantId}
                  onChange={(e) => setTenantId(e.target.value)}
                  disabled={loadingRefs}
                  required
                >
                  <option value="">Select tenant...</option>
                  {tenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            {/* Lease Dates */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="type-micro-label block" htmlFor="ctr-start">
                  Start Date *
                </label>
                <Input
                  id="ctr-start"
                  type="date"
                  className="font-mono-data"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="type-micro-label block" htmlFor="ctr-end">
                  End Date *
                </label>
                <Input
                  id="ctr-end"
                  type="date"
                  className="font-mono-data"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  required
                />
              </div>
            </div>

            {/* Multi-Room Selector (Only AVAILABLE rooms) */}
            <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="type-micro-label">Allocate Available Rooms *</div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Showing only AVAILABLE spaces ({selectableRooms.length} available)
                  </p>
                </div>
                <Badge variant="accent" className="font-mono-data" data-testid="selected-rooms-badge">
                  {selectedIds.length} selected
                </Badge>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                <Input
                  value={roomSearch}
                  onChange={(e) => setRoomSearch(e.target.value)}
                  placeholder="Filter available rooms by code or floor..."
                  className="h-8 pl-8 text-[12px]"
                />
              </div>

              <div className="max-h-48 divide-y divide-[var(--border-subtle)] overflow-y-auto rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                {loadingRefs ? (
                  <div className="p-4 text-center text-[12px] text-[var(--text-muted)]">
                    Loading available spaces...
                  </div>
                ) : selectableRooms.length === 0 ? (
                  <div className="p-4 text-center text-[12px] text-[var(--text-muted)]">
                    No AVAILABLE rooms match this search.
                  </div>
                ) : (
                  selectableRooms.map((room) => {
                    const isSelected = room.id in selectedMap;
                    return (
                      <div
                        key={room.id}
                        className={`flex items-center justify-between gap-3 px-3 py-2 text-[12px] transition-colors ${
                          isSelected ? 'bg-[var(--status-occupied-bg)]/50' : 'hover:bg-[var(--bg-elevated)]/60'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleRoom(room.id, room.basePriceIdr)}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                        >
                          <span
                            className={`flex size-4 shrink-0 items-center justify-center rounded border ${
                              isSelected
                                ? 'border-[var(--brand-accent)] bg-[var(--brand-accent)] text-[var(--bg-surface)]'
                                : 'border-[var(--border-strong)] bg-[var(--bg-surface)]'
                            }`}
                          >
                            {isSelected && <Check className="size-3" />}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono-data font-medium text-[var(--text-primary)]">
                                {room.code}
                              </span>
                              <span className="truncate text-[var(--text-secondary)]">
                                {room.locationLabel}
                              </span>
                            </div>
                            <div className="font-mono-data text-[11px] text-[var(--text-muted)]">
                              {formatAreaSqm(room.areaSqm)} · Base {formatIdr(room.basePriceIdr)}/mo
                            </div>
                          </div>
                        </button>

                        {isSelected && (
                          <div className="w-36 shrink-0">
                            <Input
                              type="number"
                              min={0}
                              step={100000}
                              value={selectedMap[room.id] ?? 0}
                              onChange={(e) => updateRoomPrice(room.id, e.target.value)}
                              className="h-7 font-mono-data text-right text-[11px]"
                              aria-label={`Agreed price for ${room.code}`}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Payment Scheme & Value */}
            <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] p-3.5">
              <div className="flex items-center justify-between">
                <div className="type-micro-label">Payment Scheme &amp; Valuation</div>
                <button
                  type="button"
                  onClick={() => {
                    setManualTotalOverride(false);
                    setTotalValueIdr(sumOfSelectedPrices);
                  }}
                  className="font-mono-data text-[11px] text-[var(--brand-accent)] hover:underline"
                >
                  Sync from rooms ({formatIdr(sumOfSelectedPrices)})
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="type-micro-label block" htmlFor="ctr-total">
                    Total Contract Value (IDR) *
                  </label>
                  <Input
                    id="ctr-total"
                    type="number"
                    min={0}
                    step={1}
                    className="font-mono-data"
                    value={totalValueIdr}
                    onChange={(e) => {
                      setManualTotalOverride(true);
                      setTotalValueIdr(Math.max(0, Math.round(Number(e.target.value) || 0)));
                    }}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="type-micro-label block" htmlFor="ctr-scheme">
                    Payment Scheme *
                  </label>
                  <Select
                    id="ctr-scheme"
                    value={scheme}
                    onChange={(e) => handleSchemeChange(e.target.value as PaymentScheme)}
                  >
                    {PAYMENT_SCHEMES.map((s) => (
                      <option key={s} value={s}>
                        {s === 'LUNAS'
                          ? 'LUNAS (Single Full Payment)'
                          : s === 'TERMIN'
                            ? 'TERMIN (Multi-Installment)'
                            : 'DP (Down Payment + Installments)'}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="type-micro-label block" htmlFor="ctr-installments">
                    {scheme === 'DP' ? 'Remaining Installments (1–24)' : 'Installment Count'}
                  </label>
                  <Input
                    id="ctr-installments"
                    type="number"
                    className="font-mono-data"
                    min={scheme === 'TERMIN' ? 2 : 1}
                    max={scheme === 'LUNAS' ? 1 : 24}
                    disabled={scheme === 'LUNAS'}
                    value={installmentCount}
                    onChange={(e) => setInstallmentCount(Number(e.target.value) || 1)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="type-micro-label block" htmlFor="ctr-dp">
                    DP Percentage (%)
                  </label>
                  <Input
                    id="ctr-dp"
                    type="number"
                    step="0.5"
                    min={scheme === 'DP' ? 1 : 0}
                    max={scheme === 'DP' ? 99 : 0}
                    disabled={scheme !== 'DP'}
                    className="font-mono-data"
                    value={dpPercentage}
                    onChange={(e) => setDpPercentage(Number(e.target.value) || 0)}
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={utilitiesIncluded}
                  onChange={(e) => setUtilitiesIncluded(e.target.checked)}
                  className="rounded border-[var(--border-strong)]"
                />
                Include utilities (electricity, water, HVAC) in lease value
              </label>
            </div>

            {/* Live Installment Schedule Preview */}
            <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Calendar className="size-3.5 text-[var(--brand-accent)]" />
                  <span className="type-micro-label">Live Auto-Invoice Schedule Preview</span>
                </div>
                <span className="font-mono-data text-[11px] font-medium text-[var(--status-available-text)]">
                  Sum: {formatIdr(scheduleSum)}
                </span>
              </div>

              {schedulePreview.error ? (
                <div className="text-[12px] text-[var(--brand-danger-text)]">
                  {schedulePreview.error}
                </div>
              ) : schedulePreview.items.length === 0 ? (
                <div className="text-[12px] text-[var(--text-muted)]">
                  Enter a positive contract value and valid lease dates to preview exact IDR installments.
                </div>
              ) : (
                <div className="max-h-44 overflow-y-auto rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                  <table className="w-full border-collapse text-left text-[12px]">
                    <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                      <tr>
                        <th className="px-2.5 py-1.5 type-micro-label">#</th>
                        <th className="px-2.5 py-1.5 type-micro-label">Milestone</th>
                        <th className="px-2.5 py-1.5 type-micro-label">Due Date</th>
                        <th className="px-2.5 py-1.5 text-right type-micro-label">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {schedulePreview.items.map((item) => (
                        <tr key={item.installmentNo}>
                          <td className="px-2.5 py-1.5 font-mono-data text-[var(--text-muted)]">
                            {item.installmentNo}
                          </td>
                          <td className="px-2.5 py-1.5 text-[var(--text-primary)]">
                            {item.label}
                          </td>
                          <td className="px-2.5 py-1.5 font-mono-data text-[var(--text-secondary)]">
                            {formatDateShort(item.dueDate)}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono-data font-medium">
                            {formatIdr(item.totalIdr)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Notes */}
            <div className="space-y-1.5">
              <label className="type-micro-label block" htmlFor="ctr-notes">
                Contract Notes &amp; Special Terms
              </label>
              <textarea
                id="ctr-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Handover conditions, fit-out grace period, or special provisions..."
                className="w-full rounded-[16px] border border-black/[0.12] bg-white px-4 py-3 text-[14px] text-[var(--ink)] placeholder:text-[var(--text-muted)]"
              />
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-black/[0.06] bg-white/90 px-6 py-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting
                ? 'Saving...'
                : mode === 'create'
                  ? 'Create Draft Contract'
                  : 'Save Draft Changes'}
            </Button>
          </div>
        </form>
      </motion.aside>
    </div>,
    document.body,
  );
}
