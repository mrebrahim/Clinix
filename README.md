# bond — لاندنج بيدج العيادات

صفحة هبوط ستاتيك لخدمات bond للدكاترة والمراكز الطبية.

## الملفات
```
index.html        الصفحة الرئيسية (VSL + أعمال + آراء + تصميمات + الباقات + فورم)
book.html         صفحة حجز ميعاد الزيارة — الفورم بيحوّل عليها
functions/api/lead.js  Cloudflare Pages Function: بيبعت Lead و Schedule لميتا (Conversions API) وبيحوّل الليد لـ n8n
thank-you.html    صفحة الترحيب بعد التعاقد — الدكتور بيفتحها من لينك خاص بيه، وبتبعت حدث Purchase
deal.html         صفحة للفريق بس: بتعمل لينك الترحيب لدكتور مضى (محتاجة كلمة السر)
functions/api/deal.js  بيعمل اللينك الموقّع وبيبعت Purchase لميتا (Conversions API) و n8n
_headers          إعدادات الكاش (Cloudflare Pages)
assets/designs/   تصميمات لعملاء طبيين
assets/results/   صور قبل/بعد للأداء
```

## قبل النشر
في Cloudflare → المشروع → Settings → Variables and Secrets:
- `META_CAPI_TOKEN` — توكن الـ Conversions API من Events Manager
- `N8N_WEBHOOK_URL` — لينك الـ Webhook بتاع n8n اللي بيستقبل الليدز
- `DEAL_SECRET` — كلمة سر طويلة لصفحة `deal.html`
- `META_TEST_EVENT_CODE` — اختياري، للاختبار من Test events

في `book.html`:
- `BOOKING_URL` — لينك ميعاد الزيارة في Calendly (فاضي = زرار واتساب بدل التقويم)
- `BOND_WHATSAPP` — رقم الواتساب (بصيغة دولية من غير +)

`functions/api/lead.js` بيشتغل على Cloudflare Pages بس، والفورم بيبعتله على `/api/lead` في نفس الدومين.

## النشر
Cloudflare Pages مربوط بالريبو ده (Connect to Git):
- Framework preset: None
- Build command: فاضي
- Build output directory: `/`

الرفع اليدوي (Direct Upload) من لوحة التحكم مش بيشغّل فولدر `functions`، فلازم الربط بـ Git.

## التتبّع
Meta Pixel + TikTok Pixel + GA4 — بيتحمّلوا بعد ما الصفحة تخلص رسم.
الأحداث: `contact` · `generate_lead` · `schedule` · `view_work` · `play_vsl` · `unqualified_lead`
`Lead` و `Schedule` و `Purchase` بيتبعتوا من المتصفح ومن السيرفر بنفس الـ `event_id` عشان ميتا تحسبهم مرة واحدة.
