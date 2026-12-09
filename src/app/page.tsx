'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Entry, FuelSettings, TabType, UserRole } from '@/types';
import { supabase } from '@/lib/supabase';
import { tripsCount, odometerValue } from '@/lib/utils';
import Header from '@/components/Header';
import DashboardTab from '@/components/DashboardTab';
import EntryTab from '@/components/EntryTab';
import HistoryTab from '@/components/HistoryTab';
import MonthlyTab from '@/components/MonthlyTab';
import FuelSettingsModal from '@/components/FuelSettingsModal';
import LineSettingsModal from '@/components/LineSettingsModal';
import LoginScreen from '@/components/LoginScreen';
import { Loader2 } from 'lucide-react';

export default function HomePage() {
  const [userRole, setUserRole] = useState<UserRole | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [activeTab, setActiveTab] = useState<TabType>('dashboard');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRealtime, setIsRealtime] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [isFuelModalOpen, setIsFuelModalOpen] = useState(false);
  const [isLineModalOpen, setIsLineModalOpen] = useState(false);
  const hasSyncedMissingFieldsRef = useRef(false);

  useEffect(() => {
    let active = true;
    const updateUserRole = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!active) return;
      if (!session) {
        setUserRole(null);
      } else {
        const { data: admin } = await supabase.from('app_admins').select('user_id').eq('user_id', session.user.id).maybeSingle();
        if (active) setUserRole(admin ? 'admin' : 'guest');
      }
      if (active) setAuthChecked(true);
    };
    updateUserRole();
    const { data: { subscription } } = supabase.auth.onAuthStateChange(() => { updateUserRole(); });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  const [fuelSettings, setFuelSettings] = useState<FuelSettings>({
    brand: 'bcp',
    fuel_type: 'gasohol_95',
    rate_km_per_l: 71.4,
    manual_price: null,
    last_fetched_price: 39.09,
    last_fetched_date: '',
  });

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
      // 1. Fetch entries
      const { data: entryData, error: entryErr } = await supabase
        .from('entries')
        .select('*')
        .order('date', { ascending: false });

      if (entryErr) console.error('Error fetching entries:', entryErr);
      if (entryData) setEntries(entryData as Entry[]);

      // 2. Fetch fuel settings
      const { data: fuelData } = await supabase
        .from('fuel_settings')
        .select('*')
        .eq('id', 1)
        .single();

      if (fuelData) {
        setFuelSettings(fuelData as FuelSettings);
      }
    } catch (err) {
      console.error('Fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!userRole) return;
    let cancelled = false;

    const loadInitial = async () => {
      if (!cancelled) {
        await fetchData();
      }
    };
    void loadInitial();

    // Setup Supabase Realtime Subscription
    const channel = supabase
      .channel('entries_realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'entries' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            setEntries((prev) => {
              const updated = [payload.new as Entry, ...prev.filter(r => r.id !== (payload.new as Entry).id)];
              return updated.sort((a, b) => b.date.localeCompare(a.date));
            });
          } else if (payload.eventType === 'UPDATE') {
            setEntries((prev) =>
              prev.map((r) => (r.id === (payload.new as Entry).id ? (payload.new as Entry) : r))
            );
          } else if (payload.eventType === 'DELETE') {
            setEntries((prev) => prev.filter((r) => r.id !== (payload.old as Entry).id));
          }
        }
      )
      .subscribe((status) => {
        setIsRealtime(status === 'SUBSCRIBED');
      });

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [fetchData, userRole]);

  // Automatically sync any local/historical trips & odometer into Supabase once columns exist
  useEffect(() => {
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
        const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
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
      await supabase.auth.signOut();
      setUserRole(null);
      setEntries([]);
      setActiveTab('dashboard');
    }
  };

  // If auth state is not checked yet, show quick loader
  if (!authChecked) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 bg-slate-900 text-white">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-500" />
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

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 transition-colors animate-fade-in">
      {/* Top Header */}
      <Header
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isRealtime={isRealtime}
        fuelSettings={fuelSettings}
        onOpenFuelModal={userRole === 'admin' ? () => setIsFuelModalOpen(true) : undefined}
        onOpenLineModal={userRole === 'admin' ? () => setIsLineModalOpen(true) : undefined}
        darkMode={darkMode}
        setDarkMode={setDarkMode}
        userRole={userRole}
        onLogout={handleLogout}
      />

      {/* Main Content Area */}
      <main
        className={`mx-auto px-3 sm:px-5 lg:px-6 pt-4 sm:pt-6 transition-[max-width] duration-200 ${
          activeTab === 'history' ? 'max-w-[1600px]' : 'max-w-7xl'
        }`}
      >
        {activeTab === 'dashboard' && <DashboardTab entries={entries} userRole={userRole} />}
        {userRole === 'admin' && (
          <div className={activeTab === 'entry' ? 'block' : 'hidden'}>
            <EntryTab
              entries={entries}
              fuelSettings={fuelSettings}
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
          />
        )}
        {activeTab === 'monthly' && <MonthlyTab entries={entries} />}
      </main>

      {/* Admin-only Modals */}
      {userRole === 'admin' && (
        <>
          <FuelSettingsModal
            key={`${isFuelModalOpen}-${fuelSettings.brand}-${fuelSettings.fuel_type}-${fuelSettings.rate_km_per_l}-${fuelSettings.manual_price ?? ''}`}
            isOpen={isFuelModalOpen}
            onClose={() => setIsFuelModalOpen(false)}
            fuelSettings={fuelSettings}
            onUpdated={(newSettings) => setFuelSettings(newSettings)}
            userRole={userRole}
          />

          <LineSettingsModal
            isOpen={isLineModalOpen}
            onClose={() => setIsLineModalOpen(false)}
            userRole={userRole}
            entries={entries}
          />
        </>
      )}
    </div>
  );
}
