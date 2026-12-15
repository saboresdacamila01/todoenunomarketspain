'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import type { MultiFactorResolver } from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShoppingCart,
} from 'lucide-react';
import { useStore } from '@/components/providers/StoreProvider';
import {
  extractMfaResolver,
  requestPasswordReset,
  resendVerificationEmail,
  resolveTotpMfaSignIn,
  signInWithEmail,
} from '@/lib/firebase';

function mapAdminAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code: string }).code) : '';
  if (
    code.includes('invalid-credential') ||
    code.includes('wrong-password') ||
    code.includes('user-not-found')
  ) {
    return 'Credenciales incorrectas. Verifica tu correo electrónico y contraseña.';
  }
  if (code.includes('invalid-email')) {
    return 'Introduce una dirección de correo electrónico válida.';
  }
  if (code.includes('too-many-requests')) {
    return 'Demasiados intentos fallidos consecutivos. Espera unos minutos antes de reintentar.';
  }
  if (code.includes('user-disabled')) {
    return 'Esta cuenta ha sido deshabilitada en Firebase Authentication.';
  }
  if (code.includes('operation-not-allowed')) {
    return 'El acceso con correo y contraseña aún no está habilitado en Firebase Authentication.';
  }
  if (code.includes('unauthorized-domain')) {
    return 'Este dominio aún no figura en Dominios autorizados de Firebase Authentication. Añádelo o inicia sesión con correo y contraseña.';
  }
  if (code.includes('popup-closed-by-user')) {
    return 'Ventana de inicio de sesión cerrada antes de completar el acceso.';
  }
  if (code.includes('network-request-failed')) {
    return 'Error de conexión con Firebase. Comprueba tu red e inténtalo de nuevo.';
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'No se pudo completar el inicio de sesión. Inténtalo de nuevo.';
}

