/* ============================================================
   لوحة المدير: تسجيل دخول + إرسال الإشعارات + حذف.
   الصلاحية الحقيقية تُفرض في Supabase عبر جدول admins وسياسات RLS،
   فحتى لو عرف أحد الصفحة لا يستطيع الإرسال دون حساب مدير.
============================================================ */
(function () {
    const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    const $ = (id) => document.getElementById(id);

    function show(id) {
        ['loginBox', 'notAdminBox', 'panelBox'].forEach((x) => $(x).classList.add('hidden'));
        $(id).classList.remove('hidden');
    }
    function msg(el, text, ok) {
        el.textContent = text;
        el.className = 'msg ' + (ok ? 'ok' : 'err');
    }

    async function loadRecent() {
        const list = $('list');
        list.textContent = 'جارٍ التحميل...';
        const { data, error } = await sb.from('announcements')
            .select('id,title,body,created_at')
            .order('created_at', { ascending: false })
            .limit(10);
        list.textContent = '';
        if (error) { list.textContent = 'تعذر التحميل: ' + error.message; return; }
        if (!data.length) { list.textContent = 'لا توجد إشعارات بعد.'; return; }
        data.forEach((row) => {
            const item = document.createElement('div');
            item.className = 'item';
            const info = document.createElement('div');
            const t = document.createElement('div');
            t.textContent = row.title;           // textContent لتفادي أي حقن HTML
            t.style.fontWeight = '600';
            const b = document.createElement('div');
            b.textContent = row.body;
            const d = document.createElement('small');
            d.textContent = new Date(row.created_at).toLocaleString('ar');
            info.append(t, b, d);
            const del = document.createElement('button');
            del.className = 'danger';
            del.textContent = 'حذف';
            del.onclick = async () => {
                if (!confirm('حذف هذا الإشعار من القائمة؟ (لن يُحذف من أجهزة من استقبلوه)')) return;
                const { error: e } = await sb.from('announcements').delete().eq('id', row.id);
                if (e) alert('تعذر الحذف: ' + e.message); else loadRecent();
            };
            item.append(info, del);
            list.append(item);
        });
    }

    async function checkAdmin(session) {
        const { data, error } = await sb.from('admins')
            .select('user_id')
            .eq('user_id', session.user.id)
            .maybeSingle();
        if (error || !data) { show('notAdminBox'); return; }
        show('panelBox');
        loadRecent();
    }

    async function refresh() {
        const { data: { session } } = await sb.auth.getSession();
        if (!session) { show('loginBox'); return; }
        await checkAdmin(session);
    }

    $('loginBtn').onclick = async () => {
        const email = $('email').value.trim();
        const password = $('password').value;
        if (!email || !password) { msg($('loginMsg'), 'أدخل البريد وكلمة المرور', false); return; }
        if (SUPABASE_URL.includes('YOUR-PROJECT-ID')) {
            msg($('loginMsg'), 'لم تُملأ إعدادات Supabase في js/supabase-config.js', false); return;
        }
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) {
            const m = (error.message || '').toLowerCase();
            let text = 'تعذر الدخول: ' + error.message;
            if (m.includes('invalid login')) text = 'البريد أو كلمة المرور غير صحيحة، أو الحساب غير موجود في Supabase';
            else if (m.includes('not confirmed')) text = 'الحساب غير مؤكد: فعّل Auto Confirm User من Supabase';
            else if (m.includes('fetch') || m.includes('network')) text = 'تعذر الاتصال بـ Supabase: تحقق من SUPABASE_URL';
            msg($('loginMsg'), text, false);
            console.warn('Login error:', error);
            return;
        }
        $('password').value = '';
        refresh();
    };

    async function logout() {
        await sb.auth.signOut();
        $('password').value = '';
        refresh();
    }
    $('logoutBtn').onclick = logout;
    $('logoutBtn2').onclick = logout;

    $('sendBtn').onclick = async () => {
        const title = $('title').value.trim();
        const body = $('body').value.trim();
        const url = $('url').value.trim() || './';
        if (!title) { msg($('sendMsg'), 'العنوان مطلوب', false); return; }
        $('sendBtn').disabled = true;
        const { error } = await sb.from('announcements').insert({ title, body, url });
        if (error) {
            $('sendBtn').disabled = false;
            msg($('sendMsg'), 'فشل الإرسال: ' + error.message, false);
            return;
        }

        // بث الإشعار أيضاً لمشتركي المتصفح (Web Push) حتى عند إغلاق المتصفح أو عودة الإنترنت لاحقاً
        let pushNote = '';
        try {
            const { data: { session } } = await sb.auth.getSession();
            if (session && session.access_token) {
                const res = await fetch('https://fatwa-api-p9op.onrender.com/api/push/broadcast', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': 'Bearer ' + session.access_token
                    },
                    body: JSON.stringify({ title, body, url })
                });
                if (res.ok) {
                    const stats = await res.json();
                    pushNote = ' | متصفح (Web Push): وصل إلى ' + (stats.sent || 0);
                } else {
                    pushNote = ' | ملاحظة: خادم Web Push يحتاج تحديث ملف fatwa_api_server.py';
                }
            }
        } catch (e) {
            pushNote = ' | تعذر الاتصال بخادم Web Push مؤقتاً';
        }

        $('sendBtn').disabled = false;
        msg($('sendMsg'), 'تم إرسال الإشعار لتطبيقات الأندرويد ✔' + pushNote, true);
        $('title').value = ''; $('body').value = ''; $('url').value = './';
        loadRecent();
    };

    sb.auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_OUT') show('loginBox');
    });

    refresh();
})();
