# Microstock Meta v0.6.0 — Setup Guide (বাংলা)

GenMeta-এর মতো নিজের Windows Desktop App: ডিজাইনের preview দিলে **Gemini** দিয়ে Title,
Description, Category আর relevance অনুযায়ী সাজানো Keyword তৈরি করে দেয় — দ্রুত, ভালো
quality, দিনে প্রায় ৫০০টি ছবি free (Flash-Lite model)।

**v0.4.0-এ নতুন:** EPS ফাইল সরাসরি চলবে (Ghostscript দিয়ে preview + JPG copy),
AI Parameters (Title/Description length, Keyword count/format, Positive/Negative keyword),
file type অনুযায়ী Custom Prompt, বেশি marketplace-এর CSV, Dark/Light mode, History।
Local AI / Hybrid নেই, শুধু Gemini (একটা key-ই যথেষ্ট)।
**Category ছবির ভেতরে embed হয় না — Category শুধু CSV-তে থাকে।**

---

## ১) App চালানো

1. `MicrostockMeta-0.3.0-win-x64.zip` extract করুন (যেকোনো folder-এ, যেমন Desktop)।
2. Folder-এর ভেতরে **`Microstock Meta.exe`** double-click করুন।
3. Windows SmartScreen সতর্কবার্তা দিতে পারে ("Windows protected your PC") — কারণ app-টি code-signed নয়।
   **More info → Run anyway** চাপুন। এটা নিজের জন্য বানানো app, তাই এই warning স্বাভাবিক।

## ২) Gemini Free Key বসানো (প্রথমবার, ২ মিনিট)

1. Browser-এ যান: **https://aistudio.google.com/apikey** (নিজের Google account দিয়ে login)।
2. **Create API key** চাপুন — card/billing লাগবে না, এটাই Free tier।
3. Key-টা copy করে app-এর **⚙ Settings → Gemini API Key** ঘরে paste করুন → **Save Settings**।
   - Key আপনার PC-তেই encrypted (Windows DPAPI) হয়ে থাকে। **কখনো chat/কারো কাছে key পাঠাবেন না।**
4. Model ঘরে default আছে `gemini-3.5-flash-lite` (দিনে ~৫০০ free request)। Model-এর নাম ভবিষ্যতে
   বদলালে এই ঘরেই নতুন নাম বসিয়ে দিলেই হবে, app update লাগবে না।

> **Quota মনে রাখুন:** Free tier-এ Flash-Lite প্রায় ১৫ request/minute, ৫০০/day (project অনুযায়ী
> বদলাতে পারে, Google guarantee দেয় না)। Daily quota reset হয় midnight Pacific time-এ।
> **Quota project অনুযায়ী, key অনুযায়ী নয়** — একই project-এ অনেক key বানালেও quota বাড়ে না,
> তাই **একটা key-ই যথেষ্ট**। আলাদা account/project ঘুরিয়ে free quota বাড়ানোর চেষ্টা করবেন না,
> account-এর ঝুঁকি থাকে। Quota শেষ হলে কিছুক্ষণ অপেক্ষা করুন, অথবা Paid tier চালু করুন।

## ৩) প্রতিদিনের ব্যবহার

