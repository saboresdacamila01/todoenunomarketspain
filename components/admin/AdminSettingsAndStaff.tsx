'use client';

import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Globe,
  MessageCircle,
  RefreshCw,
  Save,
  Shield,
  UserPlus,
} from 'lucide-react';
import { SupportCenterSection } from '@/components/SupportCenterSection';
import {
  fetchAdminUsers,
  fetchIntegrationsAdmin,
  fetchStoreSettingsDraft,
  publishStoreSettings,
  recordAuditLog,
  saveAdminUser,
  saveIntegrationStatus,
  saveStoreSettingsDraft,
} from '@/lib/store-service';
import type {
  AdminUserRecord,
  StaffRole,
  StoreSettings,
  SupportedCurrency,
} from '@/lib/types';

export function AdminSettingsAndStaff({
  settings,
  isSuperAdmin,
  actorUid,
  actorEmail,
  getIdToken,
  onReload,
}: {
  settings: StoreSettings;
  isSuperAdmin: boolean;
  actorUid: string;
  actorEmail: string;
  getIdToken: () => Promise<string | null>;
  onReload: () => Promise<void>;
}) {
  const [form, setForm] = useState<StoreSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  // Estado del servidor e integraciones para España
  const [serverSecrets, setServerSecrets] = useState<{
    dropeaConfigured?: boolean;
    dropeaWebhookSecretConfigured?: boolean;
    baseUrl?: string;
    exchangeRateApiKeyConfigured?: boolean;
  }>({});
  const [spainCoverageVerified, setSpainCoverageVerified] = useState(false);
  const [spainCodVerified, setSpainCodVerified] = useState(false);
  const [spainTariffsVerified, setSpainTariffsVerified] = useState(false);
  const [integrationNotes, setIntegrationNotes] = useState('');

  // Gestión de equipo (super_admin)
  const [staffList, setStaffList] = useState<AdminUserRecord[]>([]);
  const [newStaffUid, setNewStaffUid] = useState('');
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<StaffRole>('order_manager');

  useEffect(() => {
    let active = true;
    fetchStoreSettingsDraft()
      .then((res) => {
        if (!active) return;
        if (res.hasUnpublishedEdits && res.draft) {
          setForm(res.draft);
        } else {
          setForm(settings);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [settings]);

  useEffect(() => {
    const loadMeta = async () => {
      try {
        const token = await getIdToken();
        if (token) {
          const res = await fetch('/api/integrations/status', {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (res.ok) {
            setServerSecrets(await res.json());
          }
        }
        const ints = await fetchIntegrationsAdmin().catch(() => []);
        const dropeaDoc = ints.find((i) => i.id === 'dropea') as
          | {
              spainCoverageVerified?: boolean;
              spainCodVerified?: boolean;
              spainTariffsVerified?: boolean;
              notes?: string;
            }
          | undefined;
        if (dropeaDoc) {
          setSpainCoverageVerified(Boolean(dropeaDoc.spainCoverageVerified));
          setSpainCodVerified(Boolean(dropeaDoc.spainCodVerified));
          setSpainTariffsVerified(Boolean(dropeaDoc.spainTariffsVerified));
          setIntegrationNotes(dropeaDoc.notes || '');
        }
        const admins = await fetchAdminUsers().catch(() => []);
        setStaffList(admins);
      } catch {
        // ignore
      }
    };
    void loadMeta();
  }, [getIdToken]);

  const allSpainChecksDone =
    spainCoverageVerified && spainCodVerified && spainTariffsVerified;

  const handleSaveSettings = async (publish: boolean) => {
    setSaving(true);
    setMsg('');
    try {
      const normalizedForm: StoreSettings = {
        ...form,
        defaultCountry: 'ES',
        whatsappUrl: (form.whatsappUrl || '').trim(),
        whatsappEnabled: Boolean(form.whatsappEnabled && (form.whatsappUrl || '').trim()),
        dropeaSpainVerified: allSpainChecksDone,
      };

      if (publish) {
        await publishStoreSettings(normalizedForm);
        await recordAuditLog({
          actorUid,
          actorEmail,
          action: 'Publicar configuración general (España)',
          targetCollection: 'settings',
          targetId: 'store',
        });
        setMsg('Configuración publicada en la tienda en vivo.');
      } else {
        await saveStoreSettingsDraft(normalizedForm);
        setMsg('Borrador guardado para previsualizar como cliente.');
      }
      await onReload();
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSpainChecklist = async () => {
    setSaving(true);
    setMsg('');
    try {
      await saveIntegrationStatus({
        provider: 'dropea',
        configured: Boolean(serverSecrets.dropeaConfigured),
        spainCoverageVerified,
        spainCodVerified,
        spainTariffsVerified,
        notes: integrationNotes,
      });
      await publishStoreSettings({
        ...form,
        defaultCountry: 'ES',
        dropeaSpainVerified: allSpainChecksDone,
      });
      await recordAuditLog({
        actorUid,
        actorEmail,
        action: 'Actualizar verificación Dropea España',
        targetCollection: 'integrations',
        targetId: 'dropea',
        details: allSpainChecksDone ? 'España verificada al 100%' : 'Verificación parcial',
      });
      setMsg(
        allSpainChecksDone
          ? 'Verificación de Dropea en España completada y activa.'
          : 'Checklist de Dropea guardado (completa las 3 casillas para habilitar el checkout COD).',
      );
      await onReload();
    } finally {
      setSaving(false);
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || !newStaffUid.trim() || !newStaffEmail.trim()) return;
    await saveAdminUser({
      uid: newStaffUid.trim(),
      email: newStaffEmail.trim(),
      displayName: newStaffName.trim() || newStaffEmail.split('@')[0],
      role: newStaffRole,
      active: true,
      createdBy: actorUid,
      isNew: true,
    });
    await recordAuditLog({
      actorUid,
      actorEmail,
      action: 'Asignar rol administrativo',
      targetCollection: 'admin_users',
      targetId: newStaffUid.trim(),
      details: `${newStaffEmail} -> ${newStaffRole}`,
    });
    setNewStaffUid('');
    setNewStaffEmail('');
    setNewStaffName('');
    setStaffList(await fetchAdminUsers());
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-2xl font-extrabold text-[#0B1B3A]">
          Configuración General, España y Equipo
        </h2>
        <p className="text-sm text-slate-500">
          Administra identidad de marca, centro de soporte (Email y WhatsApp), textos legales
          adaptados a España, verificación logística con Dropea y permisos del equipo.
        </p>
      </div>

      {msg && (
        <div className="p-3.5 rounded-xl bg-green-50 border border-green-200 text-xs text-green-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {msg}
        </div>
      )}

      {/* Estado de Integraciones y España */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
        <h3 className="text-base font-bold text-[#0B1B3A] flex items-center gap-2">
          <Globe className="w-5 h-5 text-[#0077FF]" />
          Estado de Integraciones Externas y Operación en España
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <p className="font-bold text-[#0B1B3A]">Dropea API Oficial (España)</p>
            <p
              className={
                serverSecrets.dropeaConfigured
                  ? 'text-green-700 font-semibold'
                  : 'text-amber-700 font-semibold'
              }
            >
              {serverSecrets.dropeaConfigured
                ? 'DROPEA_API_KEY detectada en servidor'
                : 'Pendiente: configura DROPEA_API_KEY en Secrets'}
            </p>
            <p className="text-slate-500">
              Base oficial ES: {serverSecrets.baseUrl || 'https://es.public-api.dropea.com'}
            </p>
            <p className="text-slate-500">
              Webhook HMAC:{' '}
              {serverSecrets.dropeaWebhookSecretConfigured
                ? 'DROPEA_WEBHOOK_SECRET configurada'
                : 'Pendiente en Secrets'}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <p className="font-bold text-[#0B1B3A]">Método de pago en España</p>
            <p
              className={
                form.codEnabled && allSpainChecksDone
                  ? 'text-green-700 font-semibold'
                  : 'text-amber-700 font-semibold'
              }
            >
              {form.codEnabled && allSpainChecksDone
                ? 'Pago contra reembolso (COD) activo'
                : 'COD pendiente de verificación Dropea'}
            </p>
            <p className="text-slate-500">Único método activo en tienda · Revisión manual</p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <p className="font-bold text-[#0B1B3A]">Divisa base: Euro (EUR €)</p>
            <p className="text-green-700 font-semibold">Activo en /api/exchange-rates</p>
            <p className="text-slate-500">
              Conversiones informativas opcionales: USD, GBP, MZN
            </p>
          </div>
        </div>

        <div className="p-4 rounded-xl border border-slate-200 space-y-3 bg-slate-50/50">
          <p className="text-xs font-bold text-[#0B1B3A]">
            Lista de verificación oficial de Dropea para ventas en España:
          </p>
          <label className="flex items-center gap-2.5 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={spainCoverageVerified}
              onChange={(e) => setSpainCoverageVerified(e.target.checked)}
            />
            Cobertura logística en España peninsular y almacenes confirmados con Dropea
          </label>
          <label className="flex items-center gap-2.5 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={spainCodVerified}
              onChange={(e) => setSpainCodVerified(e.target.checked)}
            />
            Disponibilidad y condiciones de pago contra reembolso (COD) en España confirmadas
          </label>
          <label className="flex items-center gap-2.5 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={spainTariffsVerified}
              onChange={(e) => setSpainTariffsVerified(e.target.checked)}
            />
            Tarifas en euros (€), plazos de entrega y política de devoluciones confirmados
          </label>
          <input
            value={integrationNotes}
            onChange={(e) => setIntegrationNotes(e.target.value)}
            placeholder="Notas operativas sobre almacenes en España, agencias de reparto o devoluciones..."
            className="w-full h-10 px-3 rounded-lg border border-slate-200 text-xs bg-white"
          />
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveSpainChecklist()}
            className="px-4 py-2 rounded-lg bg-[#0B1B3A] hover:bg-[#132954] text-white text-xs font-semibold cursor-pointer"
          >
            Guardar verificación de España
          </button>
        </div>
      </section>

      {/* Identidad, Banners, Contacto y WhatsApp */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6">
        <h3 className="text-base font-bold text-[#0B1B3A]">
          Identidad, Banners, Atención al Cliente y Políticas Legales (España)
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Nombre comercial
            </label>
            <input
              value={form.storeName}
              onChange={(e) => setForm({ ...form, storeName: e.target.value })}
              className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Eslogan oficial
            </label>
            <input
              value={form.slogan}
              onChange={(e) => setForm({ ...form, slogan: e.target.value })}
              className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Banner principal (Escritorio / Horizontal)
            </label>
            <input
              value={form.bannerUrl || ''}
              onChange={(e) => setForm({ ...form, bannerUrl: e.target.value })}
              placeholder="/assets/aistudio/d21b0099-a0d9-4615-ad8f-0ad1525929c6_39a20b0b.png"
              className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Banner adaptado para móviles (Vertical / Opcional)
            </label>
            <input
              value={form.mobileBannerUrl || ''}
              onChange={(e) => setForm({ ...form, mobileBannerUrl: e.target.value })}
              placeholder="/assets/aistudio/d21b0099-a0d9-4615-ad8f-0ad1525929c6_39a20b0b.png"
              className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Mensaje de barra superior
            </label>
            <input
              value={form.topAnnouncement || ''}
              onChange={(e) => setForm({ ...form, topAnnouncement: e.target.value })}
              className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Correo oficial de atención al cliente
            </label>
            <input
              type="email"
              value={form.contactEmail || ''}
              onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
              placeholder="todoenunomarket1@gmail.com"
              className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Moneda predeterminada
            </label>
            <select
              value={form.defaultCurrency}
              onChange={(e) =>
                setForm({ ...form, defaultCurrency: e.target.value as SupportedCurrency })
              }
              className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm bg-white"
            >
              <option value="EUR">EUR (€ · Euro — Base oficial España)</option>
              <option value="USD">USD ($ · Dólar EE. UU.)</option>
              <option value="GBP">GBP (£ · Libra esterlina)</option>
              <option value="MZN">MZN (MT · Metical)</option>
            </select>
          </div>

          {/* Bloque de WhatsApp configurable */}
          <div className="md:col-span-2 p-4 rounded-xl border border-green-200 bg-green-50/40 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <p className="text-xs font-bold text-[#0B1B3A] flex items-center gap-1.5">
                <MessageCircle className="w-4 h-4 text-green-600" />
                Enlace oficial de WhatsApp (Atención al Cliente)
              </p>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0B1B3A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form.whatsappEnabled)}
                  onChange={(e) => setForm({ ...form, whatsappEnabled: e.target.checked })}
                />
                Activar tarjeta y botón de WhatsApp en tienda
              </label>
            </div>
            <input
              value={form.whatsappUrl || ''}
              onChange={(e) => setForm({ ...form, whatsappUrl: e.target.value })}
              placeholder="https://wa.me/346XXXXXXXX (introduce tu enlace real para activarlo)"
              className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm bg-white"
            />
            {form.whatsappEnabled && !(form.whatsappUrl || '').trim() && (
              <p className="text-xs text-amber-700 font-medium">
                Introduce un enlace válido de WhatsApp (https://wa.me/...) para que se muestre en
                la tienda pública.
              </p>
            )}
          </div>

          <div className="md:col-span-2 flex items-center gap-6">
            <label className="inline-flex items-center gap-2 text-sm font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={form.codEnabled}
                onChange={(e) => setForm({ ...form, codEnabled: e.target.checked })}
              />
              Habilitar Pago contra reembolso (COD) en Checkout (requiere verificación Dropea)
            </label>
          </div>

          {/* Vista previa instantánea de tarjetas de contacto */}
          <div className="md:col-span-2 space-y-2 pt-2 border-t border-slate-100">
            <p className="text-xs font-bold text-slate-600 uppercase tracking-wider">
              Vista previa del bloque de Atención al Cliente
            </p>
            <SupportCenterSection settingsOverride={form} compact />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Gastos y plazos de envío (España)
            </label>
            <textarea
              rows={3}
              value={form.shippingInfo || ''}
              onChange={(e) => setForm({ ...form, shippingInfo: e.target.value })}
              className="w-full p-3 rounded-lg border border-slate-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Política de devoluciones y desistimiento
            </label>
            <textarea
              rows={3}
              value={form.returnPolicy || ''}
              onChange={(e) => setForm({ ...form, returnPolicy: e.target.value })}
              className="w-full p-3 rounded-lg border border-slate-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Aviso legal (completa aquí tu NIF/CIF y domicilio fiscal antes de abrir)
            </label>
            <textarea
              rows={3}
              value={form.legalNotice || ''}
              onChange={(e) => setForm({ ...form, legalNotice: e.target.value })}
              className="w-full p-3 rounded-lg border border-slate-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Política de privacidad (RGPD / LOPDGDD)
            </label>
            <textarea
              rows={3}
              value={form.privacyPolicy || ''}
              onChange={(e) => setForm({ ...form, privacyPolicy: e.target.value })}
              className="w-full p-3 rounded-lg border border-slate-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Política de cookies
            </label>
            <textarea
              rows={3}
              value={form.cookiesPolicy || ''}
              onChange={(e) => setForm({ ...form, cookiesPolicy: e.target.value })}
              className="w-full p-3 rounded-lg border border-slate-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Condiciones generales de compra
            </label>
            <textarea
              rows={3}
              value={form.termsAndConditions || ''}
              onChange={(e) => setForm({ ...form, termsAndConditions: e.target.value })}
              className="w-full p-3 rounded-lg border border-slate-200 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-3 pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveSettings(false)}
            className="px-5 py-2.5 rounded-lg bg-[#0B1B3A] hover:bg-[#132954] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            Guardar borrador (Live Preview)
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveSettings(true)}
            className="px-5 py-2.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            Publicar configuración en vivo
          </button>
        </div>
      </section>

      {/* Gestión de Equipo y Roles */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
        <h3 className="text-base font-bold text-[#0B1B3A] flex items-center gap-2">
          <Shield className="w-5 h-5 text-[#FF6B00]" />
          Equipo Administrativo y Roles ({staffList.length})
        </h3>

        {isSuperAdmin && (
          <form
            onSubmit={handleAddStaff}
            className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end bg-slate-50 p-4 rounded-xl border border-slate-200"
          >
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                UID Firebase
              </label>
              <input
                required
                value={newStaffUid}
                onChange={(e) => setNewStaffUid(e.target.value)}
                placeholder="UID del usuario"
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
              <input
                required
                type="email"
                value={newStaffEmail}
                onChange={(e) => setNewStaffEmail(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nombre</label>
              <input
                value={newStaffName}
                onChange={(e) => setNewStaffName(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Rol</label>
              <select
                value={newStaffRole}
                onChange={(e) => setNewStaffRole(e.target.value as StaffRole)}
                className="w-full h-9 px-2 rounded-lg border border-slate-200 text-xs bg-white"
              >
                <option value="admin">admin</option>
                <option value="order_manager">order_manager</option>
                <option value="product_manager">product_manager</option>
                <option value="employee">employee</option>
              </select>
            </div>
            <button
              type="submit"
              className="h-9 px-3 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Autorizar
            </button>
          </form>
        )}

        <div className="divide-y divide-slate-100 text-sm">
          {staffList.map((st) => (
            <div key={st.uid} className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-bold text-[#0B1B3A]">
                  {st.displayName}{' '}
                  <span className="text-xs font-mono text-[#0077FF] ml-1.5">{st.role}</span>
                </p>
                <p className="text-xs text-slate-500">
                  {st.email} · UID: {st.uid}
                </p>
              </div>
              {isSuperAdmin && st.role !== 'super_admin' && (
                <button
                  type="button"
                  onClick={async () => {
                    await saveAdminUser({
                      uid: st.uid,
                      email: st.email,
                      displayName: st.displayName,
                      role: st.role,
                      active: !st.active,
                      createdBy: actorUid,
                      isNew: false,
                    });
                    setStaffList(await fetchAdminUsers());
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    st.active
                      ? 'border border-rose-200 text-rose-700 hover:bg-rose-50'
                      : 'bg-green-600 text-white'
                  }`}
                >
                  {st.active ? 'Desactivar acceso' : 'Reactivar acceso'}
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
