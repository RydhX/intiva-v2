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
      bg: 'var(--status-overdue-bg)',
      text: 'var(--status-overdue-text)',
      border: 'var(--status-overdue-border)',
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
        size="icon"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void loadNotifications();
        }}
        aria-label={`Notifications (${unreadCount} actionable)`}
        aria-expanded={open}
        className="relative border-black/[0.08] bg-white/88 shadow-[0_4px_16px_rgba(14,15,18,0.04)] backdrop-blur-md"
      >
        <Bell className="pointer-events-none size-4" />
        {unreadCount > 0 && (
          <span
            className="pointer-events-none font-mono-data absolute -right-1 -top-1 flex h-4.5 min-w-4.5 items-center justify-center rounded-full border-2 border-white px-1 text-[10px] font-semibold text-white"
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
          className="absolute right-0 top-12 z-50 w-[380px] max-w-[calc(100vw-24px)] overflow-hidden rounded-[20px] border border-black/[0.08] bg-white/95 shadow-[0_20px_60px_rgba(14,15,18,0.14)] backdrop-blur-2xl"
        >
          <div className="flex items-center justify-between border-b border-black/[0.05] px-5 py-4">
            <div>
              <div className="text-[14px] font-semibold text-[var(--ink)]">Action Center</div>
              <div className="font-mono-data text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
                {unreadCount} actionable item{unreadCount === 1 ? '' : 's'}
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
            <div className="grid grid-cols-4 gap-1.5 border-b border-black/[0.05] bg-black/[0.02] px-4 py-3 text-center">
              {[
                { label: 'Inquiry', value: data.counts.inquiryReview },
                { label: 'Pending', value: data.counts.contractPendingSignature },
                { label: 'Expiring', value: data.counts.contractExpiringSoon },
                { label: 'Overdue', value: data.counts.invoiceOverdue },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-[12px] border border-black/[0.05] bg-white py-1.5"
                >
                  <div className="font-mono-data text-[13px] font-semibold text-[var(--ink)]">
                    {stat.value}
                  </div>
                  <div className="text-[9.5px] font-medium uppercase tracking-[0.05em] text-[var(--text-muted)]">
                    {stat.label}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="max-h-[340px] divide-y divide-black/[0.05] overflow-y-auto">
            {!data || data.items.length === 0 ? (
              <div className="px-5 py-9 text-center text-[13px] text-[var(--text-muted)]">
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
                    className="flex w-full items-start gap-3 px-5 py-3.5 text-left transition-colors hover:bg-black/[0.025] cursor-pointer"
                  >
                    <span
                      className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border"
                      style={{
                        backgroundColor: colors.bg,
                        color: colors.text,
                        borderColor: colors.border,
                      }}
                    >
                      <Icon className="size-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-[var(--ink)]">
                        {item.title}
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-[12px] text-[var(--text-secondary)]">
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
