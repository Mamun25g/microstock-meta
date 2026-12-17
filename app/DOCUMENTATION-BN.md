# Microstock Meta — সম্পূর্ণ ডকুমেন্টেশন (v0.8.1)

> এই ফাইলে Microstock Meta সফটওয়্যারের সব বিষয় বিস্তারিত লেখা আছে: উদ্দেশ্য, সব Feature, Version অনুযায়ী ইতিহাস, Embed/CSV নিয়ম, Settings, Login/Sign Up/Admin/Server, Deploy, Auto Update, Source Code-এর অবস্থান, নিরাপত্তা, জানা সীমাবদ্ধতা ও ভবিষ্যৎ পরিকল্পনা।
> শেষ হালনাগাদ: ১৮ ডিসেম্বর ২০২৬। বর্তমান Version: **v0.8.1**।

---

## ১. সফটওয়্যারটা কী, কেন বানানো

Microstock Meta হলো Windows-এর জন্য তৈরি একটি Desktop App (Electron দিয়ে বানানো), যা Microstock সাইটের (Adobe Stock, Freepik/Magnific, Shutterstock, Alamy, Vecteezy, Pond5, iStock, 123RF, Dreamstime, Depositphotos) জন্য ছবি/Vector/Video দেখে নিজে থেকে **Title, Description, Category আর প্রাসঙ্গিকতা অনুযায়ী সাজানো Keyword** তৈরি করে দেয়।

মূল উদ্দেশ্য:
- একসঙ্গে অনেক ফাইলের (Batch) Metadata দ্রুত তৈরি করা, যাতে হাতে লিখতে না হয়।
- Metadata ছবির ফাইলের **ভেতরেই Embed** করে দেওয়া, যাতে Upload-এর সময় সাইট নিজে পড়ে নেয় (Freepik-এ পরীক্ষিত)।
- দরকার হলে প্রতিটা সাইটের নিজস্ব Format-এ **CSV** তৈরি করা।
- মালিক (Mamun) নিজে ব্যবহারের জন্য শুরু, পরে ছাত্রদের দেওয়া ও বিক্রির (SaaS) দিকে যাওয়ার পরিকল্পনা।

AI Engine: **শুধু Gemini** (ব্যবহারকারীর নিজের API Key দিয়ে)। Local AI / Hybrid Mode v0.3.0-তে বাদ দেওয়া হয়েছে।

---

## ২. সমর্থিত ফাইল Format

| Format | Generate | Embed | মন্তব্য |
|---|---|---|---|
| JPG/JPEG, PNG, WebP, TIFF | ✅ | ✅ | বড় ফাইলেও (৩০ MB-এর বেশি) কাজ করে; Generate-এর জন্য ছোট Preview বানিয়ে পাঠানো হয় |
| EPS | ✅ | ✅ | Ghostscript দিয়ে Preview; EPS Copy + JPG Copy তৈরি হয়; একই নামের JPG থাকলে জোড়া হিসেবে ধরা হয় |
| AI (Adobe Illustrator) | ✅ | ✅ | ফাইলটা **PDF Compatible** হতে হবে (Illustrator-এ Save-এর সময় "Create PDF Compatible File" Tick, যা Default থাকে); না হলে পাশে একই নামের JPG Preview রাখতে হবে |
| SVG | ✅ | ❌ সরাসরি নয় | Preview থেকে Generate হয়; Embed JPG/PNG/EPS/AI Copy-তে করতে হয় |
| MP4, MOV (Video) | ✅ | ✅ | Video ফাইলটাই Gemini-তে পাঠানো হয় (১৫ MB পর্যন্ত সরাসরি, বড় হলে Gemini Files API দিয়ে); Embed Copy-তে XMP/QuickTime Metadata বসে |

EPS/AI Preview-এর জন্য PC-তে **Ghostscript** Install থাকতে হবে (App নিজে খুঁজে নেয়, না পেলে Download Link দেখায়)।

---

## ৩. মূল কাজের ধাপ (Workflow)

1. **Select Files / Select Folder** বা Drag & Drop করে ফাইল যোগ করা (প্রথম Screen-এ বড় Generate Button আর ডানে Slider)।
2. Slider দিয়ে **Title Length, Description Length, Keyword Count, Keyword Format** ঠিক করা।
3. **Generate All** (বা Ctrl+Enter) — Batch চলবে, অগ্রগতি দেখাবে।
4. শেষ হলে **Sound সহ Popup** আর PC Notification আসবে: কয়টা সফল, কয়টা ব্যর্থ।
5. ব্যর্থ থাকলে **Regenerate Failed (N)** Button-এ শুধু ব্যর্থগুলো আবার Generate হবে।
6. **Embed Metadata** — Copy তৈরি হবে `embedded/` Folder-এ (আসল ফাইল অপরিবর্তিত), Metadata + 5-Star Rating বসবে।
7. দরকার হলে **Export CSV** (Tick করা সাইটগুলোর জন্য, `CSV/` Folder-এ) বা **One-Click Upload Pack** (সাইট অনুযায়ী ZIP)।
8. Depositphotos-এর জন্য **Depositphotos ZIPs (EPS+JPG)** — প্রতিটা Design-এর আলাদা ZIP।

