/* ============================================================
   حساب المستخدم: تسجيل / دخول / خروج، ومزامنة (آخر سورة، آخر
   حديث، المفضلة، الملاحظات) مع الخادم الخلفي عبر ACCOUNT_API_ENDPOINT.
   يعمل الموقع بشكل طبيعي كاملًا دون تسجيل دخول أيضًا (وضع بلا حساب)؛
   هذا القسم إضافة اختيارية فوق كل الميزات الحالية ولا يُبطل شيئًا منها.
============================================================ */
let accountToken = null;
let accountUser = null; // { id, name, email }
let accountData = { favorites: [], notes: [], lastSurah: null, lastHadith: null };
let accountSyncTimer = null;

try {
    accountToken = localStorage.getItem('account_token') || null;
    accountUser = JSON.parse(localStorage.getItem('account_user') || 'null');
} catch (e) {}

function accountHeaders() {
    const h = { 'Content-Type': 'application/json' };
    if (accountToken) h['Authorization'] = 'Bearer ' + accountToken;
    return h;
}

function isLoggedIn() { return !!accountToken; }

async function initAccountSystem() {
    updateAccountButtonUI();
    if (!isLoggedIn()) { renderAccountPage(); return; }
    try {
        const res = await fetch(ACCOUNT_API_ENDPOINT + '/data', { headers: accountHeaders() });
        if (res.status === 401) { accountLogout(true); return; }
        const parsed = await res.json();
        if (res.ok && parsed) {
            accountData = {
                favorites: parsed.favorites || [],
                notes: parsed.notes || [],
                lastSurah: parsed.lastSurah || null,
                lastHadith: parsed.lastHadith || null
            };
        }
    } catch (e) {
        console.log('account-data-fetch-failed', e);
    }
    renderAccountPage();
    updateFavoriteButtonsState();
    if (accountData.lastSurah && accountData.lastSurah.mushaf && typeof applySyncedMushafState === 'function') {
        applySyncedMushafState(accountData.lastSurah.mushaf);
    }
}

function updateAccountButtonUI() {
    const btn = document.getElementById('account-btn');
    if (!btn) return;
    btn.classList.toggle('logged-in', isLoggedIn());
    btn.title = isLoggedIn() ? ('حسابي: ' + ((accountUser && accountUser.name) || '')) : 'تسجيل الدخول / إنشاء حساب';
}

/* ---------- نافذة تسجيل الدخول / إنشاء الحساب (تستخدم نظام app-modal العام) ---------- */
function openAccountModal() {
    const modalBox = document.getElementById('app-modal-box');
    if (isLoggedIn()) {
        modalBox.innerHTML = `
            <div class="app-modal-header">
                <h3><i class="fa-solid fa-user"></i> حسابي</h3>
                <button class="app-modal-close" onclick="closeAppModal()"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="app-modal-body">
                <div class="account-profile-card">
                    <div class="account-avatar"><i class="fa-solid fa-user"></i></div>
                    <div>
                        <div class="account-name">${escapeHtml((accountUser && accountUser.name) || '')}</div>
                        <div class="account-email">${escapeHtml((accountUser && accountUser.email) || '')}</div>
                    </div>
                </div>
                <div class="app-modal-actions">
                    <button class="btn-primary" onclick="closeAppModal(); switchPage('account', null)"><i class="fa-solid fa-gauge"></i> عرض حسابي بالكامل</button>
                    <button class="btn-action" onclick="accountLogout()"><i class="fa-solid fa-right-from-bracket"></i> تسجيل الخروج</button>
                </div>
            </div>`;
        document.getElementById('app-modal-overlay').classList.add('open');
        return;
    }
    modalBox.innerHTML = `
        <div class="app-modal-header">
            <h3><i class="fa-solid fa-user"></i> حسابي</h3>
            <button class="app-modal-close" onclick="closeAppModal()"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="app-modal-body">
            <div class="account-tabs">
                <div class="account-tab active" id="account-tab-login" onclick="switchAccountTab('login')">تسجيل الدخول</div>
                <div class="account-tab" id="account-tab-register" onclick="switchAccountTab('register')">حساب جديد</div>
            </div>
            <form class="account-form" id="account-form-login" onsubmit="return handleAccountLogin(event)">
                <input type="email" id="login-email" placeholder="البريد الإلكتروني" required autocomplete="email">
                <input type="password" id="login-password" placeholder="كلمة المرور" required autocomplete="current-password">
                <div class="account-error" id="login-error"></div>
                <button class="btn-primary" type="submit" style="justify-content:center;"><i class="fa-solid fa-right-to-bracket"></i> دخول</button>
            </form>
            <form class="account-form" id="account-form-register" style="display:none;" onsubmit="return handleAccountRegister(event)">
                <input type="text" id="register-name" placeholder="الاسم" required minlength="2" maxlength="60">
                <input type="email" id="register-email" placeholder="البريد الإلكتروني" required autocomplete="email">
                <input type="password" id="register-password" placeholder="كلمة المرور (٦ أحرف على الأقل)" required minlength="6" autocomplete="new-password">
                <div class="account-error" id="register-error"></div>
                <button class="btn-primary" type="submit" style="justify-content:center;"><i class="fa-solid fa-user-plus"></i> إنشاء حساب</button>
            </form>
        </div>`;
    document.getElementById('app-modal-overlay').classList.add('open');
}

