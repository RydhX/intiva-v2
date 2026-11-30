import { AlertCircle, ArrowRight, Layers, Lock, Mail } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { ApiClientError } from '@/lib/api';

const QUICK_ACCOUNTS = [
  { label: 'Admin', email: 'admin@intiva.id', pass: 'Admin123!' },
  { label: 'Internal Ops', email: 'ops@intiva.id', pass: 'Internal123!' },
  { label: 'Client Portal', email: 'client@nusantaratech.co.id', pass: 'Client123!' },
] as const;

export function LoginPage() {
  const { user, isLoading, login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const rawNext = searchParams.get('next');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isLoading && user) {
    const dest = rawNext || (user.role === 'client' ? '/portal' : '/');
    return <Navigate to={dest} replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const loggedIn = await login({ email: email.trim(), password });
      const dest = rawNext || (loggedIn.role === 'client' ? '/portal' : '/');
      navigate(dest, { replace: true });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Unable to sign in. Check API connectivity and try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen w-full flex-col justify-between bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Subtle architectural blueprint dot-grid backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-50"
        style={{
          backgroundImage:
            'radial-gradient(var(--border-strong) 0.75px, transparent 0.75px)',
          backgroundSize: '20px 20px',
        }}
      />

      {/* Top architectural bar */}
      <header className="relative z-10 flex h-14 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-6 backdrop-blur-sm">
        <div className="flex items-center gap-2.5">
          <div className="flex size-7 items-center justify-center rounded-md border border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--bg-surface)]">
            <Layers className="size-4" />
          </div>
          <span className="text-[13px] font-semibold tracking-[-0.02em]">
            INTIVA <span className="font-mono-data text-[11px] text-[var(--text-muted)]">v2</span>
          </span>
        </div>
        <span className="font-mono-data text-[11px] text-[var(--text-muted)]">
          EPSG:4326 · SPATIAL ASSET OS
        </span>
      </header>

      {/* Main Centered Login Card */}
      <main className="relative z-10 flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-[400px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="border-b border-[var(--border-subtle)] px-6 py-5">
            <p className="type-micro-label mb-1.5">Operator Authentication</p>
            <h1 className="type-page-title">Sign in to INTIVA</h1>
            <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
              Access spatial floorplans, asset telemetry, and contract allocation controls.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-md border border-[var(--brand-danger-border)] bg-[var(--brand-danger-surface)] px-3 py-2.5 text-[12px] text-[var(--brand-danger-text)]"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="login-email" className="type-micro-label block">
                Email Address
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <Input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@intiva.id"
                  className="pl-9"
                  hasError={Boolean(errorMsg)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="login-password" className="type-micro-label block">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <Input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="pl-9"
                  hasError={Boolean(errorMsg)}
                />
              </div>
            </div>

            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? 'Authenticating...' : 'Continue to Workspace'}
              {!submitting && <ArrowRight className="size-4" />}
            </Button>
          </form>

          {/* Seeded Role Switcher Helper for local verification */}
          <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-6 py-4 rounded-b-lg">
            <div className="type-micro-label mb-2">Seeded Development Accounts</div>
            <div className="grid grid-cols-3 gap-2">
              {QUICK_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword(acc.pass);
                    setErrorMsg(null);
                  }}
                  className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                >
                  <div className="text-[11px] font-medium text-[var(--text-primary)] truncate">
                    {acc.label}
                  </div>
                  <div className="font-mono-data text-[10px] text-[var(--text-muted)] truncate">
                    {acc.email.split('@')[0]}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </main>

      <footer className="relative z-10 flex h-11 items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 text-[11px] text-[var(--text-muted)]">
        <span>INTIVA v2 · Spatial Asset Management</span>
        <span className="font-mono-data">HttpOnly Session Auth · RBAC</span>
      </footer>
    </div>
  );
}
