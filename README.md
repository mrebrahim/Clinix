# bond — لاندنج بيدج العيادات

صفحة هبوط ستاتيك لخدمات bond للدكاترة والمراكز الطبية.

## الملفات
```
index.html        الصفحة الرئيسية (VSL + أعمال + آراء + تصميمات + الباقات + فورم)
book.html         صفحة حجز ميعاد الزيارة — الفورم بيحوّل عليها
api/lead.js       سيرفر Vercel: بيبعت Lead و Schedule لميتا (Conversions API) وبيحوّل الليد لـ n8n
thank-you.html    صفحة الشكر القديمة — مش مستخدمة دلوقتي
_headers          إعدادات الكاش (Cloudflare Pages)
assets/designs/   تصميمات لعملاء طبيين
assets/results/   صور قبل/بعد للأداء
```

## قبل النشر
في Vercel → Settings → Environment Variables:
- `META_CAPI_TOKEN` — توكن الـ Conversions API من Events Manager
- `N8N_WEBHOOK_URL` — لينك الـ Webhook بتاع n8n اللي بيستقبل الليدز
- `META_TEST_EVENT_CODE` — اختياري، للاختبار من Test events

في `book.html`:
- `BOOKING_URL` — لينك ميعاد الزيارة في Calendly (فاضي = زرار واتساب بدل التقويم)
- `BOND_WHATSAPP` — رقم الواتساب (بصيغة دولية من غير +)

`api/lead.js` بيشتغل على Vercel بس. لو الصفحة مرفوعة على استضافة تانية، الفورم بيبعت لنفس السيرفر على `clinix-red.vercel.app`.

## النشر
ستاتيك بالكامل — مفيش build step.
- **Vercel:** Framework = Other، وسيب Build/Output فاضيين
- **Cloudflare Pages:** ارفع الفولدر كله زي ما هو

## التتبّع
Meta Pixel + TikTok Pixel + GA4 — بيتحمّلوا بعد ما الصفحة تخلص رسم.
الأحداث: `contact` · `generate_lead` · `schedule` · `view_work` · `play_vsl` · `unqualified_lead`
`Lead` و `Schedule` بيتبعتوا من المتصفح ومن السيرفر بنفس الـ `event_id` عشان ميتا تحسبهم مرة واحدة.
