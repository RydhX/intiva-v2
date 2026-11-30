import {
  type InvoiceListItem,
  PAYMENT_METHODS,
  type PaymentMethod,
  formatIdr,
} from '@intiva/shared';
import { motion } from 'framer-motion';
import { AlertCircle, CreditCard, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { ApiClientError, api } from '@/lib/api';
import { ARCHITECTURAL_TRANSITION } from '@/lib/utils';

interface RecordPaymentModalProps {
  invoice: InvoiceListItem;
  onClose: () => void;
  onRecorded: () => void;
}

export function RecordPaymentModal({
  invoice,
  onClose,
  onRecorded,
}: RecordPaymentModalProps) {
  const [amountIdr, setAmountIdr] = useState<string>(String(invoice.remainingIdr));
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('BANK_TRANSFER');
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const numericAmount = Math.round(Number(amountIdr) || 0);
  const isOverpayment = numericAmount > invoice.remainingIdr;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (numericAmount <= 0) {
      setError('Payment amount must be greater than zero.');
      return;
    }
    if (isOverpayment) {
      setError(
        `Amount exceeds remaining invoice balance (${formatIdr(invoice.remainingIdr)}).`,
      );
      return;
    }

    setSubmitting(true);
    try {
      await api.recordPayment(invoice.id, {
        amountIdr: numericAmount,
        paymentMethod,
        referenceNo: referenceNo.trim() || null,
        notes: notes.trim() || null,
      });
      onRecorded();
      onClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to record payment');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-[#0E0F12]/30 backdrop-blur-[4px]"
        onClick={onClose}
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={ARCHITECTURAL_TRANSITION}
        className="relative z-10 w-full max-w-[460px] overflow-hidden rounded-[20px] border border-black/[0.08] bg-white/95 shadow-[0_28px_80px_rgba(14,15,18,0.22)] backdrop-blur-2xl"
      >
        <div className="flex items-center justify-between border-b border-black/[0.06] p-6">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-full bg-[var(--cobalt)]/12 text-[var(--cobalt)]">
              <CreditCard className="size-4" />
            </span>
            <div>
              <h2 className="type-section-header">Record Invoice Payment</h2>
              <p className="font-mono-data text-[11.5px] text-[var(--text-muted)]">
                {invoice.invoiceNumber}
              </p>
            </div>
          </div>
          <Button variant="outline" size="compactIcon" onClick={onClose} aria-label="Close modal">
            <X className="size-4" />
          </Button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)}>
          <div className="space-y-5 p-6">
            {error && (
              <div className="flex items-start gap-2 rounded-md border border-[var(--brand-danger-border)] bg-[var(--brand-danger-surface)] p-3 text-[12px] text-[var(--brand-danger-text)]">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Balance Breakdown */}
            <div className="grid grid-cols-3 gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-[12px]">
              <div>
                <div className="type-micro-label">Total</div>
                <div className="font-mono-data mt-0.5 font-medium">
                  {formatIdr(invoice.totalIdr)}
                </div>
              </div>
              <div>
                <div className="type-micro-label">Paid</div>
                <div className="font-mono-data mt-0.5 text-[var(--status-available-text)]">
                  {formatIdr(invoice.paidIdr)}
                </div>
              </div>
              <div>
                <div className="type-micro-label">Balance</div>
                <div className="font-mono-data mt-0.5 font-semibold text-[var(--text-primary)]">
                  {formatIdr(invoice.remainingIdr)}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="type-micro-label block" htmlFor="pay-amount">
                  Payment Amount (IDR) *
                </label>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setAmountIdr(String(Math.floor(invoice.remainingIdr / 2)))}
                    className="font-mono-data text-[var(--text-secondary)] hover:text-[var(--brand-accent)] hover:underline"
                  >
                    50%
                  </button>
                  <button
                    type="button"
                    onClick={() => setAmountIdr(String(invoice.remainingIdr))}
                    className="font-mono-data font-medium text-[var(--brand-accent)] hover:underline"
                  >
                    Full Balance
                  </button>
                </div>
              </div>
              <Input
                id="pay-amount"
                type="number"
                min={1}
                step={1}
                className="font-mono-data"
                value={amountIdr}
                onChange={(e) => setAmountIdr(e.target.value)}
                required
              />
              {isOverpayment && (
                <p className="text-[11px] text-[var(--brand-danger-text)]">
                  Overpayment not permitted: max {formatIdr(invoice.remainingIdr)}.
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="type-micro-label block" htmlFor="pay-method">
                  Payment Method *
                </label>
                <Select
                  id="pay-method"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m.replace('_', ' ')}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="type-micro-label block" htmlFor="pay-ref">
                  Reference No.
                </label>
                <Input
                  id="pay-ref"
                  className="font-mono-data"
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  placeholder="e.g. BCA-TRF-2026-0091"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="type-micro-label block" htmlFor="pay-notes">
                Notes
              </label>
              <Input
                id="pay-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Clearing note, bank branch, or partial settlement detail..."
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-black/[0.06] bg-white/90 px-6 py-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting || isOverpayment}>
              {submitting ? 'Recording...' : 'Record Payment'}
            </Button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}
