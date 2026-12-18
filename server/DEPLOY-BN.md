# Microstock Meta Server — ডিপ্লয় গাইড (বাংলা)

এই সার্ভারটা **সম্পূর্ণ ফ্রি** চালানো যাবে:

- **Database:** Supabase (ফ্রি Postgres)
- **Server:** Render (ফ্রি Web Service)

মোট সময় লাগবে প্রায় ১৫–২০ মিনিট। ক্রেডিট কার্ড লাগবে না।

> ⚠️ **আগে জেনে রাখুন — Render ফ্রি প্ল্যানের ঘুম (sleep):**
> ফ্রি সার্ভারে প্রায় ১৫ মিনিট কোনো রিকোয়েস্ট না এলে সার্ভার ঘুমিয়ে যায়।
> এরপর প্রথম লগইন/রিকোয়েস্টে **৩০–৬০ সেকেন্ড** পর্যন্ত সময় লাগতে পারে।
> এটা স্বাভাবিক — অ্যাপে "Connecting…" দেখিয়ে একটু অপেক্ষা করলেই হবে।
> পরের রিকোয়েস্টগুলো আবার দ্রুত হবে।

---

## ধাপ ১: Supabase-এ ফ্রি Database বানানো

1. https://supabase.com -এ যান → **Start your project** → GitHub বা ইমেইল দিয়ে সাইন আপ করুন।
2. **New project** বাটনে ক্লিক করুন।
3. এই তথ্যগুলো দিন:
   - **Name:** `microstock-meta`
   - **Database Password:** একটা শক্তিশালী পাসওয়ার্ড দিন এবং **কোথাও লিখে রাখুন** (পরে লাগবে)।
   - **Region:** কাছের অঞ্চল বেছে নিন, যেমন **Singapore (ap-southeast-1)** বা **Mumbai (ap-south-1)**।
   - **Plan:** Free
4. **Create new project** ক্লিক করুন। প্রজেক্ট তৈরি হতে ১–২ মিনিট লাগতে পারে।

## ধাপ ২: Connection String (DATABASE_URL) কপি করা

1. Supabase প্রজেক্ট খুলুন → বাম পাশের মেনু থেকে **Project Settings** (গিয়ার আইকন) → **Database**।
2. নিচে **Connection string** অংশে যান → **URI** ট্যাব বেছে নিন।
3. দেখতে এমন একটা লিংক পাবেন:

   ```
   postgresql://postgres.abcdefgh:[YOUR-PASSWORD]@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres
   ```

4. `[YOUR-PASSWORD]`-এর জায়গায় ধাপ ১-এ দেওয়া Database Password বসান।
   - পাসওয়ার্ডে `@`, `#`, `%` জাতীয় চিহ্ন থাকলে সমস্যা হতে পারে — সহজ অক্ষর+সংখ্যার পাসওয়ার্ড ব্যবহার করা ভালো।
5. পুরো লিংকটা কপি করে রাখুন — এটাই আপনার **DATABASE_URL**।

> টেবিল বানানোর কোনো কাজ করতে হবে না। সার্ভার প্রথমবার চালু হলেই
> `users`, `devices`, `usage` টেবিল নিজে নিজে তৈরি হয়ে যাবে।

## ধাপ ৩: কোড GitHub-এ তোলা

Render সরাসরি GitHub থেকে কোড নিয়ে ডিপ্লয় করে।

1. https://github.com -এ লগইন করে **New repository** বানান, নাম দিন `microstock-meta-server`।
   - Public বা Private — দুটোই চলবে (Private হলে Render-কে অনুমতি দিতে হবে, ধাপ ৪-এ আসবে)।
2. এই ফোল্ডারের (`microstock-meta-server`) সব ফাইল রিপোজিটরিতে আপলোড করুন।
   - Git জানা থাকলে: `git init`, `git add .`, `git commit`, `git push`।
   - না জানলে: GitHub রিপোজিটরির পেজে **uploading an existing file** লিংকে ক্লিক করে
     ফাইলগুলো ড্র্যাগ-ড্রপ করলেও হবে (ফোল্ডারসহ: `src/`, `public/`, `test/` ইত্যাদি)।
   - ⚠️ `node_modules` ফোল্ডার আপলোড করবেন না, আর `.env` ফাইল থাকলে সেটাও না
     (`.gitignore`-এ এগুলো বাদ দেওয়া আছে)।

## ধাপ ৪: Render-এ Web Service বানানো