---

## ৪. Version অনুযায়ী Feature-এর ইতিহাস

### v0.1.0 — প্রথম Version (১৬ ডিসেম্বর ২০২৬)
- Electron Windows App, Drag & Drop / Add Files / Add Folder।
- Batch তালিকা, Title/Description/Category/Keyword সম্পাদনা, Regenerate/Remove/Copy, Pause/Resume/Stop।
- তখন Hybrid ছিল: Gemini + Local AI (Ollama)। Gemini Key Encrypted (Windows DPAPI/safeStorage), Default Model `gemini-3.5-flash-lite`।
- CSV Export: Adobe, Shutterstock, Freepik, Alamy (পরে Format সংশোধন হয়)।
- Project Save/Load (JSON), AI-generated Checkbox।

### v0.1.1 — CSV সংশোধন
- Freepik/Magnific CSV Semicolon দিয়ে: `File name; Title; Keywords; Prompt; Model`; AI ফাইলে `_ai_generated` নিজে যোগ হয়।
- Adobe Category সংখ্যা ১–২১, Releases Column যোগ।
- Alamy-তে CSV Import নেই (IPTC পড়ে), তাই Alamy Sheet শুধু Reference।

### v0.2.0 — Metadata Embed
- ছবির ভেতরে Title/Description/Keyword Embed (বান্ডল করা ExifTool দিয়ে)।
- Copy তৈরি হয় `embedded/` Folder-এ, আসল ফাইল অপরিবর্তিত; নাম মিললে `name (1).jpg`।
- Overwrite চাইলে Confirmation + `backup-originals/`-এ Backup।
- **পরীক্ষিত:** Freepik Embed করা Metadata নিজে পড়ে নেয়, আলাদা CSV লাগে না।

### v0.2.1 — Shutterstock Category পরীক্ষা
- AI আলাদা করে Shutterstock-এর অফিসিয়াল ২৬টা Category থেকে বেছে দেয় (CSV-র জন্য)।
- Category Embed করে পরীক্ষা করা হয়েছিল — **Shutterstock Embed করা Category পড়ে না** (Mamun-এর PC-তে পরীক্ষিত), তাই পরে Category Embed বাদ।

### v0.2.2 — গতি নিয়ন্ত্রণ
- Parallel Request ১–৫ (Default ৩), প্রতি মিনিটে Request-এর সীমা (Default ১৫), 429 এলে অপেক্ষা করে আবার চেষ্টা (Backoff)।
- (তখন Embed-এর সঙ্গে shutterstock.csv নিজে তৈরি হতো; v0.5.3-তে বাদ।)

### v0.2.3 / v0.2.4 — Local AI ঠিক করার চেষ্টা
- Ollama/Qwen3-VL-এর খালি Response সমস্যা ঠিক করার চেষ্টা; ৩টার মধ্যে ১টা সফল হয়েছিল।

### v0.3.0 — সরলীকরণ (Mamun-এর সিদ্ধান্ত)
- **Local AI / Hybrid সম্পূর্ণ বাদ — শুধু Gemini।**
- **Category ছবিতে Embed করা বাদ — Category শুধু CSV-তে।** Embed করা Copy থেকে পুরনো Category Tag মুছেও দেওয়া হয়।

### v0.4.0 — GenMeta-ধাঁচের Feature, EPS অগ্রাধিকার
- **EPS Support:** Ghostscript Preview, EPS+JPG জোড়া, JPG/PNG Copy Embed, Scale বেছে নেওয়া।
- **AI Parameters:** Title Length Slider ৪০–২০০ (Fixed/Auto, Default Fixed ৯৬), Description Default ১৯০, Keyword ১০–৫০ (Default ৫০), Keyword Format Single/Double/Mixed/Auto, Period Toggle, Category Toggle, Positive/Negative Keyword।
- **Custom Prompt** JPG/PNG/Vector-এর জন্য আলাদা।
- CSV Marketplace Toggle: General, Adobe, Freepik/Magnific, Shutterstock, iStock, 123RF, Vecteezy, Pond5, Alamy (Reference)। Dreamstime তখন বাদ ছিল (Format নিয়ে মতভেদ)।
- Dark/Light Mode, Desktop Notification, History।
- **Rename Files:** Title/Description দিয়ে নাম বদল, 01, 02 Prefix, EPS+JPG একসঙ্গে।
- Results Screen: Card প্রতি ফাইল, Success Badge, Regenerate, + Keywords, অক্ষর গণনা, Copy, Save All Changes, Bulk Edit, Cleanup, View Result।