function switchAccountTab(tab) {
    document.getElementById('account-tab-login').classList.toggle('active', tab === 'login');
    document.getElementById('account-tab-register').classList.toggle('active', tab === 'register');
    document.getElementById('account-form-login').style.display = tab === 'login' ? 'flex' : 'none';
    document.getElementById('account-form-register').style.display = tab === 'register' ? 'flex' : 'none';
}

async function handleAccountLogin(e) {
    e.preventDefault();
    const email = sanitizeTextInput(document.getElementById('login-email').value, 120);
    const password = document.getElementById('login-password').value;
    const errEl = document.getElementById('login-error');
    errEl.textContent = '';
    try {
        const res = await fetch(ACCOUNT_API_ENDPOINT + '/login', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password })
        });
        const parsed = await res.json();
        if (!res.ok || !parsed.token) { errEl.textContent = parsed.error === 'invalid_credentials' ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة' : 'تعذّر تسجيل الدخول، حاول مرة أخرى'; return false; }
        accountToken = parsed.token;
        accountUser = parsed.user;
        try { localStorage.setItem('account_token', accountToken); localStorage.setItem('account_user', JSON.stringify(accountUser)); } catch (e2) {}
        closeAppModal();
        showToast(`مرحبًا بك، ${accountUser.name}`);
        await initAccountSystem();
    } catch (err) {
        errEl.textContent = 'تعذّر الاتصال بالخادم، تحقق من اتصالك وحاول مرة أخرى';
    }
    return false;
}

async function handleAccountRegister(e) {
    e.preventDefault();
    const name = sanitizeTextInput(document.getElementById('register-name').value, 60);
    const email = sanitizeTextInput(document.getElementById('register-email').value, 120);
    const password = document.getElementById('register-password').value;
    const errEl = document.getElementById('register-error');
    errEl.textContent = '';
    if (password.length < 6) { errEl.textContent = 'كلمة المرور يجب ألا تقل عن ٦ أحرف'; return false; }
    try {
        const res = await fetch(ACCOUNT_API_ENDPOINT + '/register', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, email, password })
        });
        const parsed = await res.json();
        if (!res.ok || !parsed.token) { errEl.textContent = parsed.error === 'email_taken' ? 'هذا البريد الإلكتروني مستخدم من قبل' : 'تعذّر إنشاء الحساب، حاول مرة أخرى'; return false; }
        accountToken = parsed.token;
        accountUser = parsed.user;
        try { localStorage.setItem('account_token', accountToken); localStorage.setItem('account_user', JSON.stringify(accountUser)); } catch (e2) {}
        closeAppModal();
        showToast(`تم إنشاء حسابك بنجاح، مرحبًا بك ${accountUser.name}`);
        await initAccountSystem();
    } catch (err) {
        errEl.textContent = 'تعذّر الاتصال بالخادم، تحقق من اتصالك وحاول مرة أخرى';
    }
    return false;
}

