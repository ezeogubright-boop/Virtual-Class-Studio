// app/settings/page.tsx
'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Bell,
  CheckCircle2,
  Download,
  FileText,
  Globe,
  KeyRound,
  LogOut,
  Save,
  Shield,
  ShieldAlert,
  Trash2,
  User,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useAuth, useGlobalLoading, type UserProfile } from '@/components/Providers';
import { apiFetch } from '@/src/lib/api-client';
import { PieBurstLoader, PieBurstScreen } from '@/components/PieBurstLoader';

function SettingsForm({ user }: { user: UserProfile }) {
  const router = useRouter();
  const { refreshUser, logout, toast } = useAuth();
  const { startNavigation } = useGlobalLoading();

  const [name, setName] = useState(user.name || '');
  const [bio, setBio] = useState(user.bio || '');
  const [timezone, setTimezone] = useState(
    user.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  );
  const [prefs, setPrefs] = useState(() => ({
    emailInvites: true,
    emailClassStart: true,
    emailQuestionReplies: true,
    inAppAll: true,
    ...(user.notificationPrefs || {}),
  }));
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/v1/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({
          name,
          bio,
          timezone,
          notificationPrefs: prefs,
        }),
      });
      await refreshUser();
      toast('Profile & preferences saved.', 'success');
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Failed to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleExportData = () => {
    window.location.assign('/api/v1/auth/export');
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    try {
      await apiFetch('/api/v1/auth/me', { method: 'DELETE' });
      await logout(true);
      toast('Your account has been permanently deleted.', 'info');
      startNavigation(undefined, '/');
      router.push('/');
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Account deletion failed.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="w-full space-y-6">
      <form
        onSubmit={handleSave}
        className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <User className="w-4 h-4 text-[#8B7CFF]" />
            <h2 className="text-base font-semibold text-[#F5F5F7]">Profile Details</h2>
          </div>
          {user.emailVerified ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#35C98A]/12 text-xs text-[#35C98A]">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Email verified
            </span>
          ) : (
            <Link
              href="/verify-email"
              className="text-xs text-[#8B7CFF] hover:underline py-1"
            >
              Verify email address
            </Link>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-[#A0A1AD] mb-1.5">
              <User className="w-3.5 h-3.5 text-[#71727F]" />
              <span>Full Name</span>
            </label>
            <input
              type="text"
              required
              minLength={2}
              value={name ?? ''}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#101116] text-sm text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
            />
          </div>

          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-[#A0A1AD] mb-1.5">
              <Globe className="w-3.5 h-3.5 text-[#71727F]" />
              <span>Timezone</span>
            </label>
            <input
              type="text"
              value={timezone ?? 'UTC'}
              onChange={(e) => setTimezone(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#101116] text-sm text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
            />
          </div>
        </div>

        <div>
          <label className="flex items-center gap-1.5 text-xs font-medium text-[#A0A1AD] mb-1.5">
            <FileText className="w-3.5 h-3.5 text-[#71727F]" />
            <span>Bio</span>
          </label>
          <textarea
            rows={3}
            maxLength={400}
            value={bio ?? ''}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Share what you teach or are learning..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#101116] text-sm text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
          />
        </div>

        <div className="pt-2 space-y-2.5">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#8B7CFF]" />
            <h3 className="text-sm font-semibold text-[#F5F5F7]">Notification Preferences</h3>
          </div>

          <div className="space-y-2">
            <label className="min-h-[44px] flex items-center justify-between gap-3 rounded-xl bg-[#101116] px-3.5 py-2.5 text-xs text-[#A0A1AD] cursor-pointer hover:bg-[#1B1C24] transition-colors">
              <span>Classroom invitation alerts</span>
              <input
                type="checkbox"
                checked={Boolean(prefs.emailInvites)}
                onChange={(e) => setPrefs((p) => ({ ...p, emailInvites: e.target.checked }))}
                className="w-4 h-4 accent-[#8B7CFF]"
              />
            </label>
            <label className="min-h-[44px] flex items-center justify-between gap-3 rounded-xl bg-[#101116] px-3.5 py-2.5 text-xs text-[#A0A1AD] cursor-pointer hover:bg-[#1B1C24] transition-colors">
              <span>Notify when a live session begins</span>
              <input
                type="checkbox"
                checked={Boolean(prefs.emailClassStart)}
                onChange={(e) => setPrefs((p) => ({ ...p, emailClassStart: e.target.checked }))}
                className="w-4 h-4 accent-[#8B7CFF]"
              />
            </label>
            <label className="min-h-[44px] flex items-center justify-between gap-3 rounded-xl bg-[#101116] px-3.5 py-2.5 text-xs text-[#A0A1AD] cursor-pointer hover:bg-[#1B1C24] transition-colors">
              <span>Question &amp; instructor reply alerts</span>
              <input
                type="checkbox"
                checked={Boolean(prefs.emailQuestionReplies)}
                onChange={(e) =>
                  setPrefs((p) => ({ ...p, emailQuestionReplies: e.target.checked }))
                }
                className="w-4 h-4 accent-[#8B7CFF]"
              />
            </label>
            <label className="min-h-[44px] flex items-center justify-between gap-3 rounded-xl bg-[#101116] px-3.5 py-2.5 text-xs text-[#A0A1AD] cursor-pointer hover:bg-[#1B1C24] transition-colors">
              <span>All in-app studio notifications</span>
              <input
                type="checkbox"
                checked={Boolean(prefs.inAppAll)}
                onChange={(e) => setPrefs((p) => ({ ...p, inAppAll: e.target.checked }))}
                className="w-4 h-4 accent-[#8B7CFF]"
              />
            </label>
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-xs font-semibold hover:bg-[#9D90FF] flex items-center justify-center gap-2 disabled:opacity-60 transition-colors"
          >
            {saving ? (
              <PieBurstLoader size={18} baseColor="#0E0F13" accentColor="#22232D" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>Save Changes</span>
          </button>
        </div>
      </form>

      <div className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#8B7CFF]" />
          <h2 className="text-base font-semibold text-[#F5F5F7]">Security &amp; Data</h2>
        </div>
        <div className="flex flex-col sm:flex-row sm:flex-wrap gap-3">
          <Link
            href="/forgot-password"
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#1B1C24] hover:bg-[#22232D] text-xs font-medium text-[#F5F5F7] transition-colors"
          >
            <KeyRound className="w-3.5 h-3.5 text-[#8B7CFF]" />
            <span>Reset Password</span>
          </Link>
          <button
            type="button"
            onClick={handleExportData}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#1B1C24] hover:bg-[#22232D] text-xs font-medium text-[#F5F5F7] transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-[#35C98A]" />
            <span>Export Account JSON</span>
          </button>
          <button
            type="button"
            onClick={async () => {
              startNavigation(undefined, '/login');
              await logout(true);
              router.push('/login');
            }}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#1B1C24] hover:bg-[#22232D] text-xs font-medium text-[#F5F5F7] transition-colors"
          >
            <LogOut className="w-3.5 h-3.5 text-[#F5B942]" />
            <span>Logout All Devices</span>
          </button>
        </div>
      </div>

      <div className="rounded-2xl bg-[#181216] shadow-lg shadow-black/25 p-5 sm:p-6 space-y-3">
        <div className="flex items-center gap-2 text-[#F06C79]">
          <ShieldAlert className="w-4 h-4" />
          <h2 className="text-sm font-semibold">Danger Zone</h2>
        </div>
        <p className="text-xs text-[#A0A1AD] leading-relaxed">
          Permanently delete your Virtual Class Studio account, owned classrooms, and session
          records. This action cannot be undone.
        </p>

        {!confirmDelete ? (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#F06C79]/15 text-[#F06C79] text-xs font-semibold hover:bg-[#F06C79]/25 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Account</span>
          </button>
        ) : (
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={deleting}
              onClick={handleDeleteAccount}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F06C79] text-[#0E0F13] text-xs font-semibold flex items-center justify-center gap-2"
            >
              {deleting && <PieBurstLoader size={16} baseColor="#0E0F13" accentColor="#22232D" />}
              <span>Confirm Permanent Deletion</span>
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1B1C24] text-xs text-[#A0A1AD] hover:text-[#F5F5F7]"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const { user, loading } = useAuth();

  return (
    <AppShell
      title="Account Settings"
      subtitle="Update your profile, notification rules, and security preferences"
    >
      {loading || !user ? (
        <PieBurstScreen label="Loading account settings..." />
      ) : (
        <SettingsForm key={user.id} user={user} />
      )}
    </AppShell>
  );
}
