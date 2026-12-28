/* ============================================================
   المصحف الشريف والختمة — قراءة القرآن الكريم بدون إنترنت
   يعتمد على ملف data/mushaf-uthmani.json المضمّن محلياً في التطبيق
   والمخزّن مؤقتاً في Service Worker للمتصفح (604 صفحات، 114 سورة).
   ============================================================ */
(function () {
    'use strict';

    var LS_KEY = 'mushaf_khatma_state_v1';
    var TOTAL_PAGES = 604;
    var WIRD_NOTIF_ID = 7701;
    var INACTIVE_NOTIF_ID = 7702;
    var MAX_REMINDER_LOG = 30;
    var MAX_BOOKMARKS = 60;
    var BISMILLAH_SIMPLE = 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ';
    var BISMILLAH_UTHMANI = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ';
    var WEEKDAY_LABELS = [
        { d: 0, label: 'الأحد' },
        { d: 1, label: 'الإثنين' },
        { d: 2, label: 'الثلاثاء' },
        { d: 3, label: 'الأربعاء' },
        { d: 4, label: 'الخميس' },
        { d: 5, label: 'الجمعة' },
        { d: 6, label: 'السبت' }
    ];

    // بدايات الأحزاب الستين في مصحف المدينة المنورة (604 صفحات)
    var HIZB_START_PAGES = [
        1, 11, 22, 32, 42, 51, 62, 72, 82, 92,
        102, 111, 121, 132, 142, 151, 162, 172, 182, 192,
        201, 212, 222, 231, 242, 252, 262, 272, 282, 292,
        302, 312, 322, 332, 342, 352, 362, 371, 382, 392,
        402, 411, 422, 431, 442, 451, 462, 472, 482, 491,
        502, 511, 522, 531, 542, 551, 562, 572, 582, 591
    ];

    var mushafData = null;
    var pagesIndex = {};     // pageNum (1..604) -> array of { surahNum, surahName, surahType, ayahCount, ayahs: [...] }
    var surahStartPage = {}; // surahNum (1..114) -> first page
    var juzStartPage = {};   // juz (1..30) -> first page
    var mushafLoadStarted = false;
    var mushafLoadPromise = null;
    var browserReminderTimer = null;
    var lastTurnDirection = '';

    var state = loadLocalState();

    function defaultState() {
        return {
            currentPage: 1,
            bookmarkPage: 1,
            bookmarkLabel: 'صفحة 1',
            bookmarks: [],
            khatmaDays: 30,
            readPages: 0,
            streakDays: 0,
            lastWirdDate: '',
            lastReadDate: '',
            wirdReminderEnabled: false,
            wirdReminderTime: '20:00',
            wirdReminderDays: [0, 1, 2, 3, 4, 5, 6],
            inactivityReminderEnabled: false,
            inactivityDays: 2,
            inactivityReminderTime: '19:00',
            reminderLog: [],
            sentReminderKeys: {},
            showTashkeel: true,
            fontSize: 28,
            fontFamily: 'Amiri Quran',
            readingTheme: 'mist',
            updatedAt: 0
        };
    }

    function normalizeDays(arr) {
        if (!Array.isArray(arr)) return [0, 1, 2, 3, 4, 5, 6];
        var clean = [];
        for (var i = 0; i < arr.length; i++) {
            var n = parseInt(arr[i], 10);
            if (!isNaN(n) && n >= 0 && n <= 6 && clean.indexOf(n) === -1) clean.push(n);
        }
        return clean.sort();
    }

    function loadLocalState() {
        var def = defaultState();
        try {
            var raw = localStorage.getItem(LS_KEY);
            if (!raw) return def;
            var parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object') return def;
            var fontFam = parsed.fontFamily || def.fontFamily;
            return {
                currentPage: clampInt(parsed.currentPage, 1, TOTAL_PAGES, def.currentPage),
                bookmarkPage: clampInt(parsed.bookmarkPage, 1, TOTAL_PAGES, def.bookmarkPage),
                bookmarkLabel: parsed.bookmarkLabel || ('صفحة ' + clampInt(parsed.bookmarkPage, 1, TOTAL_PAGES, 1)),
                bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks.slice(0, MAX_BOOKMARKS) : [],
                khatmaDays: clampInt(parsed.khatmaDays, 1, 365, def.khatmaDays),
                readPages: clampInt(parsed.readPages, 0, TOTAL_PAGES, def.readPages),
                streakDays: clampInt(parsed.streakDays, 0, 10000, def.streakDays),
                lastWirdDate: parsed.lastWirdDate || '',
                lastReadDate: parsed.lastReadDate || parsed.lastWirdDate || '',
                wirdReminderEnabled: !!parsed.wirdReminderEnabled,
                wirdReminderTime: /^\d{2}:\d{2}$/.test(parsed.wirdReminderTime || '') ? parsed.wirdReminderTime : def.wirdReminderTime,
                wirdReminderDays: normalizeDays(parsed.wirdReminderDays),
                inactivityReminderEnabled: !!parsed.inactivityReminderEnabled,
                inactivityDays: clampInt(parsed.inactivityDays, 1, 30, def.inactivityDays),
                inactivityReminderTime: /^\d{2}:\d{2}$/.test(parsed.inactivityReminderTime || '') ? parsed.inactivityReminderTime : def.inactivityReminderTime,
                reminderLog: Array.isArray(parsed.reminderLog) ? parsed.reminderLog.slice(0, MAX_REMINDER_LOG) : [],
                sentReminderKeys: (parsed.sentReminderKeys && typeof parsed.sentReminderKeys === 'object') ? parsed.sentReminderKeys : {},
                showTashkeel: typeof parsed.showTashkeel === 'boolean' ? parsed.showTashkeel : true,
                fontSize: clampInt(parsed.fontSize, 18, 44, def.fontSize),
                // يبدأ قسم المصحف دائماً عند التشغيل على الخط العثماني والمظهر الرمادي الضبابي
                fontFamily: 'Amiri Quran',
                readingTheme: 'mist',
                updatedAt: parsed.updatedAt || 0
            };
        } catch (e) {
            return def;
        }
    }

    function saveState(shouldSyncAccount) {
        state.updatedAt = Date.now();
        try {
            localStorage.setItem(LS_KEY, JSON.stringify(state));
        } catch (e) {}
        if (shouldSyncAccount && typeof syncMushafStateToAccount === 'function') {
            syncMushafStateToAccount({
                currentPage: state.currentPage,
                bookmarkPage: state.bookmarkPage,
                bookmarkLabel: state.bookmarkLabel,
                khatmaDays: state.khatmaDays,
                readPages: state.readPages,
                streakDays: state.streakDays,
                lastWirdDate: state.lastWirdDate,
                wirdReminderEnabled: state.wirdReminderEnabled,
                wirdReminderTime: state.wirdReminderTime,
                fontSize: state.fontSize,
                fontFamily: state.fontFamily,
                readingTheme: state.readingTheme,
                updatedAt: state.updatedAt
            });
        }
    }

    function clampInt(val, min, max, fallback) {
        var n = parseInt(val, 10);
        if (isNaN(n)) return fallback;
        if (n < min) return min;
        if (n > max) return max;
        return n;
    }

    function todayKey() {
        var d = new Date();
        var m = String(d.getMonth() + 1);
        var day = String(d.getDate());
        return d.getFullYear() + '-' + (m.length < 2 ? '0' + m : m) + '-' + (day.length < 2 ? '0' + day : day);
    }

    function yesterdayKey() {
        var d = new Date(Date.now() - 86400000);
        var m = String(d.getMonth() + 1);
        var day = String(d.getDate());
        return d.getFullYear() + '-' + (m.length < 2 ? '0' + m : m) + '-' + (day.length < 2 ? '0' + day : day);
    }

    function daysSinceDateKey(dateKey) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey || '')) return null;
        var parts = dateKey.split('-');
        var then = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
        var now = new Date();
        var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        return Math.floor((today.getTime() - then.getTime()) / 86400000);
    }

    function toArabicDigits(num) {
        var map = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
        return String(num).replace(/\d/g, function (d) { return map[parseInt(d, 10)]; });
    }

    // إزالة التشكيل لأغراض البحث والمطابقة (يُوحّد الحروف أيضاً)
    function stripTashkeel(str) {
        return String(str || '')
            .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
            .replace(/[أإآٱ]/g, 'ا')
            .replace(/ى/g, 'ي')
            .replace(/ة/g, 'ه');
    }

    // إخفاء حركات التشكيل للعرض فقط دون تغيير أي حرف قرآني أو الهمزات
    function stripTashkeelDisplay(str) {
        return String(str || '').replace(/[\u064B-\u065F\u0670\u06D6-\u06DD\u06DF-\u06E8\u06EA-\u06ED]/g, '');
    }

    function fontStackFor(key) {
        if (key === 'Amiri Quran') return "'Amiri Quran', 'Amiri', 'Scheherazade New', serif";
        if (key === 'Scheherazade New') return "'Scheherazade New', 'Amiri', serif";
        if (key === 'Amiri') return "'Amiri', 'Scheherazade New', serif";
        if (key === 'Noto Naskh Arabic') return "'Noto Naskh Arabic', 'Droid Arabic Naskh', serif";
        return "'Cairo', 'Tajawal', 'Tahoma', 'Arial', sans-serif";
    }

    function cleanSurahName(surahNum, fallbackName) {
        if (typeof staticSurahNames !== 'undefined' && staticSurahNames[surahNum - 1]) {
            return 'سورة ' + staticSurahNames[surahNum - 1];
        }
        return String(fallbackName || '').replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '');
    }

    function getHizbForPage(pageNum) {
        var hizb = 1;
        for (var i = 0; i < HIZB_START_PAGES.length; i++) {
            if (pageNum >= HIZB_START_PAGES[i]) hizb = i + 1;
            else break;
        }
        return hizb;
    }

    function isAyahBookmarked(surahNum, ayahNum) {
        for (var i = 0; i < state.bookmarks.length; i++) {
            var b = state.bookmarks[i];
            if (b.surahNum === surahNum && b.ayahNum === ayahNum) return true;
        }
        return false;
    }

    function addOrToggleBookmark(entry) {
        var existingIdx = -1;
        for (var i = 0; i < state.bookmarks.length; i++) {
            var b = state.bookmarks[i];
            if (entry.ayahNum) {
                if (b.surahNum === entry.surahNum && b.ayahNum === entry.ayahNum) { existingIdx = i; break; }
            } else {
                if (!b.ayahNum && b.page === entry.page) { existingIdx = i; break; }
            }
        }
        if (existingIdx !== -1) {
            state.bookmarks.splice(existingIdx, 1);
            saveState(false);
            updateBookmarksBadge();
            if (mushafData) renderMushafPage(state.currentPage, true, true);
            if (typeof showToast === 'function') showToast('تمت إزالة العلامة المرجعية من المحفوظات');
            return false;
        }
        entry.id = 'bm_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
        entry.createdAt = new Date().toISOString();
        state.bookmarks.unshift(entry);
        if (state.bookmarks.length > MAX_BOOKMARKS) state.bookmarks = state.bookmarks.slice(0, MAX_BOOKMARKS);
        saveState(false);
        updateBookmarksBadge();
        if (mushafData) renderMushafPage(state.currentPage, true, true);
        if (typeof showToast === 'function') showToast('تمت إضافة العلامة المرجعية إلى المحفوظات');
        return true;
    }

    function updateBookmarksBadge() {
        var badge = document.getElementById('mushaf-bm-count');
        if (badge) badge.textContent = String(state.bookmarks.length || 0);
    }

    function copyTextSafe(text, okMsg) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () {
                if (typeof showToast === 'function') showToast(okMsg || 'تم النسخ بنجاح');
            }).catch(function () {
                fallbackCopyText(text, okMsg);
            });
        } else {
            fallbackCopyText(text, okMsg);
        }
    }

    function fallbackCopyText(text, okMsg) {
        try {
            var ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
            if (typeof showToast === 'function') showToast(okMsg || 'تم النسخ بنجاح');
        } catch (e) {
            if (typeof showToast === 'function') showToast('تعذر النسخ على هذا الجهاز');
        }
    }

    window.applySyncedMushafState = function (remote) {
        if (!remote || typeof remote !== 'object') return;
        if (remote.updatedAt && remote.updatedAt > (state.updatedAt || 0)) {
            state.currentPage = clampInt(remote.currentPage, 1, TOTAL_PAGES, state.currentPage);
            state.bookmarkPage = clampInt(remote.bookmarkPage, 1, TOTAL_PAGES, state.bookmarkPage);
            state.bookmarkLabel = remote.bookmarkLabel || ('صفحة ' + state.bookmarkPage);
            state.khatmaDays = clampInt(remote.khatmaDays, 1, 365, state.khatmaDays);
            state.readPages = clampInt(remote.readPages, 0, TOTAL_PAGES, state.readPages);
            state.streakDays = clampInt(remote.streakDays, 0, 10000, state.streakDays);
            state.lastWirdDate = remote.lastWirdDate || state.lastWirdDate;
            if (typeof remote.wirdReminderEnabled === 'boolean') {
                state.wirdReminderEnabled = remote.wirdReminderEnabled;
            }
            if (/^\d{2}:\d{2}$/.test(remote.wirdReminderTime || '')) {
                state.wirdReminderTime = remote.wirdReminderTime;
            }
            if (remote.fontSize) state.fontSize = clampInt(remote.fontSize, 18, 44, state.fontSize);
            if (remote.fontFamily) state.fontFamily = remote.fontFamily;
            if (remote.readingTheme) state.readingTheme = remote.readingTheme;
            state.updatedAt = remote.updatedAt;
            try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {}
            applyReadingPreferences();
            renderKhatmaCard();
            syncWirdReminderSchedule(false);
            if (mushafData) {
                renderMushafPage(state.currentPage, true, true);
            }
        }
    };

    window.ensureMushafLoaded = function () {
        applyReadingPreferences();
        renderKhatmaCard();
        renderReminderDaysPicker();
        updateNotificationStatusUI();
        if (mushafData) return Promise.resolve(mushafData);
        if (mushafLoadStarted && mushafLoadPromise) return mushafLoadPromise;

        mushafLoadStarted = true;
        var convertAlQuranCloud = function (payload) {
            var surahs = (payload && payload.data && payload.data.surahs) ? payload.data.surahs : [];
            if (!surahs.length) throw new Error('empty_quran_api');
            return {
                surahs: surahs.map(function (s) {
                    return {
                        n: s.number,
                        name: s.name,
                        type: s.revelationType === 'Medinan' ? 'Medinan' : 'Meccan',
                        ayahs: (s.ayahs || []).map(function (a) {
                            return [a.numberInSurah, a.text, a.page, a.juz];
                        })
                    };
                })
            };
        };
        var fetchJsonOk = function (url) {
            return fetch(url).then(function (res) {
                if (!res.ok) throw new Error('HTTP ' + res.status);
                return res.json();
            });
        };
        mushafLoadPromise = fetchJsonOk('./data/mushaf-uthmani.json')
            .catch(function () { return fetchJsonOk('/data/mushaf-uthmani.json'); })
            .catch(function () { return fetchJsonOk('./mushaf-uthmani.json'); })
            .catch(function () { return fetchJsonOk('/mushaf-uthmani.json'); })
            .catch(function () {
                return fetchJsonOk('https://api.alquran.cloud/v1/quran/quran-uthmani').then(convertAlQuranCloud);
            })
            .then(function (data) {
                mushafData = data;
                buildIndexes(data);
                populateSelectors(data);
                renderKhatmaCard();
                renderMushafPage(state.currentPage, true, true);
                return data;
            })
            .catch(function (err) {
                mushafLoadStarted = false;
                var body = document.getElementById('mushaf-page-body');
                if (body) {
                    body.innerHTML = '<div class="mushaf-loading">تعذر تحميل المصحف: ' + escapeHtmlSafe(err && err.message ? err.message : '') + '</div>';
                }
            });
        return mushafLoadPromise;
    };

    function buildIndexes(data) {
        pagesIndex = {};
        surahStartPage = {};
        juzStartPage = {};

        for (var i = 0; i < data.surahs.length; i++) {
            var surah = data.surahs[i];
            var ayahs = surah.ayahs || [];
            var sTypeAr = (surah.type === 'Medinan') ? 'مدنية' : 'مكية';
            for (var j = 0; j < ayahs.length; j++) {
                var row = ayahs[j];
                var aNum = row[0];
                var aText = row[1];
                var pNum = row[2];
                var jNum = row[3];

                if (!surahStartPage[surah.n]) surahStartPage[surah.n] = pNum;
                if (!juzStartPage[jNum]) juzStartPage[jNum] = pNum;

                if (!pagesIndex[pNum]) pagesIndex[pNum] = [];
                var groups = pagesIndex[pNum];
                var lastGroup = groups.length ? groups[groups.length - 1] : null;
                if (!lastGroup || lastGroup.surahNum !== surah.n) {
                    lastGroup = {
                        surahNum: surah.n,
                        surahName: cleanSurahName(surah.n, surah.name),
                        surahType: sTypeAr,
                        ayahCount: ayahs.length,
                        ayahs: []
                    };
                    groups.push(lastGroup);
                }
                lastGroup.ayahs.push({ n: aNum, text: aText, juz: jNum });
            }
        }
    }

    function populateSelectors(data) {
        var surahSel = document.getElementById('mushaf-surah-select');
        if (surahSel) {
            var sHtml = '';
            for (var i = 0; i < data.surahs.length; i++) {
                var s = data.surahs[i];
                sHtml += '<option value="' + s.n + '">' + s.n + '. ' + escapeHtmlSafe(cleanSurahName(s.n, s.name)) + '</option>';
            }
            surahSel.innerHTML = sHtml;
        }

        var juzSel = document.getElementById('mushaf-juz-select');
        if (juzSel) {
            var jHtml = '';
            for (var j = 1; j <= 30; j++) {
                jHtml += '<option value="' + j + '">الجزء ' + toArabicDigits(j) + '</option>';
            }
            juzSel.innerHTML = jHtml;
        }

        var hizbSel = document.getElementById('mushaf-hizb-select');
        if (hizbSel) {
            var hHtml = '';
            for (var h = 1; h <= 60; h++) {
                hHtml += '<option value="' + h + '">الحزب ' + toArabicDigits(h) + '</option>';
            }
            hizbSel.innerHTML = hHtml;
        }

        // شبكة السور الـ114 وشبكة الأجزاء الـ30 داخل بطاقة الفهرس
        var surahsGrid = document.getElementById('mushaf-surahs-grid');
        if (surahsGrid) {
            var sgHtml = '';
            for (var si = 0; si < data.surahs.length; si++) {
                var sr = data.surahs[si];
                var sName = cleanSurahName(sr.n, sr.name);
                var sType = sr.type === 'Medinan' ? 'مدنية' : 'مكية';
                var sp = surahStartPage[sr.n] || 1;
                sgHtml += '<button type="button" class="mushaf-dir-item" data-jump-page="' + sp + '">'
                    + '<span class="mushaf-dir-num">' + toArabicDigits(sr.n) + '</span>'
                    + '<span class="mushaf-dir-main"><strong>' + escapeHtmlSafe(sName) + '</strong>'
                    + '<small>' + sType + ' • ' + toArabicDigits(sr.ayahs.length) + ' آية</small></span>'
                    + '<span class="mushaf-dir-page">ص ' + toArabicDigits(sp) + '</span>'
                    + '</button>';
            }
            surahsGrid.innerHTML = sgHtml;
            var sBtns = surahsGrid.querySelectorAll('[data-jump-page]');
            for (var sb = 0; sb < sBtns.length; sb++) {
                sBtns[sb].onclick = function () {
                    renderMushafPage(parseInt(this.getAttribute('data-jump-page'), 10), false);
                    switchMushafMainTab('read');
                    var frame = document.getElementById('mushaf-reader-frame');
                    if (frame) frame.scrollIntoView({ behavior: 'smooth', block: 'start' });
                };
            }
        }

        var juzGrid = document.getElementById('mushaf-juz-grid');
        if (juzGrid) {
            var jgHtml = '';
            for (var jj = 1; jj <= 30; jj++) {
                var jp = juzStartPage[jj] || 1;
                jgHtml += '<button type="button" class="mushaf-dir-item mushaf-dir-juz" data-jump-page="' + jp + '">'
                    + '<span class="mushaf-dir-num">' + toArabicDigits(jj) + '</span>'
                    + '<span class="mushaf-dir-main"><strong>الجزء ' + toArabicDigits(jj) + '</strong>'
                    + '<small>يبدأ من صفحة ' + toArabicDigits(jp) + '</small></span>'
                    + '</button>';
            }
            juzGrid.innerHTML = jgHtml;
            var jBtns = juzGrid.querySelectorAll('[data-jump-page]');
            for (var jb = 0; jb < jBtns.length; jb++) {
                jBtns[jb].onclick = function () {
                    renderMushafPage(parseInt(this.getAttribute('data-jump-page'), 10), false);
                    switchMushafMainTab('read');
                    var frame = document.getElementById('mushaf-reader-frame');
                    if (frame) frame.scrollIntoView({ behavior: 'smooth', block: 'start' });
                };
            }
        }
    }

    function renderKhatmaCard() {
        var dailyWird = Math.max(1, Math.ceil(TOTAL_PAGES / state.khatmaDays));
        var readPages = Math.min(TOTAL_PAGES, state.readPages);
        var pct = Math.round((readPages / TOTAL_PAGES) * 100);

        var daysSel = document.getElementById('khatma-days-select');
        if (daysSel) daysSel.value = String(state.khatmaDays);

        var badge = document.getElementById('khatma-status-badge');
        if (badge) {
            badge.textContent = readPages >= TOTAL_PAGES
                ? 'تمت الختمة بحمد الله'
                : ('ختمة ' + state.khatmaDays + ' يوماً');
        }

        var fill = document.getElementById('khatma-progress-fill');
        if (fill) fill.style.width = pct + '%';

        var pctEl = document.getElementById('khatma-progress-pct');
        if (pctEl) pctEl.textContent = pct + '%';

        var statPctEl = document.getElementById('khatma-stat-pct');
        if (statPctEl) statPctEl.textContent = pct + '%';

        var readEl = document.getElementById('khatma-read-pages');
        if (readEl) readEl.textContent = String(readPages);

        var wirdEl = document.getElementById('khatma-daily-wird');
        if (wirdEl) wirdEl.textContent = String(dailyWird);

        var streakEl = document.getElementById('khatma-streak-days');
        if (streakEl) streakEl.textContent = String(state.streakDays || 0);

        var bmEl = document.getElementById('khatma-bookmark-label');
        if (bmEl) bmEl.textContent = state.bookmarkLabel || ('صفحة ' + state.bookmarkPage);

        var remToggle = document.getElementById('khatma-reminder-toggle');
        if (remToggle) remToggle.checked = !!state.wirdReminderEnabled;

        var remTime = document.getElementById('khatma-reminder-time');
        if (remTime) remTime.value = state.wirdReminderTime || '20:00';

        var inactToggle = document.getElementById('mushaf-inactivity-toggle');
        if (inactToggle) inactToggle.checked = !!state.inactivityReminderEnabled;

        var inactDays = document.getElementById('mushaf-inactivity-days');
        if (inactDays) inactDays.value = String(state.inactivityDays || 2);

        var inactTime = document.getElementById('mushaf-inactivity-time');
        if (inactTime) inactTime.value = state.inactivityReminderTime || '19:00';

        // مزامنة بطاقة المصحف والختمة داخل قسم "التنبيهات"
        var alDailyToggle = document.getElementById('alerts-mushaf-daily-toggle');
        if (alDailyToggle) alDailyToggle.checked = !!state.wirdReminderEnabled;
        var alDailyTime = document.getElementById('alerts-mushaf-daily-time');
        if (alDailyTime) alDailyTime.value = state.wirdReminderTime || '20:00';
        var alInactToggle = document.getElementById('alerts-mushaf-inact-toggle');
        if (alInactToggle) alInactToggle.checked = !!state.inactivityReminderEnabled;
        var alSummary = document.getElementById('alerts-mushaf-status-summary');
        if (alSummary) {
            alSummary.textContent = 'آخر موضع: ' + (state.bookmarkLabel || ('صفحة ' + (state.bookmarkPage || 1)))
                + ' • الورد: ' + dailyWird + ' ص/يوم • الإنجاز: ' + pct + '%';
        }

        updateBookmarksBadge();
        updateNotificationStatusUI();
    }

    function applyReadingPreferences() {
        var theme = state.readingTheme || 'mist';
        var validThemes = ['mist', 'mint', 'sky', 'lavender', 'blush', 'cream', 'pure', 'night', 'sepia', 'default', 'sage'];
        if (validThemes.indexOf(theme) === -1) theme = 'mist';

        var section = document.getElementById('page-mushaf');
        var frame = document.getElementById('mushaf-reader-frame');
        var body = document.getElementById('mushaf-page-body');
        var fontStack = fontStackFor(state.fontFamily);
        if (section) {
            section.setAttribute('data-mtheme', theme);
            section.style.setProperty('--m-font', fontStack);
        }
        if (frame) {
            frame.setAttribute('data-mtheme', theme);
            frame.style.setProperty('--m-font', fontStack);
        }
        if (body) {
            body.style.fontSize = state.fontSize + 'px';
            body.style.fontFamily = fontStack;
            body.style.setProperty('--m-font', fontStack);
            body.classList.toggle('no-tashkeel', !state.showTashkeel);
        }
        var sizeLabel = document.getElementById('mushaf-font-size-val');
        if (sizeLabel) sizeLabel.textContent = state.fontSize + 'px';

        var fontSel = document.getElementById('mushaf-font-select');
        if (fontSel) fontSel.value = state.fontFamily || 'Amiri Quran';

        var swatches = document.querySelectorAll('#mushaf-theme-swatches .mushaf-swatch-btn');
        var curDot = document.getElementById('mushaf-theme-current-dot');
        var curLabel = document.getElementById('mushaf-theme-current-label');
        for (var i = 0; i < swatches.length; i++) {
            var swTheme = swatches[i].getAttribute('data-mtheme');
            var isAct = swTheme === theme;
            swatches[i].classList.toggle('active', isAct);
            swatches[i].setAttribute('aria-pressed', isAct ? 'true' : 'false');
            if (isAct) {
                if (curDot) curDot.className = 'mushaf-swatch-dot dot-' + swTheme;
                if (curLabel) curLabel.textContent = swatches[i].getAttribute('data-label') || swTheme;
            }
        }

        var tashLabel = document.getElementById('mushaf-tashkeel-label');
        var tashBtn = document.getElementById('mushaf-tashkeel-btn');
        if (tashLabel) tashLabel.textContent = state.showTashkeel ? 'إخفاء التشكيل' : 'إظهار التشكيل';
        if (tashBtn) tashBtn.classList.toggle('mushaf-btn-active', !state.showTashkeel);
    }

    function switchMushafMainTab(tab) {
        var btns = document.querySelectorAll('#mushaf-main-tabs .mushaf-main-tab');
        for (var i = 0; i < btns.length; i++) {
            btns[i].classList.toggle('active', btns[i].getAttribute('data-mmain') === tab);
        }
        var panes = document.querySelectorAll('#page-mushaf .mushaf-main-pane');
        for (var j = 0; j < panes.length; j++) {
            panes[j].classList.toggle('active', panes[j].getAttribute('data-mpane') === tab);
        }
    }
    window.switchMushafMainTab = switchMushafMainTab;

    function renderMushafPage(pageNum, skipSave, skipAnim) {
        pageNum = clampInt(pageNum, 1, TOTAL_PAGES, 1);
        state.currentPage = pageNum;
        if (!skipSave) {
            if (pageNum > state.readPages) state.readPages = pageNum;
            state.lastReadDate = todayKey();
        }

        var groups = pagesIndex[pageNum];
        var body = document.getElementById('mushaf-page-body');
        if (!groups || !body) return;

        var firstGroup = groups[0];
        var firstAyah = firstGroup.ayahs[0];
        var curHizb = getHizbForPage(pageNum);

        var hSurahName = document.getElementById('mushaf-header-surah-name');
        var hSurah = document.getElementById('mushaf-header-surah');
        var hPage = document.getElementById('mushaf-header-page');
        var hJuz = document.getElementById('mushaf-header-juz');
        var hHizb = document.getElementById('mushaf-header-hizb');
        if (hSurahName) hSurahName.textContent = firstGroup.surahName;
        else if (hSurah) hSurah.textContent = firstGroup.surahName;
        if (hPage) hPage.textContent = 'صفحة ' + toArabicDigits(pageNum);
        if (hJuz) hJuz.textContent = 'الجزء ' + toArabicDigits(firstAyah.juz);
        if (hHizb) hHizb.textContent = 'الحزب ' + toArabicDigits(curHizb);

        var pageInput = document.getElementById('mushaf-page-input');
        if (pageInput) pageInput.value = String(pageNum);

        var surahSel = document.getElementById('mushaf-surah-select');
        if (surahSel) surahSel.value = String(firstGroup.surahNum);

        var juzSel = document.getElementById('mushaf-juz-select');
        if (juzSel) juzSel.value = String(firstAyah.juz);

        var hizbSel = document.getElementById('mushaf-hizb-select');
        if (hizbSel) hizbSel.value = String(curHizb);

        var html = '';
        for (var g = 0; g < groups.length; g++) {
            var grp = groups[g];
            var startsHere = grp.ayahs.length > 0 && grp.ayahs[0].n === 1;
            if (startsHere) {
                if (g > 0) {
                    html += '<div class="mushaf-surah-divider" aria-hidden="true"><span>✦</span><span>❖</span><span>✦</span></div>';
                }
                html += '<div class="mushaf-surah-banner">'
                    + '<span class="mushaf-banner-ornament" aria-hidden="true">۞</span>'
                    + '<div class="mushaf-banner-center">'
                        + '<div class="mushaf-banner-title">' + escapeHtmlSafe(grp.surahName) + '</div>'
                        + '<div class="mushaf-banner-meta">' + escapeHtmlSafe(grp.surahType) + ' • ' + toArabicDigits(grp.ayahCount) + ' آية • سورة رقم ' + toArabicDigits(grp.surahNum) + '</div>'
                    + '</div>'
                    + '<span class="mushaf-banner-ornament" aria-hidden="true">۞</span>'
                    + '</div>';
                if (grp.surahNum !== 1 && grp.surahNum !== 9) {
                    var bism = state.showTashkeel ? BISMILLAH_SIMPLE : stripTashkeelDisplay(BISMILLAH_SIMPLE);
                    html += '<div class="mushaf-bismillah">' + bism + '</div>';
                }
            }

            html += '<div class="mushaf-ayah-flow">';
            for (var k = 0; k < grp.ayahs.length; k++) {
                var a = grp.ayahs[k];
                var rawText = a.text;
                if (a.n === 1 && grp.surahNum !== 1 && grp.surahNum !== 9) {
                    if (rawText.indexOf(BISMILLAH_SIMPLE) === 0) {
                        rawText = rawText.slice(BISMILLAH_SIMPLE.length).trim();
                    } else if (rawText.indexOf(BISMILLAH_UTHMANI) === 0) {
                        rawText = rawText.slice(BISMILLAH_UTHMANI.length).trim();
                    }
                }
                var displayText = state.showTashkeel ? rawText : stripTashkeelDisplay(rawText);
                var bmClass = isAyahBookmarked(grp.surahNum, a.n) ? ' mushaf-ayah-bookmarked' : '';
                html += '<span class="mushaf-ayah' + bmClass + '" data-surah="' + grp.surahNum + '" data-sname="' + escapeHtmlSafe(grp.surahName) + '" data-ayah="' + a.n + '">'
                    + escapeHtmlSafe(displayText)
                    + ' <span class="mushaf-ayah-num" aria-label="آية ' + a.n + '">' + toArabicDigits(a.n) + '</span> '
                    + '</span>';
            }
            html += '</div>';
        }

        if (!skipAnim && lastTurnDirection) {
            body.classList.remove('mushaf-turn-next', 'mushaf-turn-prev');
            void body.offsetWidth;
            body.classList.add(lastTurnDirection === 'next' ? 'mushaf-turn-next' : 'mushaf-turn-prev');
        }
        lastTurnDirection = '';

        body.innerHTML = html;

        var prevBtn = document.getElementById('mushaf-prev-page-btn');
        var nextBtn = document.getElementById('mushaf-next-page-btn');
        if (prevBtn) {
            prevBtn.disabled = pageNum <= 1;
            prevBtn.innerHTML = '<i class="fa-solid fa-arrow-right"></i> <span>السابقة' + (pageNum > 1 ? ' (' + toArabicDigits(pageNum - 1) + ')' : '') + '</span>';
        }
        if (nextBtn) {
            nextBtn.disabled = pageNum >= TOTAL_PAGES;
            nextBtn.innerHTML = '<span>التالية' + (pageNum < TOTAL_PAGES ? ' (' + toArabicDigits(pageNum + 1) + ')' : '') + '</span> <i class="fa-solid fa-arrow-left"></i>';
        }

        if (!skipSave) {
            state.bookmarkPage = pageNum;
            state.bookmarkLabel = firstGroup.surahName + ' • ص ' + pageNum;
            saveState(true);
            renderKhatmaCard();
        }
    }

    function goNextPage(scrollToTop) {
        if (state.currentPage < TOTAL_PAGES) {
            lastTurnDirection = 'next';
            renderMushafPage(state.currentPage + 1, false);
            if (scrollToTop) {
                var frame = document.getElementById('mushaf-reader-frame');
                if (frame && !frame.classList.contains('mushaf-fullscreen')) {
                    frame.scrollIntoView({ behavior: 'smooth', block: 'start' });
                } else {
                    var body = document.getElementById('mushaf-page-body');
                    if (body) body.scrollTop = 0;
                }
            }
        }
    }

    function goPrevPage(scrollToTop) {
        if (state.currentPage > 1) {
            lastTurnDirection = 'prev';
            renderMushafPage(state.currentPage - 1, false);
            if (scrollToTop) {
                var frame = document.getElementById('mushaf-reader-frame');
                if (frame && !frame.classList.contains('mushaf-fullscreen')) {
                    frame.scrollIntoView({ behavior: 'smooth', block: 'start' });
                } else {
                    var body = document.getElementById('mushaf-page-body');
                    if (body) body.scrollTop = 0;
                }
            }
        }
    }

    function escapeHtmlSafe(str) {
        if (typeof escapeHtml === 'function') return escapeHtml(str);
        return String(str || '').replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    /* ---------------- نظام التذكير والإشعارات الحقيقي ---------------- */
    function isNativeCapacitor() {
        var cap = window.Capacitor;
        return !!(cap && ((typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) || cap.isNative === true));
    }

    function getNotifSupportState() {
        if (isNativeCapacitor() && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications) {
            return 'native';
        }
        if (!('Notification' in window)) return 'unsupported';
        return Notification.permission; // 'granted' | 'denied' | 'default'
    }

    function parseHm(timeStr, fallbackH, fallbackM) {
        var parts = String(timeStr || '').split(':');
        return {
            hour: clampInt(parts[0], 0, 23, fallbackH),
            minute: clampInt(parts[1], 0, 59, fallbackM)
        };
    }

    function logReminder(type, title, body, channel) {
        state.reminderLog.unshift({
            id: 'rl_' + Date.now(),
            type: type,
            title: title,
            body: body,
            channel: channel,
            sentAt: new Date().toISOString()
        });
        if (state.reminderLog.length > MAX_REMINDER_LOG) {
            state.reminderLog = state.reminderLog.slice(0, MAX_REMINDER_LOG);
        }
    }

    function pruneSentKeys() {
        var now = Date.now();
        var keys = Object.keys(state.sentReminderKeys || {});
        for (var i = 0; i < keys.length; i++) {
            if (now - (state.sentReminderKeys[keys[i]] || 0) > 10 * 86400000) {
                delete state.sentReminderKeys[keys[i]];
            }
        }
    }

    function showInAppReminderBanner(msg) {
        var banner = document.getElementById('mushaf-inapp-alert');
        var msgEl = document.getElementById('mushaf-inapp-alert-msg');
        if (!banner || !msgEl) {
            if (typeof showToast === 'function') showToast(msg);
            return;
        }
        msgEl.textContent = msg;
        banner.style.display = 'flex';
    }

    function dispatchReminder(dedupKey, type, title, body) {
        if (dedupKey && state.sentReminderKeys[dedupKey]) return false;

        var permState = getNotifSupportState();
        var deliveredChannel = 'in-app';

        if (permState === 'granted') {
            deliveredChannel = 'system';
            var opts = {
                body: body,
                icon: './icon-192.png',
                badge: './icon-192.png',
                tag: dedupKey || ('quran-reminder-' + type),
                renotify: false,
                dir: 'rtl',
                lang: 'ar',
                data: { url: './index.html#mushaf', section: 'mushaf' }
            };
            if ('serviceWorker' in navigator) {
                navigator.serviceWorker.ready.then(function (reg) {
                    return reg.showNotification(title, opts);
                }).catch(function () {
                    try { new Notification(title, opts); } catch (e) {}
                });
            } else {
                try { new Notification(title, opts); } catch (e) {}
            }
        } else {
            // بديل فعلي داخل التطبيق عندما لا تكون إشعارات النظام متاحة أو ممنوحة
            showInAppReminderBanner(title + ': ' + body);
        }

        if (dedupKey) {
            state.sentReminderKeys[dedupKey] = Date.now();
            pruneSentKeys();
        }
        logReminder(type, title, body, deliveredChannel);
        saveState(false);
        return true;
    }

    function checkScheduledBrowserReminders() {
        var now = new Date();
        var tk = todayKey();
        var nowMinutes = now.getHours() * 60 + now.getMinutes();
        var todayDay = now.getDay();
        var dailyWird = Math.max(1, Math.ceil(TOTAL_PAGES / state.khatmaDays));

        // 1) تذكير القراءة اليومية (وفق الأيام المختارة والوقت، بدون تكرار)
        if (state.wirdReminderEnabled) {
            var days = normalizeDays(state.wirdReminderDays);
            var isDaySelected = days.length === 0 || days.indexOf(todayDay) !== -1;
            var hm = parseHm(state.wirdReminderTime, 20, 0);
            var targetMin = hm.hour * 60 + hm.minute;
            var dailyKey = 'daily:' + tk;
            var alreadyReadToday = state.lastWirdDate === tk;

            if (isDaySelected && !alreadyReadToday && nowMinutes >= targetMin && !state.sentReminderKeys[dailyKey]) {
                dispatchReminder(
                    dailyKey,
                    'daily',
                    'تذكير ورد القرآن اليومي',
                    'حان موعد وردك اليومي (' + dailyWird + ' صفحة) — تابع القراءة من صفحة ' + (state.bookmarkPage || 1) + '.'
                );
            }
        }

        // 2) تذكير الانقطاع عن القراءة
        if (state.inactivityReminderEnabled) {
            var refDate = state.lastReadDate || state.lastWirdDate || '';
            var gap = refDate ? daysSinceDateKey(refDate) : null;
            var ih = parseHm(state.inactivityReminderTime, 19, 0);
            var inactTargetMin = ih.hour * 60 + ih.minute;
            var inactKey = 'inactive:' + tk;
            if (gap !== null && gap >= (state.inactivityDays || 2) && nowMinutes >= inactTargetMin && !state.sentReminderKeys[inactKey]) {
                dispatchReminder(
                    inactKey,
                    'inactivity',
                    'نشتاق لتلاوتك للقرآن الكريم',
                    'مضت ' + gap + ' أيام على آخر قراءة لك. خصّص دقائق قليلة اليوم وعد لصفحة ' + (state.bookmarkPage || 1) + '.'
                );
            }
        }
    }

    function updateNotificationStatusUI() {
        var badge = document.getElementById('mushaf-notif-status-badge');
        var hint = document.getElementById('mushaf-notif-hint');
        var guideBtn = document.getElementById('mushaf-notif-guide-btn');
        var perm = getNotifSupportState();
        var anyEnabled = !!(state.wirdReminderEnabled || state.inactivityReminderEnabled);

        if (badge) {
            badge.className = 'mushaf-notif-status';
            if (perm === 'native' && anyEnabled) {
                badge.textContent = 'مفعّل (إشعارات التطبيق)';
                badge.classList.add('is-on');
            } else if (perm === 'granted' && anyEnabled) {
                badge.textContent = 'مفعّل (إشعارات النظام)';
                badge.classList.add('is-on');
            } else if (perm === 'granted') {
                badge.textContent = 'الإذن ممنوح';
                badge.classList.add('is-ready');
            } else if (perm === 'denied') {
                badge.textContent = 'مرفوض — تنبيه داخل التطبيق';
                badge.classList.add('is-denied');
            } else if (perm === 'unsupported') {
                badge.textContent = 'بديل داخل التطبيق';
                badge.classList.add('is-fallback');
            } else if (anyEnabled) {
                badge.textContent = 'بديل داخل التطبيق (بانتظار الإذن)';
                badge.classList.add('is-pending');
            } else {
                badge.textContent = 'غير مفعّل';
            }
        }

        if (guideBtn) {
            guideBtn.style.display = (perm === 'denied') ? 'inline-flex' : 'none';
        }

        // مزامنة شارة الحالة وزر دليل التفعيل داخل قسم "التنبيهات"
        var alBadge = document.getElementById('alerts-notif-status-badge');
        var alGuideBtn = document.getElementById('alerts-mushaf-guide-btn');
        if (alBadge && badge) {
            alBadge.className = badge.className;
            alBadge.textContent = badge.textContent;
        }
        if (alGuideBtn) {
            alGuideBtn.style.display = (perm === 'denied') ? 'inline-flex' : 'none';
        }

        if (hint) {
            if (perm === 'denied') {
                hint.textContent = 'إذن إشعارات المتصفح مرفوض حالياً، لذلك ستعمل التذكيرات داخل التطبيق فقط حتى تفعّله من إعدادات المتصفح.';
            } else if (perm === 'unsupported') {
                hint.textContent = 'هذا المتصفح لا يدعم إشعارات الويب، وتم تفعيل نظام التذكير البديل داخل التطبيق تلقائياً.';
            } else if (perm === 'granted') {
                hint.textContent = 'إشعارات المتصفح مفعّلة فعلياً. لإشعارات التحديثات عند إغلاق التطبيق تماماً اضغط "إشعارات الخلفية".';
            } else {
                hint.textContent = 'عند تفعيل التذكير لأول مرة سيطلب المتصفح الإذن لعرض إشعارات ورد القرآن وموعد العودة للقراءة.';
            }
        }
    }

    function renderReminderDaysPicker() {
        var grid = document.getElementById('mushaf-reminder-days-grid');
        if (!grid) return;
        var selected = normalizeDays(state.wirdReminderDays);
        var html = '';
        for (var i = 0; i < WEEKDAY_LABELS.length; i++) {
            var item = WEEKDAY_LABELS[i];
            var active = selected.indexOf(item.d) !== -1;
            html += '<button type="button" class="mushaf-day-pill' + (active ? ' active' : '') + '" data-day="' + item.d + '">' + item.label + '</button>';
        }
        grid.innerHTML = html;
        var btns = grid.querySelectorAll('.mushaf-day-pill');
        for (var k = 0; k < btns.length; k++) {
            btns[k].onclick = function () {
                var d = parseInt(this.getAttribute('data-day'), 10);
                var cur = normalizeDays(state.wirdReminderDays);
                var idx = cur.indexOf(d);
                if (idx === -1) cur.push(d);
                else if (cur.length > 1) cur.splice(idx, 1);
                else {
                    if (typeof showToast === 'function') showToast('اختر يوماً واحداً على الأقل للتذكير');
                    return;
                }
                state.wirdReminderDays = cur.sort();
                saveState(false);
                renderReminderDaysPicker();
                if (state.wirdReminderEnabled) syncWirdReminderSchedule(false);
            };
        }
    }

    window.openNotificationSettingsGuide = function () {
        var modalBox = document.getElementById('app-modal-box');
        var overlay = document.getElementById('app-modal-overlay');
        if (!modalBox || !overlay) return;
        modalBox.innerHTML =
            '<div class="app-modal-header">' +
                '<h3><i class="fa-solid fa-bell-slash"></i> طريقة تفعيل الإشعارات من المتصفح</h3>' +
                '<button class="app-modal-close" onclick="closeAppModal()"><i class="fa-solid fa-xmark"></i></button>' +
            '</div>' +
            '<div class="app-modal-body" style="line-height:1.9;">' +
                '<p style="margin-top:0;">تم رفض إذن الإشعارات سابقاً، ولا يمكن للموقع طلب الإذن تلقائياً مرة أخرى. يمكنك تفعيله بسهولة عبر:</p>' +
                '<ul style="padding-right:20px;margin:10px 0;">' +
                    '<li><strong>Chrome / Edge (حاسوب وهاتف):</strong> اضغط أيقونة القفل أو الإعدادات بجانب رابط الموقع ← الإشعارات ← اختر <strong>سماح (Allow)</strong>.</li>' +
                    '<li><strong>Firefox:</strong> اضغط أيقونة القفل ← الأذونات ← إرسال الإشعارات ← أزل الحظر.</li>' +
                    '<li><strong>Safari (iPhone/iPad):</strong> أضف التطبيق للشاشة الرئيسية أولاً، ثم الإعدادات ← الإشعارات ← القرآن والسنة ← سماح.</li>' +
                '</ul>' +
                '<p style="color:var(--text-muted);font-size:0.9rem;">بعد تغيير الإعداد أعد تحميل الصفحة. وحتى ذلك الحين يعمل التذكير البديل داخل التطبيق بشكل طبيعي.</p>' +
            '</div>';
        overlay.classList.add('open');
    };

    function askPermissionWithExplanation(onDone) {
        var perm = getNotifSupportState();
        if (perm === 'granted' || perm === 'native') {
            if (onDone) onDone(perm);
            return;
        }
        if (perm === 'denied') {
            updateNotificationStatusUI();
            window.openNotificationSettingsGuide();
            if (onDone) onDone('denied');
            return;
        }
        if (perm === 'unsupported') {
            updateNotificationStatusUI();
            if (typeof showToast === 'function') showToast('المتصفح لا يدعم إشعارات الويب — تم تفعيل التذكير داخل التطبيق.');
            if (onDone) onDone('unsupported');
            return;
        }
        var modalBox = document.getElementById('app-modal-box');
        var overlay = document.getElementById('app-modal-overlay');
        if (!modalBox || !overlay) {
            Notification.requestPermission().then(function (p) {
                updateNotificationStatusUI();
                if (onDone) onDone(p);
            });
            return;
        }
        modalBox.innerHTML =
            '<div class="app-modal-header">' +
                '<h3><i class="fa-solid fa-bell"></i> تفعيل إشعارات القرآن والسنة</h3>' +
                '<button class="app-modal-close" onclick="closeAppModal()"><i class="fa-solid fa-xmark"></i></button>' +
            '</div>' +
            '<div class="app-modal-body" style="line-height:1.85;">' +
                '<p style="margin-top:0;">نطلب إذن الإشعارات فقط لإرسال:</p>' +
                '<ul style="padding-right:20px;margin:8px 0 14px;">' +
                    '<li>تذكير هادئ بموعد وردك اليومي من القرآن الكريم.</li>' +
                    '<li>تذكير لطيف عند انقطاعك عن القراءة لعدة أيام.</li>' +
                '</ul>' +
                '<p style="font-size:0.88rem;color:var(--text-muted);">يمكنك إيقاف التذكيرات أو تغيير وقتها في أي لحظة. ولن نعتبر الإشعارات مفعّلة إلا بعد موافقتك الفعلية.</p>' +
                '<div class="app-modal-actions" style="gap:8px;flex-wrap:wrap;margin-top:12px;">' +
                    '<button type="button" class="btn-primary" id="mushaf-perm-allow-btn"><i class="fa-solid fa-check"></i> السماح بالإشعارات</button>' +
                    '<button type="button" class="btn-action" id="mushaf-perm-inapp-btn">الاكتفاء بالتنبيه داخل التطبيق</button>' +
                '</div>' +
            '</div>';
        overlay.classList.add('open');

        document.getElementById('mushaf-perm-allow-btn').onclick = function () {
            if (typeof closeAppModal === 'function') closeAppModal();
            Notification.requestPermission().then(function (p) {
                updateNotificationStatusUI();
                if (p === 'denied') window.openNotificationSettingsGuide();
                if (onDone) onDone(p);
            }).catch(function () {
                updateNotificationStatusUI();
                if (onDone) onDone('denied');
            });
        };
        document.getElementById('mushaf-perm-inapp-btn').onclick = function () {
            if (typeof closeAppModal === 'function') closeAppModal();
            updateNotificationStatusUI();
            if (onDone) onDone('in-app');
        };
    }

    function syncWirdReminderSchedule(interactive) {
        var dailyWird = Math.max(1, Math.ceil(TOTAL_PAGES / state.khatmaDays));
        var hm = parseHm(state.wirdReminderTime, 20, 0);

        if (browserReminderTimer) {
            clearInterval(browserReminderTimer);
            browserReminderTimer = null;
        }

        if (isNativeCapacitor() && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications) {
            var ln = window.Capacitor.Plugins.LocalNotifications;
            if (!state.wirdReminderEnabled) {
                ln.cancel({ notifications: [{ id: WIRD_NOTIF_ID }] }).catch(function () {});
                if (interactive && typeof showToast === 'function') showToast('تم إيقاف تذكير الورد اليومي');
                updateNotificationStatusUI();
                return;
            }
            var scheduleNative = function () {
                ln.cancel({ notifications: [{ id: WIRD_NOTIF_ID }, { id: INACTIVE_NOTIF_ID }] }).catch(function () {}).finally(function () {
                    var notifs = [{
                        id: WIRD_NOTIF_ID,
                        title: 'تذكير الورد اليومي من القرآن الكريم',
                        body: 'موعد وردك اليومي (' + dailyWird + ' صفحة) — اضغط لمتابعة القراءة من صفحة ' + (state.bookmarkPage || 1),
                        schedule: { on: { hour: hm.hour, minute: hm.minute }, repeats: true, allowWhileIdle: true }
                    }];
                    if (state.inactivityReminderEnabled) {
                        var inDate = new Date(Date.now() + (state.inactivityDays || 2) * 86400000);
                        var ih = parseHm(state.inactivityReminderTime, 19, 0);
                        inDate.setHours(ih.hour, ih.minute, 0, 0);
                        notifs.push({
                            id: INACTIVE_NOTIF_ID,
                            title: 'نشتاق لتلاوتك للقرآن الكريم',
                            body: 'خصص دقائق اليوم للعودة إلى صفحة ' + (state.bookmarkPage || 1),
                            schedule: { at: inDate, allowWhileIdle: true }
                        });
                    }
                    ln.schedule({ notifications: notifs }).then(function () {
                        if (interactive && typeof showToast === 'function') {
                            showToast('تم تفعيل التذكير يومياً الساعة ' + state.wirdReminderTime);
                        }
                    }).catch(function () {
                        if (interactive && typeof showToast === 'function') showToast('تعذر جدولة التذكير على هذا الجهاز');
                    });
                });
            };

            if (interactive) {
                ln.requestPermissions().then(function (p) {
                    if (p && p.display === 'granted') scheduleNative();
                    else {
                        state.wirdReminderEnabled = false;
                        renderKhatmaCard();
                        saveState(true);
                        if (typeof showToast === 'function') showToast('يرجى السماح بالإشعارات لتفعيل التذكير');
                    }
                }).catch(function () {});
            } else {
                ln.checkPermissions().then(function (p) {
                    if (p && p.display === 'granted') scheduleNative();
                }).catch(function () {});
            }
            updateNotificationStatusUI();
            return;
        }

        // في المتصفح وتطبيق الويب التقدمي PWA
        updateNotificationStatusUI();
        var anyEnabled = !!(state.wirdReminderEnabled || state.inactivityReminderEnabled);
        if (!anyEnabled) {
            if (interactive && typeof showToast === 'function') showToast('تم إيقاف التذكيرات');
            return;
        }

        var startLoop = function () {
            checkScheduledBrowserReminders();
            browserReminderTimer = setInterval(checkScheduledBrowserReminders, 25000);
        };

        var perm = getNotifSupportState();
        if (perm === 'granted') {
            startLoop();
            if (interactive && typeof showToast === 'function') {
                showToast('تم حفظ وتفعيل التذكير (إشعارات النظام مفعّلة)');
            }
        } else if (interactive && perm === 'default') {
            askPermissionWithExplanation(function (result) {
                startLoop();
                if (result === 'granted' && typeof showToast === 'function') {
                    showToast('تم تفعيل إشعارات النظام للتذكير بنجاح');
                } else if (typeof showToast === 'function') {
                    showToast('سيعمل التذكير كبديل داخل التطبيق حتى تمنح إذن الإشعارات');
                }
            });
        } else {
            // مرفوض أو غير مدعوم: لا نعتبر إشعارات النظام مفعّلة، ونشغّل البديل داخل التطبيق
            startLoop();
            if (interactive && perm === 'denied') {
                window.openNotificationSettingsGuide();
            }
        }
    }

    function openBookmarksModal() {
        var modalBox = document.getElementById('app-modal-box');
        var overlay = document.getElementById('app-modal-overlay');
        if (!modalBox || !overlay) return;

        var listHtml = '';
        if (!state.bookmarks.length) {
            listHtml = '<div style="text-align:center;padding:24px;color:var(--text-muted);">لا توجد علامات مرجعية محفوظة بعد.<br><small>اضغط على أي آية أو زر "حفظ علامة هنا" لإضافتها.</small></div>';
        } else {
            for (var i = 0; i < state.bookmarks.length; i++) {
                var bm = state.bookmarks[i];
                var meta = escapeHtmlSafe(bm.surahName || ('صفحة ' + bm.page))
                    + (bm.ayahNum ? (' • الآية ' + toArabicDigits(bm.ayahNum)) : '')
                    + ' • صفحة ' + toArabicDigits(bm.page);
                listHtml += '<div class="mushaf-list-card">'
                    + '<div class="mushaf-list-card-main" data-bm-page="' + bm.page + '">'
                        + '<div class="mushaf-search-item-meta">' + meta + '</div>'
                        + (bm.snippet ? '<div class="mushaf-search-item-text">' + escapeHtmlSafe(bm.snippet) + '</div>' : '')
                    + '</div>'
                    + '<button type="button" class="mushaf-icon-btn" data-bm-del="' + escapeHtmlSafe(bm.id) + '" title="حذف"><i class="fa-solid fa-trash-can"></i></button>'
                    + '</div>';
            }
        }

        modalBox.innerHTML =
            '<div class="app-modal-header">' +
                '<h3><i class="fa-solid fa-bookmark"></i> المحفوظات والعلامات المرجعية (' + state.bookmarks.length + ')</h3>' +
                '<button class="app-modal-close" onclick="closeAppModal()"><i class="fa-solid fa-xmark"></i></button>' +
            '</div>' +
            '<div class="app-modal-body" style="max-height:60vh;overflow-y:auto;">' +
                '<div class="mushaf-list-card" style="margin-bottom:12px;">' +
                    '<div class="mushaf-list-card-main" data-bm-page="' + (state.bookmarkPage || 1) + '">' +
                        '<div class="mushaf-search-item-meta"><i class="fa-solid fa-clock-rotate-left"></i> آخر موضع قراءة تلقائي</div>' +
                        '<div style="font-size:0.95rem;font-weight:700;">' + escapeHtmlSafe(state.bookmarkLabel || ('صفحة ' + (state.bookmarkPage || 1))) + '</div>' +
                    '</div>' +
                '</div>' +
                listHtml +
            '</div>';
        overlay.classList.add('open');

        var goEls = modalBox.querySelectorAll('[data-bm-page]');
        for (var g = 0; g < goEls.length; g++) {
            goEls[g].onclick = function () {
                var p = parseInt(this.getAttribute('data-bm-page'), 10);
                if (typeof closeAppModal === 'function') closeAppModal();
                renderMushafPage(p, true);
            };
        }
        var delEls = modalBox.querySelectorAll('[data-bm-del]');
        for (var d = 0; d < delEls.length; d++) {
            delEls[d].onclick = function () {
                var id = this.getAttribute('data-bm-del');
                state.bookmarks = state.bookmarks.filter(function (b) { return b.id !== id; });
                saveState(false);
                updateBookmarksBadge();
                if (mushafData) renderMushafPage(state.currentPage, true, true);
                openBookmarksModal();
            };
        }
    }

    function openReminderLogModal() {
        var modalBox = document.getElementById('app-modal-box');
        var overlay = document.getElementById('app-modal-overlay');
        if (!modalBox || !overlay) return;

        var listHtml = '';
        if (!state.reminderLog.length) {
            listHtml = '<div style="text-align:center;padding:24px;color:var(--text-muted);">لا توجد تذكيرات مسجلة بعد.<br><small>يمكنك الضغط على "تجربة التذكير" للتحقق من وصوله فوراً.</small></div>';
        } else {
            for (var i = 0; i < state.reminderLog.length; i++) {
                var item = state.reminderLog[i];
                var dtStr = '';
                try {
                    dtStr = new Date(item.sentAt).toLocaleString('ar-SA', { dateStyle: 'medium', timeStyle: 'short' });
                } catch (e) {
                    dtStr = item.sentAt;
                }
                var chLabel = item.channel === 'system' ? 'إشعار نظام' : 'تنبيه داخل التطبيق';
                var typeLabel = item.type === 'inactivity' ? 'انقطاع عن القراءة' : (item.type === 'test' ? 'تجريبي' : 'ورد يومي');
                listHtml += '<div class="mushaf-log-item">'
                    + '<div class="mushaf-log-top"><strong>' + escapeHtmlSafe(item.title) + '</strong><span>' + typeLabel + ' • ' + chLabel + '</span></div>'
                    + '<div class="mushaf-log-body">' + escapeHtmlSafe(item.body) + '</div>'
                    + '<div class="mushaf-log-time">' + escapeHtmlSafe(dtStr) + '</div>'
                    + '</div>';
            }
        }

        modalBox.innerHTML =
            '<div class="app-modal-header">' +
                '<h3><i class="fa-solid fa-clock-rotate-left"></i> سجل التذكيرات (' + state.reminderLog.length + ')</h3>' +
                '<button class="app-modal-close" onclick="closeAppModal()"><i class="fa-solid fa-xmark"></i></button>' +
            '</div>' +
            '<div class="app-modal-body" style="max-height:60vh;overflow-y:auto;">' +
                listHtml +
                (state.reminderLog.length ? '<div class="app-modal-actions" style="margin-top:12px;"><button type="button" class="btn-action mushaf-btn-sm" id="mushaf-clear-log-btn"><i class="fa-solid fa-trash-can"></i> مسح السجل</button></div>' : '') +
            '</div>';
        overlay.classList.add('open');

        var clrBtn = document.getElementById('mushaf-clear-log-btn');
        if (clrBtn) {
            clrBtn.onclick = function () {
                state.reminderLog = [];
                saveState(false);
                openReminderLogModal();
            };
        }
    }

    function openKhatmDuaModal() {
        var modalBox = document.getElementById('app-modal-box');
        var overlay = document.getElementById('app-modal-overlay');
        if (!modalBox || !overlay) return;
        modalBox.innerHTML =
            '<div class="app-modal-header">' +
                '<h3><i class="fa-solid fa-hands-praying"></i> دعاء ختم القرآن الكريم</h3>' +
                '<button class="app-modal-close" onclick="closeAppModal()"><i class="fa-solid fa-xmark"></i></button>' +
            '</div>' +
            '<div class="app-modal-body" style="line-height:2.1;font-size:1.05rem;">' +
                '<p>اللَّهُمَّ ارْحَمْنِي بِالْقُرْآنِ وَاجْعَلْهُ لِي إِمَامًا وَنُورًا وَهُدًى وَرَحْمَةً، اللَّهُمَّ ذَكِّرْنِي مِنْهُ مَا نَسِيتُ وَعَلِّمْنِي مِنْهُ مَا جَهِلْتُ، وَارْزُقْنِي تِلَاوَتَهُ آنَاءَ اللَّيْلِ وَأَطْرَافَ النَّهَارِ، وَاجْعَلْهُ لِي حُجَّةً يَا رَبَّ الْعَالَمِينَ.</p>' +
                '<p style="margin-top:10px;">اللَّهُمَّ أَصْلِحْ لِي دِينِي الَّذِي هُوَ عِصْمَةُ أَمْرِي، وَأَصْلِحْ لِي دُنْيَايَ الَّتِي فِيهَا مَعَاشِي، وَأَصْلِحْ لِي آخِرَتِي الَّتِي فِيهَا مَعَادِي، وَاجْعَلِ الْحَيَاةَ زِيَادَةً لِي فِي كُلِّ خَيْرٍ، وَاجْعَلِ الْمَوْتَ رَاحَةً لِي مِنْ كُلِّ شَرٍّ.</p>' +
                '<p style="margin-top:10px;">اللَّهُمَّ اجْعَلْ خَيْرَ عُمْرِي آخِرَهُ وَخَيْرَ عَمَلِي خَوَاتِمَهُ وَخَيْرَ أَيَّامِي يَوْمَ أَلْقَاكَ فِيهِ، وَتَقَبَّلْ مِنَّا إِنَّكَ أَنْتَ السَّمِيعُ الْعَلِيمُ.</p>' +
            '</div>';
        overlay.classList.add('open');
    }

    function openAyahActionsModal(surahNum, surahName, ayahNum, ayahText) {
        var modalBox = document.getElementById('app-modal-box');
        var overlay = document.getElementById('app-modal-overlay');
        if (!modalBox || !overlay) return;

        var saved = isAyahBookmarked(surahNum, ayahNum);
        var fullRef = ayahText + ' — [' + surahName + ': ' + ayahNum + ']';
        modalBox.innerHTML =
            '<div class="app-modal-header">' +
                '<h3><i class="fa-solid fa-book-open-reader"></i> ' + escapeHtmlSafe(surahName) + ' — الآية ' + toArabicDigits(ayahNum) + '</h3>' +
                '<button class="app-modal-close" onclick="closeAppModal()"><i class="fa-solid fa-xmark"></i></button>' +
            '</div>' +
            '<div class="app-modal-body">' +
                '<div class="share-ayah-preview" style="font-family:\'Amiri\',serif;font-size:1.35rem;line-height:2.1;">' + escapeHtmlSafe(ayahText) + '</div>' +
                '<div class="app-modal-actions" style="flex-wrap:wrap;gap:8px;">' +
                    '<button type="button" class="btn-primary" id="mushaf-modal-copy"><i class="fa-solid fa-copy"></i> نسخ الآية</button>' +
                    '<button type="button" class="btn-action" id="mushaf-modal-bookmark"><i class="fa-solid fa-bookmark"></i> ' + (saved ? 'إزالة العلامة' : 'حفظ علامة') + '</button>' +
                    '<button type="button" class="btn-action" id="mushaf-modal-share"><i class="fa-solid fa-share-nodes"></i> مشاركة</button>' +
                    '<button type="button" class="btn-action" id="mushaf-modal-tafsir"><i class="fa-solid fa-book-open"></i> التفسير</button>' +
                '</div>' +
            '</div>';
        overlay.classList.add('open');

        document.getElementById('mushaf-modal-copy').onclick = function () {
            copyTextSafe(fullRef, 'تم نسخ الآية مع المرجع بنجاح');
            if (typeof closeAppModal === 'function') closeAppModal();
        };

        document.getElementById('mushaf-modal-bookmark').onclick = function () {
            addOrToggleBookmark({
                page: state.currentPage,
                surahNum: surahNum,
                surahName: surahName,
                ayahNum: ayahNum,
                snippet: ayahText.length > 90 ? ayahText.slice(0, 90) + '…' : ayahText
            });
            if (typeof closeAppModal === 'function') closeAppModal();
        };

        document.getElementById('mushaf-modal-share').onclick = function () {
            if (typeof openShareAyahModal === 'function') {
                openShareAyahModal(fullRef);
            } else {
                copyTextSafe(fullRef, 'تم نسخ الآية للمشاركة');
            }
        };

        document.getElementById('mushaf-modal-tafsir').onclick = function () {
            if (typeof closeAppModal === 'function') closeAppModal();
            if (typeof switchPage === 'function') switchPage('tafseer', null);
            var tSurah = document.getElementById('tafseer-surah-select');
            var tAyah = document.getElementById('tafseer-ayah-input');
            if (tSurah) tSurah.value = String(surahNum);
            if (tAyah) tAyah.value = String(ayahNum);
            if (typeof fetchTafseer === 'function') fetchTafseer();
        };
    }

    function toggleMushafFullscreen(forceState) {
        var frame = document.getElementById('mushaf-reader-frame');
        if (!frame) return;
        var next = (typeof forceState === 'boolean') ? forceState : !frame.classList.contains('mushaf-fullscreen');
        frame.classList.toggle('mushaf-fullscreen', next);
        document.body.style.overflow = next ? 'hidden' : '';

        var fsBtn = document.getElementById('mushaf-fullscreen-btn');
        var hdrBtn = document.getElementById('mushaf-fs-toggle-btn');
        if (fsBtn) {
            fsBtn.innerHTML = next
                ? '<i class="fa-solid fa-compress"></i> خروج من ملء الشاشة'
                : '<i class="fa-solid fa-expand"></i> شاشة كاملة';
        }
        if (hdrBtn) {
            hdrBtn.innerHTML = next ? '<i class="fa-solid fa-compress"></i>' : '<i class="fa-solid fa-expand"></i>';
            hdrBtn.title = next ? 'تصغير الشاشة' : 'ملء الشاشة';
        }

        if (next) {
            if (typeof window.pushBackGuardState === 'function') window.pushBackGuardState('mushaf-fullscreen');
            try { if (frame.requestFullscreen) frame.requestFullscreen().catch(function () {}); } catch (e) {}
        } else {
            try {
                if (document.fullscreenElement && document.exitFullscreen) {
                    document.exitFullscreen().catch(function () {});
                }
            } catch (e) {}
        }
    }
    window.exitMushafFullscreen = function () { toggleMushafFullscreen(false); };

    function searchSurahsAndAyahs(rawQuery) {
        var trimmed = String(rawQuery || '').trim();
        var normQuery = stripTashkeel(trimmed).replace(/^سوره\s+/, '');
        var numQuery = /^\d+$/.test(trimmed) ? parseInt(trimmed, 10) : null;

        var surahMatches = [];
        for (var i = 0; i < mushafData.surahs.length; i++) {
            var s = mushafData.surahs[i];
            var sClean = cleanSurahName(s.n, s.name);
            var sNorm = stripTashkeel(sClean).replace(/^سوره\s+/, '');
            if ((numQuery !== null && s.n === numQuery) ||
                (normQuery.length >= 1 && sNorm.indexOf(normQuery) !== -1)) {
                surahMatches.push({
                    surahNum: s.n,
                    name: sClean,
                    page: surahStartPage[s.n] || 1,
                    ayahCount: s.ayahs.length
                });
            }
        }

        var ayahMatches = [];
        if (normQuery.length >= 2) {
            for (var si = 0; si < mushafData.surahs.length && ayahMatches.length < 40; si++) {
                var sr = mushafData.surahs[si];
                var srClean = cleanSurahName(sr.n, sr.name);
                for (var aj = 0; aj < sr.ayahs.length && ayahMatches.length < 40; aj++) {
                    var ay = sr.ayahs[aj];
                    if (stripTashkeel(ay[1]).indexOf(normQuery) !== -1) {
                        ayahMatches.push({ surahNum: sr.n, surahName: srClean, ayahNum: ay[0], text: ay[1], page: ay[2] });
                    }
                }
            }
        }

        return {
            pageJump: (numQuery !== null && numQuery >= 1 && numQuery <= TOTAL_PAGES) ? numQuery : null,
            surahs: surahMatches,
            ayahs: ayahMatches
        };
    }

    function renderUnifiedSearchHtml(rawQuery, res) {
        var html = '';
        if (res.pageJump) {
            html += '<div class="mushaf-search-surah-grid">' +
                '<button type="button" class="mushaf-search-surah-chip" data-page="' + res.pageJump + '">' +
                '<i class="fa-solid fa-file-lines"></i> الانتقال إلى صفحة ' + res.pageJump + '</button></div>';
        }
        if (res.surahs.length) {
            html += '<div class="mushaf-search-section-label"><i class="fa-solid fa-book-open"></i> السور المطابقة (' + res.surahs.length + ')</div>' +
                '<div class="mushaf-search-surah-grid">';
            for (var i = 0; i < res.surahs.length && i < 12; i++) {
                var sm = res.surahs[i];
                html += '<button type="button" class="mushaf-search-surah-chip" data-page="' + sm.page + '">' +
                    escapeHtmlSafe(sm.name) + ' <small style="opacity:.75;">(' + sm.ayahCount + ' آية • ص ' + sm.page + ')</small>' +
                    '</button>';
            }
            html += '</div>';
        }
        if (res.ayahs.length) {
            html += '<div class="mushaf-search-section-label"><i class="fa-solid fa-align-right"></i> الآيات المطابقة (' + res.ayahs.length + (res.ayahs.length === 40 ? '+' : '') + ')</div>';
            for (var h = 0; h < res.ayahs.length; h++) {
                var item = res.ayahs[h];
                html += '<div class="mushaf-search-item" data-page="' + item.page + '">' +
                    '<div class="mushaf-search-item-meta">' + escapeHtmlSafe(item.surahName) + ' • الآية ' + item.ayahNum + ' • صفحة ' + item.page + '</div>' +
                    '<div class="mushaf-search-item-text">' + escapeHtmlSafe(item.text) + '</div>' +
                    '</div>';
            }
        }
        if (!html) {
            html = '<div style="text-align:center;padding:16px;color:var(--text-muted);">لا توجد نتائج مطابقة لـ "' + escapeHtmlSafe(rawQuery) + '"</div>';
        }
        return html;
    }

    function getCurrentSurahNum() {
        var groups = pagesIndex[state.currentPage];
        return (groups && groups[0]) ? groups[0].surahNum : 1;
    }

    function buildSurahPickerListHtml(query) {
        var trimmed = String(query || '').trim();
        var norm = stripTashkeel(trimmed).replace(/^سوره\s+/, '');
        var numQ = /^\d+$/.test(trimmed) ? parseInt(trimmed, 10) : null;
        var arQ = numQ !== null ? toArabicDigits(numQ) : '';
        var curSurah = getCurrentSurahNum();
        var html = '';
        var count = 0;

        for (var i = 0; i < mushafData.surahs.length; i++) {
            var s = mushafData.surahs[i];
            var sName = cleanSurahName(s.n, s.name);
            var sNorm = stripTashkeel(sName).replace(/^سوره\s+/, '');
            var match = !trimmed
                || (numQ !== null && s.n === numQ)
                || (arQ && toArabicDigits(s.n).indexOf(arQ) !== -1)
                || (norm && sNorm.indexOf(norm) !== -1);
            if (!match) continue;
            count++;
            var sType = s.type === 'Medinan' ? 'مدنية' : 'مكية';
            var sp = surahStartPage[s.n] || 1;
            var isCur = s.n === curSurah;
            html += '<button type="button" class="mushaf-picker-item' + (isCur ? ' is-current' : '') + '" data-page="' + sp + '">'
                + '<span class="mushaf-picker-num">' + toArabicDigits(s.n) + '</span>'
                + '<span class="mushaf-picker-info">'
                    + '<strong>' + escapeHtmlSafe(sName) + (isCur ? ' <small style="color:var(--primary,#176B63);">(الحالية)</small>' : '') + '</strong>'
                    + '<small>' + sType + ' • ' + toArabicDigits(s.ayahs.length) + ' آية</small>'
                + '</span>'
                + '<span class="mushaf-picker-page">صفحة ' + toArabicDigits(sp) + '</span>'
                + '</button>';
        }

        if (!count) {
            return '<div style="text-align:center;padding:24px;color:var(--text-muted);">لا توجد سورة مطابقة لـ "' + escapeHtmlSafe(trimmed) + '"</div>';
        }
        return html;
    }

    function bindPageJumpTargets(container) {
        if (!container) return;
        var targets = container.querySelectorAll('[data-page]');
        for (var k = 0; k < targets.length; k++) {
            targets[k].onclick = function () {
                var p = parseInt(this.getAttribute('data-page'), 10);
                if (typeof closeAppModal === 'function') closeAppModal();
                renderMushafPage(p, false);
                var sw = document.getElementById('mushaf-swipe-surface');
                if (sw) sw.scrollTop = 0;
                var pb = document.getElementById('mushaf-page-body');
                if (pb) pb.scrollTop = 0;
            };
        }
    }

    function openSurahPickerModal() {
        var modalBox = document.getElementById('app-modal-box');
        var overlay = document.getElementById('app-modal-overlay');
        if (!modalBox || !overlay || !mushafData) return;

        modalBox.innerHTML =
            '<div class="app-modal-header">' +
                '<h3><i class="fa-solid fa-book-quran"></i> اختيار السورة أو البحث في السور</h3>' +
                '<button class="app-modal-close" onclick="closeAppModal()"><i class="fa-solid fa-xmark"></i></button>' +
            '</div>' +
            '<div class="app-modal-body">' +
                '<div class="mushaf-search-wrap" style="margin-bottom:12px;">' +
                    '<input type="text" id="mushaf-surah-picker-input" class="select-custom" placeholder="ابحث باسم السورة أو رقمها (مثال: يس، 36)..." />' +
                    '<button type="button" class="mushaf-icon-btn" id="mushaf-surah-picker-clear" title="مسح" style="display:none;"><i class="fa-solid fa-xmark"></i></button>' +
                '</div>' +
                '<div class="mushaf-picker-list" id="mushaf-surah-picker-list"></div>' +
            '</div>';
        overlay.classList.add('open');

        var pInput = document.getElementById('mushaf-surah-picker-input');
        var pClear = document.getElementById('mushaf-surah-picker-clear');
        var pList = document.getElementById('mushaf-surah-picker-list');

        var renderList = function () {
            var q = (pInput.value || '').trim();
            if (pClear) pClear.style.display = q ? 'inline-flex' : 'none';
            pList.innerHTML = buildSurahPickerListHtml(q);
            bindPageJumpTargets(pList);
        };
        renderList();

        pInput.addEventListener('input', renderList);
        if (pClear) pClear.onclick = function () { pInput.value = ''; renderList(); pInput.focus(); };

        setTimeout(function () {
            var curEl = pList.querySelector('.is-current');
            if (curEl && curEl.scrollIntoView) curEl.scrollIntoView({ block: 'center' });
        }, 80);
    }

    function openQuickSearchModal(defaultTab) {
        var modalBox = document.getElementById('app-modal-box');
        var overlay = document.getElementById('app-modal-overlay');
        if (!modalBox || !overlay || !mushafData) return;

        var activeTab = defaultTab === 'ayahs' ? 'ayahs' : 'surahs';
        modalBox.innerHTML =
            '<div class="app-modal-header">' +
                '<h3><i class="fa-solid fa-magnifying-glass"></i> البحث في السور والآيات</h3>' +
                '<button class="app-modal-close" onclick="closeAppModal()"><i class="fa-solid fa-xmark"></i></button>' +
            '</div>' +
            '<div class="app-modal-body">' +
                '<div class="mushaf-modal-tabs" role="tablist">' +
                    '<button type="button" class="mushaf-modal-tab' + (activeTab === 'surahs' ? ' active' : '') + '" id="mushaf-qs-tab-surahs"><i class="fa-solid fa-book-quran"></i> السور (114)</button>' +
                    '<button type="button" class="mushaf-modal-tab' + (activeTab === 'ayahs' ? ' active' : '') + '" id="mushaf-qs-tab-ayahs"><i class="fa-solid fa-align-right"></i> الآيات والصفحات</button>' +
                '</div>' +
                '<div class="mushaf-search-wrap" style="margin-bottom:12px;">' +
                    '<input type="text" id="mushaf-modal-search-input" class="select-custom" placeholder="' + (activeTab === 'surahs' ? 'ابحث باسم السورة أو رقمها...' : 'اكتب كلمة من الآية أو رقم الصفحة...') + '" />' +
                    '<button type="button" class="btn-primary mushaf-btn-sm" id="mushaf-modal-search-btn"><i class="fa-solid fa-magnifying-glass"></i></button>' +
                '</div>' +
                '<div id="mushaf-modal-search-results" class="mushaf-picker-list"></div>' +
            '</div>';
        overlay.classList.add('open');

        var mInput = document.getElementById('mushaf-modal-search-input');
        var mResults = document.getElementById('mushaf-modal-search-results');
        var mBtn = document.getElementById('mushaf-modal-search-btn');
        var tSurahs = document.getElementById('mushaf-qs-tab-surahs');
        var tAyahs = document.getElementById('mushaf-qs-tab-ayahs');

        var execModalSearch = function () {
            var q = (mInput.value || '').trim();
            if (activeTab === 'surahs') {
                mResults.innerHTML = buildSurahPickerListHtml(q);
                bindPageJumpTargets(mResults);
                return;
            }
            if (!q) {
                mResults.innerHTML = '<div style="text-align:center;padding:20px;color:var(--text-muted);">اكتب كلمة للبحث في الآيات أو رقم صفحة للانتقال إليها</div>';
                return;
            }
            var res = searchSurahsAndAyahs(q);
            mResults.innerHTML = renderUnifiedSearchHtml(q, res);
            bindPageJumpTargets(mResults);
        };

        tSurahs.onclick = function () {
            activeTab = 'surahs';
            tSurahs.classList.add('active');
            tAyahs.classList.remove('active');
            mInput.placeholder = 'ابحث باسم السورة أو رقمها...';
            execModalSearch();
        };
        tAyahs.onclick = function () {
            activeTab = 'ayahs';
            tAyahs.classList.add('active');
            tSurahs.classList.remove('active');
            mInput.placeholder = 'اكتب كلمة من الآية أو رقم الصفحة...';
            execModalSearch();
        };

        mBtn.onclick = execModalSearch;
        var modalTimer = null;
        mInput.addEventListener('input', function () {
            clearTimeout(modalTimer);
            modalTimer = setTimeout(execModalSearch, 160);
        });
        execModalSearch();
        setTimeout(function () { mInput.focus(); }, 100);
    }

    function runOfflineSearch() {
        var input = document.getElementById('mushaf-search-input');
        var box = document.getElementById('mushaf-search-results');
        if (!input || !box || !mushafData) return;

        var rawQuery = (input.value || '').trim();
        if (!rawQuery) { box.style.display = 'none'; return; }

        var res = searchSurahsAndAyahs(rawQuery);
        box.innerHTML = '<div class="mushaf-search-header"><span>نتائج البحث</span>' +
            '<button type="button" class="mushaf-icon-btn" id="mushaf-close-search">إغلاق</button></div>' +
            renderUnifiedSearchHtml(rawQuery, res);
        box.style.display = 'block';

        document.getElementById('mushaf-close-search').onclick = function () { box.style.display = 'none'; };
        var targets = box.querySelectorAll('[data-page]');
        for (var x = 0; x < targets.length; x++) {
            targets[x].onclick = function () {
                var p = parseInt(this.getAttribute('data-page'), 10);
                box.style.display = 'none';
                renderMushafPage(p, false);
                switchMushafMainTab('read');
            };
        }
    }

    function bindEvents() {
        var surahSel = document.getElementById('mushaf-surah-select');
        if (surahSel) {
            surahSel.addEventListener('change', function () {
                var sNum = parseInt(this.value, 10);
                if (surahStartPage[sNum]) renderMushafPage(surahStartPage[sNum], false);
            });
        }

        var juzSel = document.getElementById('mushaf-juz-select');
        if (juzSel) {
            juzSel.addEventListener('change', function () {
                var jNum = parseInt(this.value, 10);
                if (juzStartPage[jNum]) renderMushafPage(juzStartPage[jNum], false);
            });
        }

        var hizbSel = document.getElementById('mushaf-hizb-select');
        if (hizbSel) {
            hizbSel.addEventListener('change', function () {
                var hNum = clampInt(this.value, 1, 60, 1);
                renderMushafPage(HIZB_START_PAGES[hNum - 1] || 1, false);
            });
        }

        var pageInput = document.getElementById('mushaf-page-input');
        if (pageInput) {
            pageInput.addEventListener('change', function () {
                renderMushafPage(this.value, false);
            });
        }

        var prevBtn = document.getElementById('mushaf-prev-page-btn');
        if (prevBtn) prevBtn.addEventListener('click', function () { goPrevPage(true); });

        var nextBtn = document.getElementById('mushaf-next-page-btn');
        if (nextBtn) nextBtn.addEventListener('click', function () { goNextPage(true); });

        // دعم الأسهم من لوحة المفاتيح للتنقل بين الصفحات في المصحف
        document.addEventListener('keydown', function (e) {
            var mushafSec = document.getElementById('page-mushaf');
            if (!mushafSec || !mushafSec.classList.contains('active-page')) return;
            var tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
            if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
            if (e.key === 'ArrowLeft') goNextPage(true);
            else if (e.key === 'ArrowRight') goPrevPage(true);
            else if (e.key === 'Escape') toggleMushafFullscreen(false);
        });

        // دعم السحب بالإصبع أو الفأرة (Pointer Events) للتنقل بين صفحات المصحف:
        // سحب من اليمين إلى اليسار (dx < 0) => الصفحة التالية
        // سحب من اليسار إلى اليمين (dx > 0) => الصفحة السابقة
        var swipeSurface = document.getElementById('mushaf-swipe-surface') || document.getElementById('mushaf-reader-frame');
        var swipeBodyEl = document.getElementById('mushaf-page-body');
        var justSwiped = false;
        if (swipeSurface && swipeBodyEl) {
            var pActive = false;
            var pId = null;
            var pStartX = 0, pStartY = 0, pStartTime = 0;
            var pLockedAxis = ''; // 'x' | 'y' | ''
            var pLastDx = 0;

            var resetDragTransform = function (animated) {
                swipeBodyEl.style.transition = animated ? 'transform 0.22s ease, opacity 0.22s ease' : '';
                swipeBodyEl.style.transform = '';
                swipeBodyEl.style.opacity = '';
                swipeSurface.classList.remove('is-swiping');
            };

            swipeSurface.addEventListener('pointerdown', function (e) {
                if (e.pointerType === 'mouse' && e.button !== 0) return;
                if (e.target && e.target.closest && e.target.closest('button, input, select, a, .mushaf-page-header, .mushaf-page-footer')) return;
                var sel = window.getSelection ? String(window.getSelection()) : '';
                if (sel && sel.trim().length > 0) return;

                pActive = true;
                pId = e.pointerId;
                pStartX = e.clientX;
                pStartY = e.clientY;
                pStartTime = Date.now();
                pLockedAxis = '';
                pLastDx = 0;
            });

            swipeSurface.addEventListener('pointermove', function (e) {
                if (!pActive || e.pointerId !== pId) return;
                var dx = e.clientX - pStartX;
                var dy = e.clientY - pStartY;

                if (!pLockedAxis) {
                    if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
                    if (Math.abs(dx) > Math.abs(dy) * 1.35) {
                        pLockedAxis = 'x';
                        swipeSurface.classList.add('is-swiping');
                        try { swipeSurface.setPointerCapture(e.pointerId); } catch (err) {}
                    } else {
                        pLockedAxis = 'y';
                        pActive = false;
                        return;
                    }
                }

                if (pLockedAxis === 'x') {
                    pLastDx = dx;
                    var atStart = state.currentPage <= 1 && dx > 0;
                    var atEnd = state.currentPage >= TOTAL_PAGES && dx < 0;
                    var factor = (atStart || atEnd) ? 0.14 : 0.38;
                    var shift = Math.max(-130, Math.min(130, dx * factor));
                    swipeBodyEl.style.transition = 'none';
                    swipeBodyEl.style.transform = 'translateX(' + shift + 'px)';
                    swipeBodyEl.style.opacity = String(Math.max(0.68, 1 - Math.abs(shift) / 360));
                }
            });

            var endPointerSwipe = function (e) {
                if (!pActive || (e && e.pointerId !== pId)) return;
                var dx = pLastDx;
                var dt = Date.now() - pStartTime;
                var wasHoriz = pLockedAxis === 'x';
                pActive = false;
                pLockedAxis = '';
                pId = null;

                if (!wasHoriz) {
                    resetDragTransform(false);
                    return;
                }

                var thresholdMet = Math.abs(dx) > 55 || (Math.abs(dx) > 34 && dt < 280);
                if (thresholdMet) {
                    justSwiped = true;
                    setTimeout(function () { justSwiped = false; }, 160);

                    if (dx < 0 && state.currentPage < TOTAL_PAGES) {
                        // سحب من اليمين إلى اليسار => الصفحة التالية
                        resetDragTransform(false);
                        goNextPage(false);
                        return;
                    }
                    if (dx > 0 && state.currentPage > 1) {
                        // سحب من اليسار إلى اليمين => الصفحة السابقة
                        resetDragTransform(false);
                        goPrevPage(false);
                        return;
                    }
                }
                resetDragTransform(true);
            };

            swipeSurface.addEventListener('pointerup', endPointerSwipe);
            swipeSurface.addEventListener('pointercancel', endPointerSwipe);
            swipeSurface.addEventListener('pointerleave', function (e) {
                if (pActive && e.pointerType === 'mouse' && pLockedAxis === 'x') {
                    endPointerSwipe(e);
                }
            });

            // بديل لأجهزة أندرويد القديمة (WebView دون دعم PointerEvent)
            if (!window.PointerEvent) {
                var tStartX = 0, tStartY = 0, tStartTime = 0;
                swipeSurface.addEventListener('touchstart', function (e) {
                    if (!e.touches || e.touches.length !== 1) return;
                    if (e.target && e.target.closest && e.target.closest('button, input, select, a, .mushaf-page-header, .mushaf-page-footer')) return;
                    tStartX = e.touches[0].clientX;
                    tStartY = e.touches[0].clientY;
                    tStartTime = Date.now();
                }, { passive: true });
                swipeSurface.addEventListener('touchend', function (e) {
                    if (!e.changedTouches || e.changedTouches.length !== 1) return;
                    var dx = e.changedTouches[0].clientX - tStartX;
                    var dy = e.changedTouches[0].clientY - tStartY;
                    var dt = Date.now() - tStartTime;
                    if (dt < 700 && Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.35) {
                        justSwiped = true;
                        setTimeout(function () { justSwiped = false; }, 160);
                        if (dx < 0 && state.currentPage < TOTAL_PAGES) goNextPage(false);
                        else if (dx > 0 && state.currentPage > 1) goPrevPage(false);
                    }
                }, { passive: true });
            }
        }

        var markBtn = document.getElementById('mushaf-mark-page-btn');
        if (markBtn) {
            markBtn.addEventListener('click', function () {
                var groups = pagesIndex[state.currentPage];
                var sName = (groups && groups[0]) ? groups[0].surahName : '';
                var sNum = (groups && groups[0]) ? groups[0].surahNum : 1;
                state.bookmarkPage = state.currentPage;
                state.bookmarkLabel = (sName ? (sName + ' • ') : '') + 'صفحة ' + state.currentPage;
                addOrToggleBookmark({
                    page: state.currentPage,
                    surahNum: sNum,
                    surahName: sName,
                    ayahNum: 0,
                    snippet: 'علامة صفحة كاملة'
                });
                saveState(true);
                renderKhatmaCard();
            });
        }

        var gotoBmBtn = document.getElementById('mushaf-goto-bookmark-btn');
        if (gotoBmBtn) gotoBmBtn.addEventListener('click', function () { renderMushafPage(state.bookmarkPage || 1, true); });

        var bmListBtn = document.getElementById('mushaf-bookmarks-list-btn');
        if (bmListBtn) bmListBtn.addEventListener('click', openBookmarksModal);

        var fsBmBtn = document.getElementById('mushaf-fs-bookmarks-btn');
        if (fsBmBtn) fsBmBtn.addEventListener('click', openBookmarksModal);

        var tashBtn = document.getElementById('mushaf-tashkeel-btn');
        if (tashBtn) {
            tashBtn.addEventListener('click', function () {
                state.showTashkeel = !state.showTashkeel;
                applyReadingPreferences();
                saveState(false);
                if (mushafData) renderMushafPage(state.currentPage, true, true);
            });
        }

        var daysSel = document.getElementById('khatma-days-select');
        if (daysSel) {
            daysSel.addEventListener('change', function () {
                state.khatmaDays = clampInt(this.value, 1, 365, 30);
                saveState(true);
                renderKhatmaCard();
                if (state.wirdReminderEnabled) syncWirdReminderSchedule(false);
            });
        }

        var completeWirdBtn = document.getElementById('khatma-complete-wird-btn');
        if (completeWirdBtn) {
            completeWirdBtn.addEventListener('click', function () {
                var dailyWird = Math.max(1, Math.ceil(TOTAL_PAGES / state.khatmaDays));
                var nextTarget = Math.min(TOTAL_PAGES, Math.max(state.readPages, state.currentPage) + dailyWird);
                state.readPages = nextTarget;
                state.bookmarkPage = nextTarget;

                var tk = todayKey();
                state.lastReadDate = tk;
                if (state.lastWirdDate !== tk) {
                    state.streakDays = (state.lastWirdDate === yesterdayKey()) ? ((state.streakDays || 0) + 1) : 1;
                    state.lastWirdDate = tk;
                }

                var groups = pagesIndex[nextTarget];
                var sName = (groups && groups[0]) ? groups[0].surahName : '';
                state.bookmarkLabel = (sName ? (sName + ' • ') : '') + 'صفحة ' + nextTarget;
                renderMushafPage(nextTarget, true);
                saveState(true);
                renderKhatmaCard();
                if (typeof showToast === 'function') {
                    showToast(nextTarget >= TOTAL_PAGES ? 'ما شاء الله! أتممت الختمة المباركة' : ('تم تسجيل ورد اليوم — وصلت إلى صفحة ' + nextTarget));
                }
            });
        }

        var duaBtn = document.getElementById('khatma-dua-btn');
        if (duaBtn) duaBtn.addEventListener('click', openKhatmDuaModal);

        var resetBtn = document.getElementById('khatma-reset-btn');
        if (resetBtn) {
            resetBtn.addEventListener('click', function () {
                state.readPages = 0;
                state.currentPage = 1;
                state.bookmarkPage = 1;
                state.bookmarkLabel = 'صفحة 1';
                renderMushafPage(1, true);
                saveState(true);
                renderKhatmaCard();
                if (typeof showToast === 'function') showToast('تم بدء ختمة جديدة من الصفحة الأولى');
            });
        }

        // إعدادات التذكير
        var remSettingsBtn = document.getElementById('mushaf-reminder-settings-btn');
        var remPanel = document.getElementById('mushaf-reminder-panel');
        if (remSettingsBtn && remPanel) {
            remSettingsBtn.addEventListener('click', function () {
                var open = remPanel.style.display === 'none';
                remPanel.style.display = open ? 'block' : 'none';
                if (open) { renderReminderDaysPicker(); updateNotificationStatusUI(); }
            });
        }

        var remLogBtn = document.getElementById('mushaf-reminder-log-btn');
        if (remLogBtn) remLogBtn.addEventListener('click', openReminderLogModal);

        var remToggle = document.getElementById('khatma-reminder-toggle');
        if (remToggle) {
            remToggle.addEventListener('change', function () {
                state.wirdReminderEnabled = !!this.checked;
                saveState(true);
                syncWirdReminderSchedule(true);
            });
        }

        var remTime = document.getElementById('khatma-reminder-time');
        if (remTime) {
            remTime.addEventListener('change', function () {
                if (/^\d{2}:\d{2}$/.test(this.value || '')) {
                    state.wirdReminderTime = this.value;
                    saveState(true);
                    if (state.wirdReminderEnabled) syncWirdReminderSchedule(true);
                }
            });
        }

        var inactToggle = document.getElementById('mushaf-inactivity-toggle');
        if (inactToggle) {
            inactToggle.addEventListener('change', function () {
                state.inactivityReminderEnabled = !!this.checked;
                saveState(false);
                syncWirdReminderSchedule(true);
            });
        }

        var inactDays = document.getElementById('mushaf-inactivity-days');
        if (inactDays) {
            inactDays.addEventListener('change', function () {
                state.inactivityDays = clampInt(this.value, 1, 30, 2);
                saveState(false);
                if (state.inactivityReminderEnabled) syncWirdReminderSchedule(false);
            });
        }

        var inactTime = document.getElementById('mushaf-inactivity-time');
        if (inactTime) {
            inactTime.addEventListener('change', function () {
                if (/^\d{2}:\d{2}$/.test(this.value || '')) {
                    state.inactivityReminderTime = this.value;
                    saveState(false);
                    if (state.inactivityReminderEnabled) syncWirdReminderSchedule(false);
                }
            });
        }

        var guideBtn = document.getElementById('mushaf-notif-guide-btn');
        if (guideBtn) guideBtn.addEventListener('click', window.openNotificationSettingsGuide);

        var statusBadge = document.getElementById('mushaf-notif-status-badge');
        if (statusBadge) {
            statusBadge.addEventListener('click', function () {
                if (getNotifSupportState() === 'denied') window.openNotificationSettingsGuide();
            });
        }

        var pushBtn = document.getElementById('mushaf-push-enable-btn');
        if (pushBtn) {
            pushBtn.addEventListener('click', function () {
                if (typeof subscribeToPushNotifications === 'function') {
                    askPermissionWithExplanation(function (perm) {
                        if (perm === 'granted') {
                            subscribeToPushNotifications().then(function () { updateNotificationStatusUI(); });
                        }
                    });
                } else if (typeof showToast === 'function') {
                    showToast('إشعارات الخلفية غير متاحة حالياً');
                }
            });
        }

        var testBtn = document.getElementById('mushaf-reminder-test-btn');
        if (testBtn) {
            testBtn.addEventListener('click', function () {
                dispatchReminder(
                    '',
                    'test',
                    'تذكير تجريبي — المصحف الشريف',
                    'هذا إشعار تجريبي للتحقق من عمل تذكيرات القراءة بنجاح.'
                );
                if (typeof showToast === 'function') showToast('تم إرسال التذكير التجريبي وتسجيله في السجل');
            });
        }

        // ربط عناصر تذكير المصحف والختمة داخل قسم "التنبيهات"
        var alDailyToggle = document.getElementById('alerts-mushaf-daily-toggle');
        if (alDailyToggle) {
            alDailyToggle.addEventListener('change', function () {
                state.wirdReminderEnabled = !!this.checked;
                saveState(true);
                renderKhatmaCard();
                syncWirdReminderSchedule(true);
            });
        }
        var alDailyTime = document.getElementById('alerts-mushaf-daily-time');
        if (alDailyTime) {
            alDailyTime.addEventListener('change', function () {
                if (/^\d{2}:\d{2}$/.test(this.value || '')) {
                    state.wirdReminderTime = this.value;
                    saveState(true);
                    renderKhatmaCard();
                    if (state.wirdReminderEnabled) syncWirdReminderSchedule(true);
                }
            });
        }
        var alInactToggle = document.getElementById('alerts-mushaf-inact-toggle');
        if (alInactToggle) {
            alInactToggle.addEventListener('change', function () {
                state.inactivityReminderEnabled = !!this.checked;
                saveState(false);
                renderKhatmaCard();
                syncWirdReminderSchedule(true);
            });
        }
        var alTestBtn = document.getElementById('alerts-mushaf-test-btn');
        if (alTestBtn) {
            alTestBtn.addEventListener('click', function () {
                dispatchReminder(
                    '',
                    'test',
                    'تذكير تجريبي — المصحف الشريف',
                    'هذا إشعار تجريبي للتحقق من عمل تذكيرات القراءة من قسم التنبيهات.'
                );
                if (typeof showToast === 'function') showToast('تم إرسال التذكير التجريبي وتسجيله في السجل');
            });
        }
        var alLogBtn = document.getElementById('alerts-mushaf-log-btn');
        if (alLogBtn) alLogBtn.addEventListener('click', openReminderLogModal);
        var alGuideBtn = document.getElementById('alerts-mushaf-guide-btn');
        if (alGuideBtn) alGuideBtn.addEventListener('click', window.openNotificationSettingsGuide);
        var alBadgeClick = document.getElementById('alerts-notif-status-badge');
        if (alBadgeClick) {
            alBadgeClick.addEventListener('click', function () {
                if (getNotifSupportState() === 'denied') window.openNotificationSettingsGuide();
            });
        }

        var inAppGo = document.getElementById('mushaf-inapp-go-btn');
        if (inAppGo) {
            inAppGo.addEventListener('click', function () {
                var banner = document.getElementById('mushaf-inapp-alert');
                if (banner) banner.style.display = 'none';
                var frame = document.getElementById('mushaf-reader-frame');
                if (frame) frame.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
        }
        var inAppClose = document.getElementById('mushaf-inapp-close-btn');
        if (inAppClose) {
            inAppClose.addEventListener('click', function () {
                var banner = document.getElementById('mushaf-inapp-alert');
                if (banner) banner.style.display = 'none';
            });
        }

        var decBtn = document.getElementById('mushaf-font-dec');
        if (decBtn) {
            decBtn.addEventListener('click', function () {
                state.fontSize = clampInt(state.fontSize - 2, 18, 44, 26);
                applyReadingPreferences();
                saveState(true);
            });
        }

        var incBtn = document.getElementById('mushaf-font-inc');
        if (incBtn) {
            incBtn.addEventListener('click', function () {
                state.fontSize = clampInt(state.fontSize + 2, 18, 44, 26);
                applyReadingPreferences();
                saveState(true);
            });
        }

        var fontSel = document.getElementById('mushaf-font-select');
        if (fontSel) {
            fontSel.addEventListener('change', function () {
                state.fontFamily = this.value || 'Amiri';
                applyReadingPreferences();
                saveState(true);
            });
        }

        // تبويبات الفهرس والبحث المنفصل لكل خيار (السور / الأجزاء / الآيات)
        var tabSurahs = document.getElementById('mushaf-tab-surahs');
        var tabJuz = document.getElementById('mushaf-tab-juz');
        var tabAyah = document.getElementById('mushaf-tab-ayah-search');
        var tabToggle = document.getElementById('mushaf-tab-toggle-grid');
        var toggleLabel = document.getElementById('mushaf-index-toggle-label');
        var gridWrap = document.getElementById('mushaf-index-grid-wrap');
        var surahsGridEl = document.getElementById('mushaf-surahs-grid');
        var juzGridEl = document.getElementById('mushaf-juz-grid');
        var scopeSurahs = document.getElementById('mushaf-scope-surahs');
        var scopeJuz = document.getElementById('mushaf-scope-juz');
        var scopeAyah = document.getElementById('mushaf-scope-ayah');
        var chevron = document.getElementById('mushaf-index-chevron');

        var setGridOpen = function (open) {
            if (!gridWrap) return;
            gridWrap.style.display = open ? 'block' : 'none';
            if (chevron) chevron.className = open ? 'fa-solid fa-chevron-up' : 'fa-solid fa-chevron-down';
            if (toggleLabel) toggleLabel.textContent = open ? 'إخفاء القائمة' : 'عرض القائمة';
        };
        var setActiveTab = function (name) {
            if (tabSurahs) tabSurahs.classList.toggle('active', name === 'surahs');
            if (tabJuz) tabJuz.classList.toggle('active', name === 'juz');
            if (tabAyah) tabAyah.classList.toggle('active', name === 'ayah');
            if (scopeSurahs) scopeSurahs.style.display = name === 'surahs' ? 'block' : 'none';
            if (scopeJuz) scopeJuz.style.display = name === 'juz' ? 'block' : 'none';
            if (scopeAyah) scopeAyah.style.display = name === 'ayah' ? 'block' : 'none';
            if (tabToggle) tabToggle.style.display = name === 'ayah' ? 'none' : 'inline-flex';
            if (name === 'surahs') {
                if (surahsGridEl) surahsGridEl.style.display = 'grid';
                if (juzGridEl) juzGridEl.style.display = 'none';
                setGridOpen(true);
            } else if (name === 'juz') {
                if (juzGridEl) juzGridEl.style.display = 'grid';
                if (surahsGridEl) surahsGridEl.style.display = 'none';
                setGridOpen(true);
            } else {
                setGridOpen(false);
            }
        };
        if (tabSurahs) tabSurahs.addEventListener('click', function () { setActiveTab('surahs'); });
        if (tabJuz) tabJuz.addEventListener('click', function () { setActiveTab('juz'); });
        if (tabAyah) tabAyah.addEventListener('click', function () { setActiveTab('ayah'); });
        if (tabToggle && gridWrap) {
            tabToggle.addEventListener('click', function () {
                setGridOpen(gridWrap.style.display === 'none');
            });
        }

        // فلترة مباشرة لقائمة السور (بحث مستقل في السور فقط)
        var sSearchInp = document.getElementById('mushaf-search-surah-input');
        var sSearchClr = document.getElementById('mushaf-clear-surah-search');
        var filterSurahsGrid = function () {
            if (!sSearchInp || !surahsGridEl) return;
            var raw = (sSearchInp.value || '').trim();
            if (sSearchClr) sSearchClr.style.display = raw ? 'inline-flex' : 'none';
            if (raw) setActiveTab('surahs');
            var norm = stripTashkeel(raw).replace(/^سوره\s+/, '');
            var items = surahsGridEl.querySelectorAll('.mushaf-dir-item');
            for (var i = 0; i < items.length; i++) {
                var txt = stripTashkeel(items[i].textContent || '');
                items[i].style.display = (!raw || txt.indexOf(norm) !== -1 || (items[i].textContent || '').indexOf(raw) !== -1) ? 'flex' : 'none';
            }
        };
        if (sSearchInp) sSearchInp.addEventListener('input', filterSurahsGrid);
        if (sSearchClr && sSearchInp) {
            sSearchClr.addEventListener('click', function () { sSearchInp.value = ''; filterSurahsGrid(); });
        }

        // فلترة مباشرة لقائمة الأجزاء (بحث مستقل في الأجزاء فقط)
        var jSearchInp = document.getElementById('mushaf-search-juz-input');
        var jSearchClr = document.getElementById('mushaf-clear-juz-search');
        var filterJuzGrid = function () {
            if (!jSearchInp || !juzGridEl) return;
            var raw = (jSearchInp.value || '').trim();
            if (jSearchClr) jSearchClr.style.display = raw ? 'inline-flex' : 'none';
            if (raw) setActiveTab('juz');
            var norm = stripTashkeel(raw);
            var arNum = /^\d+$/.test(raw) ? toArabicDigits(raw) : '';
            var items = juzGridEl.querySelectorAll('.mushaf-dir-item');
            for (var i = 0; i < items.length; i++) {
                var rawTxt = items[i].textContent || '';
                var txt = stripTashkeel(rawTxt);
                var show = !raw || txt.indexOf(norm) !== -1 || (arNum && rawTxt.indexOf(arNum) !== -1);
                items[i].style.display = show ? 'flex' : 'none';
            }
        };
        if (jSearchInp) jSearchInp.addEventListener('input', filterJuzGrid);
        if (jSearchClr && jSearchInp) {
            jSearchClr.addEventListener('click', function () { jSearchInp.value = ''; filterJuzGrid(); });
        }

        // قائمة المظهر المنسدلة (مثل قائمة المظهر في أعلى التطبيق)
        var themeDropdown = document.getElementById('mushaf-theme-dropdown');
        var themeTrigger = document.getElementById('mushaf-theme-trigger-btn');
        var themeMenu = document.getElementById('mushaf-theme-menu');
        var closeThemeMenu = function () {
            if (themeMenu) themeMenu.classList.remove('open');
            if (themeTrigger) themeTrigger.setAttribute('aria-expanded', 'false');
        };
        if (themeTrigger && themeMenu) {
            themeTrigger.addEventListener('click', function (e) {
                e.stopPropagation();
                var willOpen = !themeMenu.classList.contains('open');
                themeMenu.classList.toggle('open', willOpen);
                themeTrigger.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
            });
            document.addEventListener('click', function (e) {
                if (themeDropdown && !themeDropdown.contains(e.target)) closeThemeMenu();
            });
        }
        var swatchBtns = document.querySelectorAll('#mushaf-theme-swatches .mushaf-swatch-btn');
        for (var swIdx = 0; swIdx < swatchBtns.length; swIdx++) {
            swatchBtns[swIdx].addEventListener('click', function () {
                state.readingTheme = this.getAttribute('data-mtheme') || 'mist';
                applyReadingPreferences();
                saveState(true);
                closeThemeMenu();
            });
        }

        var searchBtn = document.getElementById('mushaf-search-btn');
        if (searchBtn) searchBtn.addEventListener('click', runOfflineSearch);
        var searchInput = document.getElementById('mushaf-search-input');
        if (searchInput) {
            var inlineTimer = null;
            searchInput.addEventListener('input', function () {
                clearTimeout(inlineTimer);
                inlineTimer = setTimeout(runOfflineSearch, 220);
            });
            searchInput.addEventListener('keyup', function (e) {
                if (e.key === 'Enter') runOfflineSearch();
            });
        }

        var fsBtn = document.getElementById('mushaf-fullscreen-btn');
        if (fsBtn) fsBtn.addEventListener('click', function () { toggleMushafFullscreen(); });

        var hdrFsBtn = document.getElementById('mushaf-fs-toggle-btn');
        if (hdrFsBtn) hdrFsBtn.addEventListener('click', function () { toggleMushafFullscreen(); });

        var hdrSearchBtn = document.getElementById('mushaf-fs-search-btn');
        if (hdrSearchBtn) hdrSearchBtn.addEventListener('click', function () { openQuickSearchModal('surahs'); });

        var hdrSurahBtn = document.getElementById('mushaf-header-surah');
        if (hdrSurahBtn) hdrSurahBtn.addEventListener('click', openSurahPickerModal);

        document.addEventListener('fullscreenchange', function () {
            if (!document.fullscreenElement) {
                var frame = document.getElementById('mushaf-reader-frame');
                if (frame && frame.classList.contains('mushaf-fullscreen')) {
                    toggleMushafFullscreen(false);
                }
            }
        });

        var pageBody = document.getElementById('mushaf-page-body');
        if (pageBody) {
            pageBody.addEventListener('click', function (e) {
                if (justSwiped) return;
                var sel = window.getSelection ? String(window.getSelection()) : '';
                if (sel && sel.trim().length > 0) return;
                var target = e.target;
                while (target && target !== pageBody && !target.classList.contains('mushaf-ayah')) {
                    target = target.parentNode;
                }
                if (!target || target === pageBody) return;
                var sNum = parseInt(target.getAttribute('data-surah'), 10);
                var sName = target.getAttribute('data-sname') || '';
                var aNum = parseInt(target.getAttribute('data-ayah'), 10);
                var rawText = '';
                if (mushafData && mushafData.surahs && mushafData.surahs[sNum - 1]) {
                    var ayahs = mushafData.surahs[sNum - 1].ayahs;
                    for (var idx = 0; idx < ayahs.length; idx++) {
                        if (ayahs[idx][0] === aNum) { rawText = ayahs[idx][1]; break; }
                    }
                }
                openAyahActionsModal(sNum, sName, aNum, rawText);
            });
        }

        // استقبال رسالة فتح قسم المصحف عند الضغط على إشعار تذكير من Service Worker
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.addEventListener('message', function (event) {
                if (event.data && event.data.type === 'open-section' && event.data.section === 'mushaf') {
                    if (typeof switchPage === 'function') switchPage('mushaf', null);
                }
            });
        }

        document.addEventListener('visibilitychange', function () {
            if (!document.hidden) {
                updateNotificationStatusUI();
                if (state.wirdReminderEnabled || state.inactivityReminderEnabled) {
                    checkScheduledBrowserReminders();
                }
            }
        });

        renderReminderDaysPicker();
        renderKhatmaCard();
        updateNotificationStatusUI();
        updateBookmarksBadge();

        if (state.wirdReminderEnabled || state.inactivityReminderEnabled) {
            syncWirdReminderSchedule(false);
        }

        if (location.hash === '#mushaf' && typeof switchPage === 'function') {
            setTimeout(function () { switchPage('mushaf', null); }, 150);
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bindEvents);
    } else {
        bindEvents();
    }
})();