async function accountLogout(silent) {
    try { if (accountToken) await fetch(ACCOUNT_API_ENDPOINT + '/logout', { method: 'POST', headers: accountHeaders() }); } catch (e) {}
    accountToken = null;
    accountUser = null;
    accountData = { favorites: [], notes: [], lastSurah: null, lastHadith: null };
    try { localStorage.removeItem('account_token'); localStorage.removeItem('account_user'); } catch (e) {}
    updateAccountButtonUI();
    renderAccountPage();
    updateFavoriteButtonsState();
    if (!silent) showToast('تم تسجيل الخروج');
    closeAppModal();
}

/* ---------- مزامنة البيانات مع الخادم (مُهدَّأة/مؤجَّلة قليلًا لتقليل عدد الطلبات) ---------- */
function queueAccountSync() {
    if (!isLoggedIn()) return;
    if (accountSyncTimer) clearTimeout(accountSyncTimer);
    accountSyncTimer = setTimeout(async () => {
        try {
            await fetch(ACCOUNT_API_ENDPOINT + '/data', {
                method: 'PUT', headers: accountHeaders(), body: JSON.stringify(accountData)
            });
        } catch (e) { console.log('account-sync-failed', e); }
    }, 600);
}

/* ---------- المفضلة ---------- */
function isFavorited(type, id) {
    return accountData.favorites.some(f => f.type === type && f.id === id);
}

function toggleFavorite(type, id, title, meta) {
    if (!isLoggedIn()) { showToast('سجّل الدخول أولًا لإضافة عناصر إلى المفضلة'); openAccountModal(); return; }
    const idx = accountData.favorites.findIndex(f => f.type === type && f.id === id);
    if (idx >= 0) {
        accountData.favorites.splice(idx, 1);
        showToast('تمت الإزالة من المفضلة');
    } else {
        accountData.favorites.unshift({ type, id, title, meta: meta || '', addedAt: Date.now() });
        showToast('تمت الإضافة إلى المفضلة');
    }
    queueAccountSync();
    updateFavoriteButtonsState();
    renderAccountFavoritesList();
}

function toggleFavoriteCurrentSurah() {
    if (!accountData.lastSurah) return;
    const s = accountData.lastSurah;
    toggleFavorite('surah', 'surah-' + s.index, `سورة ${s.name}`, s.reciterName || '');
}

function toggleFavoriteCurrentHadith() {
    const titleEl = document.getElementById('hadith-title');
    if (!titleEl || !titleEl.textContent) return;
    const hadithBookEl = document.getElementById('hadith-book-select');
    const id = 'hadith-' + ((hadithBookEl && hadithBookEl.value) || '') + '-' + (currentHadithNum || 1);
    toggleFavorite('hadith', id, titleEl.textContent, '');
}

function updateFavoriteButtonsState() {
    const playerBtn = document.getElementById('player-fav-btn');
    if (playerBtn) {
        if (accountData.lastSurah) {
            playerBtn.style.display = '';
            playerBtn.classList.toggle('active', isFavorited('surah', 'surah-' + accountData.lastSurah.index));
        } else {
            playerBtn.style.display = 'none';
        }
    }
    const hadithBtn = document.getElementById('hadith-fav-btn');
    if (hadithBtn) {
        const hadithBookEl = document.getElementById('hadith-book-select');
        const id = 'hadith-' + ((hadithBookEl && hadithBookEl.value) || '') + '-' + (currentHadithNum || 1);
        hadithBtn.classList.toggle('active', isFavorited('hadith', id));
    }
    if (currentReciter && currentMoshaf && typeof renderSurahsGrid === 'function') {
        renderSurahsGrid(currentReciter, currentMoshaf);
    }
}

function removeFavoriteById(type, id) {
    accountData.favorites = accountData.favorites.filter(f => !(f.type === type && f.id === id));
    queueAccountSync();
    updateFavoriteButtonsState();
    renderAccountFavoritesList();
}

/* ---------- الملاحظات ---------- */
function accountAddNoteFromPage() {
    const input = document.getElementById('account-note-input');
    const text = sanitizeTextInput(input.value, 500);
    if (!text) return;
    if (!isLoggedIn()) { showToast('سجّل الدخول أولًا لإضافة ملاحظات'); openAccountModal(); return; }
    accountData.notes.unshift({ id: 'note-' + Date.now(), text, addedAt: Date.now() });
    input.value = '';
    queueAccountSync();
    renderAccountNotesList();
}

