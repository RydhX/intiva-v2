import {
  type InvoiceDetailResponse,
  type InvoiceListItem,
  formatDateShort,
  formatIdr,
} from '@intiva/shared';
import { motion } from 'framer-motion';
import { CreditCard, Download, Receipt, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Badge, CommercialStatusBadge } from '@/components/ui/status-badge';
import { useAuth } from '@/contexts/AuthContext';
import { ApiClientError, api } from '@/lib/api';
import { ARCHITECTURAL_TRANSITION } from '@/lib/utils';

interface InvoiceDetailDrawerProps {
  invoiceId: string;
  onClose: () => void;
  onOpenRecordPayment: (invoice: InvoiceListItem) => void;
  refreshTrigger: number;
}

export function InvoiceDetailDrawer({
  invoiceId,
  onClose,
  onOpenRecordPayment,
  refreshTrigger,
}: InvoiceDetailDrawerProps) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  const [invoice, setInvoice] = useState<InvoiceDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getInvoice(invoiceId);
      setInvoice(res.invoice);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load invoice');
    } finally {
      setLoading(false);
    }
  }, [invoiceId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail, refreshTrigger]);

  const canRecordPayment =
    isAdmin &&
    invoice &&
    invoice.remainingIdr > 0 &&
    invoice.status !== 'VOID' &&
    invoice.status !== 'DRAFT';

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
        className="relative z-10 flex h-full w-full max-w-[520px] flex-col overflow-hidden rounded-[20px] border border-black/[0.08] bg-white/95 shadow-[0_24px_70px_rgba(14,15,18,0.20)] backdrop-blur-2xl"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-black/[0.06] p-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="type-section-header font-mono-data truncate">
                {invoice?.invoiceNumber ?? 'Invoice Ledger Detail'}
              </h2>
              {invoice && <CommercialStatusBadge status={invoice.effectiveStatus} />}
            </div>
            {invoice && (
              <p className="mt-0.5 truncate text-[12px] text-[var(--text-muted)]">
                {invoice.tenant.name} · {invoice.contractNumber}
              </p>
            )}
          </div>
          <Button variant="outline" size="compactIcon" onClick={onClose} aria-label="Close drawer">
            <X className="size-4" />
          </Button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-6">
          {error && (
            <div className="rounded-md border border-[var(--brand-danger-border)] bg-[var(--brand-danger-surface)] p-3 text-[12px] text-[var(--brand-danger-text)]">
              {error}
            </div>
          )}

          {loading || !invoice ? (
            <div className="py-12 text-center text-[13px] text-[var(--text-muted)]">
              Loading invoice ledger...
            </div>
          ) : (
            <>
              {/* Financial Summary */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                  <div className="type-micro-label">Total Billed</div>
                  <div className="font-mono-data mt-1 text-[14px] font-semibold">
                    {formatIdr(invoice.totalIdr)}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                  <div className="type-micro-label">Collected</div>
                  <div className="font-mono-data mt-1 text-[14px] font-semibold text-[var(--status-available-text)]">
                    {formatIdr(invoice.paidIdr)}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                  <div className="type-micro-label">Remaining</div>
                  <div className="font-mono-data mt-1 text-[14px] font-semibold">
                    {formatIdr(invoice.remainingIdr)}
                  </div>
                </div>
              </div>

              {/* Metadata */}
              <div className="grid grid-cols-2 gap-3 rounded-lg border border-[var(--border-subtle)] p-3.5 text-[12px]">
                <div>
                  <div className="type-micro-label">Tenant</div>
                  <Link
                    to={`/tenants/${invoice.tenantId}`}
                    className="mt-0.5 block font-medium text-[var(--text-primary)] hover:text-[var(--brand-accent)] hover:underline"
                  >
                    {invoice.tenant.name}
                  </Link>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    PIC: {invoice.tenant.picName}
                  </div>
                </div>
                <div className="text-right font-mono-data">
                  <div className="type-micro-label">Dates</div>
                  <div className="mt-0.5">Issued: {formatDateShort(invoice.issueDate)}</div>
                  <div
                    className={
                      invoice.isOverdue
                        ? 'font-medium text-[var(--status-maintenance-text)]'
                        : 'text-[var(--text-secondary)]'
                    }
                  >
                    Due: {formatDateShort(invoice.dueDate)}
                    {invoice.isOverdue ? ` (+${invoice.daysOverdue}d)` : ''}
                  </div>
                </div>
              </div>

              {/* Line Items */}
              <div className="space-y-2">
                <div className="type-micro-label">Itemized Breakdown ({invoice.items.length})</div>
                <div className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)]">
                  {invoice.items.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-start justify-between gap-3 px-3 py-2.5 text-[12px]"
                    >
                      <div>
                        <div className="text-[var(--text-primary)]">{item.description}</div>
                        <div className="font-mono-data text-[11px] text-[var(--text-muted)]">
                          Qty {item.quantity} × {formatIdr(item.unitPriceIdr)}
                        </div>
                      </div>
                      <div className="font-mono-data shrink-0 font-medium">
                        {formatIdr(item.amountIdr)}
                      </div>
                    </div>
                  ))}
                  {invoice.taxIdr > 0 && (
                    <div className="flex items-center justify-between bg-[var(--bg-canvas)] px-3 py-2 text-[12px]">
                      <span className="text-[var(--text-secondary)]">Tax (PPN)</span>
                      <span className="font-mono-data">{formatIdr(invoice.taxIdr)}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Payment History */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="type-micro-label">
                    Payment History ({invoice.payments.length})
                  </span>
                  <Receipt className="size-3.5 text-[var(--text-muted)]" />
                </div>
                {invoice.payments.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[var(--border-strong)] p-4 text-center text-[12px] text-[var(--text-muted)]">
                    No payments recorded against this invoice yet.
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)]">
                    {invoice.payments.map((pay) => (
                      <div key={pay.id} className="px-3 py-2.5 text-[12px]">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <Badge variant="outline" className="font-mono-data text-[10px]">
                              {pay.paymentMethod}
                            </Badge>
                            {pay.referenceNo && (
                              <span className="font-mono-data text-[11px] text-[var(--text-secondary)]">
                                {pay.referenceNo}
                              </span>
                            )}
                          </div>
                          <span className="font-mono-data font-semibold text-[var(--status-available-text)]">
                            +{formatIdr(pay.amountIdr)}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                          <span>Recorded by {pay.recordedByName ?? 'Admin'}</span>
                          <span className="font-mono-data">
                            {formatDateShort(pay.paymentDate)}
                          </span>
                        </div>
                        {pay.notes && (
                          <div className="mt-1 text-[11px] text-[var(--text-secondary)]">
                            {pay.notes}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        {invoice && (
          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-black/[0.06] bg-white/90 px-6 py-4">
            <a
              href={api.getInvoicePdfUrl(invoice.id)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex"
            >
              <Button variant="outline" size="compact">
                <Download className="size-3.5" />
                Download PDF Invoice
              </Button>
            </a>
            {canRecordPayment && (
              <Button
                variant="accent"
                size="compact"
                onClick={() => onOpenRecordPayment(invoice)}
              >
                <CreditCard className="size-3.5" />
                Record Payment
              </Button>
            )}
          </div>
        )}
      </motion.aside>
    </div>
  );
}
