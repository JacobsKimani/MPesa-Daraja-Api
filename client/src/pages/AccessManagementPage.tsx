import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Shield, UserPlus, Users } from 'lucide-react';
import { StatusLabel, formatTimestamp } from '../components/StatusLabel.tsx';
import { api } from '../lib/api.ts';
import { useAppStore, type UserRole } from '../store/useAppStore.ts';

export function AccessManagementPage() {
  const currentUser = useAppStore((s) => s.user);
  const showToast = useAppStore((s) => s.showToast);
  const queryClient = useQueryClient();

  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('operator');

  const [currentPassword, setCurrentPassword] = useState('');
  const [updatedPassword, setUpdatedPassword] = useState('');

  const isAdmin = currentUser?.role === 'admin';

  const { data: usersData } = useQuery({
    queryKey: ['users'],
    queryFn: api.listUsers,
    enabled: isAdmin,
  });

  const { data: sessionsData } = useQuery({
    queryKey: ['sessions'],
    queryFn: api.listSessions,
  });

  const createUserMutation = useMutation({
    mutationFn: () =>
      api.createUser({
        email: newEmail,
        displayName: newName,
        password: newPassword,
        role: newRole,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      setNewEmail('');
      setNewName('');
      setNewPassword('');
      showToast('success', 'Operator account created.');
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Failed to create operator.');
    },
  });

  const toggleActiveMutation = useMutation({
    mutationFn: (input: { id: number; isActive: boolean }) => api.updateUser(input.id, { isActive: input.isActive }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      showToast('success', 'Operator access updated.');
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Failed to update operator.');
    },
  });

  const changeRoleMutation = useMutation({
    mutationFn: (input: { id: number; role: UserRole }) => api.updateUser(input.id, { role: input.role }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      showToast('success', 'Operator role updated.');
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Failed to update role.');
    },
  });

  const revokeSessionMutation = useMutation({
    mutationFn: (id: number) => api.revokeSession(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sessions'] });
      showToast('info', 'Session revoked immediately.');
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Failed to revoke session.');
    },
  });

  const changePasswordMutation = useMutation({
    mutationFn: () => api.changePassword({ currentPassword, newPassword: updatedPassword }),
    onSuccess: () => {
      setCurrentPassword('');
      setUpdatedPassword('');
      showToast('success', 'Your password has been updated.');
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Password change failed.');
    },
  });

  const handleCreateUser = (e: FormEvent) => {
    e.preventDefault();
    createUserMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Access & Operator Management</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
          Self-hosted PostgreSQL authentication, role-based permissions, and active session revocation.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {isAdmin && (
          <div className="lg:col-span-2 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Add Team Operator</h2>
            </div>

            <form onSubmit={handleCreateUser} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Work Email
                </label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Temporary Password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min 8 characters"
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Role</label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as UserRole)}
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="operator">Operator (STK, Pull, Balance, Invoicing)</option>
                  <option value="admin">Admin (Full Payouts, Reversals & RBAC)</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={createUserMutation.isPending}
                  className="px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium"
                >
                  {createUserMutation.isPending ? 'Creating...' : 'Create Operator Account'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Password Change */}
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Update Your Password</h2>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              changePasswordMutation.mutate();
            }}
            className="space-y-3"
          >
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Current Password
              </label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                New Password (min 8 chars)
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={updatedPassword}
                onChange={(e) => setUpdatedPassword(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <button
              type="submit"
              disabled={changePasswordMutation.isPending}
              className="w-full py-2 px-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium"
            >
              {changePasswordMutation.isPending ? 'Updating...' : 'Update Password'}
            </button>
          </form>
        </div>
      </div>

      {/* Operators Directory (Admin Only) */}
      {isAdmin && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <Users className="w-4 h-4 text-slate-500" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Operators & Roles</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/50">
                  <th className="py-3 px-4">Name</th>
                  <th className="py-3 px-4">Email</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Last Login</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(usersData?.users ?? []).map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-medium">{u.displayName}</td>
                    <td className="py-3 px-4 tabular-mono">{u.email}</td>
                    <td className="py-3 px-4">
                      <select
                        value={u.role}
                        disabled={u.id === currentUser?.id}
                        onChange={(e) => changeRoleMutation.mutate({ id: u.id, role: e.target.value as UserRole })}
                        className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                      >
                        <option value="operator">Operator</option>
                        <option value="admin">Admin</option>
                      </select>
                    </td>
                    <td className="py-3 px-4">
                      <StatusLabel status={u.isActive ? 'ACTIVE' : 'CANCELLED'} />
                    </td>
                    <td className="py-3 px-4 tabular-mono text-slate-500">{formatTimestamp(u.lastLoginAt)}</td>
                    <td className="py-3 px-4 text-right">
                      {u.id !== currentUser?.id && (
                        <button
                          type="button"
                          onClick={() => toggleActiveMutation.mutate({ id: u.id, isActive: !u.isActive })}
                          className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          {u.isActive ? 'Disable' : 'Enable'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Active Sessions */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <Shield className="w-4 h-4 text-slate-500" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Session Audit & Revocation</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/50">
                <th className="py-3 px-4">Operator</th>
                <th className="py-3 px-4">IP Address</th>
                <th className="py-3 px-4">Created</th>
                <th className="py-3 px-4">Expires</th>
                <th className="py-3 px-4">State</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(sessionsData?.sessions ?? []).map((sess) => {
                const isRevoked = Boolean(sess.revokedAt);
                return (
                  <tr key={sess.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <div>{sess.userName}</div>
                      <div className="tabular-mono text-slate-500">{sess.userEmail}</div>
                    </td>
                    <td className="py-3 px-4 tabular-mono">{sess.ipAddress ?? '—'}</td>
                    <td className="py-3 px-4 tabular-mono text-slate-500">{formatTimestamp(sess.createdAt)}</td>
                    <td className="py-3 px-4 tabular-mono text-slate-500">{formatTimestamp(sess.expiresAt)}</td>
                    <td className="py-3 px-4">
                      <StatusLabel status={isRevoked ? 'CANCELLED' : 'ACTIVE'} />
                    </td>
                    <td className="py-3 px-4 text-right">
                      {!isRevoked && (
                        <button
                          type="button"
                          onClick={() => revokeSessionMutation.mutate(sess.id)}
                          className="px-2.5 py-1 rounded-md border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-400"
                        >
                          Revoke
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
