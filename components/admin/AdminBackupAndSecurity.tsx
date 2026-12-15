'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Database,
  Download,
  History,
  Lock,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import {
  createFullBackupSnapshot,
  fetchAuditLogsAdmin,
  fetchBackupsAdmin,
  fetchSyncLogsAdmin,
  recordAuditLog,
} from '@/lib/store-service';
import type { AuditLogRecord, BackupRecord, SyncLogRecord } from '@/lib/types';

export function AdminBackupAndSecurity({
  isSuperAdmin,
  actorUid,
  actorEmail,
}: {
  isSuperAdmin: boolean;
  actorUid: string;
  actorEmail: string;
}) {
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [syncLogs, setSyncLogs] = useState<SyncLogRecord[]>([]);
  const [exporting, setExporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  // Super admin restore confirmation
  const [restoreJsonText, setRestoreJsonText] = useState('');
  const [confirmRestoreOpen, setConfirmRestoreOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const loadLogs = async () => {
    const [b, a, s] = await Promise.all([
      fetchBackupsAdmin().catch(() => []),
      fetchAuditLogsAdmin().catch(() => []),
      fetchSyncLogsAdmin().catch(() => []),
    ]);
    setBackups(b);
    setAuditLogs(a);
    setSyncLogs(s);
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchBackupsAdmin().catch(() => []),
      fetchAuditLogsAdmin().catch(() => []),
      fetchSyncLogsAdmin().catch(() => []),
    ]).then(([b, a, s]) => {
      if (!active) return;
      setBackups(b);
      setAuditLogs(a);
      setSyncLogs(s);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleDownloadJsonBackup = async () => {
    setExporting(true);
    setStatusMsg('');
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
      await loadLogs();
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
      await loadLogs();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Error durante la restauración.');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-2xl font-extrabold text-[#0B1B3A]">
          Seguridad, Auditoría y Copias de Respaldo
        </h2>
        <p className="text-sm text-slate-500">
          Monitorización de seguridad del área privada, auditoría inmutable de acciones, logs de
          Dropea y respaldos JSON restaurables.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="p-3.5 rounded-xl bg-white border border-slate-200">
          <p className="font-bold text-[#0B1B3A]">Aislamiento SEO / Robots</p>
          <p className="text-green-700 font-semibold mt-0.5">noindex + Disallow activos</p>
        </div>
        <div className="p-3.5 rounded-xl bg-white border border-slate-200">
          <p className="font-bold text-[#0B1B3A]">Protección anti fuerza bruta</p>
          <p className="text-green-700 font-semibold mt-0.5">5 intentos / 15 min · Bloqueo</p>
        </div>
        <div className="p-3.5 rounded-xl bg-white border border-slate-200">
          <p className="font-bold text-[#0B1B3A]">Verificación de email RBAC</p>
          <p className="text-green-700 font-semibold mt-0.5">Obligatoria en Firestore Rules</p>
        </div>
        <div className="p-3.5 rounded-xl bg-white border border-slate-200">
          <p className="font-bold text-[#0B1B3A]">Webhooks Dropea ES</p>
          <p className="text-green-700 font-semibold mt-0.5">Firma HMAC-SHA256 verificada</p>
        </div>
      </div>

      {statusMsg && (
        <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-[#0B1B3A]">
          {statusMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Backup Manual */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <h3 className="text-base font-bold text-[#0B1B3A] flex items-center gap-2">
            <Database className="w-5 h-5 text-[#0077FF]" />
            Backup manual restaurable (JSON)
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Descarga una copia íntegra de categorías, productos, pedidos, clientes, pagos,
            promociones, configuraciones e historiales. Los archivos CSV son solo para reportes;
            este respaldo JSON conserva la estructura completa para restauración.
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

        {/* Backup Automático & Restauración */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <h3 className="text-base font-bold text-[#0B1B3A] flex items-center gap-2">
            <Lock className="w-5 h-5 text-[#FF6B00]" />
            Backup automático y Restauración
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            <strong>Backups automáticos diarios en Cloud Firestore:</strong> La programación nativa
            de copias gestionadas en Google Cloud requiere tener habilitada una cuenta de
            facturación (plan Blaze). Una vez activa, se programa la exportación diaria con
            retención configurable hacia Cloud Storage.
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
              La restauración de datos está restringida exclusivamente al propietario (super_admin).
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
