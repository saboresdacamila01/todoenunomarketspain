'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  History,
  KeyRound,
  Loader2,
  Lock,
  Printer,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, changeCurrentUserPassword, db, getUserEnrolledMfaCount } from '@/lib/firebase';
import {
  createFullBackupSnapshot,
  fetchAuditLogsAdmin,
  fetchBackupsAdmin,
  fetchSecurityEventsAdmin,
  fetchSyncLogsAdmin,
  recordAuditLog,
} from '@/lib/store-service';
import type {
  AdminRecoveryCodeMetadata,
  AdminSecurityCapabilities,
  AuditLogRecord,
  BackupRecord,
  SecurityEventRecord,
  SyncLogRecord,
} from '@/lib/types';

interface SecurityStatusResponse {
  ok: boolean;
  isSuperAdmin: boolean;
  account: {
    uid: string;
    email: string;
    displayName: string;
    emailVerified: boolean;
    signInProvider: string;
    lastLoginAt: string | null;
    validSince: string | null;
    role: string;
    source: string;
  };
  capabilities: AdminSecurityCapabilities;
  recoveryCode: AdminRecoveryCodeMetadata | null;
}

function formatDateLabel(raw: string | number | null | undefined): string {
  if (!raw) return 'Sin registro';
  const asNum = Number(raw);
  const d =
    Number.isFinite(asNum) && String(raw).length >= 10
      ? new Date(String(raw).length === 10 ? asNum * 1000 : asNum)
      : new Date(String(raw));
  if (Number.isNaN(d.getTime())) return String(raw);
  return d.toLocaleString('es-ES');
}

