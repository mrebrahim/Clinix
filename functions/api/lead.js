// Cloudflare Pages Function — بيشتغل على /api/lead
// بيستقبل الليد من الفورم (index.html) والحجز (book.html):
//   1) بيبعت الحدث لميتا عن طريق Conversions API
//   2) بيحوّل البيانات لـ n8n
//   3) بيحفظ نسخة في قاعدة بيانات Cloudflare (D1، الـ binding اسمه DB) عشان مفيش ليد يضيع
// الإعدادات في Cloudflare → المشروع → Settings → Variables and Secrets:
//   META_CAPI_TOKEN        (Secret) توكن الـ Conversions API من Events Manager
//   N8N_WEBHOOK_URL        (Secret) لينك الـ Webhook بتاع n8n (Production URL)
//   META_TEST_EVENT_CODE   اختياري: كود الاختبار من Events Manager → Test events
//   META_PIXEL_ID          اختياري: لو فاضي بيستخدم بيكسل bond

const DEFAULT_PIXEL_ID = "2530287744123204";
const EXTRA_ORIGINS = ["https://bond.digitalsolutionegy.com"];
const ALLOWED_EVENTS = ["Lead", "Schedule"];

const clip = (v, n) => String(v == null ? "" : v).slice(0, n);

async function sha(v) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(v)));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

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

function post(url, payload) {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(6000),
  });
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export async function onRequestPost({ request, env }) {
  // الطلب لازم ييجي من نفس الموقع (أو من دومين بوند)
  const origin = request.headers.get("Origin") || "";
  const self = new URL(request.url).origin;
  if (origin && origin !== self && !EXTRA_ORIGINS.includes(origin)) return json(403, { ok: false });

  // الفورم بيبعت JSON كنص (text/plain) عن طريق sendBeacon
  let d = null;
  try { d = JSON.parse(clip(await request.text(), 20000)); } catch (_) {}
  if (!d || typeof d !== "object") return json(400, { ok: false });

  const phone = normPhone(d.phone);
  if (phone.length < 10 || phone.length > 15) return json(400, { ok: false });
  const eventName = ALLOWED_EVENTS.includes(d.event) ? d.event : "Lead";
  const eventId = clip(d.event_id, 80) || eventName.toLowerCase() + "_" + Date.now();
  const ip = request.headers.get("CF-Connecting-IP") || "";
  const ua = clip(request.headers.get("User-Agent"), 500);

  const hashed = await sha(phone);
  const user_data = { ph: [hashed], external_id: [hashed], country: [await sha("eg")] };
  const first = clip(d.name, 100).trim().split(/\s+/)[0];
  if (first) user_data.fn = [await sha(first.toLowerCase())];
  if (ip) user_data.client_ip_address = ip;
  if (ua) user_data.client_user_agent = ua;
  if (/^fb\.\d\.\d+\./.test(d.fbp || "")) user_data.fbp = clip(d.fbp, 200);
  if (/^fb\.\d\.\d+\./.test(d.fbc || "")) user_data.fbc = clip(d.fbc, 500);

  const jobs = { capi: "skipped", n8n: "skipped" };
  const work = [];

  if (env.META_CAPI_TOKEN) {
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
      access_token: env.META_CAPI_TOKEN,
    };
    if (env.META_TEST_EVENT_CODE) body.test_event_code = env.META_TEST_EVENT_CODE;
    const pixel = env.META_PIXEL_ID || DEFAULT_PIXEL_ID;
    work.push(
      post("https://graph.facebook.com/" + pixel + "/events", body)
        .then(async (r) => {
          jobs.capi = r.ok ? "sent" : "error_" + r.status;
          if (!r.ok) console.error("CAPI", r.status, clip(await r.text(), 500));
        })
        .catch((e) => { jobs.capi = "failed"; console.error("CAPI", e && e.name); })
    );
  }

  if (env.N8N_WEBHOOK_URL) {
    const lead = {
      event: eventName, event_id: eventId,
      name: clip(d.name, 100), phone, phone_raw: clip(d.phone, 30),
      role: clip(d.role, 20), spec: clip(d.spec, 60), area: clip(d.area, 60), page: clip(d.page, 300),
      clinic: clip(d.clinic, 120), district: clip(d.district, 80),
      src: clip(d.src, 30), ref: clip(d.ref, 500), url: clip(d.url, 1000), ts: clip(d.ts, 40),
      // n8n بيرجّعهم مع أي حدث يبعته بعدين (زي Schedule من الإيجنت) عشان ميتا تربطه بنفس الضغطة
      fbp: user_data.fbp || "", fbc: user_data.fbc || "",
    };
    for (const k of Object.keys(d)) {
      if (/^(utm_[a-z]+|fbclid|ttclid|gclid)$/.test(k)) lead[k] = clip(d[k], 300);
    }
    work.push(
      post(env.N8N_WEBHOOK_URL, lead)
        .then((r) => { jobs.n8n = r.ok ? "sent" : "error_" + r.status; })
        .catch((e) => { jobs.n8n = "failed"; console.error("n8n", e && e.name); })
    );
  }

  await Promise.all(work);

  // النسخة المحفوظة: بتتكتب حتى لو ميتا أو n8n وقعوا
  let saved = "skipped";
  if (env.DB) {
    const source = { src: clip(d.src, 30), ref: clip(d.ref, 500), url: clip(d.url, 1000) };
    for (const k of Object.keys(d)) {
      if (/^(utm_[a-z]+|fbclid|ttclid|gclid)$/.test(k)) source[k] = clip(d[k], 300);
    }
    try {
      await env.DB.prepare(
        "insert into leads (event, event_id, name, phone, role, spec, clinic, area, district, page, source, forwarded) values (?,?,?,?,?,?,?,?,?,?,?,?)"
      ).bind(eventName, eventId, clip(d.name, 100), phone, clip(d.role, 20), clip(d.spec, 60), clip(d.clinic, 120),
        clip(d.area, 60), clip(d.district, 80), clip(d.page, 300), JSON.stringify(source),
        "capi:" + jobs.capi + " n8n:" + jobs.n8n).run();
      saved = "yes";
    } catch (e) { saved = "failed"; console.error("D1", e && e.message); }
  }
  return json(200, { ok: true, capi: jobs.capi, n8n: jobs.n8n, saved });
}

// أي طريقة غير POST
export function onRequest() {
  return json(405, { ok: false });
}
