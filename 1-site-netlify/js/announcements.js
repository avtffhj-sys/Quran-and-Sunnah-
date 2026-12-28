/* ============================================================
   الإشعارات اللحظية عبر Supabase Realtime
   - داخل المتصفح: إشعار المتصفح (Notification) عبر Service Worker.
   - داخل تطبيق الأندرويد (APK): إشعار النظام عبر LocalNotifications.
   يعمل الاستماع طالما الصفحة/التطبيق مفتوح أو نشط في الخلفية.
============================================================ */
(function () {
    const cap = window.Capacitor;
    const isNative = !!(cap && cap.isNativePlatform && cap.isNativePlatform());

    if (!window.supabase || typeof SUPABASE_URL === 'undefined' || SUPABASE_URL.includes('YOUR-PROJECT-ID')) {
        console.warn('إعدادات Supabase غير مكتملة في supabase-config.js');
        return;
    }

    const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        realtime: { params: { eventsPerSecond: 5 } }
    });
    let listening = false;

    async function showNotice(row) {
        const title = row.title || 'منصة القرآن والسنة';
        const body = row.body || '';
        const url = row.url || './';

        if (isNative) {
            try {
                if (row && row.id && window.AndroidAnnouncements && typeof window.AndroidAnnouncements.markSeen === 'function') {
                    window.AndroidAnnouncements.markSeen(Number(row.id));
                }
            } catch (e) {}
            await cap.Plugins.LocalNotifications.schedule({
                notifications: [{
                    id: Date.now() % 2000000000,
                    title: title,
                    body: body,
                    extra: { url: url },
                    schedule: { at: new Date(Date.now() + 200) }
                }]
            });
            return;
        }

        if (!('Notification' in window) || Notification.permission !== 'granted') return;
        const opts = { body: body, icon: './icon-192.png', dir: 'rtl', lang: 'ar', data: { url: url } };
        if ('serviceWorker' in navigator) {
            const reg = await navigator.serviceWorker.ready;
            reg.showNotification(title, opts);
        } else {
            new Notification(title, opts);
        }
    }

    function listen() {
        if (listening) return;
        listening = true;
        sb.channel('announcements-feed')
            .on('postgres_changes',
                { event: 'INSERT', schema: 'public', table: 'announcements' },
                (payload) => showNotice(payload.new))
            .subscribe();
    }

    // يُستدعى من زر "تفعيل الإشعارات" في صفحة عن التطبيق (يتطلب ضغطة من المستخدم)
    window.enableAnnouncements = async function () {
        let granted = false;
        if (isNative) {
            const perm = await cap.Plugins.LocalNotifications.requestPermissions();
            granted = perm.display === 'granted';
        } else {
            if (!('Notification' in window)) { alert('متصفحك لا يدعم الإشعارات'); return; }
            granted = (await Notification.requestPermission()) === 'granted';
        }
        if (!granted) { alert('لم يتم منح إذن الإشعارات'); return; }
        listen();
        alert('تم تفعيل الإشعارات ✔');
    };

    // إذا كان الإذن ممنوحاً مسبقاً، نبدأ الاستماع تلقائياً
    if (isNative) {
        cap.Plugins.LocalNotifications.checkPermissions().then((p) => {
            if (p.display === 'granted') listen();
        });
    } else if ('Notification' in window && Notification.permission === 'granted') {
        listen();
    }
})();