function deleteAccountNote(id) {
    accountData.notes = accountData.notes.filter(n => n.id !== id);
    queueAccountSync();
    renderAccountNotesList();
}

/* ---------- تتبّع "آخر ما تابعته" (يُستدعى من مشغّل السور ومن عارض الحديث) ---------- */
function recordLastSurah(index, name, reciterName) {
    const existingMushaf = (accountData.lastSurah && accountData.lastSurah.mushaf) ? accountData.lastSurah.mushaf : null;
    accountData.lastSurah = { index, name, reciterName: reciterName || '', at: Date.now() };
    if (existingMushaf) accountData.lastSurah.mushaf = existingMushaf;
    if (isLoggedIn()) queueAccountSync();
    updateFavoriteButtonsState();
    renderAccountLastRead();
}

function syncMushafStateToAccount(mushafState) {
    if (!mushafState || !isLoggedIn()) return;
    if (!accountData.lastSurah) {
        accountData.lastSurah = { mushaf: mushafState };
    } else {
        accountData.lastSurah.mushaf = mushafState;
    }
    queueAccountSync();
}

function recordLastHadith(book, num, title) {
    accountData.lastHadith = { book, num, title, at: Date.now() };
    if (isLoggedIn()) queueAccountSync();
    updateFavoriteButtonsState();
    renderAccountLastRead();
}

function resumeLastSurah() {
    if (!accountData.lastSurah) return;
    switchPage('quran', null);
    showToast(`استكمل من صفحة القرآن اختيار سورة ${accountData.lastSurah.name}`);
}

function resumeLastHadith() {
    if (!accountData.lastHadith) return;
    switchPage('hadith', null);
    const bookSelect = document.getElementById('hadith-book-select');
    const numInput = document.getElementById('hadith-number-input');
    if (bookSelect) bookSelect.value = accountData.lastHadith.book;
    if (numInput) numInput.value = accountData.lastHadith.num;
    fetchHadithFromApi(accountData.lastHadith.num);
}

/* ---------- ميزات حسابي الإضافية (تعمل بدون إنترنت ومجانية 100%) ---------- */
const ACC_GOALS_KEY = 'account_daily_goals_v1';
const ACC_DEFAULT_GOALS = [
    { id: 'wird', label: 'قراءة الورد اليومي من القرآن' },
    { id: 'azkar', label: 'أذكار الصباح والمساء' },
    { id: 'hadith', label: 'قراءة حديث نبوي والتدبر فيه' },
    { id: 'dua', label: 'دعاء أو صدقة ولو يسيرة' }
];
let accountFavFilter = 'all';

function accTodayKey() {
    const d = new Date();
    const m = String(d.getMonth() + 1);
    const day = String(d.getDate());
    return d.getFullYear() + '-' + (m.length < 2 ? '0' + m : m) + '-' + (day.length < 2 ? '0' + day : day);
}

function readLocalMushafState() {
    try { return JSON.parse(localStorage.getItem('mushaf_khatma_state_v1') || '{}') || {}; }
    catch (e) { return {}; }
}

function loadDailyGoalsState() {
    const tk = accTodayKey();
    try {
        const parsed = JSON.parse(localStorage.getItem(ACC_GOALS_KEY) || '{}');
        if (parsed && parsed.date === tk && parsed.done && typeof parsed.done === 'object') return parsed;
    } catch (e) {}
    return { date: tk, done: {} };
}

function toggleAccountDailyGoal(goalId) {
    const st = loadDailyGoalsState();
    st.done[goalId] = !st.done[goalId];
    try { localStorage.setItem(ACC_GOALS_KEY, JSON.stringify(st)); } catch (e) {}
    renderAccountDailyGoals();
}

