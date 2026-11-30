import {
  ASSET_CATEGORIES,
  ASSET_STATUSES,
  type AssetCategory,
  type AssetListItem,
  type AssetStatus,
  type LocationTreeNode,
} from '@intiva/shared';
import { motion } from 'framer-motion';
import { AlertCircle, X } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { ApiClientError, api } from '@/lib/api';
import { ARCHITECTURAL_TRANSITION } from '@/lib/utils';

interface AssetFormDrawerProps {
  mode: 'create' | 'edit';
  asset?: AssetListItem | null;
  locationsTree: LocationTreeNode[];
  onClose: () => void;
  onSaved: () => void;
}

interface FlatLocationOption {
  id: string;
  label: string;
  type: LocationTreeNode['type'];
}

function flattenLocations(tree: LocationTreeNode[]): FlatLocationOption[] {
  const options: FlatLocationOption[] = [];
  const walk = (nodes: LocationTreeNode[], prefix: string) => {
    for (const node of nodes) {
      const display = prefix ? `${prefix} › ${node.name} (${node.code})` : `${node.name} (${node.code})`;
      if (node.type === 'BUILDING' || node.type === 'FLOOR' || node.type === 'ZONE') {
        options.push({ id: node.id, label: display, type: node.type });
      }
      walk(node.children, node.type === 'SITE' ? '' : node.code);
    }
  };
  walk(tree, '');
  return options;
}