দুইভাবে করা যায় — যেকোনো একটা বেছে নিন।

### উপায় A: Blueprint দিয়ে (সহজ, সুপারিশ করা)

এই প্রজেক্টে `render.yaml` ফাইল আছে, তাই Render নিজেই সব সেটিং বুঝে নেবে।

1. https://render.com -এ যান → **Get Started** → GitHub দিয়ে সাইন আপ/লগইন করুন।
2. ড্যাশবোর্ডে **New +** → **Blueprint** ক্লিক করুন।
3. আপনার `microstock-meta-server` রিপোজিটরি বেছে নিন → **Connect**।
4. Render `render.yaml` পড়ে সার্ভিসের নাম/প্ল্যান দেখাবে। **Apply** ক্লিক করুন।
5. এরপর Environment Variables চাইবে — ধাপ ৫ অনুযায়ী বসান।

### উপায় B: Manual Web Service

1. Render ড্যাশবোর্ডে **New +** → **Web Service**।
2. GitHub রিপোজিটরি `microstock-meta-server` বেছে নিন → **Connect**।
3. সেটিংস:
   - **Name:** `microstock-meta-server`
   - **Runtime / Language:** Node
   - **Branch:** `main`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type / Plan:** **Free**
4. নিচে Environment Variables বসিয়ে (ধাপ ৫) **Create Web Service** ক্লিক করুন।

## ধাপ ৫: Environment Variables বসানো

Render সার্ভিসের **Environment** ট্যাবে এই ৪টা ভ্যারিয়েবল যোগ করুন:

| Key              | Value |
|------------------|-------|
| `DATABASE_URL`   | ধাপ ২-এ কপি করা Supabase connection string (পাসওয়ার্ডসহ) |
| `JWT_SECRET`     | লম্বা এলোমেলো গোপন স্ট্রিং। Blueprint ব্যবহার করলে Render নিজেই বানিয়ে দেবে। নিজে বানাতে চাইলে টার্মিনালে চালান: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `ADMIN_EMAIL`    | আপনার অ্যাডমিন ইমেইল, যেমন `you@example.com` |
| `ADMIN_PASSWORD` | অ্যাডমিন প্যানেলের পাসওয়ার্ড (শক্তিশালী দিন, লিখে রাখুন) |
| `AUTO_APPROVE`   | (ঐচ্ছিক) `false` রাখুন — অ্যাপ থেকে সাইনআপ করলে অ্যাকাউন্ট **পেন্ডিং** থাকবে, আপনি অ্যাডমিন প্যানেল থেকে Approve না করলে লগইন হবে না। `true` দিলে সাইনআপের সঙ্গে সঙ্গেই অ্যাকাউন্ট চালু হয়ে যাবে (অ্যাপ্রুভাল লাগবে না)। সাধারণত `false`-ই নিরাপদ। |

তারপর **Save Changes** / **Deploy** করুন।

> `ADMIN_EMAIL` / `ADMIN_PASSWORD` দিয়ে প্রথমবার চালু হওয়ার সময় অ্যাডমিন
> অ্যাকাউন্ট নিজে নিজে তৈরি হবে। পরে এই ভ্যারিয়েবল বদলালেও পুরনো অ্যাডমিন
> অ্যাকাউন্ট বদলাবে না (নিরাপত্তার জন্য)।

## ধাপ ৬: ডিপ্লয় ঠিক আছে কিনা যাচাই

1. Render ড্যাশবোর্ডে সার্ভিসের **Logs** ট্যাব দেখুন। সফল হলে এমন লাইন আসবে:

   ```
   [seed] Admin account ready: you@example.com
   Microstock Meta server listening on port 10000
   ```

2. সার্ভিসের URL কপি করুন, দেখতে এমন হবে:
   `https://microstock-meta-server.onrender.com`
3. ব্রাউজারে `https://microstock-meta-server.onrender.com/health` খুলুন।
   `{"ok":true,...}` দেখালে সার্ভার ও ডাটাবেস দুটোই ঠিক আছে।
   (প্রথমবার ঘুম থেকে উঠতে ৩০–৬০ সেকেন্ড লাগতে পারে — পেজ রিফ্রেশ করুন।)

## ধাপ ৭: প্রথম অ্যাডমিন লগইন ও ইউজার বানানো

1. ব্রাউজারে সার্ভারের মূল URL খুলুন: `https://microstock-meta-server.onrender.com/`
   — এটাই **Admin Panel**।
