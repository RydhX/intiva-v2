import {
  type InvoiceListItem,
  formatDateShort,
  formatIdr,
  formatPercent,
} from '@intiva/shared';
import { AnimatePresence } from 'framer-motion';
import { CreditCard, Download, Eye, Receipt, Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { InvoiceDetailDrawer } from '@/components/billing/InvoiceDetailDrawer';
import { RecordPaymentModal } from '@/components/billing/RecordPaymentModal';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge, CommercialStatusBadge } from '@/components/ui/status-badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/contexts/AuthContext';
import { ApiClientError, type InvoiceListResponse, api } from '@/lib/api';

const INVOICE_TABS = [
  { key: '', label: 'All' },
  { key: 'ISSUED', label: 'Issued' },
  { key: 'PARTIAL', label: 'Partial' },
  { key: 'PAID', label: 'Paid' },
  { key: 'OVERDUE', label: 'Overdue' },
] as const;

export function BillingPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [searchParams, setSearchParams] = useSearchParams();

  const statusFilter = searchParams.get('status') ?? '';
  const [search, setSearch] = useState('');
  const [invoices, setInvoices] = useState<InvoiceListItem[]>([]);
  const [summary, setSummary] = useState<InvoiceListResponse['summary']>({
    totalCount: 0,
    issuedCount: 0,
    partialCount: 0,
    paidCount: 0,
    overdueCount: 0,
    totalInvoicedIdr: 0,
    totalPaidIdr: 0,
    totalOutstandingIdr: 0,
    overdueAmountIdr: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [paymentTarget, setPaymentTarget] = useState<InvoiceListItem | null>(null);
  const [inspectInvoiceId, setInspectInvoiceId] = useState<string | null>(
    searchParams.get('invoiceId'),
  );
  const [refreshCounter, setRefreshCounter] = useState(0);

  useEffect(() => {
    const paramId = searchParams.get('invoiceId');
    if (paramId) {
      setInspectInvoiceId(paramId);
    }
  }, [searchParams]);

  const loadInvoices = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listInvoices({
        status: statusFilter || undefined,
        search: search.trim() || undefined,
        pageSize: 100,
      });
      setInvoices(res.items);
      setSummary(res.summary);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load billing ledger');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadInvoices();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadInvoices]);

  const setStatusTab = (key: string) => {
    const next = new URLSearchParams(searchParams);
    if (key) next.set('status', key);
    else next.delete('status');
    setSearchParams(next, { replace: true });
  };

  const countForTab = (key: string): number => {
    if (key === '') return summary.totalCount;
    if (key === 'ISSUED') return summary.issuedCount;
    if (key === 'PARTIAL') return summary.partialCount;
    if (key === 'PAID') return summary.paidCount;
    if (key === 'OVERDUE') return summary.overdueCount;
    return 0;
  };

  const collectionRate =
    summary.totalInvoicedIdr > 0
      ? (summary.totalPaidIdr / summary.totalInvoicedIdr) * 100
      : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="type-page-title">Billing &amp; Payment Ledger</h1>
          <p className="type-body mt-1">
            Transactional IDR invoice ledger with live overdue derivation, partial settlements, and PDF statements.
          </p>
        </div>
        {!isAdmin && (
          <Badge variant="outline" className="font-mono-data">
            Read-only ({user?.role})
          </Badge>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <div className="type-micro-label">Total Invoiced</div>
            <div className="font-mono-data mt-2 text-[24px] font-bold tracking-[-0.02em]">
              {formatIdr(summary.totalInvoicedIdr, { compact: true })}
            </div>
            <div className="font-mono-data mt-0.5 text-[11.5px] text-[var(--text-muted)]">
              {formatIdr(summary.totalInvoicedIdr)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="type-micro-label">Total Collected</div>
            <div className="font-mono-data mt-2 text-[24px] font-bold tracking-[-0.02em] text-[var(--status-available-text)]">
              {formatIdr(summary.totalPaidIdr, { compact: true })}
            </div>
            <div className="font-mono-data mt-0.5 text-[11.5px] text-[var(--text-muted)]">
              {formatPercent(collectionRate)} collection rate
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="type-micro-label">Outstanding Balance</div>
            <div className="font-mono-data mt-2 text-[24px] font-bold tracking-[-0.02em]">
              {formatIdr(summary.totalOutstandingIdr, { compact: true })}
            </div>
            <div className="font-mono-data mt-0.5 text-[11.5px] text-[var(--text-muted)]">
              {formatIdr(summary.totalOutstandingIdr)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="type-micro-label">Overdue Exposure</div>
            <div className="font-mono-data mt-2 text-[24px] font-bold tracking-[-0.02em] text-[var(--status-overdue-text)]">
              {formatIdr(summary.overdueAmountIdr, { compact: true })}
            </div>
            <div className="font-mono-data mt-0.5 text-[11.5px] text-[var(--text-muted)]">
              {summary.overdueCount} overdue invoice(s)
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Pill Filter Bar & Ledger Table */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.05] p-5">
          <div className="flex flex-wrap items-center gap-1.5">
            {INVOICE_TABS.map((tab) => {
              const active = statusFilter === tab.key;
              return (
                <button
                  key={tab.key || 'all'}
                  type="button"
                  onClick={() => setStatusTab(tab.key)}
                  className={`inline-flex h-9 items-center gap-2 rounded-full border px-4 text-[13px] font-medium transition-all cursor-pointer ${
                    active
                      ? 'border-[var(--ink)] bg-[var(--ink)] text-white shadow-sm'
                      : 'border-black/[0.08] bg-white/80 text-[var(--text-secondary)] hover:border-black/[0.18] hover:text-[var(--ink)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`font-mono-data rounded-full px-1.5 py-0.25 text-[10.5px] ${
                      active ? 'bg-white/18 text-white' : 'bg-black/[0.05] text-[var(--text-muted)]'
                    }`}
                  >
                    {countForTab(tab.key)}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-76">
            <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search invoice no., contract, tenant..."
              className="pl-10"
            />
          </div>
        </div>

        {error && (
          <div className="border-b border-[var(--brand-danger-border)] bg-[var(--brand-danger-surface)] px-5 py-3 text-[13px] text-[var(--brand-danger-text)]">
            {error}
          </div>
        )}

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Invoice No. &amp; Contract</TableHead>
              <TableHead>Tenant</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Due Date</TableHead>
              <TableHead className="text-right">Total (IDR)</TableHead>
              <TableHead className="text-right">Paid / Balance</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: 4 }).map((_, idx) => (
                <TableRow key={idx}>
                  <TableCell colSpan={7}>
                    <div className="h-6 w-full animate-pulse rounded-full bg-black/[0.04]" />
                  </TableCell>
                </TableRow>
              ))
            ) : invoices.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="py-12 text-center text-[var(--text-muted)]">
                  <div className="flex flex-col items-center gap-2">
                    <Receipt className="size-5 opacity-50" />
                    <span>No invoices match the selected filter.</span>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              invoices.map((inv) => {
                const canPay =
                  isAdmin &&
                  inv.remainingIdr > 0 &&
                  inv.status !== 'VOID' &&
                  inv.status !== 'DRAFT';
                return (
                  <TableRow key={inv.id}>
                    <TableCell className="whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setInspectInvoiceId(inv.id)}
                        className="font-mono-data text-left text-[13px] font-semibold text-[var(--ink)] hover:text-[var(--cobalt)] hover:underline cursor-pointer"
                      >
                        {inv.invoiceNumber}
                      </button>
                      <div className="font-mono-data text-[11.5px] text-[var(--text-muted)]">
                        {inv.contractNumber} · #{inv.installmentNo}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-[210px]">
                      {user?.role === 'client' ? (
                        <span className="block truncate text-[13.5px] font-medium text-[var(--ink)]">
                          {inv.tenantName}
                        </span>
                      ) : (
                        <Link
                          to={`/tenants/${inv.tenantId}`}
                          className="block truncate text-[13.5px] font-medium text-[var(--ink)] hover:text-[var(--cobalt)] hover:underline"
                        >
                          {inv.tenantName}
                        </Link>
                      )}
                    </TableCell>
                    <TableCell>
                      <CommercialStatusBadge
                        status={inv.effectiveStatus}
                        label={
                          inv.isOverdue
                            ? `Overdue (${inv.daysOverdue}d)`
                            : undefined
                        }
                      />
                    </TableCell>
                    <TableCell className="font-mono-data text-[12.5px] whitespace-nowrap">
                      <div
                        className={
                          inv.isOverdue
                            ? 'font-semibold text-[var(--status-overdue-text)]'
                            : 'text-[var(--ink)]'
                        }
                      >
                        {formatDateShort(inv.dueDate)}
                      </div>
                      <div className="text-[11.5px] text-[var(--text-muted)]">
                        Issued {formatDateShort(inv.issueDate)}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-mono-data font-semibold whitespace-nowrap">
                      {formatIdr(inv.totalIdr)}
                    </TableCell>
                    <TableCell className="text-right font-mono-data whitespace-nowrap">
                      <div className="font-medium text-[var(--status-available-text)]">
                        {formatIdr(inv.paidIdr)}
                      </div>
                      <div className="text-[11.5px] text-[var(--text-muted)]">
                        Bal: {formatIdr(inv.remainingIdr)}
                      </div>
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {canPay && (
                          <Button
                            variant="accent"
                            size="compact"
                            onClick={() => setPaymentTarget(inv)}
                          >
                            <CreditCard className="size-3.5" />
                            Pay
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="compact"
                          onClick={() => setInspectInvoiceId(inv.id)}
                        >
                          <Eye className="size-3.5" />
                          History
                        </Button>
                        <Button
                          asChild
                          variant="ghost"
                          size="compactIcon"
                          aria-label={`Download PDF ${inv.invoiceNumber}`}
                        >
                          <a
                            href={api.getInvoicePdfUrl(inv.id)}
                            target="_blank"
                            rel="noreferrer"
                            title="Download PDF Invoice"
                          >
                            <Download className="size-3.5" />
                          </a>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Card>

      <AnimatePresence>
        {paymentTarget && (
          <RecordPaymentModal
            invoice={paymentTarget}
            onClose={() => setPaymentTarget(null)}
            onRecorded={() => {
              void loadInvoices();
              setRefreshCounter((c) => c + 1);
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {inspectInvoiceId && (
          <InvoiceDetailDrawer
            invoiceId={inspectInvoiceId}
            refreshTrigger={refreshCounter}
            onClose={() => setInspectInvoiceId(null)}
            onOpenRecordPayment={(inv) => setPaymentTarget(inv)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
