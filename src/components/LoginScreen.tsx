'use client';

import React, { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { IS_PUBLIC_MULTI_USER } from '@/lib/appConfig';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  User,
  UserPlus,
} from 'lucide-react';

interface LoginScreenProps {
  onLogin: () => void;
}

type AuthMode = 'signin' | 'signup' | 'forgot';

function GoogleIcon() {
  return (
    <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

function mapAuthErrorThai(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง';
  }
  if (lower.includes('email not confirmed')) {
    return 'กรุณายืนยันอีเมลในกล่องจดหมายก่อนเข้าสู่ระบบ (หรือเข้าสู่ระบบด้วย Google)';
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return 'อีเมลนี้ถูกใช้งานแล้ว กรุณาเข้าสู่ระบบหรือกดลืมรหัสผ่าน';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'มีการส่งคำขอถี่เกินไป (ระบบฟรีจำกัดการส่งอีเมลต่อชั่วโมง) แนะนำให้ใช้ "เข้าสู่ระบบด้วย Google" หรือรอสักครู่';
  }
  if (lower.includes('password should be at least')) {
    return 'รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร';
  }
  if (lower.includes('unable to validate email address') || lower.includes('invalid email')) {
    return 'รูปแบบอีเมลไม่ถูกต้อง';
  }
  return message || 'เกิดข้อผิดพลาดในการยืนยันตัวตน';
}

export default function LoginScreen({ onLogin }: LoginScreenProps) {
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const switchMode = (nextMode: AuthMode) => {
    setAuthMode(nextMode);
    setErrorMsg('');
    setSuccessMsg('');
    setPassword('');
    setConfirmPassword('');
  };

  const handlePersonalAdminLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMsg('');
    if (!email.trim() || !password) {
      setErrorMsg('กรุณากรอกอีเมลและรหัสผ่าน');
      return;
    }
    setIsLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    setIsLoading(false);
    if (error) {
      setPassword('');
      setErrorMsg('อีเมลหรือรหัสผ่านไม่ถูกต้อง');
      return;
    }
    onLogin();
  };

  const handleGuestLogin = async () => {
    setErrorMsg('');
    setIsLoading(true);
    const { error } = await supabase.auth.signInAnonymously();
    setIsLoading(false);
    if (error) {
      setErrorMsg('ไม่สามารถเข้า Guest Mode ได้ กรุณาเปิด Anonymous Sign-Ins ใน Supabase');
      return;
    }
    onLogin();
  };

  const handleGoogleLogin = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    setIsLoading(true);
    const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo },
    });
    if (error) {
      setIsLoading(false);
      setErrorMsg(mapAuthErrorThai(error.message));
    }
  };

  const handlePublicSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setErrorMsg('กรุณากรอกอีเมล');
      return;
    }

    if (authMode === 'forgot') {
      setIsLoading(true);
      const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, { redirectTo });
      setIsLoading(false);
      if (error) {
        setErrorMsg(mapAuthErrorThai(error.message));
        return;
      }
      setSuccessMsg('ส่งลิงก์รีเซ็ตรหัสผ่านไปที่อีเมลแล้ว กรุณาตรวจสอบกล่องจดหมาย (และโฟลเดอร์ Spam)');
      return;
    }

    if (!password) {
      setErrorMsg('กรุณากรอกรหัสผ่าน');
      return;
    }

    if (authMode === 'signup') {
      if (password.length < 6) {
        setErrorMsg('รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('รหัสผ่านและการยืนยันรหัสผ่านไม่ตรงกัน');
        return;
      }

      setIsLoading(true);
      const emailRedirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: { emailRedirectTo },
      });
      setIsLoading(false);

      if (error) {
        setErrorMsg(mapAuthErrorThai(error.message));
        return;
      }

      if (data.session) {
        onLogin();
        return;
      }

      setSuccessMsg('สมัครสมาชิกสำเร็จ! กรุณาตรวจสอบอีเมลเพื่อกดลิงก์ยืนยันตัวตนก่อนเข้าสู่ระบบ (หรือเข้าใช้งานทันทีด้วย Google)');
      setPassword('');
      setConfirmPassword('');
      return;
    }

    // Sign in
    setIsLoading(true);
    const { error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });
    setIsLoading(false);
    if (error) {
      setPassword('');
      setErrorMsg(mapAuthErrorThai(error.message));
      return;
    }
    onLogin();
  };

  if (!IS_PUBLIC_MULTI_USER) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-950">
        <div className="w-full max-w-md rounded-3xl border border-slate-700/80 bg-slate-900/90 p-8 shadow-2xl">
          <div className="mb-8 text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-tr from-emerald-600 to-green-500 text-3xl text-white">🏍️</div>
            <h1 className="text-2xl font-black tracking-tight text-white">Grab Smart Tracker</h1>
            <p className="mt-1.5 text-sm text-slate-400">เข้าสู่ระบบเพื่อบันทึกและจัดการบัญชีของคุณ</p>
          </div>
          {errorMsg && <div className="mb-5 flex items-center gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/15 px-4 py-3 text-xs font-semibold text-rose-300"><AlertCircle className="h-4 w-4 shrink-0" />{errorMsg}</div>}
          <form onSubmit={handlePersonalAdminLogin} className="space-y-4">
            <label className="block text-xs font-bold text-slate-300"><span className="mb-1.5 flex items-center gap-1.5"><User className="h-3.5 w-3.5 text-emerald-400" /> Email</span><input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="admin@example.com" className="w-full rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none" /></label>
            <label className="block text-xs font-bold text-slate-300"><span className="mb-1.5 flex items-center gap-1.5"><Lock className="h-3.5 w-3.5 text-emerald-400" /> Password</span><span className="relative block"><input type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} className="w-full rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-3 pr-11 text-sm text-white focus:border-emerald-500 focus:outline-none" /><button type="button" onClick={() => setShowPassword((value) => !value)} className="absolute right-3 top-3 text-slate-400">{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button></span></label>
            <button type="submit" disabled={isLoading} className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-green-500 px-4 py-3.5 text-sm font-bold text-white disabled:opacity-50"><LogIn className="h-4 w-4" />{isLoading ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบ'}</button>
          </form>
          <div className="my-6 border-t border-slate-800" />
          <button type="button" disabled={isLoading} onClick={handleGuestLogin} className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800/50 px-4 py-3.5 text-sm font-bold text-slate-200 disabled:opacity-50"><Compass className="h-4 w-4 text-amber-400" /> Guest</button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-950">
      <div className="w-full max-w-md rounded-3xl border border-slate-700/80 bg-slate-900/95 p-6 sm:p-8 shadow-2xl">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3.5 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-tr from-emerald-600 to-green-500 text-3xl text-white shadow-lg shadow-emerald-600/25">
            🏍️
          </div>
          <h1 className="text-2xl font-black tracking-tight text-white">Grab Smart Tracker</h1>
          <p className="mt-1.5 text-sm text-slate-400">
            บันทึกรายรับ-ค่าน้ำมัน และสรุปกำไรการขับของคุณเอง
          </p>
        </div>

        {/* Google OAuth (Recommended, 100% Free & Instant) */}
        <button
          type="button"
          disabled={isLoading}
          onClick={handleGoogleLogin}
          className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3.5 text-sm font-bold text-slate-800 shadow-lg shadow-emerald-500/10 transition hover:bg-slate-100 active:scale-[0.99] disabled:opacity-50"
        >
          <GoogleIcon />
          <span>ดำเนินการต่อด้วย Google</span>
          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
            ⚡ แนะนำ
          </span>
        </button>

        {!showEmailForm && errorMsg && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/15 px-3.5 py-3 text-xs font-semibold text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="mt-5 text-center">
          <button
            type="button"
            onClick={() => setShowEmailForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 transition hover:text-slate-200"
          >
            <span>หรือเข้าสู่ระบบ / สมัครด้วยอีเมล</span>
            {showEmailForm ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>

        {showEmailForm && (
          <div className="mt-4 border-t border-slate-800 pt-4">
            {/* Mode Tabs */}
            <div className="mb-4 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-800 bg-slate-950/60 p-1">
              <button
                type="button"
                onClick={() => switchMode('signin')}
                className={`rounded-lg py-2 text-xs font-bold transition ${
                  authMode === 'signin'
                    ? 'bg-emerald-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                เข้าสู่ระบบ
              </button>
              <button
                type="button"
                onClick={() => switchMode('signup')}
                className={`rounded-lg py-2 text-xs font-bold transition ${
                  authMode === 'signup'
                    ? 'bg-emerald-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                สมัครสมาชิกใหม่
              </button>
            </div>

            {errorMsg && (
              <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/15 px-3.5 py-3 text-xs font-semibold text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3.5 py-3 text-xs font-semibold text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{successMsg}</span>
              </div>
            )}

            <form onSubmit={handlePublicSubmit} className="space-y-3.5">
              <label className="block text-xs font-bold text-slate-300">
                <span className="mb-1.5 flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-emerald-400" /> อีเมล
                </span>
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="name@example.com"
                  className="w-full rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </label>

              {authMode !== 'forgot' && (
                <label className="block text-xs font-bold text-slate-300">
                  <span className="mb-1.5 flex items-center gap-1.5">
                    <Lock className="h-3.5 w-3.5 text-emerald-400" /> รหัสผ่าน
                  </span>
                  <span className="relative block">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder={authMode === 'signup' ? 'อย่างน้อย 6 ตัวอักษร' : 'กรอกรหัสผ่าน'}
                      className="w-full rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-3 pr-11 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((value) => !value)}
                      className="absolute right-3 top-3 text-slate-400 hover:text-slate-200"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </span>
                </label>
              )}

              {authMode === 'signup' && (
                <label className="block text-xs font-bold text-slate-300">
                  <span className="mb-1.5 flex items-center gap-1.5">
                    <Lock className="h-3.5 w-3.5 text-emerald-400" /> ยืนยันรหัสผ่านอีกครั้ง
                  </span>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    placeholder="กรอกรหัสผ่านซ้ำ"
                    className="w-full rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                </label>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-green-500 px-4 py-3.5 text-sm font-bold text-white shadow-lg shadow-emerald-600/25 transition hover:from-emerald-500 hover:to-green-400 active:scale-[0.99] disabled:opacity-50"
              >
                {authMode === 'signin' && (
                  <>
                    <LogIn className="h-4 w-4" />
                    {isLoading ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบ'}
                  </>
                )}
                {authMode === 'signup' && (
                  <>
                    <UserPlus className="h-4 w-4" />
                    {isLoading ? 'กำลังสมัครสมาชิก...' : 'สมัครสมาชิก'}
                  </>
                )}
                {authMode === 'forgot' && (
                  <>
                    <KeyRound className="h-4 w-4" />
                    {isLoading ? 'กำลังส่งลิงก์...' : 'ส่งลิงก์ตั้งรหัสผ่านใหม่'}
                  </>
                )}
              </button>
            </form>

            <div className="mt-4 text-center">
              {authMode === 'forgot' ? (
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="text-xs font-semibold text-emerald-400 hover:text-emerald-300"
                >
                  ← กลับไปหน้าเข้าสู่ระบบ
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="text-xs font-semibold text-slate-400 hover:text-emerald-400"
                >
                  ลืมรหัสผ่าน?
                </button>
              )}
            </div>
          </div>
        )}

        <p className="mt-6 border-t border-slate-800 pt-4 text-center text-[11px] text-slate-500">
          ใช้งานฟรี • ข้อมูลแต่ละบัญชีแยกเก็บเป็นส่วนตัว
        </p>
      </div>
    </div>
  );
}