function renderAccountDailyGoals() {
    const list = document.getElementById('account-goals-list');
    const prog = document.getElementById('acc-goals-progress');
    const fill = document.getElementById('acc-goals-fill');
    if (!list) return;
    const st = loadDailyGoalsState();
    let doneCount = 0;
    list.innerHTML = ACC_DEFAULT_GOALS.map(g => {
        const checked = !!st.done[g.id];
        if (checked) doneCount++;
        return `<label class="account-goal-item${checked ? ' done' : ''}">
            <input type="checkbox" ${checked ? 'checked' : ''} onchange="toggleAccountDailyGoal('${g.id}')">
            <span>${escapeHtml(g.label)}</span>
        </label>`;
    }).join('');
    const total = ACC_DEFAULT_GOALS.length;
    if (prog) prog.textContent = doneCount + ' / ' + total;
    if (fill) fill.style.width = Math.round((doneCount / total) * 100) + '%';
}

function resumeLastMushafPage() {
    const ms = readLocalMushafState();
    switchPage('mushaf', null);
    if (ms && ms.bookmarkPage && typeof showToast === 'function') {
        showToast('متابعة القراءة من ' + (ms.bookmarkLabel || ('صفحة ' + ms.bookmarkPage)));
    }
}

function renderAccountStatsAndBookmarks() {
    const ms = readLocalMushafState();
    const readPages = Math.min(604, parseInt(ms.readPages || 0, 10) || 0);
    const pct = Math.round((readPages / 604) * 100);
    const streak = parseInt(ms.streakDays || 0, 10) || 0;
    const bms = Array.isArray(ms.bookmarks) ? ms.bookmarks : [];

    const kVal = document.getElementById('acc-stat-khatma');
    const kSub = document.getElementById('acc-stat-khatma-sub');
    const sVal = document.getElementById('acc-stat-streak');
    const bVal = document.getElementById('acc-stat-bookmarks');
    const fnVal = document.getElementById('acc-stat-favs-notes');
    const mLast = document.getElementById('account-last-mushaf-val');
    if (kVal) kVal.textContent = pct + '%';
    if (kSub) kSub.textContent = 'تقدم الختمة (' + readPages + ' / 604)';
    if (sVal) sVal.textContent = streak + ' يوم';
    if (bVal) bVal.textContent = String(bms.length);
    if (fnVal) fnVal.textContent = accountData.favorites.length + ' / ' + accountData.notes.length;
    if (mLast) mLast.textContent = ms.bookmarkLabel || ('صفحة ' + (ms.bookmarkPage || 1));

    const bmList = document.getElementById('account-mushaf-bookmarks-list');
    if (!bmList) return;
    if (!bms.length) {
        bmList.innerHTML = '<div class="account-empty">لا توجد علامات مرجعية محفوظة بعد. اضغط على أي آية داخل المصحف لحفظها هنا.</div>';
        return;
    }
    bmList.innerHTML = bms.slice(0, 8).map(bm => `
        <div class="account-list-item account-bm-item" onclick="openMushafPageFromAccount(${parseInt(bm.page, 10) || 1})">
            <div style="min-width:0; flex:1;">
                <div class="txt"><i class="fa-solid fa-bookmark" style="color:var(--primary); margin-left:6px;"></i>${escapeHtml(bm.surahName || ('صفحة ' + bm.page))}${bm.ayahNum ? (' • الآية ' + bm.ayahNum) : ''}</div>
                <div class="sub">صفحة ${bm.page}${bm.snippet ? (' — ' + escapeHtml(String(bm.snippet).slice(0, 55))) : ''}</div>
            </div>
            <i class="fa-solid fa-chevron-left" style="color:var(--text-muted); font-size:0.8rem;"></i>
        </div>`).join('');
}

function openMushafPageFromAccount(pageNum) {
    try {
        const ms = readLocalMushafState();
        ms.currentPage = Math.max(1, Math.min(604, parseInt(pageNum, 10) || 1));
        localStorage.setItem('mushaf_khatma_state_v1', JSON.stringify(ms));
    } catch (e) {}
    switchPage('mushaf', null);
    setTimeout(() => {
        const pInput = document.getElementById('mushaf-page-input');
        if (pInput) {
            pInput.value = String(pageNum);
            pInput.dispatchEvent(new Event('change'));
        }
    }, 350);
}

