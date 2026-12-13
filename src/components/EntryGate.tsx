import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Lock, User, Eye, EyeOff, ShieldCheck, AlertTriangle, CheckCircle2, Smile, Frown } from 'lucide-react';

export type GateRole = 'full' | 'guest';

const GateRoleContext = createContext<GateRole>('guest');

export const useGateRole = (): GateRole => useContext(GateRoleContext);

interface EntryGateProps {
  children: React.ReactNode;
}

const GATE_SESSION_KEY = 'trading_bingo_frontend_gate_user';

interface AllowedAccount {
  user: string;
  password: string;
}

function parseAllowedAccounts(): AllowedAccount[] {
  const rawUsers = String(
    import.meta.env.VITE_APP_USERS ||
    import.meta.env.VITE_APP_USER ||
    import.meta.env.VITE_APP_USERNAME ||
    ''
  );
  const sharedPassword = String(import.meta.env.VITE_APP_PASSWORD || '');

  return rawUsers
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const sepIdx = entry.indexOf(':');
      if (sepIdx > 0) {
        return {
          user: entry.slice(0, sepIdx).trim(),
          password: entry.slice(sepIdx + 1),
        };
      }
      return { user: entry, password: sharedPassword };
    })
    .filter((acc) => Boolean(acc.user && acc.password));
}

