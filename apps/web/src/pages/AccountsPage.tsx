import {
  type AccountItem,
  type AuditLogItem,
  type TenantListItem,
  formatDateShort,
} from '@intiva/shared';
import {
  AlertCircle,
  CheckCircle2,
  History,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge, OnboardingStatusBadge } from '@/components/ui/status-badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/contexts/AuthContext';
import {
  type AccountListResponse,
  ApiClientError,
  type AuditLogListResponse,
  api,
} from '@/lib/api';

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 19)}`;
}

export function AccountsPage() {
  const { user: currentUser } = useAuth();
  const [activeTab, setActiveTab] = useState<'accounts' | 'audit'>('accounts');

  // Accounts state
  const [accounts, setAccounts] = useState<AccountItem[]>([]);
  const [accountSummary, setAccountSummary] = useState<AccountListResponse['summary']>({
    total: 0,
    admins: 0,
    internals: 0,
    clients: 0,
    suspended: 0,
  });
  const [accountSearch, setAccountSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [loadingAccounts, setLoadingAccounts] = useState(true);

  // Tenants for client linking
  const [tenants, setTenants] = useState<TenantListItem[]>([]);

  // Create User Drawer
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newFullName, setNewFullName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'admin' | 'internal' | 'client'>('client');
  const [newTenantId, setNewTenantId] = useState('');
  const [creating, setCreating] = useState(false);

  // Audit logs state
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditFacets, setAuditFacets] = useState<AuditLogListResponse['facets']>({
    entityTypes: [],
    actions: [],
  });
  const [auditEntityType, setAuditEntityType] = useState('');
  const [auditAction, setAuditAction] = useState('');
  const [auditSearch, setAuditSearch] = useState('');
  const [auditPage, setAuditPage] = useState(1);
  const [loadingAudit, setLoadingAudit] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const loadAccounts = useCallback(async () => {
    setLoadingAccounts(true);
    setError(null);
    try {
      const res = await api.listAccounts({
        role: roleFilter || undefined,
        search: accountSearch.trim() || undefined,
        pageSize: 100,
      });
      setAccounts(res.items);
      setAccountSummary(res.summary);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load user accounts');
    } finally {
      setLoadingAccounts(false);
    }
  }, [roleFilter, accountSearch]);

  const loadAuditLogs = useCallback(async () => {
    setLoadingAudit(true);
    setError(null);
    try {
      const res = await api.listAuditLogs({
        entityType: auditEntityType || undefined,
        action: auditAction || undefined,
        search: auditSearch.trim() || undefined,
        page: auditPage,
        pageSize: 30,
      });
      setAuditLogs(res.items);
      setAuditTotal(res.total);
      setAuditFacets(res.facets);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load audit logs');
    } finally {
      setLoadingAudit(false);
    }
  }, [auditEntityType, auditAction, auditSearch, auditPage]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadAccounts();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadAccounts]);

  useEffect(() => {
    if (activeTab !== 'audit') return;
    const timer = setTimeout(() => {
      void loadAuditLogs();
    }, 150);
    return () => clearTimeout(timer);
  }, [activeTab, loadAuditLogs]);

  useEffect(() => {
    void api
      .listTenants({ pageSize: 200 })
      .then((res) => setTenants(res.items))
      .catch(() => undefined);
  }, []);

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setBanner(null);
    try {
      const res = await api.createAccount({
        fullName: newFullName.trim(),
        email: newEmail.trim(),
        password: newPassword,
        role: newRole,
        tenantId: newRole === 'client' && newTenantId ? newTenantId : null,
      });
      setShowCreateModal(false);
      setNewFullName('');
      setNewEmail('');
      setNewPassword('');
      setNewRole('client');
      setNewTenantId('');
      setBanner(`Account created for ${res.account.email} (${res.account.role}).`);
      await loadAccounts();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to create account');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleSuspend = async (acc: AccountItem) => {
    setTogglingId(acc.id);
    setError(null);
    setBanner(null);
    try {
      const nextSuspended = !acc.isSuspended;
      const res = await api.updateAccountStatus(acc.id, {
        isSuspended: nextSuspended,
        reason: nextSuspended
          ? 'Suspended via Admin Accounts Console'
          : 'Reactivated via Admin Accounts Console',
      });
      setBanner(
        nextSuspended
          ? `${acc.email} suspended. ${res.revokedSessionsCount} active session(s) revoked immediately.`
          : `${acc.email} reactivated cleanly.`,
      );
      await loadAccounts();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update account status');
    } finally {
      setTogglingId(null);
    }
  };

  const totalAuditPages = Math.max(1, Math.ceil(auditTotal / 30));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="type-page-title">Accounts &amp; Immutable Audit Logs</h1>
          <p className="type-body mt-1">
            Role-based operator directory with instant session revocation and full PostgreSQL audit
            traceability.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <div className="inline-flex rounded-full border border-black/[0.08] bg-white/85 p-1 shadow-xs backdrop-blur-md">
            <button
              type="button"
              onClick={() => setActiveTab('accounts')}
              className={
                activeTab === 'accounts'
                  ? 'inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--ink)] px-4 text-[13px] font-medium text-white cursor-pointer'
                  : 'inline-flex h-8 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--ink)] cursor-pointer'
              }
            >
              <Users className="size-3.5" />
              User Accounts
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('audit')}
              className={
                activeTab === 'audit'
                  ? 'inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--ink)] px-4 text-[13px] font-medium text-white cursor-pointer'
                  : 'inline-flex h-8 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--ink)] cursor-pointer'
              }
            >
              <History className="size-3.5" />
              Audit Logs
            </button>
          </div>
          {activeTab === 'accounts' && (
            <Button type="button" onClick={() => setShowCreateModal(true)}>
              <Plus className="size-4" />
              Create User
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-[var(--brand-danger-border)] bg-[var(--brand-danger-surface)] px-4 py-3 text-[12px] text-[var(--brand-danger-text)]"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {banner && (
        <div
          className="flex items-center gap-2 rounded-md border px-4 py-2.5 text-[12px]"
          style={{
            backgroundColor: 'var(--status-available-bg)',
            borderColor: 'var(--status-available-border)',
            color: 'var(--status-available-text)',
          }}
        >
          <CheckCircle2 className="size-4 shrink-0" />
          <span>{banner}</span>
        </div>
      )}

      {/* TAB 1: USER ACCOUNTS */}
      {activeTab === 'accounts' && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Card>
              <CardContent className="p-4">
                <div className="type-micro-label">Total Users</div>
                <div className="font-mono-data mt-1 text-[22px] font-semibold">
                  {accountSummary.total}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="type-micro-label">Admins</div>
                <div className="font-mono-data mt-1 text-[22px] font-semibold">
                  {accountSummary.admins}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="type-micro-label">Internal Ops</div>
                <div className="font-mono-data mt-1 text-[22px] font-semibold">
                  {accountSummary.internals}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="type-micro-label">Client Portal</div>
                <div className="font-mono-data mt-1 text-[22px] font-semibold">
                  {accountSummary.clients}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="type-micro-label">Suspended</div>
                <div className="font-mono-data mt-1 text-[22px] font-semibold text-[var(--brand-danger)]">
                  {accountSummary.suspended}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex items-center gap-2">
                <Select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  className="w-44"
                >
                  <option value="">All Roles</option>
                  <option value="admin">Admin</option>
                  <option value="internal">Internal</option>
                  <option value="client">Client</option>
                </Select>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <Input
                  value={accountSearch}
                  onChange={(e) => setAccountSearch(e.target.value)}
                  placeholder="Search name, email, tenant..."
                  className="pl-10"
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>User</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Linked Tenant</TableHead>
                    <TableHead>Active Sessions</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead className="text-right">Access Control</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loadingAccounts ? (
                    <TableRow>
                      <TableCell colSpan={7} className="py-10 text-center text-[var(--text-muted)]">
                        Loading accounts...
                      </TableCell>
                    </TableRow>
                  ) : accounts.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="py-10 text-center text-[var(--text-muted)]">
                        No user accounts found.
                      </TableCell>
                    </TableRow>
                  ) : (
                    accounts.map((acc) => {
                      const isSelf = acc.id === currentUser?.id;
                      return (
                        <TableRow key={acc.id}>
                          <TableCell>
                            <div className="font-medium text-[var(--text-primary)]">
                              {acc.fullName}
                              {isSelf && (
                                <span className="ml-1.5 font-mono-data text-[10px] text-[var(--brand-accent)]">
                                  (you)
                                </span>
                              )}
                            </div>
                            <div className="font-mono-data text-[11px] text-[var(--text-muted)]">
                              {acc.email}
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="font-mono-data uppercase">
                              {acc.role}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            {acc.tenantName ? (
                              <span className="text-[12px] text-[var(--text-primary)]">
                                {acc.tenantName}
                              </span>
                            ) : (
                              <span className="text-[12px] text-[var(--text-muted)]">—</span>
                            )}
                          </TableCell>
                          <TableCell className="font-mono-data text-[12px]">
                            {acc.activeSessionCount}
                          </TableCell>
                          <TableCell>
                            {acc.isSuspended ? (
                              <OnboardingStatusBadge status="REJECTED" label="Suspended" />
                            ) : (
                              <OnboardingStatusBadge status="ACTIVE" label="Active" />
                            )}
                          </TableCell>
                          <TableCell className="font-mono-data text-[12px] text-[var(--text-secondary)]">
                            {formatDateShort(acc.createdAt)}
                          </TableCell>
                          <TableCell className="text-right">
                            {isSelf ? (
                              <span className="font-mono-data text-[11px] text-[var(--text-muted)]">
                                Protected
                              </span>
                            ) : acc.isSuspended ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="compact"
                                disabled={togglingId === acc.id}
                                onClick={() => void handleToggleSuspend(acc)}
                              >
                                <UserCheck className="size-3.5" />
                                Reactivate
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                variant="outline"
                                size="compact"
                                disabled={togglingId === acc.id}
                                onClick={() => void handleToggleSuspend(acc)}
                                className="border-red-200/70 bg-red-50 text-red-600 shadow-none hover:border-red-600 hover:bg-red-600 hover:text-white"
                              >
                                <UserX className="size-3.5" />
                                Suspend
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </Card>
        </>
      )}

      {/* TAB 2: IMMUTABLE AUDIT LOGS */}
      {activeTab === 'audit' && (
        <>
          <Card>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <Select
                  value={auditEntityType}
                  onChange={(e) => {
                    setAuditEntityType(e.target.value);
                    setAuditPage(1);
                  }}
                  className="w-44"
                >
                  <option value="">All Entities</option>
                  {auditFacets.entityTypes.map((et) => (
                    <option key={et} value={et}>
                      {et}
                    </option>
                  ))}
                </Select>

                <Select
                  value={auditAction}
                  onChange={(e) => {
                    setAuditAction(e.target.value);
                    setAuditPage(1);
                  }}
                  className="w-48"
                >
                  <option value="">All Actions</option>
                  {auditFacets.actions.map((act) => (
                    <option key={act} value={act}>
                      {act}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <Input
                  value={auditSearch}
                  onChange={(e) => {
                    setAuditSearch(e.target.value);
                    setAuditPage(1);
                  }}
                  placeholder="Search actor, details..."
                  className="pl-10"
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Timestamp (UTC)</TableHead>
                    <TableHead>Entity</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Details</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loadingAudit ? (
                    <TableRow>
                      <TableCell colSpan={5} className="py-10 text-center text-[var(--text-muted)]">
                        Loading audit trail...
                      </TableCell>
                    </TableRow>
                  ) : auditLogs.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="py-10 text-center text-[var(--text-muted)]">
                        No matching audit entries found.
                      </TableCell>
                    </TableRow>
                  ) : (
                    auditLogs.map((log) => (
                      <TableRow key={log.id}>
                        <TableCell className="font-mono-data whitespace-nowrap text-[11px] text-[var(--text-secondary)]">
                          {formatTimestamp(log.createdAt)}
                        </TableCell>
                        <TableCell>
                          <div className="font-mono-data text-[11px] font-semibold text-[var(--text-primary)]">
                            {log.entityType}
                          </div>
                          <div className="font-mono-data text-[10px] text-[var(--text-muted)]">
                            {log.entityId.slice(0, 8)}...
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="accent" className="font-mono-data text-[10px]">
                            {log.action}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <div className="text-[12px] font-medium text-[var(--text-primary)]">
                            {log.actorName ?? 'System'}
                          </div>
                          {log.actorEmail && (
                            <div className="font-mono-data text-[10px] text-[var(--text-muted)]">
                              {log.actorEmail}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="max-w-[380px]">
                          <div className="font-mono-data truncate text-[11px] text-[var(--text-secondary)]">
                            {JSON.stringify(log.details)}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] px-4 py-2.5 text-[12px] text-[var(--text-muted)]">
              <span className="font-mono-data">
                {auditTotal} total record{auditTotal === 1 ? '' : 's'} · Page {auditPage} of{' '}
                {totalAuditPages}
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="compact"
                  disabled={auditPage <= 1}
                  onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="compact"
                  disabled={auditPage >= totalAuditPages}
                  onClick={() => setAuditPage((p) => Math.min(totalAuditPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          </Card>
        </>
      )}

      {/* Create User Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0E0F12]/30 p-4 backdrop-blur-[4px]">
          <div className="w-full max-w-[460px] overflow-hidden rounded-[20px] border border-black/[0.08] bg-white/95 shadow-[0_28px_80px_rgba(14,15,18,0.22)] backdrop-blur-2xl">
            <div className="flex items-center justify-between border-b border-black/[0.06] p-6">
              <div className="flex items-center gap-2.5">
                <span className="flex size-9 items-center justify-center rounded-full bg-[var(--cobalt)]/12 text-[var(--cobalt)]">
                  <ShieldCheck className="size-4" />
                </span>
                <h2 className="type-section-header">Create User Account</h2>
              </div>
              <Button
                type="button"
                variant="outline"
                size="compactIcon"
                onClick={() => setShowCreateModal(false)}
              >
                <X className="size-4" />
              </Button>
            </div>

            <form onSubmit={handleCreateUser} className="space-y-4 p-6">
              <div className="space-y-1.5">
                <label className="type-micro-label block">Full Name *</label>
                <Input
                  required
                  value={newFullName}
                  onChange={(e) => setNewFullName(e.target.value)}
                  placeholder="Rina Kusuma"
                />
              </div>
              <div className="space-y-1.5">
                <label className="type-micro-label block">Email Address *</label>
                <Input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="rina@kopisenja.id"
                />
              </div>
              <div className="space-y-1.5">
                <label className="type-micro-label block">Temporary Password (min 8 chars) *</label>
                <Input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </div>
              <div className="space-y-1.5">
                <label className="type-micro-label block">RBAC Role *</label>
                <Select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as 'admin' | 'internal' | 'client')}
                >
                  <option value="client">Client (Scoped Tenant Portal)</option>
                  <option value="internal">Internal (Read-Only Operations)</option>
                  <option value="admin">Admin (Full System Access)</option>
                </Select>
              </div>
              {newRole === 'client' && (
                <div className="space-y-1.5">
                  <label className="type-micro-label block">Link to Commercial Tenant</label>
                  <Select
                    value={newTenantId}
                    onChange={(e) => setNewTenantId(e.target.value)}
                  >
                    <option value="">Unlinked (prospective tenant)</option>
                    {tenants.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </Select>
                </div>
              )}

              <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3">
                <span className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                  <ShieldAlert className="size-3.5" />
                  Recorded in audit_logs
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setShowCreateModal(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" disabled={creating}>
                    {creating ? 'Creating...' : 'Create Account'}
                  </Button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