function switchAccountSectionTab(tabName) {
    const tabBtns = document.querySelectorAll('#account-section-tabs button[data-acc-tab]');
    tabBtns.forEach(b => b.classList.toggle('active', b.getAttribute('data-acc-tab') === tabName));
    const panes = document.querySelectorAll('#account-page-logged-in .account-tab-pane[data-acc-pane]');
    panes.forEach(p => p.classList.toggle('active', p.getAttribute('data-acc-pane') === tabName));
}

function setAccountFavFilter(filter) {
    accountFavFilter = filter || 'all';
    const btns = document.querySelectorAll('#account-fav-filters button');
    btns.forEach(b => b.classList.toggle('active', b.getAttribute('data-fav-filter') === accountFavFilter));
    renderAccountFavoritesList();
}

function openEditAccountNameModal() {
    const modalBox = document.getElementById('app-modal-box');
    const overlay = document.getElementById('app-modal-overlay');
    if (!modalBox || !overlay || !accountUser) return;
    modalBox.innerHTML = `
        <div class="app-modal-header">
            <h3><i class="fa-solid fa-pen"></i> تعديل الاسم</h3>
            <button class="app-modal-close" onclick="closeAppModal()"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="app-modal-body">
            <form class="account-form" onsubmit="return saveEditedAccountName(event)">
                <input type="text" id="account-edit-name-input" value="${escapeHtml(accountUser.name || '')}" minlength="2" maxlength="60" required placeholder="اكتب اسمك الجديد">
                <button type="submit" class="btn-primary" style="justify-content:center;"><i class="fa-solid fa-check"></i> حفظ الاسم</button>
            </form>
        </div>`;
    overlay.classList.add('open');
}

function saveEditedAccountName(e) {
    e.preventDefault();
    const inp = document.getElementById('account-edit-name-input');
    const newName = sanitizeTextInput(inp ? inp.value : '', 60);
    if (!newName || newName.length < 2) return false;
    accountUser = Object.assign({}, accountUser || {}, { name: newName });
    try { localStorage.setItem('account_user', JSON.stringify(accountUser)); } catch (err) {}
    updateAccountButtonUI();
    renderAccountPage();
    closeAppModal();
    if (typeof showToast === 'function') showToast('تم تحديث الاسم بنجاح');
    return false;
}

function copyAccountNote(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => showToast('تم نسخ الملاحظة')).catch(() => {});
    } else {
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
            showToast('تم نسخ الملاحظة');
        } catch (e) {}
    }
}

function toggleSiteDarkModeFromAccount() {
    const btn = document.getElementById('mode-toggle-btn');
    if (btn) btn.click();
}

function exportMyAccountBackup() {
    try {
        const backup = {
            app: 'quran-sunnah',
            exportedAt: new Date().toISOString(),
            accountUser: accountUser,
            accountData: accountData,
            mushafState: readLocalMushafState(),
            dailyGoals: loadDailyGoalsState()
        };
        const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'quran-sunnah-backup-' + accTodayKey() + '.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        if (typeof showToast === 'function') showToast('تم تنزيل النسخة الاحتياطية بنجاح');
    } catch (e) {
        if (typeof showToast === 'function') showToast('تعذر تصدير النسخة الاحتياطية');
    }
}

function triggerImportAccountBackup() {
    const inp = document.getElementById('account-import-file');
    if (inp) inp.click();
}

function handleImportAccountBackup(e) {
    const file = e && e.target && e.target.files ? e.target.files[0] : null;
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
        try {
            const data = JSON.parse(String(reader.result || '{}'));
            if (data.mushafState && typeof data.mushafState === 'object') {
                localStorage.setItem('mushaf_khatma_state_v1', JSON.stringify(data.mushafState));
                if (typeof applySyncedMushafState === 'function') applySyncedMushafState(data.mushafState);
            }
            if (data.dailyGoals && typeof data.dailyGoals === 'object') {
                localStorage.setItem(ACC_GOALS_KEY, JSON.stringify(data.dailyGoals));
            }
            if (data.accountData && typeof data.accountData === 'object') {
                accountData = {
                    favorites: Array.isArray(data.accountData.favorites) ? data.accountData.favorites : accountData.favorites,
                    notes: Array.isArray(data.accountData.notes) ? data.accountData.notes : accountData.notes,
                    lastSurah: data.accountData.lastSurah || accountData.lastSurah,
                    lastHadith: data.accountData.lastHadith || accountData.lastHadith
                };
                queueAccountSync();
            }
            renderAccountPage();
            if (typeof showToast === 'function') showToast('تمت استعادة النسخة الاحتياطية بنجاح');
        } catch (err) {
            if (typeof showToast === 'function') showToast('ملف النسخة الاحتياطية غير صالح');
        }
        e.target.value = '';
    };
    reader.readAsText(file);
}

