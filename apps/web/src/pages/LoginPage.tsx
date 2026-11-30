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
    <div className="relative flex min-h-screen w-full flex-col justify-between text-[var(--ink)]">
      {/* Top Floating Luxury Bar */}
      <header className="relative z-10 flex h-[72px] items-center justify-between px-6 lg:px-10">
        <div className="flex items-center gap-2.5 rounded-full border border-black/[0.06] bg-white/85 py-1.5 pl-2 pr-3.5 shadow-[0_4px_18px_rgba(14,15,18,0.04)] backdrop-blur-md">
          <div className="flex size-8 items-center justify-center rounded-full bg-[var(--ink)] text-white">
            <Layers className="size-4" />
          </div>
          <span className="text-[14.5px] font-semibold tracking-[-0.03em]">INTIVA</span>
          <span className="font-mono-data rounded-full bg-black/[0.05] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--text-secondary)]">
            v2
          </span>
        </div>

        <span className="font-mono-data hidden rounded-full border border-black/[0.06] bg-white/75 px-3.5 py-1.5 text-[11px] text-[var(--text-secondary)] backdrop-blur-md sm:inline-block">
          PT INTI BANDUNG · SPATIAL ASSET OS
        </span>
      </header>

      {/* Main Centered Frosted Login Card */}
      <main className="relative z-10 flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-[440px] overflow-hidden rounded-[24px] border border-black/[0.07] bg-white/90 shadow-[0_24px_70px_rgba(14,15,18,0.08)] backdrop-blur-xl">
          <div className="border-b border-black/[0.05] px-8 pt-8 pb-6">
            <p className="type-micro-label mb-2">Workspace Authentication</p>
            <h1 className="text-[28px] font-semibold tracking-[-0.03em] leading-tight text-[var(--ink)]">
              Sign in to INTIVA
            </h1>
            <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
              Access spatial floorplans, portfolio telemetry, and commercial lease controls.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 px-8 py-6">
            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-[16px] border border-[var(--brand-danger-border)] bg-[var(--brand-danger-surface)] px-4 py-3 text-[13px] text-[var(--brand-danger-text)]"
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
                <Mail className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <Input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@intiva.id"
                  className="pl-10"
                  hasError={Boolean(errorMsg)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="login-password" className="type-micro-label block">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <Input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="pl-10"
                  hasError={Boolean(errorMsg)}
                />
              </div>
            </div>

            <Button type="submit" className="mt-2 w-full" disabled={submitting}>
              {submitting ? 'Authenticating...' : 'Continue to Workspace'}
              {!submitting && <ArrowRight className="size-4" />}
            </Button>
          </form>

          {/* Seeded Role Switcher Helper */}
          <div className="border-t border-black/[0.05] bg-black/[0.02] px-8 py-5">
            <div className="type-micro-label mb-2.5">Seeded Quick-Access Accounts</div>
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
                  className="rounded-[14px] border border-black/[0.07] bg-white px-3 py-2 text-left transition-all hover:border-black/[0.18] hover:shadow-xs cursor-pointer"
                >
                  <div className="text-[12px] font-semibold text-[var(--ink)] truncate">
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

      <footer className="relative z-10 flex h-12 items-center justify-between px-6 lg:px-10 text-[12px] text-[var(--text-muted)]">
        <span>INTIVA v2 · Luxury Spatial Asset Management</span>
        <span className="font-mono-data">HttpOnly Session Auth · RBAC</span>
      </footer>
    </div>
  );
}