### v0.4.1 — English-only, পরিষ্কার Interface (Mamun-এর নির্দেশ)
- App থেকে সব বাংলা লেখা বাদ (Interface পুরোপুরি English), Privacy Banner বাদ, Card থেকে Category Field বাদ।
- Neat & Clean Interface।
- Rename শুধু জায়গাতেই হয় (In Place), নতুন Copy/পুনরায় Save হয় না।
- **পরীক্ষিত:** EPS Mamun-এর PC-তে কাজ করে।

### v0.5.0 — Auto Update (GitHub Releases)
- NSIS Installer; একবার হাতে Install করলেই পরে App-এর ভেতর থেকে Update।
- electron-updater, GitHub Repo `Mamun25g/microstock-meta` (Public, শুধু Release/Installer, Source নয়)।
- Settings/API Key/History Update-এর পরও থাকে।
- App Unsigned, তাই প্রথম Install-এ SmartScreen Warning আসতে পারে (More info → Run anyway)।

### v0.5.1 — Update Banner Bug ঠিক
- খালি Update Bar দেখানোর Bug ঠিক; Banner শুধু Update থাকলেই আসে।

### v0.5.2 — Banned Words তালিকা
- Adobe/Shutterstock/Freepik/Vecteezy-র নিয়ম গবেষণা করে **১২১টা নিষিদ্ধ শব্দের** তৈরি তালিকা Settings-এ (সম্পাদনা করা যায়)।
- Brand/Trademark/Spam/File Format-এর শব্দ Title/Description/Keyword থেকে নিজে বাদ যায়।
- বৈধ শব্দ (vector, illustration, background, isolated on white, flat design) ইচ্ছে করেই নিষিদ্ধ করা হয়নি।

### v0.5.3 — CSV শুধু চাইলে
- Embed করলে আর নিজে থেকে CSV তৈরি হয় না।
- CSV শুধু Export চাপলে, শুধু **Tick করা সাইটগুলোর** জন্য, `CSV/` Folder-এর ভেতরে।

### v0.5.4 — Quality Check + Similar Detection
- Card-এ সতর্কতা: Keyword কম/বেশি, Title ছোট/বড়, Duplicate, Banned Word, প্রথম ১০ Keyword-এ মূল শব্দ নেই ইত্যাদি; ঠিক থাকলে "✓ Quality check passed"।
- একই রকম Design (Keyword/Title খুব মিল) হলে সতর্কতা — সাইট Near-Duplicate ধরতে পারে।

### v0.5.5 — নিজস্ব Icon
- নীল-বেগুনি Gradient-এ সাদা "M" Icon (Desktop, Taskbar, App-এর Header-এ)।

### v0.5.6 — বড় ফাইল Support
- ৩০ MB-এর বেশি ফাইলের বাধা বাদ; Generate-এর জন্য ছোট Preview বানানো হয়, Embed আসল ফাইলে হয়।

### v0.5.7 — Illustrator .ai Support
- .ai সরাসরি: Ghostscript Preview, AI+JPG জোড়া, Embed Copy; PDF Compatible না হলে পরিষ্কার Error।

### v0.5.8 — Auto Backup + MP4/MOV
- **Auto Backup:** কাজের অবস্থা ৩০ সেকেন্ডে নিজে Save, শেষ ৫টা থাকে, App খুললে Restore/Discard; **API Key Backup-এ থাকে না**।
- **Video:** MP4/MOV সরাসরি Gemini-তে পাঠিয়ে Metadata, Embed Copy-তে XMP/QuickTime Tag।

### v0.5.9 — 5-Star, Sound Popup, Update Popup, What's New
- Embed করা JPG-তে **5-Star Rating** (XMP Rating=5, EXIF Rating=5, RatingPercent=100; Windows Properties-এ তারা দেখায়), Settings থেকে বন্ধ করা যায়।
- Batch শেষে **Sound সহ Popup** + PC Notification (সফল/ব্যর্থ সংখ্যাসহ)।
- নতুন Version এলে **Update Popup**: সুবিধার তালিকা + Download Button।
- Update-এর পর **What's New Popup**: এই Version-এ কী উন্নত হলো (Help থেকেও দেখা যায়)।

### v0.6.0 — GenMeta-ধাঁচের প্রথম Screen
- বামে Select Files/Folder + বড় ⚡ Generate, ডানে Slider (Title/Description/Keyword/Format)।
- নিচে Status Bar: Gemini Key-এর অবস্থা, Version, **👑 Upgrade** Button (Update Check করে)।
- Account/Credits/Refer জাতীয় কিছু নেই।