/* ---------- عرض صفحة "حسابي" ---------- */
function renderAccountPage() {
    const loggedOutEl = document.getElementById('account-page-logged-out');
    const loggedInEl = document.getElementById('account-page-logged-in');
    if (!loggedOutEl || !loggedInEl) return;
    if (!isLoggedIn()) {
        loggedOutEl.style.display = '';
        loggedInEl.style.display = 'none';
        return;
    }
    loggedOutEl.style.display = 'none';
    loggedInEl.style.display = '';
    document.getElementById('account-page-name').textContent = (accountUser && accountUser.name) || '';
    document.getElementById('account-page-email').textContent = (accountUser && accountUser.email) || '';
    const avatarEl = document.getElementById('account-page-avatar');
    if (avatarEl && accountUser && accountUser.name) {
        const ch = String(accountUser.name).trim().charAt(0).toUpperCase();
        avatarEl.textContent = ch || '';
        avatarEl.style.fontWeight = '900';
        avatarEl.style.fontSize = '1.25rem';
    }
    renderAccountStatsAndBookmarks();
    renderAccountDailyGoals();
    renderAccountLastRead();
    renderAccountFavoritesList();
    renderAccountNotesList();
}

function renderAccountLastRead() {
    const surahVal = document.getElementById('account-last-surah-val');
    const hadithVal = document.getElementById('account-last-hadith-val');
    const hasAudioSurah = accountData.lastSurah && accountData.lastSurah.name;
    if (surahVal) surahVal.textContent = hasAudioSurah ? `سورة ${accountData.lastSurah.name}` : 'لم تستمع إلى شيء بعد';
    if (hadithVal) hadithVal.textContent = accountData.lastHadith ? accountData.lastHadith.title : 'لم تقرأ حديثًا بعد';
}

function renderAccountFavoritesList() {
    const list = document.getElementById('account-favorites-list');
    if (!list) return;
    const filtered = accountFavFilter === 'all'
        ? accountData.favorites
        : accountData.favorites.filter(f => f.type === accountFavFilter);
    if (!filtered.length) {
        list.innerHTML = accountData.favorites.length
            ? '<div class="account-empty">لا توجد عناصر مطابقة لهذا التصنيف.</div>'
            : '<div class="account-empty">لا توجد عناصر في المفضلة بعد. اضغط أيقونة النجمة عند أي سورة أو حديث لإضافته هنا.</div>';
        return;
    }
    list.innerHTML = filtered.map(f => `
        <div class="account-list-item">
            <div>
                <div class="txt"><i class="fa-solid ${f.type === 'surah' ? 'fa-book-quran' : 'fa-scroll'}" style="color:var(--primary); margin-left:6px;"></i>${escapeHtml(f.title)}</div>
                ${f.meta ? `<div class="sub">${escapeHtml(f.meta)}</div>` : ''}
            </div>
            <button class="del-btn" onclick="removeFavoriteById('${f.type}','${f.id}')" title="إزالة"><i class="fa-solid fa-trash"></i></button>
        </div>`).join('');
    const fnVal = document.getElementById('acc-stat-favs-notes');
    if (fnVal) fnVal.textContent = accountData.favorites.length + ' / ' + accountData.notes.length;
}

