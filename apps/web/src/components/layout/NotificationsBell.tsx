import type { NotificationItem, NotificationsResponse } from '@intiva/shared';
import {
  AlertTriangle,
  Bell,
  ClipboardCheck,
  Clock,
  FileSignature,
  RefreshCw,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

function getCategoryIcon(category: NotificationItem['category']) {
  if (category === 'INVOICE_OVERDUE') return AlertTriangle;
  if (category === 'INQUIRY_REVIEW') return ClipboardCheck;
  if (category === 'CONTRACT_PENDING_SIGNATURE') return FileSignature;
  return Clock;
}

function getSeverityAccent(severity: NotificationItem['severity']) {
  if (severity === 'danger') {
    return {
      bg: 'var(--status-maintenance-bg)',
      text: 'var(--status-maintenance-text)',
      border: 'var(--status-maintenance-border)',
    };
  }
  if (severity === 'warning') {
    return {
      bg: 'var(--status-expiring-bg)',
      text: 'var(--status-expiring-text)',
      border: 'var(--status-expiring-border)',
    };
  }
  return {
    bg: 'var(--status-occupied-bg)',
    text: 'var(--status-occupied-text)',
    border: 'var(--status-occupied-border)',
  };
}

export function NotificationsBell() {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<NotificationsResponse | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const navigate = useNavigate();
  const location = useLocation();

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getNotifications();
      setData(res);
    } catch {
      // Non-blocking topbar widget
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications, location.pathname]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const unreadCount = data?.unreadCount ?? 0;

  return (
    <div ref={containerRef} className="relative">
      <Button
        type="button"
        variant="outline"
        size="compactIcon"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void loadNotifications();
        }}
        aria-label={`Notifications (${unreadCount} actionable)`}
        aria-expanded={open}
        className="relative"
      >
        <Bell className="pointer-events-none size-3.5" />
        {unreadCount > 0 && (
          <span
            className="pointer-events-none font-mono-data absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full border border-[var(--bg-surface)] px-1 text-[10px] font-semibold text-[var(--bg-surface)]"
            style={{ backgroundColor: 'var(--brand-danger)' }}
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </Button>

      {open && (
        <div
          role="dialog"
          aria-label="Actionable notifications"
          className="absolute right-0 top-10 z-50 w-[360px] max-w-[calc(100vw-24px)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-md"
        >
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3.5 py-2.5">
            <div>
              <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                Action Center
              </div>
              <div className="font-mono-data text-[10px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
                {unreadCount} active item{unreadCount === 1 ? '' : 's'}
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="compactIcon"
              onClick={() => void loadNotifications()}
              disabled={loading}
              aria-label="Refresh notifications"
            >
              <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
            </Button>
          </div>

          {data && (
            <div className="grid grid-cols-4 gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-center">
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1">
                <div className="font-mono-data text-[12px] font-semibold text-[var(--text-primary)]">
                  {data.counts.inquiryReview}
                </div>
                <div className="text-[9px] uppercase tracking-[0.05em] text-[var(--text-muted)]">
                  Inquiry
                </div>
              </div>
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1">
                <div className="font-mono-data text-[12px] font-semibold text-[var(--text-primary)]">
                  {data.counts.contractPendingSignature}
                </div>
                <div className="text-[9px] uppercase tracking-[0.05em] text-[var(--text-muted)]">
                  Pending
                </div>
              </div>
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1">
                <div className="font-mono-data text-[12px] font-semibold text-[var(--text-primary)]">
                  {data.counts.contractExpiringSoon}
                </div>
                <div className="text-[9px] uppercase tracking-[0.05em] text-[var(--text-muted)]">
                  Expiring
                </div>
              </div>
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1">
                <div className="font-mono-data text-[12px] font-semibold text-[var(--text-primary)]">
                  {data.counts.invoiceOverdue}
                </div>
                <div className="text-[9px] uppercase tracking-[0.05em] text-[var(--text-muted)]">
                  Overdue
                </div>
              </div>
            </div>
          )}

          <div className="max-h-[340px] divide-y divide-[var(--border-subtle)] overflow-y-auto">
            {!data || data.items.length === 0 ? (
              <div className="px-4 py-8 text-center text-[12px] text-[var(--text-muted)]">
                All clear — no pending inquiries, expiring contracts, or overdue invoices.
              </div>
            ) : (
              data.items.map((item) => {
                const Icon = getCategoryIcon(item.category);
                const colors = getSeverityAccent(item.severity);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      navigate(item.href);
                    }}
                    className="flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--bg-elevated)] cursor-pointer"
                  >
                    <span
                      className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border"
                      style={{
                        backgroundColor: colors.bg,
                        color: colors.text,
                        borderColor: colors.border,
                      }}
                    >
                      <Icon className="size-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                        {item.title}
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-[11px] text-[var(--text-secondary)]">
                        {item.description}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
