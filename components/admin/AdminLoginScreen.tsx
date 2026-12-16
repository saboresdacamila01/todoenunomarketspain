'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { MultiFactorResolver } from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  LifeBuoy,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Printer,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShoppingCart,
  UserCheck,
} from 'lucide-react';
import { useStore } from '@/components/providers/StoreProvider';
import {
  extractMfaResolver,
  requestPasswordReset,
  resendVerificationEmail,
  resolveTotpMfaSignIn,
  signInWithEmail,
} from '@/lib/firebase';

type AuthViewMode = 'login' | 'reset' | 'emergency' | 'bootstrap';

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
  return 'No se pudo completar la operación. Inténtalo de nuevo.';
}

export function AdminLoginScreen() {
  const searchParams = useSearchParams();
  const {
    user,
    authDiagnostic,
    authError,
    signIn,
    signOutUser,
    refreshAuthSession,
    getIdToken,
  } = useStore();

  const [viewMode, setViewMode] = useState<AuthViewMode>(() =>
    searchParams.get('setup') === '1' ? 'bootstrap' : 'login',
  );

  // Main login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  // Normal password reset state
  const [resetEmail, setResetEmail] = useState('');
  const [resetLoading, setResetLoading] = useState(false);

  // Emergency code recovery state
  const [emergEmail, setEmergEmail] = useState('');
  const [emergCode, setEmergCode] = useState('');
  const [emergNewPassword, setEmergNewPassword] = useState('');
  const [emergConfirmPassword, setEmergConfirmPassword] = useState('');
  const [showEmergPassword, setShowEmergPassword] = useState(false);
  const [emergLoading, setEmergLoading] = useState(false);
  const [emergIamBlocked, setEmergIamBlocked] = useState(false);

  // Protected initial super_admin bootstrap state
  const [bootstrapAvailable, setBootstrapAvailable] = useState(false);
  const [setupToken, setSetupToken] = useState('');
  const [setupName, setSetupName] = useState('');
  const [setupEmail, setSetupEmail] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [showSetupPassword, setShowSetupPassword] = useState(false);
  const [setupLoading, setSetupLoading] = useState(false);
  const [setupIamBlocked, setSetupIamBlocked] = useState(false);
  const [generatedInitialCode, setGeneratedInitialCode] = useState<{
    code: string;
    codeId: string;
    email: string;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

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
    let active = true;
    fetch('/api/admin/bootstrap', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const canBootstrap = Boolean(data.setupConfigured && data.superAdminExists !== true);
        setBootstrapAvailable(canBootstrap);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!user || !user.emailVerified) return;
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

  const switchMode = (next: AuthViewMode) => {
    setErrorMsg('');
    setInfoMsg('');
    setEmergIamBlocked(false);
    setSetupIamBlocked(false);
    setViewMode(next);
  };

  const checkRateLimit = async (
    targetEmail: string,
    event: 'check' | 'failure' | 'reset',
    scope: 'login' | 'emergency_recover' | 'bootstrap' = 'login',
  ): Promise<{ allowed: boolean; retryAfterSeconds: number }> => {
    try {
      const res = await fetch('/api/admin/auth/rate-limit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: targetEmail, event, scope }),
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
      const pre = await checkRateLimit(cleanEmail, 'check', 'login');
      if (!pre.allowed) {
        setCooldownSeconds(pre.retryAfterSeconds || 60);
        setErrorMsg(
          `Demasiados intentos fallidos. Espera ${pre.retryAfterSeconds || 60} segundos antes de volver a intentarlo.`,
        );
        return;
      }

      await signInWithEmail(cleanEmail, password);
      await checkRateLimit(cleanEmail, 'reset', 'login');
      setMfaResolver(null);
      setMfaCode('');
    } catch (err) {
      const resolver = extractMfaResolver(err);
      if (resolver) {
        setMfaResolver(resolver);
        setInfoMsg('Introduce el código de 6 dígitos de tu aplicación autenticadora (MFA).');
      } else {
        const failRes = await checkRateLimit(cleanEmail, 'failure', 'login');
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
        'Si existe una cuenta asociada, recibirás un correo electrónico de Firebase con el enlace oficial para restablecer tu contraseña.',
      );
      setViewMode('login');
    } catch (err) {
      setErrorMsg(mapAdminAuthError(err));
    } finally {
      setResetLoading(false);
    }
  };

  const handleEmergencyRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    setEmergIamBlocked(false);

    const targetEmail = (emergEmail || email).trim();
    if (!targetEmail || !emergCode.trim() || !emergNewPassword) {
      setErrorMsg('Completa correo electrónico, código de emergencia y nueva contraseña.');
      return;
    }
    if (emergNewPassword !== emergConfirmPassword) {
      setErrorMsg('Las contraseñas introducidas no coinciden.');
      return;
    }

    setEmergLoading(true);
    try {
      const res = await fetch('/api/admin/auth/emergency-recover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: targetEmail,
          recoveryCode: emergCode.trim(),
          newPassword: emergNewPassword,
        }),
      });
      const data = await res.json();

      if (res.status === 429 && data?.retryAfterSeconds) {
        setCooldownSeconds(Number(data.retryAfterSeconds));
      }
      if (data?.code === 'FIREBASE_IAM_UNAVAILABLE') {
        setEmergIamBlocked(true);
      }

      if (!res.ok) {
        setErrorMsg(data?.error || 'No se pudo validar el código de emergencia.');
        return;
      }

      setEmergCode('');
      setEmergNewPassword('');
      setEmergConfirmPassword('');
      setEmail(targetEmail);
      setPassword('');
      setViewMode('login');
      setInfoMsg(
        data?.message ||
          'Contraseña restablecida con éxito. Inicia sesión ahora con tu nueva contraseña.',
      );
    } catch {
      setErrorMsg('Error de conexión con el servidor al validar el código de emergencia.');
    } finally {
      setEmergLoading(false);
    }
  };

  const handleBootstrapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    setSetupIamBlocked(false);

    if (!setupToken.trim() || !setupName.trim() || !setupEmail.trim() || !setupPassword) {
      setErrorMsg('Todos los campos son obligatorios para la configuración inicial.');
      return;
    }

    setSetupLoading(true);
    try {
      const res = await fetch('/api/admin/bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          setupToken: setupToken.trim(),
          displayName: setupName.trim(),
          email: setupEmail.trim(),
          password: setupPassword,
        }),
      });
      const data = await res.json();

      if (data?.code === 'FIREBASE_IAM_UNAVAILABLE') {
        setSetupIamBlocked(true);
      }
      if (res.status === 429 && data?.retryAfterSeconds) {
        setCooldownSeconds(Number(data.retryAfterSeconds));
      }

      if (!res.ok) {
        setErrorMsg(data?.error || 'No se pudo completar el aprovisionamiento inicial.');
        return;
      }

      setGeneratedInitialCode({
        code: String(data.recoveryCode || ''),
        codeId: String(data.codeId || ''),
        email: String(data.email || setupEmail.trim()),
      });
      setSetupToken('');
      setSetupPassword('');
      setEmail(String(data.email || setupEmail.trim()));
      setInfoMsg(
        data?.message ||
          'Cuenta de Super Administrador creada. Guarda tu código de emergencia en un lugar seguro.',
      );
    } catch {
      setErrorMsg('No se pudo conectar con el servidor de aprovisionamiento.');
    } finally {
      setSetupLoading(false);
    }
  };

  const handleCopyInitialCode = async () => {
    if (!generatedInitialCode?.code) return;
    try {
      await navigator.clipboard.writeText(generatedInitialCode.code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2500);
    } catch {
      // ignore clipboard errors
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
      <div className="min-h-screen bg-gradient-to-br from-[#0B1B3A] via-[#102652] to-[#0B1B3A] flex flex-col justify-center px-4 py-10">
        <div className="max-w-md w-full mx-auto bg-white border border-slate-200 rounded-2xl shadow-xl p-6 sm:p-8 space-y-6">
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
                  debe autorizar tu cuenta desde Seguridad y acceso / Usuarios y permisos.
                </p>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => void handleRefreshSession()}
                  disabled={refreshingSession}
                  className="w-full h-11 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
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
    <div className="min-h-screen bg-gradient-to-br from-[#0B1B3A] via-[#0F2552] to-[#08142B] flex flex-col justify-center px-4 py-10 relative overflow-hidden">
      {/* Subtle decorative radial glow matching brand palette */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-24 w-96 h-96 rounded-full bg-[#0077FF]/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -left-24 w-80 h-80 rounded-full bg-[#FF6B00]/10 blur-3xl"
      />

      <div className="max-w-md w-full mx-auto relative z-10 space-y-5">
        <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl p-6 sm:p-8 space-y-6">
          {/* Identidad visual Todo En Uno Market */}
          <div className="flex flex-col items-center text-center space-y-2.5">
            <div className="relative w-14 h-14 rounded-2xl bg-gradient-to-br from-[#0B1B3A] to-[#0077FF] text-white flex items-center justify-center shadow-md">
              <ShoppingCart className="w-7 h-7" />
              <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-[#FF6B00] border-2 border-white" />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-widest text-[#0077FF]">
                Todo En Uno Market · España
              </p>
              <h1 className="text-2xl font-extrabold text-[#0B1B3A] tracking-tight mt-0.5">
                {viewMode === 'emergency'
                  ? 'Recuperación de emergencia'
                  : viewMode === 'reset'
                    ? 'Recuperar contraseña'
                    : viewMode === 'bootstrap'
                      ? 'Configuración inicial'
                      : 'Acceso administrativo'}
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                {viewMode === 'emergency'
                  ? 'Restablece la cuenta del propietario con tu código único de emergencia.'
                  : viewMode === 'reset'
                    ? 'Te enviaremos el enlace oficial de recuperación de Firebase a tu correo.'
                    : viewMode === 'bootstrap'
                      ? 'Aprovisionamiento protegido de primer Super Administrador.'
                      : 'Panel privado exclusivo para administración y gestión operativa.'}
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

          {/* One-time generated recovery code modal inside setup */}
          {generatedInitialCode ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-amber-950 uppercase tracking-wide">
                    Código de emergencia (Uso único)
                  </span>
                  <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-white border border-amber-200 text-amber-900">
                    {generatedInitialCode.codeId}
                  </span>
                </div>
                <p className="text-xs text-amber-900 leading-relaxed">
                  Guarda este código fuera de internet en un lugar seguro.{' '}
                  <strong>Solo se muestra esta vez</strong>, nunca se envía por correo y permite
                  recuperar el acceso para <strong>{generatedInitialCode.email}</strong>.
                </p>
                <div className="p-3 rounded-lg bg-[#0B1B3A] text-white font-mono text-xs sm:text-sm tracking-wider text-center select-all break-all">
                  {generatedInitialCode.code}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyInitialCode()}
                    className="flex-1 h-9 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-[#0B1B3A] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {copiedCode ? (
                      <Check className="w-3.5 h-3.5 text-green-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedCode ? 'Copiado' : 'Copiar código'}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="flex-1 h-9 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-[#0B1B3A] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Imprimir
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setGeneratedInitialCode(null);
                  switchMode('login');
                }}
                className="w-full h-11 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold cursor-pointer"
              >
                Ya he guardado el código · Ir a iniciar sesión
              </button>
            </div>
          ) : mfaResolver ? (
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
          ) : viewMode === 'reset' ? (
            <form onSubmit={handlePasswordResetSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="admin-reset-email"
                  className="block text-xs font-bold text-[#0B1B3A] mb-1.5"
                >
                  Correo electrónico de la cuenta
                </label>
                <input
                  id="admin-reset-email"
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
              <div className="flex flex-col gap-2 pt-1 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setEmergEmail(resetEmail || email);
                    switchMode('emergency');
                  }}
                  className="text-xs font-semibold text-[#FF6B00] hover:underline cursor-pointer"
                >
                  ¿No puedes acceder al correo? Usar código de emergencia
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="text-xs font-semibold text-slate-600 hover:text-[#0B1B3A] cursor-pointer"
                >
                  ← Volver al inicio de sesión
                </button>
              </div>
            </form>
          ) : viewMode === 'emergency' ? (
            <form onSubmit={handleEmergencyRecoverySubmit} className="space-y-4">
              {emergIamBlocked && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs space-y-1.5">
                  <p className="font-bold">Permisos IAM de servidor requeridos</p>
                  <p className="leading-relaxed">
                    Para restablecer contraseñas sin haber iniciado sesión previa, el servidor
                    necesita permisos IAM de Firebase Auth Admin y Firestore Admin en el proyecto{' '}
                    <code className="font-mono">gen-lang-client-0487982132</code>. Mientras no
                    estén habilitados, utiliza la recuperación normal por correo electrónico.
                  </p>
                </div>
              )}

              <div>
                <label
                  htmlFor="emerg-email"
                  className="block text-xs font-bold text-[#0B1B3A] mb-1.5"
                >
                  Correo electrónico del Super Administrador
                </label>
                <input
                  id="emerg-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={emergEmail}
                  onChange={(e) => setEmergEmail(e.target.value)}
                  placeholder="correo@todoenunomarket.com"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-200 text-sm text-[#0B1B3A] focus:outline-none focus:border-[#0077FF]"
                />
              </div>

              <div>
                <label
                  htmlFor="emerg-code"
                  className="block text-xs font-bold text-[#0B1B3A] mb-1.5"
                >
                  Código de emergencia (uso único)
                </label>
                <input
                  id="emerg-code"
                  type="text"
                  required
                  autoComplete="off"
                  value={emergCode}
                  onChange={(e) => setEmergCode(e.target.value.toUpperCase())}
                  placeholder="TEUM-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-200 text-xs font-mono tracking-wider text-[#0B1B3A] focus:outline-none focus:border-[#0077FF]"
                />
              </div>

              <div>
                <label
                  htmlFor="emerg-new-pass"
                  className="block text-xs font-bold text-[#0B1B3A] mb-1.5"
                >
                  Nueva contraseña (mín. 10 caracteres, mayús/minús y número o símbolo)
                </label>
                <div className="relative">
                  <input
                    id="emerg-new-pass"
                    type={showEmergPassword ? 'text' : 'password'}
                    required
                    minLength={10}
                    autoComplete="new-password"
                    value={emergNewPassword}
                    onChange={(e) => setEmergNewPassword(e.target.value)}
                    placeholder="Nueva contraseña segura"
                    className="w-full h-11 pl-3.5 pr-11 rounded-lg border border-slate-200 text-sm text-[#0B1B3A] focus:outline-none focus:border-[#0077FF]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEmergPassword((p) => !p)}
                    aria-label={showEmergPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-[#0B1B3A] cursor-pointer"
                  >
                    {showEmergPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="emerg-confirm-pass"
                  className="block text-xs font-bold text-[#0B1B3A] mb-1.5"
                >
                  Confirmar nueva contraseña
                </label>
                <input
                  id="emerg-confirm-pass"
                  type={showEmergPassword ? 'text' : 'password'}
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={emergConfirmPassword}
                  onChange={(e) => setEmergConfirmPassword(e.target.value)}
                  placeholder="Repite la nueva contraseña"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-200 text-sm text-[#0B1B3A] focus:outline-none focus:border-[#0077FF]"
                />
              </div>

              <button
                type="submit"
                disabled={emergLoading || cooldownSeconds > 0}
                className="w-full h-11 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {emergLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <LifeBuoy className="w-4 h-4" />
                )}
                {cooldownSeconds > 0
                  ? `Bloqueo temporal (${cooldownSeconds} s)`
                  : 'Validar código y cambiar contraseña'}
              </button>

              <button
                type="button"
                onClick={() => switchMode('login')}
                className="w-full text-xs font-semibold text-slate-600 hover:text-[#0B1B3A] cursor-pointer"
              >
                ← Volver al inicio de sesión
              </button>
            </form>
          ) : viewMode === 'bootstrap' ? (
            <form onSubmit={handleBootstrapSubmit} className="space-y-3.5">
              {setupIamBlocked && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs space-y-1.5">
                  <p className="font-bold">Aprovisionamiento automático bloqueado por IAM</p>
                  <p className="leading-relaxed">
                    El servidor no dispone de permisos IAM en Firebase Auth / Firestore para crear el
                    primer Super Administrador desde este endpoint. Configura el plan Blaze e IAM o
                    verifica la cuenta propietaria existente.
                  </p>
                </div>
              )}

              <div>
                <label
                  htmlFor="setup-token"
                  className="block text-xs font-bold text-[#0B1B3A] mb-1"
                >
                  Autorización temporal del servidor (ADMIN_SETUP_TOKEN)
                </label>
                <input
                  id="setup-token"
                  type="password"
                  required
                  autoComplete="off"
                  value={setupToken}
                  onChange={(e) => setSetupToken(e.target.value)}
                  placeholder="Token temporal configurado en servidor"
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 text-xs font-mono text-[#0B1B3A] focus:outline-none focus:border-[#0077FF]"
                />
              </div>

              <div>
                <label
                  htmlFor="setup-name"
                  className="block text-xs font-bold text-[#0B1B3A] mb-1"
                >
                  Nombre del propietario
                </label>
                <input
                  id="setup-name"
                  type="text"
                  required
                  value={setupName}
                  onChange={(e) => setSetupName(e.target.value)}
                  placeholder="Nombre completo"
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm text-[#0B1B3A] focus:outline-none focus:border-[#0077FF]"
                />
              </div>

              <div>
                <label
                  htmlFor="setup-email"
                  className="block text-xs font-bold text-[#0B1B3A] mb-1"
                >
                  Correo electrónico
                </label>
                <input
                  id="setup-email"
                  type="email"
                  required
                  value={setupEmail}
                  onChange={(e) => setSetupEmail(e.target.value)}
                  placeholder="propietario@todoenunomarket.com"
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm text-[#0B1B3A] focus:outline-none focus:border-[#0077FF]"
                />
              </div>

              <div>
                <label
                  htmlFor="setup-pass"
                  className="block text-xs font-bold text-[#0B1B3A] mb-1"
                >
                  Contraseña segura (mín. 10 caracteres)
                </label>
                <div className="relative">
                  <input
                    id="setup-pass"
                    type={showSetupPassword ? 'text' : 'password'}
                    required
                    minLength={10}
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    placeholder="Contraseña del propietario"
                    className="w-full h-10 pl-3 pr-10 rounded-lg border border-slate-200 text-sm text-[#0B1B3A] focus:outline-none focus:border-[#0077FF]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSetupPassword((p) => !p)}
                    aria-label={showSetupPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 cursor-pointer"
                  >
                    {showSetupPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={setupLoading || cooldownSeconds > 0}
                className="w-full h-11 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {setupLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <UserCheck className="w-4 h-4" />
                )}
                Provisionar Super Administrador
              </button>

              <button
                type="button"
                onClick={() => switchMode('login')}
                className="w-full text-xs font-semibold text-slate-600 hover:text-[#0B1B3A] cursor-pointer"
              >
                ← Volver al inicio de sesión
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
                      placeholder="propietario@todoenunomarket.com"
                      className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-slate-200 text-sm text-[#0B1B3A] focus:outline-none focus:border-[#0077FF]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="admin-password"
                    className="block text-xs font-bold text-[#0B1B3A] mb-1.5"
                  >
                    Contraseña
                  </label>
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
                  className="w-full h-11 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer disabled:opacity-60"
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

              <div className="flex flex-col items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setResetEmail(email);
                    switchMode('reset');
                  }}
                  className="font-semibold text-[#0077FF] hover:underline cursor-pointer"
                >
                  ¿Has olvidado tu contraseña?
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEmergEmail(email);
                    switchMode('emergency');
                  }}
                  className="font-semibold text-[#FF6B00] hover:underline cursor-pointer"
                >
                  Recuperar acceso con código de emergencia
                </button>
                {bootstrapAvailable && (
                  <button
                    type="button"
                    onClick={() => switchMode('bootstrap')}
                    className="font-semibold text-slate-600 hover:text-[#0B1B3A] hover:underline cursor-pointer pt-1"
                  >
                    Configuración inicial del propietario
                  </button>
                )}
              </div>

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
              <Lock className="w-3 h-3 text-[#FF6B00]" />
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