export function AdminLoginScreen() {
  const {
    user,
    authDiagnostic,
    authError,
    signIn,
    signOutUser,
    refreshAuthSession,
    getIdToken,
  } = useStore();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  // Password recovery state
  const [resetOpen, setResetOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetLoading, setResetLoading] = useState(false);

  // Brute-force cooldown countdown
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  // Firebase MFA TOTP state
  const [mfaResolver, setMfaResolver] = useState<MultiFactorResolver | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  // Email verification resend & session diagnostic
  const [verificationSent, setVerificationSent] = useState(false);
  const [refreshingSession, setRefreshingSession] = useState(false);
  const [serverDiagnostic, setServerDiagnostic] = useState<string>('');

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  useEffect(() => {
    if (!user || !user.emailVerified) {
      return;
    }
    let active = true;
    getIdToken()
      .then((token) => {
        if (!token || !active) return null;
        return fetch('/api/admin/session', {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
      })
      .then((res) => (res && res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.diagnosticReason) {
          setServerDiagnostic(String(data.diagnosticReason));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user, getIdToken]);

  const checkRateLimit = async (
    targetEmail: string,
    event: 'check' | 'failure' | 'reset',
  ): Promise<{ allowed: boolean; retryAfterSeconds: number }> => {
    try {
      const res = await fetch('/api/admin/auth/rate-limit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: targetEmail, event }),
      });
      const data = await res.json();
      return {
        allowed: Boolean(data?.allowed ?? res.ok),
        retryAfterSeconds: Number(data?.retryAfterSeconds || 0),
      };
    } catch {
      return { allowed: true, retryAfterSeconds: 0 };
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setErrorMsg('Introduce tu correo electrónico y contraseña.');
      return;
    }
    if (cooldownSeconds > 0) {
      setErrorMsg(
        `Acceso bloqueado temporalmente por seguridad. Espera ${cooldownSeconds} s antes de reintentar.`,
      );
      return;
    }

    setSubmitting(true);
    try {
      const pre = await checkRateLimit(cleanEmail, 'check');
      if (!pre.allowed) {
        setCooldownSeconds(pre.retryAfterSeconds || 60);
        setErrorMsg(
          `Demasiados intentos fallidos. Espera ${pre.retryAfterSeconds || 60} segundos antes de volver a intentarlo.`,
        );
        return;
      }

      await signInWithEmail(cleanEmail, password);
      await checkRateLimit(cleanEmail, 'reset');
      setMfaResolver(null);
      setMfaCode('');
    } catch (err) {
      const resolver = extractMfaResolver(err);
      if (resolver) {
        setMfaResolver(resolver);
        setInfoMsg('Introduce el código de 6 dígitos de tu aplicación autenticadora (MFA).');
      } else {
        const failRes = await checkRateLimit(cleanEmail, 'failure');
        if (!failRes.allowed) {
          setCooldownSeconds(failRes.retryAfterSeconds || 60);
        }
        setErrorMsg(mapAdminAuthError(err));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaResolver) return;
    setErrorMsg('');
    setSubmitting(true);
    try {
      await resolveTotpMfaSignIn(mfaResolver, mfaCode);
      setMfaResolver(null);
      setMfaCode('');
    } catch (err) {
      setErrorMsg(mapAdminAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    setErrorMsg('');
    setInfoMsg('');
    setGoogleLoading(true);
    try {
      await signIn();
    } catch (err) {
      const resolver = extractMfaResolver(err);
      if (resolver) {
        setMfaResolver(resolver);
        setInfoMsg('Introduce el código de 6 dígitos de tu segundo factor (MFA).');
      } else {
        setErrorMsg(mapAdminAuthError(err));
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const handlePasswordResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = (resetEmail || email).trim();
    if (!target) {
      setErrorMsg('Introduce el correo electrónico de tu cuenta administrativa.');
      return;
    }
    setResetLoading(true);
    setErrorMsg('');
    setInfoMsg('');
    try {
      await requestPasswordReset(target);
      setInfoMsg(
        'Si existe una cuenta asociada, recibirás un correo de Firebase con el enlace para restablecer tu contraseña.',
      );
      setResetOpen(false);
    } catch (err) {
      setErrorMsg(mapAdminAuthError(err));
    } finally {
      setResetLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!user) return;
    setErrorMsg('');
    try {
      await resendVerificationEmail(user);
      setVerificationSent(true);
      setInfoMsg(
        'Correo de verificación reenviado. Revisa tu bandeja de entrada o carpeta de spam.',
      );
    } catch (err) {
      setErrorMsg(mapAdminAuthError(err));
    }
  };

  const handleRefreshSession = async () => {
    setRefreshingSession(true);
    setErrorMsg('');
    try {
      await refreshAuthSession();
    } finally {
      setRefreshingSession(false);
    }
  };

  // Signed-in state without verified email OR without authorized staff role
  if (user) {
    const needsVerification = !user.emailVerified || authDiagnostic === 'unverified_email';

    return (
      <div className="min-h-screen bg-slate-50 flex flex-col justify-center px-4 py-10">
        <div className="max-w-md w-full mx-auto bg-white border border-slate-200 rounded-2xl shadow-sm p-6 sm:p-8 space-y-6">
          <div className="flex items-center gap-3">
            <span className="relative w-11 h-11 rounded-xl bg-gradient-to-br from-[#0B1B3A] to-[#0077FF] text-white flex items-center justify-center shrink-0">
              <ShoppingCart className="w-5 h-5" />
              <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-[#FF6B00] border-2 border-white" />
            </span>
            <div>
              <p className="text-base font-extrabold text-[#0B1B3A] leading-tight">
                Todo En Uno Market
              </p>
              <p className="text-xs text-slate-500">Acceso administrativo privado</p>
            </div>
          </div>

          {needsVerification ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 space-y-2">
                <div className="flex items-center gap-2 font-bold text-sm">
                  <Mail className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>Verificación de correo requerida</span>
                </div>
                <p className="text-xs leading-relaxed">
                  Has iniciado sesión como <strong>{user.email}</strong>, pero tu correo
                  electrónico todavía no figura como verificado en Firebase Authentication. Por
                  seguridad, las reglas de Firestore bloquean el acceso administrativo hasta que
                  confirmes tu correo.
                </p>
              </div>

              {infoMsg && (
                <p className="text-xs text-green-700 bg-green-50 border border-green-200 rounded-lg p-3 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {infoMsg}
                </p>
              )}
              {errorMsg && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {errorMsg}
                </p>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => void handleRefreshSession()}
                  disabled={refreshingSession}
                  className="w-full h-11 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {refreshingSession ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <RefreshCw className="w-4 h-4" />
                  )}
                  Ya verifiqué mi correo · Comprobar sesión
                </button>
                <button
                  type="button"
                  onClick={() => void handleResendVerification()}
                  disabled={verificationSent}
                  className="w-full h-10 rounded-lg border border-slate-200 hover:bg-slate-50 text-[#0B1B3A] text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {verificationSent
                    ? 'Correo de verificación enviado'
                    : 'Reenviar correo de verificación'}
                </button>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="w-full h-10 rounded-lg text-slate-600 hover:bg-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Cerrar sesión y usar otra cuenta
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-900 space-y-2">
                <div className="flex items-center gap-2 font-bold text-sm">
                  <ShieldAlert className="w-5 h-5 text-red-600 shrink-0" />
                  <span>Acceso no autorizado</span>
                </div>
                <p className="text-xs leading-relaxed">
                  {(user.emailVerified ? serverDiagnostic : '') ||
                    authError ||
                    (authDiagnostic === 'inactive_staff'
                      ? 'Tu cuenta administrativa ha sido desactivada temporalmente.'
                      : 'La sesión actual no dispone de permisos administrativos activos en Todo En Uno Market.')}
                </p>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs text-slate-600 space-y-1">
                <p>
                  Correo autenticado: <strong className="text-[#0B1B3A]">{user.email}</strong>
                </p>
                <p>
                  Identificador UID:{' '}
                  <code className="font-mono text-[11px] bg-white px-1.5 py-0.5 rounded border border-slate-200 select-all">
                    {user.uid}
                  </code>
                </p>
                <p className="text-[11px] text-slate-500 pt-1">
                  El acceso administrativo no permite autorregistro libre. Un Super Administrador
                  debe autorizar tu correo o UID desde Usuarios y permisos.
                </p>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => void handleRefreshSession()}
                  disabled={refreshingSession}
                  className="w-full h-10 rounded-lg bg-[#0B1B3A] hover:bg-[#142c5c] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {refreshingSession ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  Actualizar permisos de sesión
                </button>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="w-full h-10 rounded-lg border border-slate-200 hover:bg-slate-50 text-[#0B1B3A] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Cerrar sesión
                </button>
              </div>
            </div>
          )}

          <div className="pt-2 border-t border-slate-100 text-center">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-[#0077FF]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Volver a la tienda pública
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center px-4 py-10">
      <div className="max-w-md w-full mx-auto space-y-5">
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6 sm:p-8 space-y-6">
          {/* Logotipo Todo En Uno Market */}
          <div className="flex flex-col items-center text-center space-y-2.5">
            <div className="relative w-14 h-14 rounded-2xl bg-gradient-to-br from-[#0B1B3A] to-[#0077FF] text-white flex items-center justify-center shadow-sm">
              <ShoppingCart className="w-7 h-7" />
              <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-[#FF6B00] border-2 border-white" />
              <span className="absolute bottom-1.5 left-1.5 w-2 h-2 rounded-full bg-[#FACC15]" />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#0077FF]">
                Todo En Uno Market · España
              </p>
              <h1 className="text-2xl font-extrabold text-[#0B1B3A] tracking-tight mt-0.5">
                Acceso administrativo
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                Área privada reservada exclusivamente para personal autorizado.
              </p>
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && (
            <div className="p-3.5 rounded-xl bg-green-50 border border-green-200 text-green-800 text-xs flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-green-600" />
              <span>{infoMsg}</span>
            </div>
          )}

          {mfaResolver ? (
            <form onSubmit={handleMfaSubmit} className="space-y-4">
              <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-[#0B1B3A] flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-[#0077FF] shrink-0 mt-0.5" />
                <span>
                  Verificación en dos pasos (MFA) requerida para completar tu inicio de sesión.
                </span>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#0B1B3A] mb-1.5">
                  Código de verificación TOTP (6 dígitos)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="000000"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-200 text-sm font-mono tracking-widest text-center text-[#0B1B3A] focus:outline-none focus:border-[#0077FF]"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                Verificar e iniciar sesión
              </button>
              <button
                type="button"
                onClick={() => {
                  setMfaResolver(null);
                  setMfaCode('');
                }}
                className="w-full text-xs font-semibold text-slate-500 hover:text-[#0B1B3A] cursor-pointer"
              >
                Cancelar verificación MFA
              </button>
            </form>
          ) : resetOpen ? (
            <form onSubmit={handlePasswordResetSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#0B1B3A] mb-1.5">
                  Correo electrónico de la cuenta
                </label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={resetEmail || email}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="correo@todoenunomarket.com"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-200 text-sm text-[#0B1B3A] focus:outline-none focus:border-[#0077FF]"
                />
              </div>
              <button
                type="submit"
                disabled={resetLoading}
                className="w-full h-11 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {resetLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                Enviar enlace de recuperación
              </button>
              <button
                type="button"
                onClick={() => setResetOpen(false)}
                className="w-full text-xs font-semibold text-slate-600 hover:text-[#0B1B3A] cursor-pointer"
              >
                Volver al inicio de sesión
              </button>
            </form>
          ) : (
            <div className="space-y-5">
              <form onSubmit={handleEmailLogin} className="space-y-4">
                <div>
                  <label
                    htmlFor="admin-email"
                    className="block text-xs font-bold text-[#0B1B3A] mb-1.5"
                  >
                    Correo electrónico
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="admin-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="admin@todoenunomarket.es"
                      className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-slate-200 text-sm text-[#0B1B3A] focus:outline-none focus:border-[#0077FF]"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="admin-password"
                      className="block text-xs font-bold text-[#0B1B3A]"
                    >
                      Contraseña
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setResetEmail(email);
                        setResetOpen(true);
                        setErrorMsg('');
                        setInfoMsg('');
                      }}
                      className="text-xs font-semibold text-[#0077FF] hover:underline cursor-pointer"
                    >
                      ¿Has olvidado tu contraseña?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="admin-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full h-11 pl-10 pr-11 rounded-lg border border-slate-200 text-sm text-[#0B1B3A] focus:outline-none focus:border-[#0077FF]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-slate-400 hover:text-[#0B1B3A] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || cooldownSeconds > 0}
                  className="w-full h-11 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer disabled:opacity-60"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Verificando credenciales...</span>
                    </>
                  ) : cooldownSeconds > 0 ? (
                    <span>Bloqueo temporal ({cooldownSeconds} s)</span>
                  ) : (
                    <>
                      <KeyRound className="w-4 h-4" />
                      <span>Iniciar sesión</span>
                    </>
                  )}
                </button>
              </form>

              <div className="relative flex items-center py-0.5">
                <div className="flex-grow border-t border-slate-200" />
                <span className="shrink mx-3 text-[11px] font-medium text-slate-400">
                  o acceso corporativo autorizado
                </span>
                <div className="flex-grow border-t border-slate-200" />
              </div>

              <button
                type="button"
                onClick={() => void handleGoogleLogin()}
                disabled={googleLoading}
                className="w-full h-10 rounded-lg border border-slate-200 hover:bg-slate-50 text-[#0B1B3A] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                {googleLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-[#0077FF]" />
                )}
                <span>Continuar con Google (cuentas autorizadas)</span>
              </button>
            </div>
          )}

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Lock className="w-3 h-3" />
              Sin registro público
            </span>
            <Link href="/" className="hover:text-[#0077FF] font-medium">
              ← Ir a tienda
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