2. `ADMIN_EMAIL` ও `ADMIN_PASSWORD` দিয়ে লগইন করুন।
3. **Create User** অংশ থেকে ছাত্র/ইউজারদের অ্যাকাউন্ট বানান:
   - Email + Password (ইউজারকে এই দুটো দেবেন)
   - Name
   - **Device limit:** সাধারণত `1` (একটা কম্পিউটারেই চলবে)
   - **Expires on:** মেয়াদ শেষের তারিখ, খালি রাখলে কখনো শেষ হবে না
4. ইউজার কম্পিউটার বদলালে বা "device limit" এরর পেলে, Users টেবিল থেকে
   তার পাশের **Reset devices** বাটনে ক্লিক করুন — তাহলেই নতুন কম্পিউটারে
   লগইন করতে পারবে।
5. কাউকে বন্ধ করতে **Disable**, আবার চালু করতে **Enable**। মেয়াদ/লিমিট/
   পাসওয়ার্ড বদলাতে **Edit**।

## ধাপ ৭.১: অ্যাপ থেকে সাইনআপ ও অ্যাপ্রুভাল (নতুন)

ছাত্ররা এখন অ্যাপ থেকেই নিজে সাইনআপ করতে পারবে (নাম + ইমেইল + পাসওয়ার্ড,
পাসওয়ার্ড কমপক্ষে ৬ অক্ষর)। ডিফল্টভাবে (`AUTO_APPROVE=false`) সাইনআপ
করলেই অ্যাকাউন্ট চালু হয় **না**:

1. সাইনআপের পর অ্যাকাউন্ট **Pending approval** অবস্থায় থাকে। ওই
   অবস্থায় লগইন করতে গেলে অ্যাপে দেখাবে অ্যাকাউন্ট অ্যাডমিনের
   অ্যাপ্রুভালের অপেক্ষায় আছে।
2. আপনি Admin Panel-এ লগইন করলে উপরে **Pending Approvals** অংশে
   নতুন সাইনআপগুলো দেখতে পাবেন (Overview-তেও Pending approvals সংখ্যা
   দেখা যাবে)।
3. **Approve** ক্লিক করলেই অ্যাকাউন্ট চালু — ছাত্র তখন লগইন করতে
   পারবে (ডিভাইস লিমিট ১, মেয়াদ নেই; দরকার হলে পরে Edit করে
   লিমিট/মেয়াদ বদলে দিতে পারবেন)।
4. **Reject** ক্লিক করলে ওই সাইনআপ অ্যাকাউন্টটা **ডিলিট** হয়ে যাবে।
   একই ইমেইল দিয়ে পরে আবার সাইনআপ করা যাবে।
5. Users টেবিলের উপরে All / Pending / Active / Disabled ফিল্টার দিয়েও
   পেন্ডিং ইউজার আলাদা করে দেখা যাবে।

> ⚠️ `AUTO_APPROVE=true` দিলে যে কেউ সাইনআপ করেই সঙ্গে সঙ্গে অ্যাপ
> ব্যবহার করতে পারবে — অ্যাপ্রুভালের ধাপ থাকবে না। শুধু সবার জন্য
> খোলা রাখতে চাইলেই এটা চালু করুন। Render-এ Environment ট্যাবে
> `AUTO_APPROVE` বদলে Save করলেই সার্ভার রিস্টার্ট হয়ে নতুন সেটিং
> কার্যকর হবে।

> পুরনো ডাটাবেসে কিছু করতে হবে না — সার্ভার চালু হওয়ার সময় দরকারি
> কলাম নিজে নিজে যোগ হয়ে যাবে, আর আগের সব ইউজার আগের মতোই চালু
> থাকবে (তাদের আবার অ্যাপ্রুভ করতে হবে না)।

## ধাপ ৭.২: Email Notification + এক ক্লিকে Approve (নতুন)

এটা চালু করলে নতুন ছাত্র সাইনআপ করলেই আপনার Email-এ খবর আসবে —
ছাত্রের নাম/ইমেইলসহ **Approve student** আর **Reject** বাটন থাকবে।
Email থেকেই এক ক্লিকে Approve করা যাবে, Admin Panel খুলতে হবে না।
লিংকগুলো **৭ দিন** পর্যন্ত কাজ করে; মেয়াদ শেষ হলে Admin Panel-এর
Pending Approvals থেকে Approve করুন।

