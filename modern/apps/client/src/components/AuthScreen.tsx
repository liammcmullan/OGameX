import { useState } from 'react';
import { Rocket, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../api';
import { useGameStore } from '../store';

export function AuthScreen() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const setToken = useGameStore((s) => s.setToken);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await apiFetch<{ token: string }>(
        mode === 'login' ? '/api/auth/login' : '/api/auth/register',
        { method: 'POST', body: { username, password } },
      );
      setToken(res.token);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-cyan-500/25 bg-slate-900/90 p-7 shadow-2xl shadow-cyan-950/40 backdrop-blur">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-400/30">
            <Rocket className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">OGameX Command</h1>
          <p className="mt-1 text-xs text-slate-400">
            Real-time space strategy on DevBox 3 • Autonomous AI Empires Enabled
          </p>
        </div>

        <div className="mb-5 grid grid-cols-2 rounded-xl bg-slate-950 p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`rounded-lg py-2 transition ${
              mode === 'login'
                ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`rounded-lg py-2 transition ${
              mode === 'register'
                ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            New Commander
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Commander Name</label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={24}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. AdmiralLiam"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Password</label>
            <input
              type="password"
              required
              minLength={4}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-500 py-2.5 text-sm font-semibold text-white shadow-lg shadow-cyan-900/40 hover:from-cyan-400 hover:to-indigo-400 disabled:opacity-50"
          >
            {busy
              ? 'Connecting...'
              : mode === 'login'
                ? 'Launch Command Deck'
                : 'Commission Homeworld'}
          </button>
        </form>

        {mode === 'register' && (
          <div className="mt-4 flex items-center gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-200/90">
            <ShieldCheck className="h-4 w-4 shrink-0 text-amber-400" />
            <span>The first registered Commander automatically receives Universe Admin privileges.</span>
          </div>
        )}

        <div className="mt-6 border-t border-slate-800 pt-3 text-center text-[11px] text-slate-500">
          v{__APP_VERSION__} • <span className="text-amber-300/80">A LIam&apos;s HomeLab App</span>
        </div>
      </div>
    </div>
  );
}
