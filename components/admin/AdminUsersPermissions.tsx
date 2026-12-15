'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  MailPlus,
  Shield,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { STAFF_ROLE_LABELS } from '@/lib/constants';
import {
  deleteAdminUser,
  deleteStaffInvite,
  fetchAdminUsers,
  fetchStaffInvites,
  recordAuditLog,
  saveAdminUser,
  saveStaffInvite,
} from '@/lib/store-service';
import type { AdminUserRecord, StaffInviteRecord, StaffRole } from '@/lib/types';

export function AdminUsersPermissions({
  isSuperAdmin,
  actorUid,
  actorEmail,
}: {
  isSuperAdmin: boolean;
  actorUid: string;
  actorEmail: string;
}) {
  const [staffList, setStaffList] = useState<AdminUserRecord[]>([]);
  const [invites, setInvites] = useState<StaffInviteRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');

  // Invitación por correo electrónico (recomendado)
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<Exclude<StaffRole, 'super_admin'>>('order_manager');

  // Alta directa por UID de Firebase (opcional)
  const [uidModeOpen, setUidModeOpen] = useState(false);
  const [newUid, setNewUid] = useState('');
  const [newUidEmail, setNewUidEmail] = useState('');
  const [newUidName, setNewUidName] = useState('');
  const [newUidRole, setNewUidRole] = useState<StaffRole>('order_manager');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [admins, invs] = await Promise.all([
        fetchAdminUsers().catch(() => []),
        fetchStaffInvites().catch(() => []),
      ]);
      setStaffList(admins);
      setInvites(invs);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      await Promise.resolve();
      if (!active) return;
      await loadAll();
    };
    void init();
    return () => {
      active = false;
    };
  }, [loadAll]);

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || !inviteEmail.trim()) return;
    setMsg('');
    const invId = await saveStaffInvite({
      email: inviteEmail.trim(),
      displayName: inviteName.trim() || inviteEmail.trim().split('@')[0],
      role: inviteRole,
      active: true,
      invitedByUid: actorUid,
      invitedByEmail: actorEmail,
    });
    await recordAuditLog({
      actorUid,
      actorEmail,
      action: 'Crear invitación administrativa por correo',
      targetCollection: 'staff_invites',
      targetId: invId,
      details: `${inviteEmail.trim()} -> ${inviteRole}`,
    });
    setInviteEmail('');
    setInviteName('');
    setMsg(
      `Invitación creada para ${inviteEmail.trim()}. En cuanto inicie sesión con correo verificado o Google en /admin obtendrá automáticamente el rol ${STAFF_ROLE_LABELS[inviteRole]}.`,
    );
    await loadAll();
  };

  const handleDirectUidSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || !newUid.trim() || !newUidEmail.trim()) return;
    setMsg('');
    await saveAdminUser({
      uid: newUid.trim(),
      email: newUidEmail.trim(),
      displayName: newUidName.trim() || newUidEmail.split('@')[0],
      role: newUidRole,
      active: true,
      createdBy: actorUid,
      isNew: true,
    });
    await recordAuditLog({
      actorUid,
      actorEmail,
      action: 'Autorizar UID administrativo directamente',
      targetCollection: 'admin_users',
      targetId: newUid.trim(),
      details: `${newUidEmail.trim()} -> ${newUidRole}`,
    });
    setNewUid('');
    setNewUidEmail('');
    setNewUidName('');
    setMsg('Usuario autorizado por UID en Firebase.');
    await loadAll();
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-extrabold text-[#0B1B3A] flex items-center gap-2">
          <Users className="w-6 h-6 text-[#0077FF]" />
          Usuarios y Permisos (RBAC)
        </h2>
        <p className="text-sm text-slate-500">
          Control de accesos basado en roles reales en Firestore. Sin autorregistro público: solo un
          Super Administrador puede invitar, modificar o revocar cuentas del panel.
        </p>
      </div>

      {msg && (
        <div className="p-3.5 rounded-xl bg-green-50 border border-green-200 text-xs text-green-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}

      {/* Matriz de roles y permisos */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
        <h3 className="text-sm font-bold text-[#0B1B3A] flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-green-600" />
          Matriz de permisos por rol
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <p className="font-bold text-[#0B1B3A]">super_admin</p>
            <p className="text-slate-600 mt-1">
              Control total, usuarios, backups, restauración y Dropea.
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <p className="font-bold text-[#0B1B3A]">admin</p>
            <p className="text-slate-600 mt-1">
              Catálogo, pedidos, envíos, Dropea, configuración y seguridad.
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <p className="font-bold text-[#0B1B3A]">order_manager</p>
            <p className="text-slate-600 mt-1">
              Pedidos, envíos, incidencias, clientes, cobros y Dropea.
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <p className="font-bold text-[#0B1B3A]">product_manager</p>
            <p className="text-slate-600 mt-1">
              Productos, categorías, inventario, importador Dropea y vista previa.
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <p className="font-bold text-[#0B1B3A]">employee</p>
            <p className="text-slate-600 mt-1">
              Consulta operativa de dashboard, pedidos, envíos e inventario.
            </p>
          </div>
        </div>
      </section>

      {/* Invitaciones por correo electrónico (sin necesitar UID previo) */}
      {isSuperAdmin && (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#0B1B3A] flex items-center gap-2">
                <MailPlus className="w-5 h-5 text-[#0077FF]" />
                Autorizar nuevo administrador o empleado por correo
              </h3>
              <p className="text-xs text-slate-500">
                Recomendado: invita por correo y el usuario reclamará su rol automáticamente tras
                verificar su email en Firebase Authentication.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setUidModeOpen((p) => !p)}
              className="text-xs font-semibold text-[#0077FF] hover:underline cursor-pointer"
            >
              {uidModeOpen ? 'Ocultar alta por UID' : '¿Ya tienes el UID? Autorizar por UID'}
            </button>
          </div>

          <form
            onSubmit={handleCreateInvite}
            className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end bg-slate-50 p-4 rounded-xl border border-slate-200"
          >
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Correo electrónico *
              </label>
              <input
                required
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="equipo@todoenunomarket.es"
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-xs bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nombre</label>
              <input
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                placeholder="Nombre visible"
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-xs bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Rol asignado</label>
              <select
                value={inviteRole}
                onChange={(e) =>
                  setInviteRole(e.target.value as Exclude<StaffRole, 'super_admin'>)
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-xs bg-white"
              >
                <option value="admin">Administrador</option>
                <option value="order_manager">Gestor de pedidos</option>
                <option value="product_manager">Gestor de productos</option>
                <option value="employee">Operador / Consulta</option>
              </select>
            </div>
            <button
              type="submit"
              className="h-10 px-4 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              Autorizar por correo
            </button>
          </form>

          {uidModeOpen && (
            <form
              onSubmit={handleDirectUidSave}
              className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end bg-blue-50/50 p-4 rounded-xl border border-blue-200"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  UID Firebase *
                </label>
                <input
                  required
                  value={newUid}
                  onChange={(e) => setNewUid(e.target.value)}
                  placeholder="UID del usuario"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email *</label>
                <input
                  required
                  type="email"
                  value={newUidEmail}
                  onChange={(e) => setNewUidEmail(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nombre</label>
                <input
                  value={newUidName}
                  onChange={(e) => setNewUidName(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Rol</label>
                <select
                  value={newUidRole}
                  onChange={(e) => setNewUidRole(e.target.value as StaffRole)}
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
                className="h-9 px-3 rounded-lg bg-[#0B1B3A] hover:bg-[#132954] text-white text-xs font-bold cursor-pointer"
              >
                Guardar UID
              </button>
            </form>
          )}
        </section>
      )}

      {/* Listado de cuentas activas y revocables */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
        <h3 className="text-base font-bold text-[#0B1B3A] flex items-center gap-2">
          <Shield className="w-5 h-5 text-[#FF6B00]" />
          Personal con acceso registrado ({staffList.length})
        </h3>
        {loading ? (
          <p className="text-xs text-slate-500">Cargando permisos...</p>
        ) : (
          <div className="divide-y divide-slate-100 text-sm">
            {staffList.map((st) => (
              <div key={st.uid} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-bold text-[#0B1B3A]">
                    {st.displayName}{' '}
                    <span className="text-xs font-mono text-[#0077FF] ml-1.5">
                      {STAFF_ROLE_LABELS[st.role]} ({st.role})
                    </span>
                  </p>
                  <p className="text-xs text-slate-500">
                    {st.email} · UID: <span className="font-mono">{st.uid}</span> ·{' '}
                    <span className={st.active ? 'text-green-700 font-semibold' : 'text-rose-600'}>
                      {st.active ? 'Activo' : 'Desactivado'}
                    </span>
                  </p>
                </div>
                {isSuperAdmin && st.role !== 'super_admin' && (
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`Cambiar rol de ${st.email}`}
                      value={st.role}
                      onChange={async (e) => {
                        const nextRole = e.target.value as StaffRole;
                        await saveAdminUser({
                          uid: st.uid,
                          email: st.email,
                          displayName: st.displayName,
                          role: nextRole,
                          active: st.active,
                          createdBy: actorUid,
                          isNew: false,
                        });
                        await recordAuditLog({
                          actorUid,
                          actorEmail,
                          action: 'Cambiar rol de usuario administrativo',
                          targetCollection: 'admin_users',
                          targetId: st.uid,
                          details: `${st.email}: ${st.role} -> ${nextRole}`,
                        });
                        await loadAll();
                      }}
                      className="h-8 px-2 rounded-lg border border-slate-200 text-xs bg-white"
                    >
                      <option value="admin">admin</option>
                      <option value="order_manager">order_manager</option>
                      <option value="product_manager">product_manager</option>
                      <option value="employee">employee</option>
                    </select>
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
                        await loadAll();
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                        st.active
                          ? 'border border-rose-200 text-rose-700 hover:bg-rose-50'
                          : 'bg-green-600 text-white'
                      }`}
                    >
                      {st.active ? 'Desactivar' : 'Reactivar'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteAdminUser(st.uid);
                        await recordAuditLog({
                          actorUid,
                          actorEmail,
                          action: 'Eliminar acceso administrativo',
                          targetCollection: 'admin_users',
                          targetId: st.uid,
                          details: st.email,
                        });
                        await loadAll();
                      }}
                      title="Revocar y eliminar"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {invites.length > 0 && (
          <div className="pt-4 border-t border-slate-100 space-y-2">
            <p className="text-xs font-bold text-slate-600">
              Invitaciones por correo registradas ({invites.length})
            </p>
            <div className="divide-y divide-slate-100 text-xs">
              {invites.map((inv) => (
                <div key={inv.id} className="py-2 flex items-center justify-between gap-2">
                  <span>
                    <strong className="text-[#0B1B3A]">{inv.email}</strong> ({inv.displayName}) ·{' '}
                    <span className="font-mono text-[#0077FF]">{inv.role}</span>
                  </span>
                  {isSuperAdmin && (
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteStaffInvite(inv.id);
                        await loadAll();
                      }}
                      className="text-rose-600 hover:underline font-semibold cursor-pointer"
                    >
                      Revocar invitación
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