export function AssetFormDrawer({
  mode,
  asset,
  locationsTree,
  onClose,
  onSaved,
}: AssetFormDrawerProps) {
  const locationOptions = useMemo(() => flattenLocations(locationsTree), [locationsTree]);
  const defaultLocId =
    asset?.locationId ??
    locationOptions.find((l) => l.type === 'FLOOR')?.id ??
    locationOptions[0]?.id ??
    '';

  const existingSpecs = (asset?.specs ?? {}) as Record<string, unknown>;

  const [locationId, setLocationId] = useState(defaultLocId);
  const [code, setCode] = useState(asset?.code ?? '');
  const [name, setName] = useState(asset?.name ?? '');
  const [category, setCategory] = useState<AssetCategory>(asset?.category ?? 'SPACE');
  const [subType, setSubType] = useState(asset?.subType ?? '');
  const [status, setStatus] = useState<AssetStatus>(asset?.status ?? 'AVAILABLE');
  const [areaSqm, setAreaSqm] = useState(
    asset?.areaSqm !== null && asset?.areaSqm !== undefined ? String(asset.areaSqm) : '',
  );
  const [basePriceIdr, setBasePriceIdr] = useState(String(asset?.basePriceIdr ?? 0));

  // Category-specific typed specs
  const [ceilingHeightM, setCeilingHeightM] = useState(
    existingSpecs.ceilingHeightM !== undefined ? String(existingSpecs.ceilingHeightM) : '',
  );
  const [powerCapacityKva, setPowerCapacityKva] = useState(
    existingSpecs.powerCapacityKva !== undefined ? String(existingSpecs.powerCapacityKva) : '',
  );
  const [acZone, setAcZone] = useState(
    typeof existingSpecs.acZone === 'string' ? existingSpecs.acZone : '',
  );
  const [fiberReady, setFiberReady] = useState(Boolean(existingSpecs.fiberReady));

  const [manufacturer, setManufacturer] = useState(
    typeof existingSpecs.manufacturer === 'string' ? existingSpecs.manufacturer : '',
  );
  const [model, setModel] = useState(
    typeof existingSpecs.model === 'string' ? existingSpecs.model : '',
  );
  const [serialNumber, setSerialNumber] = useState(
    typeof existingSpecs.serialNumber === 'string' ? existingSpecs.serialNumber : '',
  );
  const [maintenanceIntervalDays, setMaintenanceIntervalDays] = useState(
    existingSpecs.maintenanceIntervalDays !== undefined
      ? String(existingSpecs.maintenanceIntervalDays)
      : '',
  );
  const [assetTag, setAssetTag] = useState(
    typeof existingSpecs.assetTag === 'string' ? existingSpecs.assetTag : '',
  );
  const [warrantyExpiry, setWarrantyExpiry] = useState(
    typeof existingSpecs.warrantyExpiry === 'string' ? existingSpecs.warrantyExpiry : '',
  );
  const [activityNote, setActivityNote] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const buildSpecsPayload = (): Record<string, unknown> => {
    const merged: Record<string, unknown> = { ...existingSpecs };
    if (category === 'SPACE') {
      if (ceilingHeightM.trim()) merged.ceilingHeightM = Number(ceilingHeightM);
      else delete merged.ceilingHeightM;
      if (powerCapacityKva.trim()) merged.powerCapacityKva = Number(powerCapacityKva);
      else delete merged.powerCapacityKva;
      if (acZone.trim()) merged.acZone = acZone.trim();
      else delete merged.acZone;
      merged.fiberReady = fiberReady;
    } else if (category === 'FACILITY') {
      if (manufacturer.trim()) merged.manufacturer = manufacturer.trim();
      if (model.trim()) merged.model = model.trim();
      if (serialNumber.trim()) merged.serialNumber = serialNumber.trim();
      if (maintenanceIntervalDays.trim()) {
        merged.maintenanceIntervalDays = Math.round(Number(maintenanceIntervalDays));
      }
    } else {
      if (manufacturer.trim()) merged.manufacturer = manufacturer.trim();
      if (model.trim()) merged.model = model.trim();
      if (serialNumber.trim()) merged.serialNumber = serialNumber.trim();
      if (assetTag.trim()) merged.assetTag = assetTag.trim();
      if (warrantyExpiry.trim()) merged.warrantyExpiry = warrantyExpiry.trim();
    }
    return merged;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    const parsedArea = areaSqm.trim() === '' ? null : Number(areaSqm);
    const parsedPrice = Math.max(0, Math.round(Number(basePriceIdr) || 0));
    const specs = buildSpecsPayload();

    try {
      if (mode === 'create') {
        await api.createAsset({
          locationId,
          code: code.trim().toUpperCase(),
          name: name.trim(),
          category,
          subType: subType.trim() || null,
          status,
          areaSqm: parsedArea,
          basePriceIdr: parsedPrice,
          specs,
        });
      } else if (asset) {
        await api.updateAsset(asset.id, {
          locationId,
          code: code.trim().toUpperCase(),
          name: name.trim(),
          category,
          subType: subType.trim() || null,
          status,
          areaSqm: parsedArea,
          basePriceIdr: parsedPrice,
          specs,
          ...(activityNote.trim() ? { activityNote: activityNote.trim() } : {}),
        });
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to save asset');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'create' ? 'Create Asset' : 'Edit Asset'}
      className="fixed inset-0 z-50 flex justify-end bg-[var(--brand-primary)]/25 backdrop-blur-[1px]"
    >
      <div className="fixed inset-0" onClick={onClose} />
      <motion.div
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={ARCHITECTURAL_TRANSITION}
        className="relative z-10 flex h-full w-full max-w-[460px] flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-md"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
          <div>
            <p className="type-micro-label">
              {mode === 'create' ? 'Asset Registration' : 'Asset Record Update'}
            </p>
            <h2 className="mt-0.5 text-[16px] font-semibold tracking-[-0.01em]">
              {mode === 'create' ? 'Register New Asset' : `Edit ${asset?.code}`}
            </h2>
          </div>
          <Button variant="ghost" size="compactIcon" onClick={onClose} aria-label="Close drawer">
            <X className="size-4" />
          </Button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {error && (
              <div className="flex items-start gap-2 rounded-md border border-[var(--brand-danger-border)] bg-[var(--brand-danger-surface)] px-3 py-2 text-[12px] text-[var(--brand-danger-text)]">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="type-micro-label mb-1 block">Asset Code</label>
                <Input
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="GKP-L2-05"
                  className="font-mono-data uppercase"
                  required
                />
              </div>
              <div>
                <label className="type-micro-label mb-1 block">Category</label>
                <Select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as AssetCategory)}
                >
                  {ASSET_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div>
              <label className="type-micro-label mb-1 block">Asset Name</label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Suite Kantor 205 / Chiller Unit..."
                required
              />
            </div>

            <div>
              <label className="type-micro-label mb-1 block">Spatial Location</label>
              <Select
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                required
              >
                {locationOptions.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="type-micro-label mb-1 block">Sub-Type</label>
                <Input
                  value={subType}
                  onChange={(e) => setSubType(e.target.value.toUpperCase())}
                  placeholder={
                    category === 'SPACE'
                      ? 'OFFICE / RETAIL'
                      : category === 'FACILITY'
                        ? 'HVAC / GENERATOR'
                        : 'UPS / SERVER'
                  }
                />
              </div>
              <div>
                <label className="type-micro-label mb-1 block">Operational Status</label>
                <Select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as AssetStatus)}
                >
                  {ASSET_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="type-micro-label mb-1 block">Area (m²)</label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={areaSqm}
                  onChange={(e) => setAreaSqm(e.target.value)}
                  placeholder="Optional for non-space"
                  className="font-mono-data"
                />
              </div>
              <div>
                <label className="type-micro-label mb-1 block">Base Rate (IDR / Mo)</label>
                <Input
                  type="number"
                  step="100000"
                  min="0"
                  value={basePriceIdr}
                  onChange={(e) => setBasePriceIdr(e.target.value)}
                  className="font-mono-data"
                />
              </div>
            </div>

            {/* Category-Specific Typed Specs */}
            <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
              <div className="type-micro-label">
                {category} Technical Specs (JSONB)
              </div>

              {category === 'SPACE' && (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                        Ceiling Height (m)
                      </label>
                      <Input
                        type="number"
                        step="0.1"
                        value={ceilingHeightM}
                        onChange={(e) => setCeilingHeightM(e.target.value)}
                        placeholder="3.2"
                        className="font-mono-data"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                        Power Capacity (kVA)
                      </label>
                      <Input
                        type="number"
                        step="0.5"
                        value={powerCapacityKva}
                        onChange={(e) => setPowerCapacityKva(e.target.value)}
                        placeholder="16.5"
                        className="font-mono-data"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 items-center">
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                        AC Zone
                      </label>
                      <Input
                        value={acZone}
                        onChange={(e) => setAcZone(e.target.value)}
                        placeholder="Z-L2-SW"
                        className="font-mono-data"
                      />
                    </div>
                    <label className="mt-4 flex items-center gap-2 text-[12px] text-[var(--text-primary)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={fiberReady}
                        onChange={(e) => setFiberReady(e.target.checked)}
                        className="size-4 rounded border-[var(--border-strong)]"
                      />
                      Fiber Optic Ready
                    </label>
                  </div>
                </>
              )}

              {category === 'FACILITY' && (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                        Manufacturer
                      </label>
                      <Input
                        value={manufacturer}
                        onChange={(e) => setManufacturer(e.target.value)}
                        placeholder="York / Daikin / Caterpillar"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                        Model
                      </label>
                      <Input
                        value={model}
                        onChange={(e) => setModel(e.target.value)}
                        placeholder="YVAA-0250"
                        className="font-mono-data"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                        Serial Number
                      </label>
                      <Input
                        value={serialNumber}
                        onChange={(e) => setSerialNumber(e.target.value)}
                        className="font-mono-data"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                        Service Interval (Days)
                      </label>
                      <Input
                        type="number"
                        value={maintenanceIntervalDays}
                        onChange={(e) => setMaintenanceIntervalDays(e.target.value)}
                        placeholder="90"
                        className="font-mono-data"
                      />
                    </div>
                  </div>
                </>
              )}

              {category === 'EQUIPMENT' && (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                        Manufacturer
                      </label>
                      <Input
                        value={manufacturer}
                        onChange={(e) => setManufacturer(e.target.value)}
                        placeholder="APC / Cisco / Bosch"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                        Model
                      </label>
                      <Input
                        value={model}
                        onChange={(e) => setModel(e.target.value)}
                        className="font-mono-data"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                        Asset Tag
                      </label>
                      <Input
                        value={assetTag}
                        onChange={(e) => setAssetTag(e.target.value)}
                        placeholder="EQ-2026-001"
                        className="font-mono-data"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                        Warranty Expiry
                      </label>
                      <Input
                        type="date"
                        value={warrantyExpiry}
                        onChange={(e) => setWarrantyExpiry(e.target.value)}
                        className="font-mono-data"
                      />
                    </div>
                  </div>
                </>
              )}
            </div>

            {mode === 'edit' && asset && status !== asset.status && (
              <div>
                <label className="type-micro-label mb-1 block">
                  Status Change Reason (Logged to Activity History)
                </label>
                <Input
                  value={activityNote}
                  onChange={(e) => setActivityNote(e.target.value)}
                  placeholder="Optional note explaining status transition..."
                />
              </div>
            )}
          </div>

          {/* Sticky Footer */}
          <div className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting
                ? 'Saving...'
                : mode === 'create'
                  ? 'Register Asset'
                  : 'Save Changes'}
            </Button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}