### v0.7.0 — বড় Bundle (৭টা Feature একসঙ্গে)
1. **Reverse Prompt Generator** — ছবি দেখে Midjourney/Flux/Stable Diffusion-এর জন্য ৬০–৭০ শব্দের Prompt (Card-এ Button + Bulk, Copy করা যায়)।
2. **Prefix/Suffix Tag** — সব ফাইলের Keyword-এর শুরুতে/শেষে নির্দিষ্ট শব্দ।
3. **Color Palette Keyword** — ছবির প্রধান রঙ বের করে (API ছাড়াই) সর্বোচ্চ ৩টা রঙের Keyword যোগ, Card-এ রঙের Dot।
4. **Dreamstime AI Mode** — AI-generated Tick দিলে Description-এ "This image was generated using AI." যোগ হয়; Dreamstime CSV-তে Category `Illustrations & Clipart/Generative AI` (Format যাচাইয়ের নোটসহ)।
5. **Watch Folder** — নির্দিষ্ট Folder-এ নতুন ফাইল রাখলেই নিজে যোগ হয়ে Generate শুরু।
6. **One-Click Upload Pack** — Tick করা সাইট অনুযায়ী ZIP (Embed করা ফাইল + ওই সাইটের CSV)।
7. **Keyboard Shortcuts** (Ctrl+Enter Generate, Ctrl+S Save, Ctrl+O Add Files, Ctrl+E Embed) + **Seasonal Prompt Preset** (Ramadan/Eid/Christmas/Valentine/New Year/Halloween)।

### v0.7.1 — Depositphotos ZIP
- Depositphotos সাইট হিসেবে যোগ (Default বন্ধ, Format যাচাইয়ের নোটসহ)।
- **Depositphotos ZIPs (EPS+JPG)** Button: প্রতিটা Design-এর আলাদা ZIP, ভেতরে Embed করা EPS/AI + একই নামের JPG, `Depositphotos/` Folder-এ; সঙ্গে depositphotos.csv।

### v0.7.2 — Regenerate Failed
- **↻ Regenerate Failed (N)** Button (Generate All-এর পাশে, Failed সংখ্যাসহ): শুধু ব্যর্থ ফাইলগুলো আবার Generate।
- **Show Failed Only** Filter: শুধু ব্যর্থ Card দেখা।
- (Mamun-এর আসল Batch-এ ১০০ ফাইলের ৮৭ সফল, ১২ Failed দেখার পর বানানো।)

### v0.8.0 — Login System
- Server (Node/Express + Postgres) + Admin Panel + App-এ Login Screen।
- Settings-এ Account Server URL বসালে Login বাধ্যতামূলক; URL খালি থাকলে Login ছাড়াই চলে (মালিক আটকে যাবেন না)।
- Device Limit (এক Account কয় PC-তে চলবে), মেয়াদ (Expiry), Account বন্ধ করা, Usage হিসাব।
- Token Encrypted থাকে, Password সংরক্ষণ করা হয় না; Internet না থাকলে **৩ দিনের Offline Grace**।

### v0.8.1 — Student Self Sign Up (বর্তমান Version)
- Login Screen-এ **Sign Up Tab**: ছাত্র নিজে নাম/Email/Password দিয়ে Account খুলবে।
- নতুন Account **Pending** থাকে; Admin Approve করলে Login করা যাবে। Server-এ `AUTO_APPROVE=true` দিলে সঙ্গে সঙ্গে চালু।
- Admin Panel-এ Pending Approvals, Approve/Reject, Filter।
- App-এর ভেতরে `DEFAULT_SERVER_URL` বেঁধে দেওয়ার জায়গা তৈরি (এখন খালি); Server Deploy হলে এক লাইনে ঠিকানা বসিয়ে নতুন Build দিলে ছাত্রদের কিছুই বসাতে হবে না।

---

## ৫. Embed-এর নিয়ম (কী লেখা হয়, কোথায়)

Embed হয় **শুধু Title, Description, Keyword** (আর 5-Star Rating চালু থাকলে Rating)। **Category কখনো Embed হয় না।**

লেখা Tag-গুলো (Keyword-এর ক্রম ঠিক থাকে):
- XMP: `dc:Title`, `dc:Description`, `dc:Subject`, `photoshop:Headline`, `xmp:Rating=5`
- IPTC: `ObjectName`, `Caption-Abstract`, `Keywords`, `Headline`
- EXIF: `ImageDescription`, `XPTitle`, `XPSubject`, `XPComment`, `XPKeywords` (Semicolon দিয়ে), `Rating=5`, `RatingPercent=100`
- Video (MP4/MOV): XMP + QuickTime Title/Description/Keywords

নিয়ম:
- Default: Copy তৈরি হয় `embedded/` Folder-এ বা বেছে দেওয়া Output Folder-এ; **আসল ফাইল অপরিবর্তিত**।
- নাম মিলে গেলে `name (1).jpg` জাতীয় নাম।
- Overwrite বেছে নিলে আগে Confirmation, `backup-originals/`-এ Backup।
- Embed করা Copy থেকে পুরনো Category Tag মুছে দেওয়া হয়।
- EPS/AI-র ক্ষেত্রে Vector Copy (XMP) + JPG Copy (Default চালু, Scale বেছে নেওয়া যায়) তৈরি হয়।