1. **Add Files / Add Folder** অথবা drag & drop করে JPG/PNG/WebP/SVG/**EPS** ফাইল দিন।
   EPS-এর পাশে একই নামের JPG/PNG preview থাকলে app নিজে জোড়া লাগিয়ে নেবে (দুইবার process হবে না);
   preview না থাকলে Ghostscript দিয়ে preview বানিয়ে নেবে (নিচে EPS অংশ দেখুন)।
2. **▶ Generate All** — Pause/Resume/Stop আছে, progress ও done/failed count দেখা যাবে।
3. প্রতিটা item-এ Title (৭০ character-এর মধ্যে), Description, Category (Adobe), Keyword edit করা যাবে।
   সঙ্গে **Shutterstock Category 1** আর **Category 2 (optional)** dropdown আছে — AI Shutterstock-এর
   official 26 category থেকে ১–২টা বেছে দেয়, আপনি dropdown থেকে বদলাতে পারবেন।
   Copy button, একটা item **Regenerate**, Remove — সব আছে।
4. AI দিয়ে বানানো ফাইলে **"AI-generated"** checkbox টিক দিন।
5. **Export CSV**: Adobe Stock / Freepik / Shutterstock / Alamy — আলাদা button, agency অনুযায়ী column।
6. **Save Project / Load Project**: কাজ মাঝপথে রেখে পরে আবার খুলতে পারবেন (JSON file)।

### দ্রুত batch — Speed settings

অনেক ছবি একসঙ্গে দ্রুত করতে Settings → Gemini অংশে দুটো control আছে:

- **Parallel requests (1–5, default 3):** একসঙ্গে কয়টা ছবির metadata তৈরি হবে।
  আগে একটা শেষ হলে পরেরটা শুরু হতো; এখন default-এই ৩টা একসঙ্গে চলবে, তাই batch
  আগের চেয়ে অনেক দ্রুত শেষ হবে।
- **Requests per minute (default 15):** মিনিটে সর্বোচ্চ কয়টা Gemini request যাবে।
  Free tier-এর limit-ই প্রায় 15/min, তাই Free-তে এটা 15-ই রাখুন — বেশি দিলে
  Google 429 (rate limit) দেবে; তখন app নিজে কিছুক্ষণ অপেক্ষা করে আবার চেষ্টা করে
  (backoff) — তবু quota শেষ থাকলে item-এ বাংলায় জানিয়ে দেবে: অপেক্ষা করুন বা Paid tier নিন।

আরও দ্রুত চাইলে সঠিক উপায় **Paid tier**: Google AI Studio-তে billing চালু করলে
limit অনেক বেড়ে যায়, খরচও কম (Flash-Lite-এ ১,০০০ ছবিতে কয়েক ডলারের মতো)।
Paid হলে Requests per minute বাড়িয়ে (যেমন 60–300) Parallel requests 5 করে দিলেই
batch কয়েক গুণ দ্রুত হবে।

### CSV column (v0.1.1-এ যাচাই করে ঠিক করা)
- Adobe Stock: `Filename, Title, Keywords, Category, Releases` — Category-তে নাম নয়,
  **নম্বর** (1–21) বসে; app নিজে নাম থেকে নম্বর বসিয়ে দেয়। Title সর্বোচ্চ ৭০ character,
  Keyword সর্বোচ্চ ৪৯টি।
- Shutterstock: `Filename, Description, Keywords, Categories` — Categories-এ official নাম
  (যেমন `Holidays, Religion`) বসে, app-এর dropdown-এ যা আছে ঠিক তাই।
- Freepik/Magnific: `File name; Title; Keywords; Prompt; Model` — এখানে comma নয়,
  **semicolon (;)** দিয়ে column আলাদা হয়, Description/Category column নেই। AI ফাইলে
  `_ai_generated` keyword app নিজে যোগ করে; Prompt/Model ঘর দুটো upload-এর আগে
  নিজে পূরণ করতে হবে (কোন prompt/model দিয়ে ছবিটা বানানো)।
- Alamy: CSV import নেই — Alamy caption/tag পড়ে ফাইলের ভেতরের IPTC থেকে। তাই Alamy-র
  জন্য **Embed Metadata** ব্যবহার করুন (নিচের section ৪); CSV sheet-টা reference হিসেবে থাকল।

## ৪) Embed Metadata — Title/Keyword/Description ছবির ভেতরে লেখা

Generate করার পর metadata শুধু CSV-তে না রেখে **সরাসরি ছবির ফাইলের ভেতরে** লিখে দেওয়া যায় —
ঠিক GenMeta-র মতো। তখন:

- Windows-এ ফাইলে right-click → **Properties → Details**-এ Title, Tags (keyword) আর
  Comments/Description দেখা যাবে।
- Adobe Stock, Shutterstock, Freepik/Magnific upload-এর সময় title/keyword নিজে পড়ে নেবে।
- **Alamy**-র জন্য এটাই মূল পথ (ওদের CSV import নেই; IPTC caption/tag ফাইল থেকে পড়ে)।

### কীভাবে করবেন

1. Generate শেষ হলে উপরের **💾 Embed Metadata** button চাপুন (সব selected ফাইলের জন্য),
   অথবা একটা ফাইলের নিচে **💾 Embed** button।
2. **Default (নিরাপদ):** metadata লেখা হয় **copy**-তে — প্রতিটা ছবির পাশে `embedded`
   নামের folder-এ। **Original ফাইল একদম ছোঁয়া হয় না।** Upload করবেন embedded copy-গুলো।
   - Copy অন্য folder-এ চাইলে **Output folder…** button-এ নিজের folder বেছে নিন।
   - একই নামের ফাইল আগে থেকে থাকলে নতুনটা `নাম (1).jpg` হয়ে যাবে — কিছুই overwrite হবে না।
3. **Overwrite (সতর্কতা):** "Original-এর উপরেই লিখুন" tick দিলে metadata সরাসরি original
   ফাইলে লেখা হবে। Embed চাপলে app আবার confirm চাইবে। আগে প্রতিটা original-এর copy
   `backup-originals` folder-এ রাখা হয় (Settings-এ বন্ধ করা যায়, তবে রাখাই ভালো)।
4. Settings-এ **"Generate শেষ হলেই automatically Embed করো"** চালু করলে প্রতিবার batch
   শেষে নিজে নিজে embed হয়ে যাবে।
5. কোন ফাইলে embed হলো, কোনটায় হলো না — প্রতিটা item-এর নিচে সবুজ ✓ / লাল ✕ লেখা দেখাবে।

### Format

- **JPG/JPEG, PNG, WebP, TIFF** — embed হবে।
- **EPS** — embed হয়: EPS copy-তে XMP metadata লেখা হয়, সঙ্গে JPG/PNG copy-তেও (Ghostscript থাকলে)।
- **SVG/AI** — সরাসরি embed হয় না, app পরিষ্কার message দেবে; JPG/PNG preview-তে embed করুন।
- ভেতরে লেখা হয় XMP (Title/Description/Subject) + IPTC (ObjectName/Caption/Keywords)
  + EXIF XP field — keyword-এর **ক্রম (relevance order) ঠিক থাকে**, multi-word keyword-ও।
- Freepik/Magnific-এ AI ফাইলের **Prompt/Model** এখনো CSV-তে নিজে পূরণ করতে হবে
  (embed-এ ও দুটো যায় না)। CSV export আগের মতোই আছে — দুটোই ব্যবহার করা যাবে।


### Category — ছবিতে embed হয় না, শুধু CSV-তে থাকে

**Category ছবির ভেতরে লেখা হয় না।** Adobe Category আর Shutterstock Category 1/2
শুধু CSV export-এ থাকে (Adobe-তে নম্বর, Shutterstock-এ official নাম)। ছবিতে embed হয়
শুধু Title, Description আর Keywords। আগের version-এ embed করা ছবিতে category tag
থাকলে, নতুন embed-এর copy থেকে সেটাও মুছে দেওয়া হয়।

তাই Embed করলেই app **একই folder-এ `shutterstock.csv`** বানিয়ে দেয়
(embedded copy-গুলোর পাশে; Settings-এ "Embed-এর সঙ্গে Shutterstock CSV তৈরি" বন্ধ করা যায়)।
ওতে ঠিক সেই batch-এর সফলভাবে embed হওয়া ফাইলগুলোই থাকে, Filename embedded copy-র
আসল নামে (collision হলে `নাম (1).jpg`-ও ঠিকঠাক), Categories-এ Shutterstock-এর
official নাম।

**Shutterstock workflow এখন এমন:**

1. Generate → Shutterstock Category 1/2 dropdown ঠিক আছে কিনা দেখুন → **Embed** করুন।
2. `embedded` folder-এর copy-গুলো Shutterstock-এ upload করুন। Description/Keyword
   নিজে বসে যাবে।
3. Submit page-এর **CSV button** দিয়ে একই folder-এর **`shutterstock.csv`** দিন —
   **Category বসে যাবে।** (CSV ফাইলের সঙ্গে FTP দিয়ে পাঠাবেন না; upload-এর পরে
   Submit page থেকেই দিতে হয়।)
4. একবার চোখ বুলিয়ে Submit করুন।

খেয়াল রাখুন: প্রতিবার Embed করলে ওই folder-এর `shutterstock.csv` নতুন batch দিয়ে
overwrite হয় — তাই যে batch upload করবেন, তার Embed-এর CSV-টাই ব্যবহার করুন।
মনে রাখুন: Category শুধু এই CSV-তেই আছে, ছবির ভেতরে নয়।

## ৫) Privacy ও AI ফাইলের নিয়ম (গুরুত্বপূর্ণ)

- **Gemini Free tier**-এ পাঠানো ছবি/লেখা Google product উন্নত করতে ব্যবহার করতে পারে, human
  review-ও হতে পারে। Stock-এ প্রকাশের ডিজাইনে ঝুঁকি কম, কিন্তু **client-এর গোপন কাজ এখানে পাঠাবেন না** — সব ছবিই Gemini-তে যায়।
- **AI-generated ফাইল শুধু Adobe Stock + Freepik/Magnific-এ** পাঠান। Shutterstock/Alamy AI
  content নেয় না — app export-এর সময় সতর্কও করে দেবে।
- Keyword সবসময় নিজে একবার চোখ বুলিয়ে নিন: trademark/brand নাম, ভুল concept থাকলে বাদ দিন।
  Settings-এ **Banned words** আর **Custom instructions** দিয়ে নিজের নিয়ম বসানো যায়।

## ৬) সমস্যা হলে

| সমস্যা | সমাধান |
|---|---|
| SmartScreen warning | More info → Run anyway |
| "Gemini quota শেষ / rate limit (429)" | কিছুক্ষণ অপেক্ষা করে আবার চেষ্টা করুন, অথবা Paid tier চালু করুন; free quota midnight Pacific-এ reset হয় |
| "API key invalid" | AI Studio থেকে key আবার copy করে Settings-এ বসান, আগে-পরে space আছে কিনা দেখুন |
| Keyword কম/বেশি চাই | Settings → Keyword count (10–50, default 45) |
| Embed করা copy কোথায়? | Original ছবির পাশে `embedded` folder-এ (বা বেছে নেওয়া Output folder-এ); item-এর নিচে পুরো path লেখা থাকে |
| Properties-এ Title/Tags দেখা যাচ্ছে না | Embedded copy-টাই খুলেছেন কিনা দেখুন (original-এ লেখা হয়নি); Properties → Details tab দেখুন |
| "Embed not supported" | SVG/AI ফাইল — JPG/PNG preview-তে embed করুন |
| EPS preview হচ্ছে না | Ghostscript install নেই — Settings → EPS / Embed অংশে status ও download link আছে |
| Shutterstock-এ Category auto-fill হলো না | স্বাভাবিক — Category ছবিতে embed হয় না, শুধু CSV-তে থাকে। Embedded folder-এর `shutterstock.csv` Submit page-এর CSV button দিয়ে দিন, Category বসে যাবে |

## জানা সীমাবদ্ধতা (v0.4.0)

- AI ফাইল সরাসরি চলে না — EPS বা JPG/PNG preview দিন।
  নামেই হবে (agency-তে upload-এর সময় মূল ফাইলের নামের সঙ্গে মিলিয়ে নিন)।
  Embed হয় JPG/PNG/WebP/TIFF আর EPS-এ (XMP); SVG/AI-তে নয়। Video (MP4/MOV) phase 2-তে আসবে।
- Video support নেই। Code signing নেই (SmartScreen warning আসবে)।
- Alamy-তে CSV import নেই — Embed করা ফাইল upload করুন, IPTC থেকে caption/tag পড়বে।
- Category ছবিতে embed হয় না, শুধু CSV-তে থাকে — Embed-এর সঙ্গে তৈরি
  `shutterstock.csv` Submit page-এ দিলে Shutterstock Category বসবে (উপরে section ৪ দেখুন)।


---

## v0.4.0-এর নতুন সুবিধা

### EPS ফাইল (সবচেয়ে বড় নতুন সুবিধা)
- Folder/batch-এ **.eps** ফাইল সরাসরি দেওয়া যাবে। একই folder-এ একই নামের JPG/PNG preview
  থাকলে app জোড়া লাগিয়ে একবারই process করবে।
- Preview না থাকলে **Ghostscript** দিয়ে EPS থেকে preview বানিয়ে metadata generate হবে।
  Ghostscript free, আলাদা install করতে হয়: https://ghostscript.com/releases/gsdnld.html
  **Settings → EPS / Embed** অংশে দেখা যাবে Ghostscript পাওয়া গেছে কিনা।
- Embed করলে: EPS-এর copy-তে XMP Title/Description/Keywords লেখা হয়, আর চাইলে
  **JPG copy** (default ON) / PNG copy তৈরি হয়ে তাতেও metadata embed হয়।
  Copy-র scale (0.5x–2x) Settings থেকে বদলানো যায়। Original EPS অক্ষত থাকে।

### AI Parameters (Settings → AI Parameters)
- **Title Length** slider + Fixed/Auto, **Description Length**, **Keyword Count** slider।
  মনে রাখবেন Adobe Stock CSV-তে Title সর্বোচ্চ 70 অক্ষর — export-এর সময় কেটে দেওয়া হয়।
- **Keyword Format:** Single / Double / Mixed / Auto।
- Title/Description-এর শেষে period যোগ করার toggle।
- **Shutterstock / Adobe Category** আলাদা করে বন্ধ করা যায় (বন্ধ থাকলে CSV-তেও আসবে না)।
- **Positive Keywords** (জোর দিয়ে রাখা) আর **Negative Keywords** (কখনো আসবে না)।

### Custom Prompts by File Type
JPG, PNG, Vector (EPS/SVG) — প্রতিটার জন্য আলাদা বাড়তি নির্দেশনা দেওয়া যায়।
Video-র ঘর আছে কিন্তু video support phase 2-তে আসবে।

### CSV Export (Settings → CSV Export)
- কোন marketplace-এর CSV বানাবেন toggle করে বেছে নিন; **Export All Selected** এক চাপে সব।
- "কোথায় save হবে জিজ্ঞেস করো" বন্ধ রাখলে CSV নিজে output/embedded folder-এ save হবে।
- Marketplace: Adobe Stock, Shutterstock, Freepik/Magnific, Alamy (reference), General,
  **iStock (ESP), 123RF, Vecteezy, Pond5** (format যাচাই করে যোগ করা; Pond5-এ price portal-এ বসাতে হবে)।
- **Dreamstime CSV নেই** — ওদের প্রকাশিত format নিয়ে সূত্রগুলো একমত নয় বলে অনুমান করে দেওয়া হয়নি।

### Appearance + History
- **Dark/Light mode** আর batch শেষে **desktop notification** (Settings → Appearance)।
- উপরের **History** button-এ আগের batch-গুলো (তারিখ, কয়টা ফাইল, output folder) দেখা যাবে,
  folder এক চাপে খোলা যাবে।

### Results screen + Rename Files
- প্রতিটা ফাইলের card-এ **Success/Failed** badge, thumbnail, Title/Description-এর
  পাশে **word + char count** (live), **Copy** button, **⇄ Swap** (Title ↔ Description),
  **↻ Regenerate** আর **+ Keywords** (আরও নতুন keyword আনা)।
- উপরে **Total / Successful / Failed** stats, file count আর output folder-এর path;
  **Regenerate All, Stop, History, Help, Settings** button।
- **Save All Changes** — card-এ edit করার পর এই button চাপলে নতুন metadata আবার
  output (embedded) ফাইলের ভেতরে লেখা হবে। আগে একবার Embed করা থাকতে হবে।
- **Bulk Edit** — সব selected ফাইলে একসঙ্গে find/replace, keyword যোগ/বাদ।
- **Cleanup** — duplicate keyword, banned/negative keyword বাদ; বাড়তি space ঠিক;
  Title/Description-এর প্রথম অক্ষর বড় আর period settings অনুযায়ী।
- **Rename Files** — Title বা Description দিয়ে ফাইলের নাম বদলান:
  - *Rename only output files* (default): শুধু embedded copy-র নাম বদলাবে, original অক্ষত।
  - *Rename original and output files*: original-এর নামও বদলাবে (আগে confirm চাইবে)।
  - চাইলে সামনে **01, 02, 03…** নম্বর যোগ করা যায়।
  - Windows-এ চলবে না এমন অক্ষর সরিয়ে দেওয়া হয়, নাম লম্বা হলে কেটে দেওয়া হয়,
    একই নাম থাকলে শেষে **(1), (2)** যোগ হয়। EPS+JPG জোড়ার নাম সবসময় একই থাকবে।
  - Rename-এর পর CSV export-এ নতুন নামই যাবে, আর embedded folder-এর
    shutterstock.csv থাকলে সেটাও নতুন নামে update হয়ে যাবে।
- **View Result** — output folder এক চাপে খুলুন।
- Default settings: Title Fixed 96 অক্ষর, Description 190, Keywords 50, period ON।


## v0.6.0 — Stability & Safety
- Settings ও batch history নিরাপদ atomic write পদ্ধতিতে সংরক্ষণ হয়।
- Gemini API request-এ timeout আছে; নেটওয়ার্ক আটকে গেলে পরিষ্কার error দেখাবে।
- 10 MB-এর বড় SVG এবং 512 MB-এর বড় ভিডিও process করার আগে reject হবে।

## v0.6.0 — Multi-Key Gemini API
- সীমাহীন Gemini API Key যোগ করা এবং Bulk Import।
- `Project|Key name|API key` ফরম্যাটে একই Google Cloud Project-এর Key-গুলো গ্রুপ করা।
- Automatic Rotation, প্রতি Key-তে একসঙ্গে একটি Request এবং 429 হলে পুরো Project Group Cooldown।
- Windows DPAPI-ভিত্তিক Secure Storage; OS Encryption বন্ধ থাকলে Key সংরক্ষণ প্রত্যাখ্যান করা হয়।
- সর্বোচ্চ ১০টি Parallel Worker। Google-এর Project/Model Quota অবশ্যই প্রযোজ্য; একই Project-এ বেশি Key যোগ করলে Quota বাড়ে না।
- Key Test/Remove এবং প্রতি Key-এর Session Usage Counter।

## v0.6.0 — Multi-Key Development Build

- একাধিক Gemini API Key যোগ করা যাবে; কোনো কৃত্রিম ১৫-Key সীমা নেই।
- Bulk import format: `API_KEY`, `Key name|API_KEY`, অথবা `Project|Key name|API_KEY` (প্রতি লাইনে একটি Key)।
- সর্বোচ্চ ১০টি parallel worker; Settings থেকে ১–১০ নির্ধারণ করা যাবে।
- প্রতিটি Key এক সময়ে একটি active request-এ lease করা হয়; 429 হলে সংশ্লিষ্ট Project group cooldown পায় এবং পরবর্তী eligible key বেছে নেওয়া হয়।
- Key Windows Electron safeStorage/DPAPI দিয়ে encrypt করে রাখা হয়। Secure encryption অনুপলব্ধ হলে নতুন Key সংরক্ষণ করা হয় না।
- Google Gemini quota সাধারণত Project/Model অনুযায়ী প্রযোজ্য; একই Project-এর অতিরিক্ত Key কোটা বাড়ায় না। API quota বা billing limit এড়িয়ে যাওয়ার জন্য Key rotation ব্যবহার করা যাবে না।
- API usage counters বর্তমানে চলমান app session-এ গণনা হয়; এগুলো persistent billing ledger নয়।

Windows CI workflow `.github/workflows/windows-build.yml`-এ আছে। এটি `release/v0.6.0` branch-এ push বা manual dispatch হলে Windows dependency install, test এবং installer build চালায়।
