'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Entry, FuelSettings, TabType, UserRole } from '@/types';
import { supabase } from '@/lib/supabase';
import {
  IS_PUBLIC_MULTI_USER,
  IS_LINE_ENABLED,
  DEFAULT_FUEL_RATE_KM_PER_L,
} from '@/lib/appConfig';
import {
  tripsCount,
  odometerValue,
  getNowThaiIso,
  setActiveStorageUserId,
  clearScopedUserStorage,
} from '@/lib/utils';
import Header from '@/components/Header';
import DashboardTab from '@/components/DashboardTab';
import EntryTab from '@/components/EntryTab';
import HistoryTab from '@/components/HistoryTab';
import MonthlyTab from '@/components/MonthlyTab';
import FuelSettingsModal from '@/components/FuelSettingsModal';
import LineSettingsModal from '@/components/LineSettingsModal';
import LoginScreen from '@/components/LoginScreen';
import { KeyRound, Loader2, Lock } from 'lucide-react';

const DEFAULT_FUEL_SETTINGS: FuelSettings = {
  brand: 'bcp',
  fuel_type: 'gasohol_95',
  rate_km_per_l: DEFAULT_FUEL_RATE_KM_PER_L,
  manual_price: null,
  last_fetched_price: 39.09,
  last_fetched_date: '',
};