> ⚠️ **Render ফ্রি প্ল্যানে Gmail SMTP কাজ করে না** — Render ফ্রি
> সার্ভার থেকে SMTP পোর্ট আটকে দেয়, তাই Gmail App Password দিয়ে
> Email পাঠালে Connection Timeout হয়। এজন্য **Resend** ব্যবহার করুন —
> এটা HTTPS দিয়ে Email পাঠায়, আটকায় না। ফ্রি প্ল্যানেই চলবে
> (মাসে ৩,০০০ Email পর্যন্ত ফ্রি)।

### Resend-এ ফ্রি Account + API Key বানানো (একবারই করতে হবে)

1. https://resend.com -এ যান → **Sign Up**।
   - ⚠️ **যে Email-টা `ADMIN_EMAIL` হিসেবে দিয়েছেন, ঠিক সেই Email
     দিয়েই** Account খুলুন। কারণ Resend-এর ফ্রি টেস্ট প্রেরক
     (`onboarding@resend.dev`) শুধু নিজের Account-এর Email-এই পাঠাতে
     পারে — আমাদের Email তো শুধু আপনার কাছেই আসবে, তাই এটাই যথেষ্ট।
2. Email-এ আসা Verification লিংকে ক্লিক করে Account নিশ্চিত করুন।
3. বাম পাশের মেনু থেকে **API Keys** → **Create API Key** ক্লিক করুন।
   - নাম দিন যেমন `Microstock Meta` → **Add** / **Create**।
   - `re_` দিয়ে শুরু হওয়া Key-টা কপি করে রাখুন। এটা আর পরে পুরোটা
     দেখা যাবে না; হারালে নতুন করে বানাতে হবে।

### Render-এ Resend-এর Environment Variable বসানো

Render সার্ভিসের **Environment** ট্যাবে শুধু এই একটা যোগ করুন:

| Key              | Value |
|------------------|-------|
| `RESEND_API_KEY` | উপরে কপি করা `re_...` Key-টা |
| `MAIL_FROM`      | (ঐচ্ছিক) না বসালেই চলবে — ডিফল্ট `Microstock Meta <onboarding@resend.dev>`। নিজের ডোমেইন Resend-এ Verify করলেই কেবল এটা বদলাবেন। |
| `PUBLIC_BASE_URL` | (ঐচ্ছিক) আপনার সার্ভারের ঠিকানা, যেমন `https://microstock-meta-server.onrender.com` — Approve লিংকে এই ঠিকানাই ব্যবহার হবে। না বসালেও চলবে, সার্ভার নিজে বুঝে নেবে। |

আগে Gmail SMTP-এর জন্য `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` /
`SMTP_PASS` বসিয়ে থাকলে সেগুলো রেখে দিলেও সমস্যা নেই —
`RESEND_API_KEY` থাকলে সার্ভার Resend-ই ব্যবহার করবে, SMTP ব্যবহার
করবে না। চাইলে ওগুলো মুছেও ফেলতে পারেন।

Save করলেই সার্ভার রিস্টার্ট হবে। Logs-এ এই লাইন দেখালে Email চালু:

```
Email: signup notifications ON via resend (admin gets one-click approve/reject links).
```

তারপর টেস্ট করুন: অ্যাপ থেকে অন্য একটা ইমেইল দিয়ে সাইনআপ করুন —
`ADMIN_EMAIL`-এ Email আসার কথা (Spam ফোল্ডারও দেখুন)। Email-এর
**Approve student** বাটনে ক্লিক করলেই "Student approved" পেজ দেখাবে,
আর ছাত্র লগইন করতে পারবে।

> Email না বসালেও সব আগের মতোই চলবে — শুধু নোটিফিকেশন আসবে না,
> Admin Panel থেকে Approve করতে হবে। Email পাঠাতে ব্যর্থ হলেও
> সাইনআপ আটকাবে না; Logs-এ
> `[mail] Failed to send signup notification: ...` লাইন দেখা যাবে।
> Resend-এর Error এলে সবচেয়ে সাধারণ কারণ: Resend Account-এর Email
> আর `ADMIN_EMAIL` আলাদা — দুটো একই হতে হবে।

## ধাপ ৮: Microstock Meta অ্যাপে Server URL বসানো

1. Microstock Meta অ্যাপ খুলুন → **Settings**-এ যান।
2. **Server URL** ঘরে আপনার Render URL বসান (শেষে `/` ছাড়া):

   ```
   https://microstock-meta-server.onrender.com
   ```