পরীক্ষিত ফলাফল (Mamun-এর PC/সাইটে):
- **Freepik:** Embed করা Metadata নিজে পড়ে, CSV লাগে না। ✅
- **Shutterstock:** Description/Keyword নিজে পড়ে; **Category Embed থেকে আসে না** — Category হাতে বা CSV দিয়ে দিতে হয়। ✅
- **EPS:** কাজ করে। ✅
- Adobe Stock / Alamy-তে Embed Upload-এর পরীক্ষা এখনো বাকি।

---

## ৬. CSV নিয়ম (সাইট অনুযায়ী)

- CSV **নিজে থেকে তৈরি হয় না**। Export চাপলে শুধু Settings-এ Tick করা সাইটগুলোর CSV তৈরি হয়, Output Folder-এর ভেতরে `CSV/` Folder-এ। ফাইলের নাম Embed করা Copy-র নামের সঙ্গে মিলিয়ে দেওয়া হয়।
- **Adobe Stock:** Category সংখ্যা ১–২১, Releases Column আছে।
- **Shutterstock:** অফিসিয়াল ২৬টা Category-র নাম, ১টা বাধ্যতামূলক + ১টা ঐচ্ছিক; Submit Page-এর CSV Button দিয়ে প্রয়োগ করতে হয়।
- **Freepik/Magnific:** Semicolon Format `File name; Title; Keywords; Prompt; Model`; AI ফাইলে `_ai_generated` নিজে যোগ হয়; Prompt/Model হাতে পূরণ করতে হয়।
- **Alamy:** CSV Import নেই, IPTC পড়ে; Sheet শুধু Reference।
- **iStock (ESP):** Getty-র Controlled Vocabulary-র কারণে ESP-তে কিছু বদল লাগতে পারে।
- **Pond5:** দাম Portal-এ বসাতে হয়।
- **Dreamstime / Depositphotos:** CSV দেওয়া আছে "verify format" নোটসহ — প্রকাশিত সূত্রে Format নিয়ে মতভেদ আছে, তাই **বড় Batch-এর আগে ছোট করে নিজের Account-এ যাচাই** করে নিতে হবে।
- **AI ফাইল কোন সাইটে:** AI-generated ফাইল Adobe Stock, Magnific (Freepik) আর শর্ত মেনে Dreamstime-এ; Shutterstock/Alamy-তে শুধু হাতে বানানো কাজ (১৪ ডিসেম্বর ২০২৬-এর যাচাই অনুযায়ী; বড় Batch-এর আগে Contributor Page-এ আবার দেখে নেওয়া ভালো)।

### Dreamstime-এ AI ফাইলের নিয়ম (ওদের FAQ অনুযায়ী)
- Category বাধ্যতামূলক: **Illustrations & Clipart / Generative AI**।
- Title বা Description-এ লিখতে হবে ছবিটা AI দিয়ে তৈরি (App নিজে যোগ করে দেয়)।
- AI-র তৈরি বাস্তব মানুষের মুখ চলবে না (Cartoon/Anime চরিত্র, পেছন থেকে দেখা Figure চলবে)।
- Editorial AI চলবে না।
- JPG, কমপক্ষে 3 Megapixel; AI Tool-এর Paid Plan-এর Rights থাকতে হবে।

---

## ৭. Settings-এর সারসংক্ষেপ

- **Gemini:** API Key (Encrypted সংরক্ষণ, মুখোশ দেখায়), Model (Default `gemini-3.5-flash-lite`), Parallel Request ১–৫ (Default ৩), প্রতি মিনিটে Request সীমা (Default ১৫), 429-এ Backoff।
- **AI Parameters:** Title Length (Fixed/Auto), Description Length, Keyword Count, Keyword Format, Period Toggle, Category Toggle (Adobe/Shutterstock), Positive/Negative Keyword, Prefix/Suffix Tag, Banned Words তালিকা (১২১টা তৈরি, সম্পাদনা করা যায়), Color Palette Keyword Toggle, Seasonal Preset।
- **Custom Prompt:** JPG/PNG/Vector/Video-র জন্য আলাদা নির্দেশ।
- **EPS/Embed:** JPG Copy চালু/বন্ধ, Scale, PNG Copy, 5-Star Rating Toggle, Auto-Embed, Output Folder, Overwrite।
- **CSV Export:** সাইট অনুযায়ী Tick, Export-এর জায়গা জিজ্ঞেস করা বা নিজে Save।
- **Appearance:** Dark/Light, PC Notification, Batch শেষে Sound, Watch Folder (চালু/বন্ধ + Folder বেছে নেওয়া)।
- **Account/Login:** Account Server URL (খালি = Login নেই, বসালে Login বাধ্যতামূলক)।
- **About/Updates:** Version, Check for Updates, What's New দেখা।