export default function HomePage() {
  const [userRole, setUserRole] = useState<UserRole | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [userLabel, setUserLabel] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [recoveryError, setRecoveryError] = useState('');
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<TabType>('dashboard');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRealtime, setIsRealtime] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [isFuelModalOpen, setIsFuelModalOpen] = useState(false);
  const [isLineModalOpen, setIsLineModalOpen] = useState(false);
  const hasSyncedMissingFieldsRef = useRef(false);

  const [fuelSettings, setFuelSettings] = useState<FuelSettings>(DEFAULT_FUEL_SETTINGS);

  useEffect(() => {
    let active = true;

    const applySession = async (session: Session | null) => {
      if (!active) return;
      if (!session) {
        setActiveStorageUserId(null);
        setUserId(null);
        setUserLabel(null);
        setUserRole(null);
        setEntries([]);
        setFuelSettings(DEFAULT_FUEL_SETTINGS);
        hasSyncedMissingFieldsRef.current = false;
        setAuthChecked(true);
        return;
      }

      if (IS_PUBLIC_MULTI_USER) {
        if (session.user.is_anonymous) {
          await supabase.auth.signOut();
          if (!active) return;
          setActiveStorageUserId(null);
          setUserId(null);
          setUserLabel(null);
          setUserRole(null);
          setAuthChecked(true);
          return;
        }
        const meta = session.user.user_metadata as Record<string, unknown> | undefined;
        const fullName = typeof meta?.full_name === 'string' ? meta.full_name.trim() : '';
        setActiveStorageUserId(session.user.id);
        setUserId(session.user.id);
        setUserLabel(fullName || session.user.email || 'ผู้ใช้งาน');
        setUserRole('user');
        setAuthChecked(true);
        return;
      }

      // Personal mode: check app_admins
      setActiveStorageUserId(session.user.id);
      setUserId(session.user.id);
      const { data: admin } = await supabase
        .from('app_admins')
        .select('user_id')
        .eq('user_id', session.user.id)
        .maybeSingle();
      if (active) {
        setUserLabel(admin ? 'Admin' : 'Guest');
        setUserRole(admin ? 'admin' : 'guest');
        setAuthChecked(true);
      }
    };

    void supabase.auth.getSession().then(({ data: { session } }) => applySession(session));

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      }
      void applySession(session);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  // Dark mode effect
  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  // Fetch initial data
  const fetchData = useCallback(async () => {
    try {
      if (IS_PUBLIC_MULTI_USER && !userId) {
        setLoading(false);
        return;
      }

      // 1. Fetch entries
      let entryQuery = supabase
        .from('entries')
        .select('*')
        .order('date', { ascending: false });

      if (IS_PUBLIC_MULTI_USER && userId) {
        entryQuery = entryQuery.eq('user_id', userId);
      }

      const { data: entryData, error: entryErr } = await entryQuery;
      if (entryErr) console.error('Error fetching entries:', entryErr);
      if (entryData) setEntries(entryData as Entry[]);

      // 2. Fetch fuel settings
      if (IS_PUBLIC_MULTI_USER && userId) {
        const { data: fuelData } = await supabase
          .from('fuel_settings')
          .select('*')
          .eq('user_id', userId)
          .maybeSingle();
        setFuelSettings(fuelData ? (fuelData as FuelSettings) : DEFAULT_FUEL_SETTINGS);
      } else {
        const { data: fuelData } = await supabase
          .from('fuel_settings')
          .select('*')
          .eq('id', 1)
          .single();
        if (fuelData) {
          setFuelSettings(fuelData as FuelSettings);
        }
      }
    } catch (err) {
      console.error('Fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (!userRole || (IS_PUBLIC_MULTI_USER && !userId)) return;
    let cancelled = false;

    const loadInitial = async () => {
      if (!cancelled) {
        await fetchData();
      }
    };
    void loadInitial();

    // Setup Supabase Realtime Subscription
    const channelName = IS_PUBLIC_MULTI_USER && userId ? `entries_realtime_${userId}` : 'entries_realtime';
    const pgFilter =
      IS_PUBLIC_MULTI_USER && userId
        ? { event: '*' as const, schema: 'public', table: 'entries', filter: `user_id=eq.${userId}` }
        : { event: '*' as const, schema: 'public', table: 'entries' };

    const channel = supabase
      .channel(channelName)
      .on('postgres_changes', pgFilter, (payload) => {
        if (payload.eventType === 'INSERT') {
          setEntries((prev) => {
            const updated = [payload.new as Entry, ...prev.filter((r) => r.id !== (payload.new as Entry).id)];
            return updated.sort((a, b) => b.date.localeCompare(a.date));
          });
        } else if (payload.eventType === 'UPDATE') {
          setEntries((prev) =>
            prev.map((r) => (r.id === (payload.new as Entry).id ? (payload.new as Entry) : r))
          );
        } else if (payload.eventType === 'DELETE') {
          setEntries((prev) => prev.filter((r) => r.id !== (payload.old as Entry).id));
        }
      })
      .subscribe((status) => {
        setIsRealtime(status === 'SUBSCRIBED');
      });

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [fetchData, userRole, userId]);

  // Automatically sync any local/historical trips & odometer into Supabase (Personal mode only)
  useEffect(() => {
    if (IS_PUBLIC_MULTI_USER) return;
    if (userRole !== 'admin' || entries.length === 0 || hasSyncedMissingFieldsRef.current) return;
    const sample = entries[0] as unknown as Record<string, unknown>;
    const hasTripsCol = 'trips' in sample;
    const hasOdoCol = 'odometer' in sample;
    if (!hasTripsCol && !hasOdoCol) return;

    const toSync = entries.filter((r) => {
      const needTrips = hasTripsCol && (r.trips === null || r.trips === undefined) && tripsCount(r) > 0;
      const needOdo = hasOdoCol && (r.odometer === null || r.odometer === undefined) && odometerValue(r) !== null;
      return needTrips || needOdo;
    });

    if (toSync.length === 0) {
      hasSyncedMissingFieldsRef.current = true;
      return;
    }

    hasSyncedMissingFieldsRef.current = true;
    void (async () => {
      for (const r of toSync) {
        const patch: Record<string, unknown> = { updated_at: getNowThaiIso() };
        if (hasTripsCol && (r.trips === null || r.trips === undefined)) {
          const t = tripsCount(r);
          if (t > 0) patch.trips = t;
        }
        if (hasOdoCol && (r.odometer === null || r.odometer === undefined)) {
          const o = odometerValue(r);
          if (o !== null) patch.odometer = o;
        }
        await supabase.from('entries').update(patch).eq('id', r.id);
      }
      await fetchData();
    })();
  }, [entries, userRole, fetchData]);

  const handleLogin = () => {
    setLoading(true);
  };

  const handleLogout = async () => {
    if (confirm('ต้องการออกจากระบบใช่หรือไม่?')) {
      clearScopedUserStorage(userId);
      setActiveStorageUserId(null);
      await supabase.auth.signOut();
      setUserRole(null);
      setUserId(null);
      setUserLabel(null);
      setEntries([]);
      setFuelSettings(DEFAULT_FUEL_SETTINGS);
      hasSyncedMissingFieldsRef.current = false;
      setActiveTab('dashboard');
    }
  };

  const handleUpdateRecoveredPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryError('');
    if (newPassword.length < 6) {
      setRecoveryError('รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setRecoveryError('รหัสผ่านและการยืนยันรหัสผ่านไม่ตรงกัน');
      return;
    }
    setRecoveryLoading(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setRecoveryLoading(false);
    if (error) {
      setRecoveryError(error.message || 'ไม่สามารถอัปเดตรหัสผ่านได้');
      return;
    }
    setNewPassword('');
    setConfirmNewPassword('');
    setIsPasswordRecovery(false);
  };

  // If auth state is not checked yet, show quick loader
  if (!authChecked) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 bg-slate-900 text-white">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-500" />
      </div>
    );
  }

  // Password recovery screen (after clicking reset password link from email)
  if (isPasswordRecovery) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-950">
        <div className="w-full max-w-md rounded-3xl border border-slate-700/80 bg-slate-900/95 p-8 shadow-2xl">
          <div className="mb-6 text-center">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-600/20 text-emerald-400 border border-emerald-500/30">
              <KeyRound className="h-7 w-7" />
            </div>
            <h1 className="text-xl font-black text-white">ตั้งรหัสผ่านใหม่</h1>
            <p className="mt-1 text-xs text-slate-400">กรอกรหัสผ่านใหม่สำหรับบัญชีของคุณ</p>
          </div>
          {recoveryError && (
            <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/15 px-3.5 py-2.5 text-xs font-semibold text-rose-300">
              {recoveryError}
            </div>
          )}
          <form onSubmit={handleUpdateRecoveredPassword} className="space-y-4">
            <label className="block text-xs font-bold text-slate-300">
              <span className="mb-1.5 flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-emerald-400" /> รหัสผ่านใหม่
              </span>
              <input
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="อย่างน้อย 6 ตัวอักษร"
                className="w-full rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </label>
            <label className="block text-xs font-bold text-slate-300">
              <span className="mb-1.5 flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-emerald-400" /> ยืนยันรหัสผ่านใหม่
              </span>
              <input
                type="password"
                autoComplete="new-password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                placeholder="กรอกรหัสผ่านอีกครั้ง"
                className="w-full rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </label>
            <button
              type="submit"
              disabled={recoveryLoading}
              className="w-full rounded-xl bg-gradient-to-r from-emerald-600 to-green-500 px-4 py-3.5 text-sm font-bold text-white disabled:opacity-50"
            >
              {recoveryLoading ? 'กำลังบันทึก...' : 'บันทึกรหัสผ่านใหม่'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // If not logged in, render the Login Screen
  if (!userRole) {
    return <LoginScreen onLogin={handleLogin} />;
  }

  if (loading) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-white">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
        <p className="text-sm font-semibold">กำลังโหลดข้อมูล...</p>
      </div>
    );
  }

  const canWrite = userRole !== 'guest';
  const showLineModal = IS_LINE_ENABLED && userRole === 'admin';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 transition-colors animate-fade-in">
      {/* Top Header */}
      <Header
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isRealtime={isRealtime}
        fuelSettings={fuelSettings}
        onOpenFuelModal={() => setIsFuelModalOpen(true)}
        onOpenLineModal={showLineModal ? () => setIsLineModalOpen(true) : undefined}
        darkMode={darkMode}
        setDarkMode={setDarkMode}
        userRole={userRole}
        userLabel={userLabel}
        onLogout={handleLogout}
      />

      {/* Main Content Area */}
      <main className="mx-auto max-w-7xl px-3.5 sm:px-6 lg:px-8 pt-4 sm:pt-6">
        {activeTab === 'dashboard' && <DashboardTab entries={entries} userRole={userRole} />}
        {canWrite && (
          <div className={activeTab === 'entry' ? 'block' : 'hidden'}>
            <EntryTab
              key={userId ?? 'personal'}
              entries={entries}
              fuelSettings={fuelSettings}
              userId={userId}
              onSuccess={() => {
                fetchData();
                setActiveTab('history');
              }}
            />
          </div>
        )}
        {activeTab === 'history' && (
          <HistoryTab
            entries={entries}
            fuelSettings={fuelSettings}
            onRefresh={fetchData}
            userRole={userRole}
            userId={userId}
          />
        )}
        {activeTab === 'monthly' && <MonthlyTab entries={entries} userRole={userRole} />}
      </main>

      {/* Fuel Settings Modal (Editable for owner/admin, read-only for Guest) */}
      <FuelSettingsModal
        key={`${isFuelModalOpen}-${userId ?? 'personal'}-${fuelSettings.brand}-${fuelSettings.fuel_type}-${fuelSettings.rate_km_per_l}-${fuelSettings.manual_price ?? ''}`}
        isOpen={isFuelModalOpen}
        onClose={() => setIsFuelModalOpen(false)}
        fuelSettings={fuelSettings}
        onUpdated={(newSettings) => setFuelSettings(newSettings)}
        userRole={userRole}
        userId={userId}
      />

      {/* Admin-only LINE Modal (only when LINE is enabled) */}
      {showLineModal && (
        <LineSettingsModal
          isOpen={isLineModalOpen}
          onClose={() => setIsLineModalOpen(false)}
          userRole={userRole}
          entries={entries}
        />
      )}
    </div>
  );
}