3. Save করুন, তারপর অ্যাপে ইউজারের Email + Password দিয়ে লগইন করুন।
4. প্রথম লগইনে সার্ভার ঘুমিয়ে থাকলে ৩০–৬০ সেকেন্ড লাগতে পারে — অপেক্ষা করুন,
   এরর দেখালে আরেকবার চেষ্টা করুন।

---

## সমস্যা হলে (Troubleshooting)

| সমস্যা | সমাধান |
|--------|--------|
| Logs-এ `DATABASE_URL is not set` | Render-এর Environment ট্যাবে `DATABASE_URL` বসানো হয়নি, বা বসানোর পর Deploy হয়নি। বসিয়ে **Manual Deploy → Deploy latest commit** করুন। |
| Logs-এ password authentication failed | Connection string-এ `[YOUR-PASSWORD]` বদলে আসল Database Password বসানো হয়নি, অথবা পাসওয়ার্ডে বিশেষ চিহ্ন (`@ # %`) আছে। Supabase থেকে পাসওয়ার্ড রিসেট করে সহজ পাসওয়ার্ড দিন, তারপর নতুন string বসান। |
| `/health` খুলছে না / অনেকক্ষণ লোড হচ্ছে | সার্ভার ঘুম থেকে উঠছে। ১ মিনিট অপেক্ষা করে রিফ্রেশ করুন। তবু না হলে Render Logs দেখুন। |
| অ্যাডমিন লগইন হচ্ছে না | `ADMIN_EMAIL`/`ADMIN_PASSWORD` ঠিকমতো বসানো হয়েছিল কিনা দেখুন। মনে রাখবেন: অ্যাডমিন অ্যাকাউন্ট শুধু প্রথমবার তৈরি হয়; পরে env বদলালে পাসওয়ার্ড বদলায় না। পাসওয়ার্ড ভুলে গেলে Supabase-এর Table Editor থেকে `users` টেবিলে অ্যাডমিন রো ডিলিট করে সার্ভার রিস্টার্ট (Manual Deploy) করলে নতুন অ্যাডমিন তৈরি হবে। |
| ছাত্র সাইনআপ করেছে কিন্তু লগইন হচ্ছে না / "waiting for admin approval" দেখাচ্ছে | অ্যাকাউন্টটা পেন্ডিং আছে। Admin Panel-এর **Pending Approvals** অংশ থেকে **Approve** করুন। |
| ইউজার "Device limit reached" পাচ্ছে | Admin Panel থেকে ওই ইউজারের **Reset devices** করুন, অথবা Edit করে Device limit বাড়িয়ে দিন। |
| কোড আপডেট করার পর | GitHub-এ push করলেই Render নিজে নিজে নতুন ডিপ্লয় করবে (Auto-Deploy চালু থাকলে)। |

## খরচের হিসাব

- Supabase Free + Render Free = **০ টাকা**।
- সীমাবদ্ধতা: Render ফ্রি সার্ভার ঘুমায় (উপরে বলা হয়েছে), Supabase ফ্রি
  প্রজেক্ট অনেকদিন ব্যবহার না হলে pause হতে পারে — তখন Supabase ড্যাশবোর্ড
  থেকে এক ক্লিকে আবার চালু (Restore) করা যায়।
- ইউজার অনেক বেড়ে গেলে পরে Render-এর পেইড প্ল্যানে (ঘুম ছাড়া) ওঠা যাবে,
  কোড বদলাতে হবে না।

> **Forgot Password (v0.9.2) সতর্কতা:** ছাত্র Password ভুললে Reset
> Email যাবে **ছাত্রের নিজের Email-এ**। Resend-এর ফ্রি টেস্ট প্রেরক
> (`onboarding@resend.dev`) শুধু নিজের (Admin) ঠিকানায় পাঠাতে পারে,
> তাই ছাত্রদের Reset Email পাঠাতে হলে Resend-এ **নিজের Domain Verify**
> করে `MAIL_FROM`-এ সেই Domain-এর ঠিকানা বসাতে হবে
> (যেমন `Microstock Meta <no-reply@yourdomain.com>`)। Domain Verify না
> করা পর্যন্ত Approve Email আগের মতোই আসবে, কিন্তু ছাত্রের Reset Email
> যাবে না — তখন Admin Panel থেকে Password বদলে দিতে হবে।
