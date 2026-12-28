/* ============================================================
   إعدادات Supabase للواجهة الأمامية
   ضع الملف في: js/supabase-config.js
   يجب أن يُحمَّل بعد js/vendor/supabase.js وقبل js/admin.js
============================================================ */
(function () {
  // 1) من: Supabase > Project Settings > API > Project URL
  //    الشكل الصحيح فقط: https://xxxxxxxx.supabase.co (بدون أي مسار بعده)
  var RAW_URL = "https://hbsuhqboepszfokjrttb.supabase.co";

  // 2) من: Supabase > Project Settings > API > anon / publishable key
  //    لا تضع مفتاح service_role هنا أبدًا.
  var RAW_ANON_KEY = "sb_publishable_-08xsvnbMRyRfEK9BEQHbQ_-gpMdD8J";

  // تنظيف الرابط: حذف المسافات وأي مسار زائد (/, /rest/v1, /auth/v1 ...)
  function cleanUrl(u) {
    u = String(u || "").replace(/\s+/g, "");
    try { return new URL(u).origin; } catch (e) { return u.replace(/\/+$/, ""); }
  }

  var SUPABASE_URL = cleanUrl(RAW_URL);
  var SUPABASE_ANON_KEY = String(RAW_ANON_KEY || "").replace(/\s+/g, "");

  window.SUPABASE_URL = SUPABASE_URL;
  window.SUPABASE_ANON_KEY = SUPABASE_ANON_KEY;
  window.SUPABASE_CONFIG = { url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY };

  if (/YOUR-PROJECT-ID|YOUR-ANON/.test(SUPABASE_URL + SUPABASE_ANON_KEY)) {
    console.error("supabase-config.js: استبدل القيم النموذجية بقيم مشروعك الحقيقية.");
  }

  if (window.supabase && typeof window.supabase.createClient === "function") {
    window.supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
    });
    window.sb = window.supabaseClient; // اسم مختصر احتياطي
  } else {
    console.error("supabase-config.js: مكتبة supabase لم تُحمَّل. تأكد من وجود js/vendor/supabase.js قبل هذا الملف.");
  }
})();