function renderAccountNotesList() {
    const list = document.getElementById('account-notes-list');
    if (!list) return;
    if (!accountData.notes.length) {
        list.innerHTML = '<div class="account-empty">لا توجد ملاحظات بعد.</div>';
        return;
    }
    list.innerHTML = accountData.notes.map(n => {
        let dtStr = '';
        if (n.addedAt) {
            try { dtStr = new Date(n.addedAt).toLocaleDateString('ar-SA', { dateStyle: 'medium' }); } catch (e) {}
        }
        const safeText = escapeHtml(n.text).replace(/'/g, '&#39;');
        return `
        <div class="account-list-item">
            <div style="min-width:0; flex:1;">
                <div class="txt">${escapeHtml(n.text)}</div>
                ${dtStr ? `<div class="sub">${escapeHtml(dtStr)}</div>` : ''}
            </div>
            <div class="account-note-actions">
                <button class="del-btn" onclick="copyAccountNote(this.getAttribute('data-note'))" data-note="${safeText}" title="نسخ"><i class="fa-solid fa-copy"></i></button>
                <button class="del-btn" onclick="deleteAccountNote('${n.id}')" title="حذف"><i class="fa-solid fa-trash"></i></button>
            </div>
        </div>`;
    }).join('');
    const fnVal = document.getElementById('acc-stat-favs-notes');
    if (fnVal) fnVal.textContent = accountData.favorites.length + ' / ' + accountData.notes.length;
}

window.addEventListener('DOMContentLoaded', () => {
    renderTodayDualDate();
    renderMiniCalendar();
    renderUpcomingOccasions();
    renderTasbihSelector();
    updateTasbihDisplay();
    renderOnThisDay();
    renderDailyMessage();
    renderRafiqAdaptiveSuggestion();
    renderRafiqHabits();
    renderRafiqStats();
    renderMoodGrid();
    const copyrightYearEl = document.getElementById('about-copyright-year');
    if (copyrightYearEl) copyrightYearEl.textContent = new Date().getFullYear();
    initScrollHints();
    initAccountSystem();
});

// ========= مؤشرات التمرير الخفيفة (سهم "يوجد المزيد") =========
// يبحث عن كل عنصر يحمل data-scroll-hint (شريط قابل للتمرير أفقيًا)، ثم يتحكم بظهور/اختفاء
// سهم لطيف متحرك بجانب تدرج شفاف بحسب: (أ) وجود محتوى فعلي مخفي فعلاً، (ب) موضع التمرير الحالي.
function initScrollHints() {
    const tracks = document.querySelectorAll('[data-scroll-hint]');

    tracks.forEach((track) => {
        const wrap = track.parentElement;
        if (!wrap) return;
        const arrow = wrap.querySelector('.scroll-hint-arrow');
        const fade = wrap.querySelector('.scroll-hint-fade');
        if (!arrow) return;

        const update = () => {
            const maxScroll = track.scrollWidth - track.clientWidth;
            const hasOverflow = maxScroll > 4;

            arrow.classList.toggle('is-visible', hasOverflow);
            if (fade) fade.classList.toggle('is-visible', hasOverflow);

            if (!hasOverflow) return;

            // نستخدم القيمة المطلقة لأن اتجاه scrollLeft في وضع RTL يختلف بين المتصفحات،
            // لكنه دائمًا يبدأ من الصفر (بداية القائمة) ويزداد بالقيمة المطلقة كلما تم كشف المزيد.
            const scrolled = Math.abs(track.scrollLeft);
            const reachedEnd = scrolled >= maxScroll - 4;
            arrow.classList.toggle('is-end', reachedEnd);
            if (fade) fade.classList.toggle('is-visible', hasOverflow && !reachedEnd);
        };

        track.addEventListener('scroll', update, { passive: true });
        update();

        // إعادة الحساب بعد اكتمال تحميل الخطوط/الصور وعند تغيّر حجم الشاشة أو اتجاه اللغة
        window.addEventListener('resize', update);
        setTimeout(update, 400);
        setTimeout(update, 1200);

        // تخزين دالة التحديث حتى تُستدعى يدويًا بعد تغيير اللغة أو الثيم إن لزم
        track.__refreshScrollHint = update;
    });
}

// يمكن استدعاؤها من أي مكان آخر بالكود (مثل تبديل اللغة RTL/LTR) لإعادة ضبط الأسهم فورًا
function refreshAllScrollHints() {
    document.querySelectorAll('[data-scroll-hint]').forEach((track) => {
        if (typeof track.__refreshScrollHint === 'function') track.__refreshScrollHint();
    });
}