export const EntryGate: React.FC<EntryGateProps> = ({ children }) => {
  const allowedAccounts = parseAllowedAccounts();
  const isConfigured = allowedAccounts.length > 0;

  const resolveRole = (savedUser: string | null): GateRole | null => {
    if (!savedUser) return null;
    if (allowedAccounts.some((acc) => acc.user === savedUser)) return 'full';
    if (savedUser.startsWith('user')) return 'guest';
    return null;
  };

  const [verifiedRole, setVerifiedRole] = useState<GateRole | null>(() => {
    if (!isConfigured || typeof window === 'undefined') return null;
    try {
      const savedUser = window.sessionStorage.getItem(GATE_SESSION_KEY);
      return resolveRole(savedUser);
    } catch {
      return null;
    }
  });
  const isVerified = verifiedRole !== null;

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [passwordAttempt, setPasswordAttempt] = useState<'idle' | 'wrong' | 'correct'>('idle');
  const [dodgeOffset, setDodgeOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const passwordBoxRef = useRef<HTMLDivElement | null>(null);
  const unlockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const enteredUser = username.trim();
  const matchedAccount = allowedAccounts.find((acc) => acc.user === enteredUser) || null;
  const isGuestUser = !matchedAccount && enteredUser.startsWith('user');
  const expectedPassword = matchedAccount
    ? matchedAccount.password
    : isGuestUser
    ? `${enteredUser}@987*`
    : '';
  const isUserMatched = Boolean(matchedAccount || isGuestUser);
  const isPasswordMatched = Boolean(isUserMatched && expectedPassword && password === expectedPassword);

  useEffect(() => {
    return () => {
      if (unlockTimerRef.current) clearTimeout(unlockTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (isUserMatched) {
      setDodgeOffset({ x: 0, y: 0 });
    } else {
      setPassword('');
      setShowPassword(false);
      setPasswordAttempt('idle');
    }
  }, [isUserMatched]);

  const dodgePasswordBar = (point?: { clientX: number; clientY: number }) => {
    if (isUserMatched) return;

    const rect = passwordBoxRef.current?.getBoundingClientRect();
    const vw = typeof window !== 'undefined' ? window.innerWidth : 800;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 600;

    // Pick a new offset outside the cursor/touch point within visible viewport bounds
    let nextX = dodgeOffset.x >= 0 ? -150 : 150;
    let nextY = dodgeOffset.y >= 0 ? -75 : 95;

    if (rect && point) {
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const dx = centerX - point.clientX;
      const dy = centerY - point.clientY;
      const dirX = dx >= 0 ? 1 : -1;
      const dirY = dy >= 0 ? 1 : -1;
      const jitterX = 120 + Math.round(Math.random() * 80);
      const jitterY = 65 + Math.round(Math.random() * 65);
      nextX = dodgeOffset.x + dirX * jitterX;
      nextY = dodgeOffset.y + dirY * jitterY;

      // Clamp or flip if heading too close to edge
      const baseLeft = rect.left - dodgeOffset.x;
      const baseTop = rect.top - dodgeOffset.y;
      const maxRight = Math.max(80, vw - (baseLeft + rect.width) - 16);
      const maxLeft = -Math.max(80, baseLeft - 16);
      const maxDown = Math.max(60, vh - (baseTop + rect.height) - 16);
      const maxUp = -Math.max(60, baseTop - 16);

      if (nextX > maxRight) nextX = maxLeft;
      if (nextX < maxLeft) nextX = maxRight;
      if (nextY > maxDown) nextY = maxUp;
      if (nextY < maxUp) nextY = maxDown;
    }

    setDodgeOffset({ x: Math.round(nextX), y: Math.round(nextY) });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!isConfigured) {
      setErrorMessage(
        'Access credentials (VITE_APP_USER / VITE_APP_USERS and VITE_APP_PASSWORD) are not configured in Option-Chain-Frontend/.env.'
      );
      return;
    }

    if (!isUserMatched) {
      setPassword('');
      setPasswordAttempt('wrong');
      setErrorMessage('User does not match. Enter a valid User before entering Password.');
      dodgePasswordBar();
      return;
    }

    if (!password || expectedPassword !== password) {
      setVerifiedRole(null);
      setPasswordAttempt('wrong');
      setErrorMessage('Invalid Password for this User. Access denied.');
      return;
    }

    const nextRole: GateRole = matchedAccount ? 'full' : 'guest';
    setPasswordAttempt('correct');
    try {
      window.sessionStorage.setItem(GATE_SESSION_KEY, enteredUser);
    } catch {
      // ignore storage errors
    }
    if (unlockTimerRef.current) clearTimeout(unlockTimerRef.current);
    unlockTimerRef.current = setTimeout(() => {
      setPassword('');
      setVerifiedRole(nextRole);
    }, 650);
  };

  if (isVerified && verifiedRole) {
    return <GateRoleContext.Provider value={verifiedRole}>{children}</GateRoleContext.Provider>;
  }

  const faceMode: 'happy' | 'sad' | 'neutral' =
    passwordAttempt === 'correct'
      ? 'happy'
      : passwordAttempt === 'wrong'
      ? 'sad'
      : enteredUser.length > 0 && !isUserMatched
      ? 'sad'
      : isUserMatched
      ? 'happy'
      : 'neutral';

  const faceCaption =
    passwordAttempt === 'correct'
      ? 'Password correct! Welcome in!'
      : passwordAttempt === 'wrong'
      ? 'Incorrect Password!'
      : enteredUser.length > 0 && !isUserMatched
      ? 'User not recognized!'
      : isPasswordMatched
      ? 'Password matched!'
      : matchedAccount
      ? `${matchedAccount.user} ji matched! Enter password below.`
      : isGuestUser
      ? 'Guest user Activated'
      : null;

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-gray-900 to-slate-950 flex items-center justify-center px-4 py-8 text-slate-100 overflow-hidden">
      <div className="w-full max-w-md bg-slate-900/95 border border-slate-800 rounded-2xl shadow-2xl p-8 space-y-6 overflow-visible">
        <div className="text-center space-y-3">
          <div className="flex flex-col items-center gap-2">
            <div
              className={`inline-flex items-center justify-center w-24 h-24 rounded-full border-2 mx-auto transition-all duration-300 shadow-lg ${
                faceMode === 'happy'
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300 shadow-emerald-500/30 scale-105'
                  : faceMode === 'sad'
                  ? 'bg-rose-500/20 border-rose-400 text-rose-300 shadow-rose-500/30 scale-105'
                  : 'bg-cyan-500/15 border-cyan-500/30 text-cyan-400 shadow-cyan-500/15'
              }`}
            >
              {faceMode === 'happy' ? (
                <Smile className="w-16 h-16 stroke-[2]" />
              ) : faceMode === 'sad' ? (
                <Frown className="w-16 h-16 stroke-[2]" />
              ) : (
                <ShieldCheck className="w-12 h-12" />
              )}
            </div>
            {faceCaption && (
              <span
                className={`text-xs font-extrabold tracking-wide uppercase ${
                  faceMode === 'happy' ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {faceCaption}
              </span>
            )}
          </div>
          <h1 className="text-2xl font-black tracking-tight bg-gradient-to-r from-emerald-400 via-cyan-300 to-blue-400 bg-clip-text text-transparent">
            Welcome to the world of trading.
          </h1>
          <p className="text-sm font-medium text-slate-300">
            Before getting into this amazing world Identify Yourself:
          </p>
        </div>

        {(errorMessage || !isConfigured) && (
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 text-xs">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>
              {errorMessage ||
                'Add VITE_APP_USER (or VITE_APP_USERS) and VITE_APP_PASSWORD in Option-Chain-Frontend/.env to unlock access.'}
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="gate-user" className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5">
              User:
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="gate-user"
                type="text"
                autoComplete="username"
                autoFocus
                required
                value={username}
                onChange={(e) => {
                  setErrorMessage(null);
                  setPasswordAttempt('idle');
                  setUsername(e.target.value);
                }}
                placeholder="Enter username"
                className={`w-full pl-10 pr-10 py-2.5 bg-slate-950 border rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 ${
                  isUserMatched
                    ? 'border-emerald-500/70 focus:ring-emerald-500/50 focus:border-emerald-400'
                    : 'border-slate-700 focus:ring-cyan-500/60 focus:border-cyan-500'
                }`}
              />
              {isUserMatched && (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
              )}
            </div>
          </div>

          <div
            ref={passwordBoxRef}
            onMouseEnter={(e) => dodgePasswordBar(e)}
            onMouseMove={(e) => dodgePasswordBar(e)}
            onPointerEnter={(e) => dodgePasswordBar(e)}
            onPointerMove={(e) => dodgePasswordBar(e)}
            onPointerDown={(e) => {
              if (!isUserMatched) {
                e.preventDefault();
                dodgePasswordBar(e);
              }
            }}
            onTouchStart={(e) => {
              if (!isUserMatched) {
                e.preventDefault();
                dodgePasswordBar(e.touches[0]);
              }
            }}
            style={{
              transform: `translate(${dodgeOffset.x}px, ${dodgeOffset.y}px)`,
            }}
            className={`transition-transform duration-150 ease-out will-change-transform select-none ${
              !isUserMatched ? 'cursor-not-allowed' : ''
            }`}
          >
            <label htmlFor="gate-password" className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5">
              Password:
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="gate-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                readOnly={!isUserMatched}
                tabIndex={isUserMatched ? 0 : -1}
                required
                value={password}
                onFocus={(e) => {
                  if (!isUserMatched) {
                    e.currentTarget.blur();
                    dodgePasswordBar();
                  }
                }}
                onChange={(e) => {
                  if (isUserMatched) {
                    setErrorMessage(null);
                    setPasswordAttempt('idle');
                    setPassword(e.target.value);
                  }
                }}
                placeholder={isUserMatched ? 'Enter password' : 'Identify valid User first...'}
                className={`w-full pl-10 pr-11 py-2.5 bg-slate-950 border rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 ${
                  isUserMatched
                    ? 'border-slate-700 focus:ring-cyan-500/60 focus:border-cyan-500'
                    : 'border-rose-500/50 text-slate-500 pointer-events-none'
                }`}
              />
              <button
                type="button"
                tabIndex={isUserMatched ? 0 : -1}
                onClick={() => {
                  if (isUserMatched) setShowPassword((prev) => !prev);
                }}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className={`absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 ${
                  !isUserMatched ? 'pointer-events-none opacity-40' : ''
                }`}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={!isUserMatched}
            className="w-full py-3 rounded-xl font-black text-sm text-white bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 disabled:opacity-40 disabled:cursor-not-allowed transition-all shadow-lg shadow-cyan-500/20"
          >
            Identify & Enter
          </button>
        </form>
      </div>
    </div>
  );
};

export default EntryGate;
