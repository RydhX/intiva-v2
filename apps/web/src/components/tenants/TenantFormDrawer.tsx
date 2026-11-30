import {
  LEGAL_ENTITY_TYPES,
  type LegalEntityType,
  type TenantListItem,
} from '@intiva/shared';
import { motion } from 'framer-motion';
import { AlertCircle, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { ApiClientError, api } from '@/lib/api';
import { ARCHITECTURAL_TRANSITION } from '@/lib/utils';

interface TenantFormDrawerProps {
  mode: 'create' | 'edit';
  tenant?: TenantListItem | null;
  onClose: () => void;
  onSaved: () => void;
}

export function TenantFormDrawer({ mode, tenant, onClose, onSaved }: TenantFormDrawerProps) {
  const [name, setName] = useState(tenant?.name ?? '');
  const [legalEntityType, setLegalEntityType] = useState<string>(tenant?.legalEntityType ?? 'PT');
  const [picName, setPicName] = useState(tenant?.picName ?? '');
  const [picEmail, setPicEmail] = useState(tenant?.picEmail ?? '');
  const [picPhone, setPicPhone] = useState(tenant?.picPhone ?? '');
  const [npwp, setNpwp] = useState(tenant?.npwp ?? '');
  const [address, setAddress] = useState(tenant?.address ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const payload = {
        name: name.trim(),
        legalEntityType: (legalEntityType || null) as LegalEntityType | null,
        picName: picName.trim(),
        picEmail: picEmail.trim(),
        picPhone: picPhone.trim(),
        npwp: npwp.trim() || null,
        address: address.trim() || null,
      };
      if (mode === 'create') {
        await api.createTenant(payload);
      } else if (tenant) {
        await api.updateTenant(tenant.id, payload);
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to save tenant profile');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-[var(--brand-primary)]/25 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <motion.aside
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={ARCHITECTURAL_TRANSITION}
        className="relative z-10 flex h-full w-full max-w-[460px] flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-md"
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-5">
          <div>
            <h2 className="type-section-header">
              {mode === 'create' ? 'Register Commercial Tenant' : 'Edit Tenant Profile'}
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              {mode === 'create' ? 'Add a new corporate or individual lessee' : tenant?.name}
            </p>
          </div>
          <Button variant="ghost" size="compactIcon" onClick={onClose} aria-label="Close drawer">
            <X className="size-4" />
          </Button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            {error && (
              <div className="flex items-start gap-2 rounded-md border border-[var(--brand-danger-border)] bg-[var(--brand-danger-surface)] p-3 text-[12px] text-[var(--brand-danger-text)]">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="type-micro-label block" htmlFor="tenant-name">
                Company / Tenant Legal Name *
              </label>
              <Input
                id="tenant-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. PT Mitra Solusi Nusantara"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="type-micro-label block" htmlFor="tenant-entity">
                  Legal Entity
                </label>
                <Select
                  id="tenant-entity"
                  value={legalEntityType}
                  onChange={(e) => setLegalEntityType(e.target.value)}
                >
                  <option value="">Unspecified</option>
                  {LEGAL_ENTITY_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="type-micro-label block" htmlFor="tenant-npwp">
                  NPWP (Tax ID)
                </label>
                <Input
                  id="tenant-npwp"
                  className="font-mono-data"
                  value={npwp}
                  onChange={(e) => setNpwp(e.target.value)}
                  placeholder="01.234.567.8-423.000"
                />
              </div>
            </div>

            <div className="border-t border-[var(--border-subtle)] pt-3 space-y-3">
              <div className="type-micro-label">Primary Contact (PIC)</div>

              <div className="space-y-1.5">
                <label className="type-micro-label block" htmlFor="tenant-pic-name">
                  PIC Full Name *
                </label>
                <Input
                  id="tenant-pic-name"
                  value={picName}
                  onChange={(e) => setPicName(e.target.value)}
                  placeholder="e.g. Rahmat Hidayat"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="type-micro-label block" htmlFor="tenant-pic-email">
                    PIC Email *
                  </label>
                  <Input
                    id="tenant-pic-email"
                    type="email"
                    value={picEmail}
                    onChange={(e) => setPicEmail(e.target.value)}
                    placeholder="pic@company.co.id"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="type-micro-label block" htmlFor="tenant-pic-phone">
                    PIC Phone *
                  </label>
                  <Input
                    id="tenant-pic-phone"
                    className="font-mono-data"
                    value={picPhone}
                    onChange={(e) => setPicPhone(e.target.value)}
                    placeholder="+62-812-0000-0000"
                    required
                  />
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="type-micro-label block" htmlFor="tenant-address">
                Registered Billing Address
              </label>
              <textarea
                id="tenant-address"
                rows={3}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Jl. Moch. Toha No. 77, Bandung 40253"
                className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-[var(--brand-accent)]"
              />
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-5 py-3">
            <Button type="button" variant="outline" size="compact" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="compact" disabled={submitting}>
              {submitting ? 'Saving...' : mode === 'create' ? 'Create Tenant' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </motion.aside>
    </div>
  );
}
