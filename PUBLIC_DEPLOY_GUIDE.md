# คู่มือเปิดเว็บ Grab Smart Tracker แบบสาธารณะ (หลายบัญชี / ฟรี 100% / ไม่มี LINE)

คู่มือนี้ใช้สำหรับ Deploy เว็บเวอร์ชัน **Public Multi-User** จาก **GitHub Repo เดิม** โดยแยก **Vercel Project** และ **Supabase Project** ออกจากเว็บส่วนตัวของคุณ เพื่อให้:
- คนขับคนอื่นสมัครสมาชิกและล็อกอินด้วย **Google** หรือ **อีเมล/รหัสผ่าน** ของตัวเองได้
- ข้อมูลรายรับ ระยะทาง เลขไมล์ และตั้งค่าน้ำมันของแต่ละคน **แยกขาดจากกัน 100% ด้วย Supabase RLS**
- ไม่มีระบบ LINE, ไม่มี AI Gemini, ไม่มีค่าใช้จ่าย (\$0/เดือน) และไม่แสวงหาผลกำไร (ใช้บน Vercel Hobby + Supabase Free ได้เลย)

---

## ขั้นที่ 1: สร้าง Supabase Project ใหม่ (ฟรี) และรัน SQL

1. เข้า [Supabase Dashboard](https://supabase.com/dashboard) → กด **New Project** (บัญชี Free มีสิทธิ์สร้าง Active Project ได้ฟรี 2 โปรเจกต์)
2. ตั้งชื่อโปรเจกต์ใหม่ เช่น `grab-tracker-public` เลือก Region `Southeast Asia (Singapore)` และตั้ง Database Password
3. เมื่อโปรเจกต์พร้อม ให้เข้าเมนู **SQL Editor** → เปิดไฟล์ `supabase/schema_public_multiuser.sql` จากในโปรเจกต์นี้ แล้ว Copy โค้ดทั้งหมดไปกด **Run**
   - สคริปต์จะสร้างตาราง `entries` และ `fuel_settings` ที่ผูกกับ `user_id = auth.uid()` และล็อก RLS เรียบร้อย
   - **หมายเหตุ:** ห้ามรัน `schema.sql` หรือ `setup_all_in_one.sql` บนโปรเจกต์สาธารณะนี้เด็ดขาด
4. ไปที่ **Project Settings → API** แล้วเก็บค่า 2 อย่างนี้ไว้:
   - `Project URL` (ใช้เป็น `NEXT_PUBLIC_SUPABASE_URL`)
   - `anon public` key (ใช้เป็น `NEXT_PUBLIC_SUPABASE_ANON_KEY`)
   - *ไม่ต้องใช้ `service_role` key บนเว็บสาธารณะ*

---

## ขั้นที่ 2: เปิดใช้งาน Google Login (ฟรี 100%)

แนะนำให้เปิด Google Login เป็นช่องทางหลัก เพราะฟรี ไม่จำกัดจำนวนคนสมัคร และไม่ต้องเสียเงินเช่าโดเมนทำ Custom SMTP (ระบบส่งอีเมลฟรีของ Supabase จำกัด 2 เมล/ชั่วโมง)

1. เข้า [Google Cloud Console](https://console.cloud.google.com/) (ใช้บัญชี Gmail ฟรีได้ ไม่ต้องผูกบัตรเครดิต)
2. สร้าง Project ใหม่ เช่น `Grab Smart Tracker Public`
3. ไปที่ **APIs & Services → OAuth consent screen**:
   - เลือก **External** → กรอกชื่อแอป, อีเมลติดต่อ → Save and Continue จนเสร็จ (Publishing status ใช้ In production หรือ Testing ก็ได้ แต่ถ้าอยากให้ทุกคนล็อกอินได้ทันทีให้กด **Publish App**)
4. ไปที่ **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - Application type: **Web application**
   - Authorized redirect URIs: ใส่ Callback URL จาก Supabase ในรูปแบบ:
     `https://<PROJECT_REF_ของคุณ>.supabase.co/auth/v1/callback`
     *(ดู URL จริงได้ใน Supabase → Authentication → Sign In / Providers → Google)*
   - กด Create แล้วคัดลอก **Client ID** และ **Client Secret**
5. กลับมาที่ **Supabase Dashboard → Authentication → Sign In / Providers → Google**:
   - เปิดสวิตช์ **Enable Sign in with Google**
   - วาง **Client ID** และ **Client Secret** แล้วกด Save

---

## ขั้นที่ 3: ตั้งค่า Auth URL และอีเมลใน Supabase

1. ไปที่ **Supabase → Authentication → Providers → Email**:
   - ตรวจสอบว่าเปิด **Enable Email provider**
   - **ทางเลือกฟรีสำหรับ Email Sign Up:**
     - ถ้าอยากให้คนสมัครด้วยอีเมลแล้วเข้าใช้งานได้ทันทีโดยไม่ติดลิมิตส่งเมลฟรี 2 ฉบับ/ชม. ของ Supabase ให้ **ปิด** `Confirm email`
     - หรือถ้าอยากเปิด `Confirm email` ไว้ ให้แนะนำผู้ใช้กด **ดำเนินการต่อด้วย Google** เป็นหลัก
   - แนะนำให้เปิด **Cloudflare Turnstile (ฟรี)** ใน **Authentication → Attack Protection** เพื่อกันบอทสมัครสแปม
2. ไปที่ **Authentication → Sign In / Providers → User Signups**:
   - ตรวจสอบว่า **Allow new users to sign up** เปิดอยู่ และ **Allow anonymous sign-ins** ปิดอยู่
3. ไปที่ **Authentication → URL Configuration** (ทำซ้ำหลังได้โดเมน Vercel จริงในขั้นที่ 4):
   - **Site URL**: `https://<ชื่อเว็บสาธารณะของคุณ>.vercel.app`
   - **Redirect URLs**: เพิ่ม `https://<ชื่อเว็บสาธารณะของคุณ>.vercel.app/**`

---

## ขั้นที่ 4: สร้าง Vercel Project ใหม่จาก GitHub Repo เดิม (ฟรี)

1. เข้า [Vercel Dashboard](https://vercel.com/dashboard) → กด **Add New... → Project**
2. เลือก GitHub Repo เดิม (`GuntThanadol/grab_tracker`) สาขา `main`
3. ตั้งชื่อโปรเจกต์ใหม่ เช่น `grab-smart-tracker-public`
4. ในหัวข้อ **Environment Variables** ให้ใส่ **แค่ 3 ตัวนี้เท่านั้น**:
   - `NEXT_PUBLIC_APP_MODE` = `public`
   - `NEXT_PUBLIC_SUPABASE_URL` = *(Project URL จากขั้นที่ 1)*
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = *(anon key จากขั้นที่ 1)*
   - ⚠️ **ห้ามใส่** `SUPABASE_SERVICE_ROLE_KEY`, `LINE_*`, `GEMINI_API_KEY`, `CRON_SECRET` ในโปรเจกต์สาธารณะนี้
5. กด **Deploy** แล้วนำโดเมน `https://...vercel.app` ที่ได้กลับไปใส่ใน Supabase **URL Configuration** (ขั้นที่ 3 ข้อ 3)

---

## ขั้นที่ 5: เช็กลิสต์ทดสอบก่อนแชร์ให้คนอื่นใช้

- [ ] เปิดหน้าเว็บสาธารณะ ต้องเห็นปุ่ม **ดำเนินการต่อด้วย Google**, แท็บ **เข้าสู่ระบบ / สมัครสมาชิกใหม่**, และ **ลืมรหัสผ่าน?** (ไม่มีปุ่ม Guest)
- [ ] ลองล็อกอินด้วยบัญชีที่ 1 (เช่น Google) → ตรวจว่าไม่มีปุ่ม **LINE** บน Header, ไม่มีช่องติ๊กส่ง LINE ในหน้าบันทึกงาน, ไม่มีปุ่มส่ง LINE ในตารางประวัติ
- [ ] ลองบันทึกข้อมูลวันที่วันนี้ในบัญชีที่ 1 และตั้งค่าน้ำมันเป็นค่าอื่น
- [ ] ออกจากระบบ แล้วสมัคร/ล็อกอินด้วยบัญชีที่ 2 → บันทึกข้อมูล **วันที่เดียวกัน (วันนี้)**
  - ต้องบันทึกสำเร็จไม่ชนกัน
  - บัญชีที่ 2 ต้องเห็นเฉพาะข้อมูลของตัวเอง (ไม่เห็นรายการและตั้งค่าน้ำมันของบัญชีที่ 1)
- [ ] กลับไปตรวจเว็บส่วนตัวเดิมของคุณ → ยังเข้า Admin / Guest และใช้ปุ่ม LINE ได้เหมือนเดิม 100%
