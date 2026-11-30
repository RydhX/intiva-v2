import {
  type ContractDetailResponse,
  formatAreaSqm,
  formatDateShort,
  formatIdr,
} from '@intiva/shared';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Pencil,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge, CommercialStatusBadge, StatusBadge } from '@/components/ui/status-badge';
import { useAuth } from '@/contexts/AuthContext';
import { ApiClientError, api } from '@/lib/api';
import { ARCHITECTURAL_TRANSITION } from '@/lib/utils';

interface ContractDetailDrawerProps {
  contractId: string;
  onClose: () => void;
  onUpdated: () => void;
  onEditDraft: (contract: ContractDetailResponse) => void;
}

export function ContractDetailDrawer({
  contractId,
  onClose,
  onUpdated,
  onEditDraft,
}: ContractDetailDrawerProps) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  const [contract, setContract] = useState<ContractDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [showTerminateBox, setShowTerminateBox] = useState(false);
  const [terminateReason, setTerminateReason] = useState('');

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getContract(contractId);
      setContract(res.contract);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load contract details');
    } finally {
      setLoading(false);
    }
  }, [contractId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleActivate = async () => {
    if (!contract) return;
    setActionBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.activateContract(contract.id);
      setContract(res.contract);
      setFeedback(
        `Contract activated — locked ${res.contract.assets.length} unit(s) and generated ${res.generatedInvoiceCount} invoice(s).`,
      );
      onUpdated();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Activation failed');
    } finally {
      setActionBusy(false);
    }
  };

  const handleTerminate = async (complete = false) => {
    if (!contract) return;
    setActionBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.terminateContract(contract.id, {
        reason: terminateReason.trim() || undefined,
        complete,
      });
      setContract(res.contract);
      setShowTerminateBox(false);
      setTerminateReason('');
      setFeedback(
        `Contract marked ${res.contract.status} and allocated rooms released back to AVAILABLE.`,
      );
      onUpdated();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Termination failed');
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end p-3">
      <div
        className="fixed inset-0 bg-[#0E0F12]/28 backdrop-blur-[3px]"
        onClick={onClose}
      />
      <motion.aside
        initial={{ x: '104%' }}
        animate={{ x: 0 }}
        exit={{ x: '104%' }}
        transition={ARCHITECTURAL_TRANSITION}
        className="relative z-10 flex h-full w-full max-w-[540px] flex-col overflow-hidden rounded-[20px] border border-black/[0.08] bg-white/95 shadow-[0_24px_70px_rgba(14,15,18,0.20)] backdrop-blur-2xl"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-black/[0.06] p-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="type-section-header font-mono-data truncate">
                {contract?.contractNumber ?? 'Contract Details'}
              </h2>
              {contract && (
                <CommercialStatusBadge
                  status={contract.isExpiringSoon ? 'EXPIRING_SOON' : contract.status}
                />
              )}
            </div>
            {contract && (
              <p className="mt-0.5 truncate text-[12px] text-[var(--text-muted)]">
                {contract.tenant.name}
              </p>
            )}
          </div>
          <Button variant="outline" size="compactIcon" onClick={onClose} aria-label="Close drawer">
            <X className="size-4" />
          </Button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-6">
          {error && (
            <div className="flex items-start gap-2 rounded-md border border-[var(--brand-danger-border)] bg-[var(--brand-danger-surface)] p-3 text-[12px] text-[var(--brand-danger-text)]">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {feedback && (
            <div className="flex items-start gap-2 rounded-md border border-[var(--status-available-border)] bg-[var(--status-available-bg)] p-3 text-[12px] text-[var(--status-available-text)]">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
              <span>{feedback}</span>
            </div>
          )}

          {loading || !contract ? (
            <div className="py-12 text-center text-[13px] text-[var(--text-muted)]">
              Loading contract record...
            </div>
          ) : (
            <>
              {/* Commercial Summary Grid */}
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                  <div className="type-micro-label">Contract Value</div>
                  <div className="font-mono-data mt-1 text-[16px] font-semibold">
                    {formatIdr(contract.totalValueIdr)}
                  </div>
                  <div className="font-mono-data mt-0.5 text-[11px] text-[var(--text-muted)]">
                    {contract.scheme}
                    {contract.scheme === 'DP'
                      ? ` (${contract.dpPercentage}% + ${contract.installmentCount}x)`
                      : contract.scheme === 'TERMIN'
                        ? ` (${contract.installmentCount} installments)`
                        : ' (1x full)'}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                  <div className="type-micro-label">Lease Period</div>
                  <div className="font-mono-data mt-1 text-[13px] font-medium">
                    {formatDateShort(contract.startDate)}
                  </div>
                  <div className="font-mono-data text-[12px] text-[var(--text-secondary)]">
                    to {formatDateShort(contract.endDate)}
                  </div>
                  <div className="font-mono-data mt-0.5 text-[11px] text-[var(--text-muted)]">
                    {contract.daysUntilExpiry >= 0
                      ? `${contract.daysUntilExpiry} days remaining`
                      : `${Math.abs(contract.daysUntilExpiry)} days elapsed`}
                  </div>
                </div>
              </div>

              {/* Tenant Card */}
              <div className="rounded-lg border border-[var(--border-subtle)] p-3.5 text-[12px]">
                <div className="flex items-center justify-between">
                  <span className="type-micro-label">Lessee Information</span>
                  <Link
                    to={`/tenants/${contract.tenantId}`}
                    className="text-[11px] font-medium text-[var(--brand-accent)] hover:underline"
                  >
                    Open Tenant Profile →
                  </Link>
                </div>
                <div className="mt-1.5 font-semibold text-[var(--text-primary)]">
                  {contract.tenant.name}
                </div>
                <div className="mt-0.5 text-[var(--text-secondary)]">
                  PIC: {contract.tenant.picName} · {contract.tenant.picEmail} ·{' '}
                  <span className="font-mono-data">{contract.tenant.picPhone}</span>
                </div>
              </div>

              {/* Allocated Rooms */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="type-micro-label">
                    Allocated Spaces ({contract.assets.length})
                  </span>
                  <span className="font-mono-data text-[11px] text-[var(--text-muted)]">
                    Total: {formatAreaSqm(contract.totalAreaSqm)}
                  </span>
                </div>
                <div className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)]">
                  {contract.assets.map((asset) => (
                    <div
                      key={asset.assetId}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-[12px]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono-data font-medium">{asset.code}</span>
                          <StatusBadge status={asset.status} />
                          {asset.isActiveAllocation && (
                            <Badge variant="accent" className="font-mono-data text-[10px]">
                              LOCKED
                            </Badge>
                          )}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {asset.buildingCode ? `${asset.buildingCode} · ` : ''}
                          {asset.locationName} · {formatAreaSqm(asset.areaSqm)}
                        </div>
                      </div>
                      <div className="font-mono-data shrink-0 font-medium">
                        {formatIdr(asset.agreedPriceIdr)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Linked Invoices */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="type-micro-label">
                    Generated Invoices ({contract.invoices.length})
                  </span>
                  <span className="font-mono-data text-[11px] text-[var(--text-muted)]">
                    Paid {formatIdr(contract.paidTotalIdr)} / {formatIdr(contract.invoicedTotalIdr)}
                  </span>
                </div>
                {contract.invoices.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[var(--border-strong)] p-4 text-center text-[12px] text-[var(--text-muted)]">
                    Installment invoices will be auto-generated when this contract is activated.
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)]">
                    {contract.invoices.map((inv) => (
                      <div
                        key={inv.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-[12px]"
                      >
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono-data font-medium">{inv.invoiceNumber}</span>
                            <CommercialStatusBadge status={inv.effectiveStatus} />
                          </div>
                          <div className="font-mono-data text-[11px] text-[var(--text-muted)]">
                            #{inv.installmentNo} · Due {formatDateShort(inv.dueDate)}
                          </div>
                        </div>
                        <div className="text-right font-mono-data">
                          <div className="font-medium">{formatIdr(inv.totalIdr)}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            Paid {formatIdr(inv.paidIdr)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {contract.notes && (
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-[12px]">
                  <div className="type-micro-label mb-1">Notes</div>
                  <p className="whitespace-pre-wrap text-[var(--text-secondary)]">
                    {contract.notes}
                  </p>
                </div>
              )}

              {/* Termination Confirmation Box */}
              {isAdmin && contract.status === 'ACTIVE' && showTerminateBox && (
                <div className="space-y-3 rounded-lg border border-[var(--brand-danger-border)] bg-[var(--brand-danger-surface)] p-3.5">
                  <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--brand-danger-text)]">
                    <ShieldAlert className="size-4" />
                    Release Allocated Units &amp; Close Contract
                  </div>
                  <Input
                    value={terminateReason}
                    onChange={(e) => setTerminateReason(e.target.value)}
                    placeholder="Reason for termination or completion (optional)..."
                  />
                  <div className="flex items-center justify-end gap-2">
                    <Button
                      variant="outline"
                      size="compact"
                      onClick={() => setShowTerminateBox(false)}
                      disabled={actionBusy}
                    >
                      Cancel
                    </Button>
                    <Button
                      variant="outline"
                      size="compact"
                      onClick={() => void handleTerminate(true)}
                      disabled={actionBusy}
                    >
                      Mark Completed
                    </Button>
                    <Button
                      variant="destructive"
                      size="compact"
                      onClick={() => void handleTerminate(false)}
                      disabled={actionBusy}
                    >
                      Confirm Terminate
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer Actions */}
        {contract && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-black/[0.06] bg-white/90 px-6 py-4">
            <a
              href={api.getContractPdfUrl(contract.id)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex"
            >
              <Button variant="outline" size="compact">
                <Download className="size-3.5" />
                Download PDF
              </Button>
            </a>

            {isAdmin && (
              <div className="flex items-center gap-2">
                {contract.status === 'DRAFT' && (
                  <>
                    <Button
                      variant="outline"
                      size="compact"
                      onClick={() => onEditDraft(contract)}
                      disabled={actionBusy}
                    >
                      <Pencil className="size-3.5" />
                      Edit Draft
                    </Button>
                    <Button
                      variant="accent"
                      size="compact"
                      onClick={() => void handleActivate()}
                      disabled={actionBusy}
                    >
                      <CheckCircle2 className="size-3.5" />
                      {actionBusy ? 'Activating...' : 'Activate & Generate Invoices'}
                    </Button>
                  </>
                )}
                {contract.status === 'ACTIVE' && !showTerminateBox && (
                  <Button
                    variant="destructive"
                    size="compact"
                    onClick={() => setShowTerminateBox(true)}
                    disabled={actionBusy}
                  >
                    <XCircle className="size-3.5" />
                    Terminate / Complete
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </motion.aside>
    </div>
  );
}