গুরুত্বপূর্ণ সিদ্ধান্ত (বদলানো যাবে না Mamun না বললে):
- **একটাই Gemini API Key।** একাধিক Gmail-এর Key ঘুরিয়ে Free Quota বাড়ানোর ব্যবস্থা বানানো হবে না (Google-এর নিয়ম, Account বন্ধের ঝুঁকি)। গতি বাড়াতে Parallel/RPM, প্রয়োজনে Paid Tier।
- Interface **English-only, Neat & Clean**; Card-এ Category Field নেই; Privacy Banner নেই।
- Local AI/Hybrid নেই; Upload Checklist বানানো হবে না (Mamun না করেছেন)।

---

## ৮. Login / Sign Up / Admin / Server কাঠামো

### অংশগুলো
- **App (Electron):** Login/Sign Up Screen, Token Encrypted সংরক্ষণ (safeStorage/DPAPI), Machine ID (একবার তৈরি হয়ে থাকে), Launch-এ Heartbeat যাচাই, Offline Grace ৩ দিন, নিচের Bar-এ ব্যবহারকারীর নাম/মেয়াদ/Logout, Batch অনুযায়ী Usage Server-এ পাঠানো (Generate আটকায় না)।
- **Server (Node.js + Express):** `~/workspace/projects/microstock-meta-server/` — Postgres Database (`pg`, Supabase-উপযোগী), JWT Token (৩০ দিন), bcrypt দিয়ে Password Hash, CORS।
- **Admin Panel (Web):** Server-এর ঠিকানায় Browser-এ খোলে; Admin Login, পরিসংখ্যান, User তৈরি/সম্পাদনা/চালু/বন্ধ/মুছে ফেলা, Device Limit ও মেয়াদ বসানো, Device Reset, Pending Approval Approve/Reject।

### Database Table (নিজে তৈরি হয়)
- `users` — id, email (unique), password_hash, name, role (user/admin), device_limit (Default ১), active, approved, expires_at (খালি = মেয়াদ নেই), created_at
- `devices` — id, user_id, machine_id, name, last_seen
- `usage` — user_id, date (Asia/Dhaka তারিখ), count

### API Endpoint
- `GET /health` — Server ও Database ঠিক আছে কিনা।
- `POST /auth/signup` — নাম/Email/Password; Default Pending (Approval লাগবে), `AUTO_APPROVE=true` হলে সঙ্গে সঙ্গে Token।
- `POST /auth/login` — Email/Password/Machine; ভুল Password, Pending, বন্ধ Account, মেয়াদ শেষ, Device Limit — প্রতিটার আলাদা পরিষ্কার Error।
- `POST /auth/heartbeat` — Token যাচাই; Account বন্ধ করলে সঙ্গে সঙ্গে ধরা পড়ে।
- `POST /usage` — ব্যবহারের হিসাব।
- Admin: User তৈরি/তালিকা/সম্পাদনা/চালু/বন্ধ/মুছে ফেলা, Device Reset, Approve/Reject, পরিসংখ্যান।

### ছাত্রদের দেওয়ার ধাপ (Server চালু হলে)
1. ছাত্র App Install করবে (Server ঠিকানা App-এর ভেতরে বেঁধে দেওয়া থাকলে কিছু বসাতে হবে না)।
2. Sign Up Tab থেকে নাম/Email/Password দিয়ে Account খুলবে।
3. Mamun Admin Panel থেকে Approve করবেন (বা Auto-Approve চালু থাকলে সঙ্গে সঙ্গে)।
4. ছাত্র Login করে ব্যবহার করবে; এক Account Default ১টা PC-তে চলবে (Admin বাড়াতে পারবেন, যেমন ২টা)।
5. ফ্রি দিতে চাইলে মেয়াদ "No Expiry"; Paid হলে মেয়াদ বসিয়ে দেওয়া; যেকোনো সময় বন্ধ করা যায়।

---

## ৯. Server Deploy (সংক্ষেপ)

বিস্তারিত বাংলা Guide: `DEPLOY-BN.md` (Server Folder ও Deliverables Folder-এ আছে)।

