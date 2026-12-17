// بيستقبل الليد من الفورم (index.html) والحجز (book.html):
//   1) بيبعت الحدث لميتا عن طريق Conversions API
//   2) بيحوّل البيانات لـ n8n
// الإعدادات في Vercel → Settings → Environment Variables:
//   META_CAPI_TOKEN        توكن الـ Conversions API (من Events Manager)
//   N8N_WEBHOOK_URL        لينك الـ Webhook بتاع n8n (Production URL)
//   META_TEST_EVENT_CODE   اختياري: كود الاختبار من Events Manager → Test events
//   META_PIXEL_ID          اختياري: لو فاضي بيستخدم بيكسل bond
const crypto = require("crypto");

const PIXEL_ID = process.env.META_PIXEL_ID || "2530287744123204";
const ALLOWED_ORIGINS = [
  "https://bond.digitalsolutionegy.com",
  "https://clinix-red.vercel.app",
];
const ALLOWED_EVENTS = ["Lead", "Schedule"];

const sha = (v) => crypto.createHash("sha256").update(String(v)).digest("hex");
const clip = (v, n) => String(v == null ? "" : v).slice(0, n);

// 01xxxxxxxxx → 201xxxxxxxxx (ميتا عايزة الرقم بكود الدولة ومن غير + ولا أصفار)
function normPhone(raw) {
  let p = String(raw || "")
    .replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
    .replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d))
    .replace(/\D/g, "");
  if (p.startsWith("00")) p = p.slice(2);
  if (p.length === 11 && p.startsWith("01")) p = "2" + p;
  else if (p.length === 10 && p.startsWith("1")) p = "20" + p;
  return p;
}

function post(url, payload, ms) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: ctl.signal,
  }).finally(() => clearTimeout(t));
}

module.exports = async (req, res) => {
  const origin = req.headers.origin || "";
  if (ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ ok: false });
  if (origin && !ALLOWED_ORIGINS.includes(origin)) return res.status(403).json({ ok: false });

  // الفورم بيبعت JSON كنص (text/plain) عشان sendBeacon يشتغل من غير preflight
  let d = req.body;
  if (typeof d === "string") {
    try { d = JSON.parse(d); } catch (_) { d = null; }
  }
  if (!d || typeof d !== "object") return res.status(400).json({ ok: false });

  const phone = normPhone(d.phone);
  if (phone.length < 10 || phone.length > 15) return res.status(400).json({ ok: false });
  const eventName = ALLOWED_EVENTS.includes(d.event) ? d.event : "Lead";
  const eventId = clip(d.event_id, 80) || eventName.toLowerCase() + "_" + Date.now();
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  const ua = clip(req.headers["user-agent"], 500);

  const user_data = { ph: [sha(phone)], external_id: [sha(phone)], country: [sha("eg")] };
  const first = clip(d.name, 100).trim().split(/\s+/)[0];
  if (first) user_data.fn = [sha(first.toLowerCase())];
  if (ip) user_data.client_ip_address = ip;
  if (ua) user_data.client_user_agent = ua;
  if (/^fb\.\d\.\d+\./.test(d.fbp || "")) user_data.fbp = clip(d.fbp, 200);
  if (/^fb\.\d\.\d+\./.test(d.fbc || "")) user_data.fbc = clip(d.fbc, 500);

  const jobs = { capi: "skipped", n8n: "skipped" };
  const work = [];

  const token = process.env.META_CAPI_TOKEN;
  if (token) {
    const body = {
      data: [{
        event_name: eventName,
        event_time: Math.floor(Date.now() / 1000),
        event_id: eventId,
        action_source: "website",
        event_source_url: clip(d.url, 1000) || undefined,
        user_data,
        custom_data: { specialty: clip(d.spec, 60), area: clip(d.area, 60), role: clip(d.role, 20) },
      }],
      access_token: token,
    };
    if (process.env.META_TEST_EVENT_CODE) body.test_event_code = process.env.META_TEST_EVENT_CODE;
    work.push(
      post("https://graph.facebook.com/" + PIXEL_ID + "/events", body, 6000)
        .then(async (r) => {
          jobs.capi = r.ok ? "sent" : "error_" + r.status;
          if (!r.ok) console.error("CAPI", r.status, clip(await r.text(), 500));
        })
        .catch((e) => { jobs.capi = "failed"; console.error("CAPI", e && e.name); })
    );
  }

  const hook = process.env.N8N_WEBHOOK_URL;
  if (hook) {
    const lead = {
      event: eventName, event_id: eventId,
      name: clip(d.name, 100), phone, phone_raw: clip(d.phone, 30),
      role: clip(d.role, 20), spec: clip(d.spec, 60), area: clip(d.area, 60), page: clip(d.page, 300),
      src: clip(d.src, 30), ref: clip(d.ref, 500), url: clip(d.url, 1000), ts: clip(d.ts, 40),
    };
    Object.keys(d).forEach((k) => {
      if (/^(utm_[a-z]+|fbclid|ttclid|gclid)$/.test(k)) lead[k] = clip(d[k], 300);
    });
    work.push(
      post(hook, lead, 6000)
        .then((r) => { jobs.n8n = r.ok ? "sent" : "error_" + r.status; })
        .catch((e) => { jobs.n8n = "failed"; console.error("n8n", e && e.name); })
    );
  }

  await Promise.all(work);
  return res.status(200).json({ ok: true, capi: jobs.capi, n8n: jobs.n8n });
};