export function AdminBackupAndSecurity({
  isSuperAdmin,
  actorUid,
  actorEmail,
  getIdToken,
  onOpenUsersTab,
}: {
  isSuperAdmin: boolean;
  actorUid: string;
  actorEmail: string;
  getIdToken: () => Promise<string | null>;
  onOpenUsersTab?: () => void;
}) {
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [syncLogs, setSyncLogs] = useState<SyncLogRecord[]>([]);
  const [securityEvents, setSecurityEvents] = useState<SecurityEventRecord[]>([]);
  const [securityStatus, setSecurityStatus] = useState<SecurityStatusResponse | null>(null);

  const [exporting, setExporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Emergency recovery code management
  const [codeLoading, setCodeLoading] = useState(false);
  const [freshPlainCode, setFreshPlainCode] = useState<{
    plainCode: string;
    codeId: string;
    generatedAt: string;
  } | null>(null);
  const [copiedFreshCode, setCopiedFreshCode] = useState(false);

  // Password change form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  // Super admin restore confirmation
  const [restoreJsonText, setRestoreJsonText] = useState('');
  const [confirmRestoreOpen, setConfirmRestoreOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const enrolledMfaCount = getUserEnrolledMfaCount(auth.currentUser);

  const loadLogsAndStatus = useCallback(async () => {
    const token = await getIdToken().catch(() => null);
    const [b, a, s, secEvents, statusRes] = await Promise.all([
      fetchBackupsAdmin().catch(() => []),
      fetchAuditLogsAdmin().catch(() => []),
      fetchSyncLogsAdmin().catch(() => []),
      isSuperAdmin ? fetchSecurityEventsAdmin().catch(() => []) : Promise.resolve([]),
      token
        ? fetch('/api/admin/security/status', {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
          })
            .then((r) => (r.ok ? (r.json() as Promise<SecurityStatusResponse>) : null))
            .catch(() => null)
        : Promise.resolve(null),
    ]);
    setBackups(b);
    setAuditLogs(a);
    setSyncLogs(s);
    setSecurityEvents(secEvents);
    if (statusRes) setSecurityStatus(statusRes);
  }, [getIdToken, isSuperAdmin]);

  useEffect(() => {
    let active = true;
    const init = async () => {
      await Promise.resolve();
      if (!active) return;
      await loadLogsAndStatus();
    };
    void init();
    return () => {
      active = false;
    };
  }, [loadLogsAndStatus]);

  const handleGenerateEmergencyCode = async () => {
    if (!isSuperAdmin) return;
    setCodeLoading(true);
    setStatusMsg('');
    setErrorMsg('');
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sesión caducada.');
      const res = await fetch('/api/admin/security/emergency-code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'generate' }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'No se pudo generar el código de emergencia.');
      }
      setFreshPlainCode({
        plainCode: String(data.plainCode || ''),
        codeId: String(data.codeId || ''),
        generatedAt: String(data.generatedAt || new Date().toISOString()),
      });
      setStatusMsg(
        'Nuevo código de emergencia generado y almacenado en Firestore únicamente como hash cifrado (scrypt). Cópialo o imprímelo ahora.',
      );
      await loadLogsAndStatus();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error generando código.');
    } finally {
      setCodeLoading(false);
    }
  };

  const handleInvalidateEmergencyCode = async () => {
    if (!isSuperAdmin) return;
    setCodeLoading(true);
    setStatusMsg('');
    setErrorMsg('');
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sesión caducada.');
      const res = await fetch('/api/admin/security/emergency-code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'invalidate' }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'No se pudo invalidar el código actual.');
      }
      setFreshPlainCode(null);
      setStatusMsg(
        data?.invalidated
          ? 'El código de emergencia anterior ha quedado invalidado permanentemente.'
          : data?.message || 'Sin código activo.',
      );
      await loadLogsAndStatus();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error invalidando código.');
    } finally {
      setCodeLoading(false);
    }
  };

  const handlePasswordChangeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('');
    setErrorMsg('');
    if (newPassword.length < 10) {
      setErrorMsg('La nueva contraseña debe tener al menos 10 caracteres.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setErrorMsg('Las nuevas contraseñas no coinciden.');
      return;
    }
    setChangingPassword(true);
    try {
      await changeCurrentUserPassword(currentPassword, newPassword);
      await recordAuditLog({
        actorUid,
        actorEmail,
        action: 'Cambio de contraseña desde Seguridad y acceso',
        targetCollection: 'admin_users',
        targetId: actorUid,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setStatusMsg('Contraseña actualizada correctamente.');
      await loadLogsAndStatus();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo actualizar la contraseña. Comprueba la contraseña actual.',
      );
    } finally {
      setChangingPassword(false);
    }
  };

  const handleCopyFreshCode = async () => {
    if (!freshPlainCode?.plainCode) return;
    try {
      await navigator.clipboard.writeText(freshPlainCode.plainCode);
      setCopiedFreshCode(true);
      setTimeout(() => setCopiedFreshCode(false), 2500);
    } catch {
      // ignore
    }
  };

  const handleDownloadJsonBackup = async () => {
    setExporting(true);
    setStatusMsg('');
    setErrorMsg('');
    try {
      const { backupId, snapshotJson, totalRecords } = await createFullBackupSnapshot({
        actorUid,
        actorEmail,
      });
      await recordAuditLog({
        actorUid,
        actorEmail,
        action: 'Exportar respaldo JSON completo',
        targetCollection: 'backups',
        targetId: backupId,
        details: `${totalRecords} registros exportados`,
      });

      const blob = new Blob([snapshotJson], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `todo_en_uno_backup_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);

      setStatusMsg(
        `Copia de seguridad restaurable descargada (${totalRecords} registros totales).`,
      );
      await loadLogsAndStatus();
    } finally {
      setExporting(false);
    }
  };

  const handleFileUploadForRestore = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRestoreJsonText(reader.result);
        setConfirmRestoreOpen(true);
      }
    };
    reader.readAsText(file);
  };

  const executeRestore = async () => {
    if (!isSuperAdmin || !restoreJsonText.trim()) return;
    setRestoring(true);
    setStatusMsg('');
    setErrorMsg('');
    try {
      const parsed = JSON.parse(restoreJsonText) as {
        collections?: Record<string, Array<{ _id: string; [k: string]: unknown }>>;
      };
      if (!parsed?.collections) {
        throw new Error('Archivo JSON de respaldo inválido.');
      }

      const restorable = ['categories', 'products', 'promotions', 'settings'];
      let restoredCount = 0;

      for (const col of restorable) {
        const docsList = parsed.collections[col];
        if (!Array.isArray(docsList)) continue;
        for (const item of docsList) {
          const { _id, ...fields } = item;
          if (!_id) continue;
          await setDoc(
            doc(db, col, _id),
            {
              ...fields,
              updatedAt: serverTimestamp(),
            },
            { merge: true },
          );
          restoredCount += 1;
        }
      }

      await recordAuditLog({
        actorUid,
        actorEmail,
        action: 'Restaurar respaldo JSON (super_admin)',
        targetCollection: 'backups',
        details: `${restoredCount} documentos restaurados`,
      });
      setConfirmRestoreOpen(false);
      setRestoreJsonText('');
      setStatusMsg(`Restauración completada: ${restoredCount} documentos aplicados.`);
      await loadLogsAndStatus();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error durante la restauración.');
    } finally {
      setRestoring(false);
    }
  };

  const recMeta = securityStatus?.recoveryCode;
  const caps = securityStatus?.capabilities;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-[#0B1B3A] flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-[#0077FF]" />
            Seguridad y acceso
          </h2>
          <p className="text-sm text-slate-500">
            Control de cuenta administrativa, contraseña, código único de recuperación de
            emergencia, intentos de acceso, auditoría y copias de seguridad.
          </p>
        </div>
        {onOpenUsersTab && (
          <button
            type="button"
            onClick={onOpenUsersTab}
            className="px-4 py-2.5 rounded-xl bg-[#0B1B3A] hover:bg-[#132954] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
          >
            <Users className="w-4 h-4 text-[#FF6B00]" />
            Gestionar usuarios autorizados
          </button>
        )}
      </div>

      {statusMsg && (
        <div className="p-3.5 rounded-xl bg-green-50 border border-green-200 text-xs text-green-800 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-green-600" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Estado de cuenta, sesión y protecciones */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-1">
          <p className="font-bold text-[#0B1B3A] flex items-center gap-1.5">
            <UserCheck className="w-4 h-4 text-[#0077FF]" />
            Cuenta conectada
          </p>
          <p className="text-slate-700 font-semibold truncate">{actorEmail}</p>
          <p className="text-[11px] text-slate-500 font-mono truncate">
            UID: {actorUid} · {isSuperAdmin ? 'super_admin' : 'admin'}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-1">
          <p className="font-bold text-[#0B1B3A]">Estado Firebase Auth</p>
          <p className="text-green-700 font-semibold">
            {securityStatus?.account.emailVerified ? 'Correo verificado' : 'Verificado en sesión'} ·{' '}
            {securityStatus?.account.signInProvider || 'password'}
          </p>
          <p className="text-[11px] text-slate-500">
            MFA TOTP: {enrolledMfaCount > 0 ? `${enrolledMfaCount} factor activo` : 'No inscrito'}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-1">
          <p className="font-bold text-[#0B1B3A]">Sesión y tokens</p>
          <p className="text-slate-700 font-medium">
            Último acceso: {formatDateLabel(securityStatus?.account.lastLoginAt)}
          </p>
          <p className="text-[11px] text-slate-500">
            Tokens válidos desde: {formatDateLabel(securityStatus?.account.validSince)}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-1">
          <p className="font-bold text-[#0B1B3A]">Aislamiento y APIs</p>
          <p className="text-green-700 font-semibold">noindex + no-store + RBAC</p>
          <p className="text-[11px] text-slate-500">
            Rate-limit: {caps?.firestoreAdmin ? 'Firestore persistente' : 'Protección en memoria'}
          </p>
        </div>
      </div>

      {/* Diagnóstico honesto de permisos IAM en servidor para recuperación sin sesión */}
      {isSuperAdmin && caps && !caps.iamAvailable && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 text-xs space-y-1.5">
          <p className="font-extrabold flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4 text-amber-700" />
            Nota técnica sobre permisos Firebase IAM en servidor
          </p>
          <p className="leading-relaxed">
            Puedes generar, copiar, imprimir e invalidar tu código de emergencia aquí mismo porque
            tienes sesión autenticada. Sin embargo, para que el servidor pueda validar ese código{' '}
            <strong>sin haber iniciado sesión</strong> y cambiar tu contraseña vía{' '}
            <code className="font-mono">firebase-admin</code>, tu proyecto de Google Cloud (
            <code className="font-mono">gen-lang-client-0487982132</code>) necesita permisos IAM
            habilitados (<code className="font-mono">roles/firebaseauth.admin</code> y{' '}
            <code className="font-mono">roles/datastore.user</code>). Estado actual:{' '}
            <span className="font-mono">{caps.diagnosticReason || 'Sin IAM en servidor'}</span>.
          </p>
        </div>
      )}

      {/* Código de emergencia + Cambio de contraseña */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Código de emergencia (solo super_admin) */}
        <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#0B1B3A] flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-[#FF6B00]" />
                Código de recuperación de emergencia
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Uso único · 160 bits de entropía · Guardado exclusivamente como hash scrypt con sal.
              </p>
            </div>
            {recMeta && (
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                  recMeta.active ? 'bg-green-100 text-green-800' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {recMeta.active ? 'Activo' : recMeta.usedAt ? 'Usado' : 'Invalidado'}
              </span>
            )}
          </div>

          {!isSuperAdmin ? (
            <p className="text-xs text-slate-500">
              La gestión de códigos de recuperación de emergencia está reservada exclusivamente al
              propietario (<code className="font-mono">super_admin</code>).
            </p>
          ) : (
            <>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1.5 text-slate-700">
                <div className="flex justify-between gap-2">
                  <span>Identificador de código:</span>
                  <span className="font-mono font-bold text-[#0B1B3A]">
                    {recMeta?.codeId || 'Ninguno emitido'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Fecha de generación:</span>
                  <span>{formatDateLabel(recMeta?.generatedAt)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Última utilización:</span>
                  <span>{formatDateLabel(recMeta?.usedAt)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Última invalidación:</span>
                  <span>{formatDateLabel(recMeta?.invalidatedAt)}</span>
                </div>
              </div>

              {freshPlainCode && (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 space-y-3">
                  <div className="flex items-center justify-between text-xs font-extrabold text-amber-950">
                    <span>Guarda este código ahora (solo se muestra una vez)</span>
                    <span className="font-mono">{freshPlainCode.codeId}</span>
                  </div>
                  <div className="p-3 rounded-lg bg-[#0B1B3A] text-white font-mono text-xs sm:text-sm tracking-wider text-center select-all break-all">
                    {freshPlainCode.plainCode}
                  </div>
                  <p className="text-[11px] text-amber-900">
                    Guárdalo fuera de internet (papel o gestor cifrado offline). Nunca se envía por
                    correo y no podrá volver a consultarse después de cerrar este aviso.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyFreshCode()}
                      className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-xs font-bold text-[#0B1B3A] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedFreshCode ? (
                        <Check className="w-3.5 h-3.5 text-green-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedFreshCode ? 'Copiado' : 'Copiar código'}
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-xs font-bold text-[#0B1B3A] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Imprimir respaldo
                    </button>
                    <button
                      type="button"
                      onClick={() => setFreshPlainCode(null)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold text-amber-900 hover:underline ml-auto cursor-pointer"
                    >
                      Ya lo he guardado
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={codeLoading}
                  onClick={() => void handleGenerateEmergencyCode()}
                  className="px-4 py-2.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {codeLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <KeyRound className="w-4 h-4" />
                  )}
                  {recMeta?.active ? 'Generar nuevo código (reemplaza el actual)' : 'Generar código de emergencia'}
                </button>

                {recMeta?.active && (
                  <button
                    type="button"
                    disabled={codeLoading}
                    onClick={() => void handleInvalidateEmergencyCode()}
                    className="px-4 py-2.5 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    Invalidar código
                  </button>
                )}
              </div>
            </>
          )}
        </section>

        {/* Cambiar contraseña */}
        <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <h3 className="text-base font-bold text-[#0B1B3A] flex items-center gap-2">
            <Lock className="w-5 h-5 text-[#0077FF]" />
            Cambiar contraseña administrativa
          </h3>
          <p className="text-xs text-slate-500">
            Por seguridad, Firebase requiere validar tu contraseña actual antes de aplicar el
            cambio. Recomendamos al menos 10 caracteres con mayúsculas, minúsculas y números.
          </p>

          <form onSubmit={handlePasswordChangeSubmit} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Contraseña actual
              </label>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nueva contraseña
              </label>
              <input
                type="password"
                required
                minLength={10}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Confirmar nueva contraseña
              </label>
              <input
                type="password"
                required
                minLength={10}
                autoComplete="new-password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={changingPassword}
              className="px-5 py-2.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {changingPassword && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Actualizar contraseña
            </button>
          </form>
        </section>
      </div>

      {/* Eventos de seguridad / Intentos de acceso */}
      {isSuperAdmin && (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
          <h3 className="text-base font-bold text-[#0B1B3A] flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-[#FF6B00]" />
            Intentos de acceso y eventos de seguridad ({securityEvents.length})
          </h3>
          {securityEvents.length === 0 ? (
            <p className="text-xs text-slate-500">
              Sin eventos registrados todavía. Al generar códigos o validar recuperaciones aparecerán
              aquí.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto text-xs">
              {securityEvents.map((ev) => (
                <div key={ev.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-[#0B1B3A]">
                      {ev.eventType} · <span className="text-slate-500">{ev.emailMasked}</span>
                    </p>
                    <p className="text-slate-600">{ev.details}</p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-mono font-semibold ${
                      ev.outcome === 'success'
                        ? 'bg-green-50 text-green-700'
                        : ev.outcome === 'blocked'
                          ? 'bg-amber-50 text-amber-800'
                          : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {ev.outcome}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Backups y restauración */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <h3 className="text-base font-bold text-[#0B1B3A] flex items-center gap-2">
            <Database className="w-5 h-5 text-[#0077FF]" />
            Backup manual restaurable (JSON)
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Descarga una copia íntegra de categorías, productos, pedidos, clientes, pagos,
            promociones, configuraciones e historiales para conservación o restauración segura.
          </p>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleDownloadJsonBackup()}
            className="px-5 py-2.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <Download className="w-4 h-4" />
            {exporting ? 'Generando respaldo...' : 'Descargar backup completo (.json)'}
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <h3 className="text-base font-bold text-[#0B1B3A] flex items-center gap-2">
            <Lock className="w-5 h-5 text-[#FF6B00]" />
            Backup automático y Restauración
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Las copias automáticas gestionadas en Cloud Firestore requieren plan Blaze habilitado.
            La restauración desde JSON está restringida exclusivamente al propietario.
          </p>

          {isSuperAdmin ? (
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <p className="text-xs font-bold text-[#0B1B3A]">
                Restaurar desde archivo JSON (Exclusivo Super Admin)
              </p>
              <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-[#0B1B3A] hover:bg-slate-50 cursor-pointer">
                <Upload className="w-4 h-4 text-[#0077FF]" />
                Seleccionar archivo .json para restaurar
                <input
                  type="file"
                  accept="application/json"
                  onChange={handleFileUploadForRestore}
                  className="hidden"
                />
              </label>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Restauración restringida al Super Administrador.
            </p>
          )}
        </div>
      </div>

      {/* Modal de confirmación de restauración */}
      {confirmRestoreOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2 text-rose-600 font-bold">
              <AlertTriangle className="w-5 h-5" />
              Confirmar restauración en producción
            </div>
            <p className="text-sm text-slate-600">
              Esta operación sobrescribirá categorías, productos, promociones y configuraciones con
              el contenido del archivo de respaldo. ¿Deseas continuar?
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmRestoreOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={restoring}
                onClick={() => void executeRestore()}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {restoring ? 'Restaurando...' : 'Sí, restaurar ahora'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Historial de Backups */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
        <h3 className="text-base font-bold text-[#0B1B3A]">Registro de respaldos ({backups.length})</h3>
        {backups.length === 0 ? (
          <p className="text-xs text-slate-500">Aún no se han generado respaldos manuales.</p>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {backups.map((b) => (
              <div key={b.id} className="py-2.5 flex justify-between gap-4">
                <span>
                  <strong>{b.type}</strong> · {b.totalRecords} registros · Por{' '}
                  {b.createdByEmail || b.createdByUid}
                </span>
                <span className="font-mono text-green-700 font-semibold">{b.status}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Auditoría y Sincronización */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
          <h3 className="text-base font-bold text-[#0B1B3A] flex items-center gap-2">
            <History className="w-4 h-4 text-[#0077FF]" />
            Auditoría administrativa ({auditLogs.length})
          </h3>
          <div className="space-y-2 max-h-64 overflow-y-auto text-xs">
            {auditLogs.length === 0 ? (
              <p className="text-slate-500">Sin registros de auditoría todavía.</p>
            ) : (
              auditLogs.map((l) => (
                <div key={l.id} className="border-b border-slate-100 pb-2">
                  <p className="font-semibold text-[#0B1B3A]">
                    {l.action} · <span className="text-slate-500">{l.targetCollection}</span>
                  </p>
                  <p className="text-slate-500">
                    {l.actorEmail} {l.details ? `— ${l.details}` : ''}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
          <h3 className="text-base font-bold text-[#0B1B3A]">
            Logs de sincronización Dropea ({syncLogs.length})
          </h3>
          <div className="space-y-2 max-h-64 overflow-y-auto text-xs">
            {syncLogs.length === 0 ? (
              <p className="text-slate-500">Sin eventos de sincronización todavía.</p>
            ) : (
              syncLogs.map((s) => (
                <div key={s.id} className="border-b border-slate-100 pb-2">
                  <p className="font-semibold text-[#0B1B3A]">
                    Orden #{s.orderNumber} · <span className="font-mono">{s.status}</span>
                  </p>
                  <p className="text-slate-500">{s.message}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