1. **Supabase**-এ ফ্রি Project খুলে Database Connection String (URI) নেওয়া।
2. Server Code GitHub-এ তোলা (বা Zip থেকে)।
3. **Render**-এ ফ্রি Web Service তৈরি (`render.yaml` তৈরি আছে: build `npm install`, start `npm start`, health check `/health`)।
4. Environment Variable বসানো: `DATABASE_URL`, `JWT_SECRET` (লম্বা গোপন লেখা), `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `AUTO_APPROVE` (Default `false`)।
5. প্রথমবার চালু হলে Table নিজে তৈরি হবে, Admin Account তৈরি হবে।
6. `/health` আর Admin Panel Login পরীক্ষা করা।
7. Server-এর ঠিকানা (যেমন `microstock-meta-server.onrender.com`) Mamun জানালে পরের Build-এ App-এর `DEFAULT_SERVER_URL`-এ বেঁধে দেওয়া হবে।

খরচ: শুরুতে **শূন্য** (Render ফ্রি + Supabase ফ্রি, Domain লাগবে না)। Render ফ্রি Plan-এ কিছুক্ষণ ব্যবহার না হলে Server ঘুমিয়ে পড়ে, প্রথম Login-এ ৩০–৬০ সেকেন্ড দেরি হতে পারে। ছাত্র অনেক বেড়ে গেলে মাসে অল্প খরচে Paid Hosting নেওয়া যাবে। Gemini খরচ ছাত্রদের নিজের Key-তে, Mamun-এর খরচ নেই।

**অবস্থা:** Server এখনো Deploy করা হয়নি — Mamun-কে Supabase/Render-এ ফ্রি Account খুলতে হবে। ততদিন App আগের মতো Login ছাড়াই চলবে।

---

## ১০. Auto Update ও GitHub Release

- Repo: **https://github.com/Mamun25g/microstock-meta** (Public)।
- Release: **https://github.com/Mamun25g/microstock-meta/releases** — v0.5.0 থেকে v0.8.1 পর্যন্ত প্রতিটা Version-এর Installer আছে। আগের Version মুছতে হয় না; App সবসময় সবচেয়ে নতুনটা নেয়, সমস্যা হলে আগেরটায় ফেরা যায়।
- প্রতি Release-এ ৩টা ফাইল: `MicrostockMeta-Setup-<version>.exe`, `.exe.blockmap`, `latest.yml`।
- App খুললে নিজে Update Check করে; নতুন Version থাকলে Popup (সুবিধার তালিকা + Download) আর উপরে Banner; Download-এর পর Restart to update; Update-এর পর What's New Popup।
- নিচের **Upgrade** Button দিয়েও Update Check করা যায়।
- Portable Zip-এ Auto Update নেই (শুধু Installer Version-এ আছে)।
- Settings/API Key/History Update-এ মুছে যায় না (appId `com.mamun.microstockmeta` স্থির রাখা হয়)।
- App Unsigned: SmartScreen Warning আসতে পারে।

---

## ১১. Source Code কোথায় আছে

- **App Source:** `~/workspace/projects/microstock-meta-app/`
  - `src/main.js` — Electron Main (Settings, Key সংরক্ষণ, IPC, Updater)
  - `src/preload.js` — নিরাপদ Bridge
  - `src/renderer/` — Interface (app.js, index.html, styles.css)
  - `src/lib/` — core.js (Prompt/Keyword/CSV/Batch/Changelog), providers.js (Gemini), embed.js (ExifTool), eps.js, preview.js, rename.js, backup.js, updater.js, watch.js, zip.js, auth.js, csv.js
  - `test/` — Test Suite (v0.8.1-এ App-এর ১৪৭টা Test পাস)
  - `package.json` — Version, electron-builder ও GitHub Publish Configuration
- **Server Source:** `~/workspace/projects/microstock-meta-server/`
  - `src/server.js`, `src/app.js`, `src/db.js`, `public/` (Admin Panel), `render.yaml`, `.env.example`, `DEPLOY-BN.md`, `test/` (২১টা Test পাস)
- **GitHub Branch (Source Review-এর জন্য):** `muse-v0.8.1-reference`
  - Link: https://github.com/Mamun25g/microstock-meta/tree/muse-v0.8.1-reference
  - Commit ID: `579c8edf80ba0629f84daa1104671689d375d198`
  - ভেতরে `app/` ও `server/` Folder; node_modules/.env/Secret বাদ, `.env.example` আছে।
  - ⚠️ Repo Public বলে এই Branch-এর Source Code যে কেউ দেখতে পারে। Main Branch ও Release অপরিবর্তিত; Merge করা হয়নি।
- **Deliverables:** `~/workspace/goals/microstock-metadata-windows-app/files/` — Installer, Portable Zip, বাংলা Guide, Server Zip, এই ডকুমেন্টেশন।
- **Mamun-এর PC-তে:** `microstock-meta-full-source.zip` (v0.5.8-এর Source, ১৬ ডিসেম্বর সংরক্ষণ করা; নতুন Version-এর Source এই ডকুমেন্টেশনের সঙ্গে আবার Zip করে রাখা ভালো)।

Source Code পেলে কেউ যা করতে পারে: নিজে Build করে নিজের নামে চালানো/বিক্রি, Feature বদলানো, নকল Tool বানানো। যা পারবে না: Gemini API Key বা GitHub Token পাওয়া (Code-এ নেই), Mamun-এর PC-তে ঢোকা। ছাত্রদের দিলে শুধু Installer দিতে হবে, Source নয়।

---

## ১২. নিরাপত্তা

যা করা হয়েছে ও Test করা:
- Password সরাসরি রাখা হয় না — **bcrypt Hash**; Database ফাঁস হলেও আসল Password পাওয়া যাবে না।
- App-এ Login Token **Encrypted** (Windows DPAPI), Password সংরক্ষণই করা হয় না।
- Gemini API Key App-এর বাইরে যায় না: Backup-এ নেই, Server-এ নেই, Source Code-এ নেই।
- GitHub Token নিরাপদ সংরক্ষণে, Code/Chat-এ নেই; Token শুধু ওই একটা Repo-র Contents-এ সীমাবদ্ধ।
- Admin ছাড়া User তালিকা দেখা যায় না; বন্ধ/মেয়াদ শেষ/Pending Account Login করতে পারে না — Test করা।
- Embed Default-এ আসল ফাইল অপরিবর্তিত; Overwrite-এ Backup।

যা এখনো হয়নি:
- বাইরের **Penetration Test** করানো হয়নি (বড় আকারে বিক্রির আগে করা উচিত)।
- Server আসল Supabase/Render-এ বসিয়ে End-to-End Test বাকি (এখন Test হয়েছে নকল/in-memory Database ও Mock HTTP দিয়ে)।

Mamun-এর সাবধানতা: Admin Password শক্ত দেওয়া, Database/JWT Secret কারো সঙ্গে Share না করা, Source Code কাউকে না দেওয়া।

---

## ১৩. জানা সীমাবদ্ধতা ও বাকি Test

- Server Deploy ও আসল Login/Sign Up/Approve/Device Limit End-to-End Test বাকি (Deploy-এর পর)।
- Adobe Stock ও Alamy-তে Embed করা ফাইল Upload করে Title/Keyword/Category পড়ে কিনা পরীক্ষা বাকি।
- Dreamstime ও Depositphotos CSV Format নিজের Account-এ ছোট Batch-এ যাচাই বাকি।
- আসল .ai ফাইলের Preview/Embed, ৩০ MB-এর বড় ফাইল, আসল MP4/MOV Generate (বিশেষ করে ১৫ MB-এর বড়, Files API পথ), Watch Folder, Auto Backup Restore — Mamun-এর PC-তে পুরোপুরি নিশ্চিত করা বাকি কিছু ক্ষেত্রে।
- Video Thumbnail অনেক সময় "▶ VIDEO" Placeholder দেখাতে পারে (সাজসজ্জার বিষয়, কাজে বাধা নয়)।
- iStock-এ Getty Vocabulary-র কারণে ESP-তে বদল লাগতে পারে; Freepik CSV-র Prompt/Model হাতে পূরণ করতে হয়; Pond5-এর দাম Portal-এ বসাতে হয়।
- SVG সরাসরি Embed হয় না।
- App Unsigned (SmartScreen Warning); Code Signing পরে ভাবা যাবে।
- Gemini Free Quota সীমিত (Project অনুযায়ী; দিনে সীমা শেষ হলে অপেক্ষা বা Paid Tier)। Free Tier-এ পাঠানো ছবি Google পণ্য উন্নয়নে ব্যবহার করতে পারে — গোপন/Client-এর কাজ পাঠানো উচিত নয়।

---

## ১৪. ভবিষ্যৎ পরিকল্পনা / বাকি আইডিয়া

আগে আলোচনা হয়েছে, Mamun চাইলে বানানো হবে:
- **Batch Report** — কাজ শেষে হিসাবের Report।
- **Keyword Bank** — ভালো Keyword জমিয়ে এক ক্লিকে যোগ।
- **Title Variant** — এক ছবির ৩টা Title Option।
- **Duplicate Title Warning** — আগের Batch-এর সঙ্গে Title মিললে সতর্কতা।
- **Scheduled Batch** — Quota Reset-এর পর নিজে চালু হয়ে রাতে কাজ শেষ (PC ও App খোলা রাখতে হবে)।
- **Credit + Payment (bKash/Nagad)** — Login System-এর ওপর SaaS বিক্রির দিকে যাওয়া; তখন Domain/Paid Hosting লাগতে পারে।
- **Student Mode / Usage Report** — Institute-এর জন্য সহজ Interface ও Class-এর হিসাব।
- Code Signing, Penetration Test (বিক্রির আগে)।

সিদ্ধান্ত হয়ে আছে, বানানো হবে না (Mamun না বদলালে):
- একাধিক API Key ঘুরিয়ে Quota বাড়ানো, GenMeta-র Login ভাঙা/Crack, GenMeta-র Code নকল করা (Feature-এর ধারণা নেওয়া যায়, Code নিজের)।
- Local AI/Hybrid, Category Embed, Card-এ Category Field, বাংলা Interface, Embed-এর সঙ্গে নিজে CSV, Upload Checklist।

---

## ১৫. এক নজরে অবস্থা

- বর্তমান Version **v0.8.1** GitHub-এ Publish করা; App থেকে Update নেওয়া যায়।
- Mamun-এর PC-তে নিশ্চিত কাজ করে: Generate, Embed, Freepik Embed পড়া, Shutterstock Description/Keyword পড়া, EPS, 5-Star ও Popup-গুলো, ১০০ ফাইলের Batch (৮৭ সফল)।
- বাকি বড় ধাপ: **Server Deploy** (Supabase + Render ফ্রি Account), তারপর Server ঠিকানা App-এ বেঁধে ছাত্রদের দেওয়া শুরু।
