/* 有給管理（画面）。計算は js/paid-leave-calc.js、通信は js/paid-leave-api.js。
   ・メニューは「分割案内」のすぐ下。吉田・矢部・米山でログインしたときだけ表示する（本当の許可はデータベースが決める）。
   ・吉田・矢部（管理する人）：すべての従業員の登録・承認・設定・出力ができる。
   ・米山（本人）：自分の勤怠を見る・自分の有給を申請する・自分の申請中の有給を取り下げるだけ。
     従業員の切り替え・設定・出力・承認などのボタンは出さない。給与・控除額・管理者の備考はデータベースから届かない。
   ・読み込んだ勤怠情報は画面の中（メモリ）だけに置く。ログアウト・アカウント切替で消す。
   ・既存の画面・データ・権限には触れない。 */
(() => {
  'use strict';
  const FLAG = 'HimenaviPaidLeaveEnabled';
  const VIEW = 'paidLeave';
  const C = window.PaidLeaveCalc, API = window.PaidLeaveAPI;
  if (!C || !API) return;

  const ICON = {
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14"/></svg>',
    gear: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    csv: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M14 3.5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5z"/><path d="M14 3.5v5h5"/><path d="M9 13h6M9 16.5h6"/></svg>',
    excel: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="m9 9 6 6M15 9l-6 6"/></svg>',
    book: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 4.5h10a3 3 0 0 1 3 3v12H8a3 3 0 0 1-3-3z"/><path d="M5 16.5a3 3 0 0 1 3-3h10"/><path d="M9 8.5h5"/></svg>',
    edit: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17z"/><path d="m14.5 7.5 2 2"/></svg>',
    trash: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4.5 7h15"/><path d="M9.5 7V4.5h5V7"/><path d="M6.5 7l1 13h9l1-13"/><path d="M10 11v5.5M14 11v5.5"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    cross: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>',
    undo: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 7.5 4.5 12 9 16.5"/><path d="M4.5 12H15a4.5 4.5 0 0 1 0 9h-2"/></svg>'
  };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const pad = n => String(n).padStart(2, '0');
  // 今日の日付は日本時間で決める（データベースの lv_today と同じ。パソコンの時刻設定が海外でもずれない）
  const todayStr = () => {
    try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
    catch { const d = new Date(Date.now() + 9 * 3600 * 1000); return d.toISOString().slice(0, 10); }
  };
  const yen = n => Number(n).toLocaleString('ja-JP');
  const slash = d => (d ? d.replace(/-/g, '/') : '');
  const newId = () => (crypto && typeof crypto.randomUUID === 'function' ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, ch => { const r = crypto.getRandomValues(new Uint8Array(1))[0] & 15; return (ch === 'x' ? r : (r & 3) | 8).toString(16); }));
  const safeCell = v => (/^[=+\-@\t\r]/.test(v) ? "'" + v : v);

  document.addEventListener('DOMContentLoaded', () => {
    if (window[FLAG] !== true) return; // 機能オフのときはメニュー・画面を作らない
    const host = document.querySelector('main .container'); if (!host) return;
    if (typeof SYSTEM_VIEW_SECTIONS === 'object' && SYSTEM_VIEW_SECTIONS) SYSTEM_VIEW_SECTIONS[VIEW] = ['paidLeaveSection'];
    const anchor = document.querySelector('.sidebar-link[data-view="installmentGuide"]') || document.querySelector('.sidebar-link[data-view="viewingRequest"]');
    let link = document.querySelector(`.sidebar-link[data-view="${VIEW}"]`);
    if (anchor && !link) {
      link = document.createElement('button'); link.type = 'button'; link.className = 'sidebar-link'; link.dataset.view = VIEW; link.hidden = true;
      link.append(el('span', '', '　有給管理')); anchor.after(link);
    }

    const section = el('section', 'pl system-view-hidden'); section.id = 'paidLeaveSection'; section.setAttribute('aria-labelledby', 'plTitle');
    section.innerHTML = `
      <div class="pl-toolbar">
        <h2 id="plTitle" class="pl-title">有給管理</h2>
        <div class="pl-emps" role="group" aria-label="従業員"></div>
        <span class="pl-vrule" aria-hidden="true"></span>
        <select class="pl-period" aria-label="年度"></select>
        <span class="pl-spacer"></span>
        <button type="button" class="pl-btn pl-btn-navy pl-add" disabled>${ICON.plus}<span>勤怠登録</span></button>
        <button type="button" class="pl-btn pl-open-settings" disabled>${ICON.gear}<span>設定</span></button>
      </div>
      <p class="pl-status" role="status" aria-live="polite"></p>
      <div class="pl-main" hidden>
        <div class="pl-cards">
          <div class="pl-card" data-k="paidTotal"><p class="pl-label">有給付与</p><p class="pl-value"></p><p class="pl-sub"></p></div>
          <div class="pl-card" data-k="paidUsed"><p class="pl-label">有給消化</p><p class="pl-value"></p><p class="pl-sub"></p></div>
          <div class="pl-card" data-k="paidLeft"><p class="pl-label">有給残数</p><p class="pl-value"></p><p class="pl-sub"></p></div>
          <div class="pl-card" data-k="compTotal"><p class="pl-label">代休付与</p><p class="pl-value"></p><p class="pl-sub"></p></div>
          <div class="pl-card" data-k="compUsed"><p class="pl-label">代休消化</p><p class="pl-value"></p><p class="pl-sub"></p></div>
          <div class="pl-card" data-k="compLeft"><p class="pl-label">代休残数</p><p class="pl-value"></p><p class="pl-sub"></p></div>
        </div>
        <div class="pl-wide">
          <div class="pl-card pl-card-wide" data-k="lateEarly"><div class="pl-wide-main"><p class="pl-label">遅刻・早退累積</p><p class="pl-value"></p></div><div class="pl-meter"><div class="pl-bar"><span></span></div><p class="pl-meter-text"></p><p class="pl-sub"></p></div></div>
          <div class="pl-card pl-card-wide" data-k="holiday"><div class="pl-wide-main"><p class="pl-label">休日出勤累積</p><p class="pl-value"></p></div><div class="pl-meter"><div class="pl-bar"><span></span></div><p class="pl-meter-text"></p><p class="pl-sub"></p></div></div>
        </div>
        <div class="pl-notes"></div>
        <div class="pl-breakdown" hidden>
          <div class="pl-hist-head">
            <h3 class="pl-h3">有給の内訳</h3><span class="pl-vrule" aria-hidden="true"></span>
            <p class="pl-hist-note">有給は、有効期限の近い付与から使われます。申請中の分は、承認されるまで残りから引かれません。</p>
          </div>
          <div class="pl-table-wrap"><table class="pl-grant-view"><thead><tr><th>種類</th><th>付与日</th><th class="pl-c">付与日数</th><th>有効期限</th><th class="pl-c">使用済み</th><th class="pl-c">申請中</th><th class="pl-c">残り</th></tr></thead><tbody></tbody></table></div>
        </div>
        <div class="pl-hist-head">
          <h3 class="pl-h3">勤怠履歴</h3><span class="pl-vrule" aria-hidden="true"></span>
          <select class="pl-month" aria-label="表示する月"></select>
          <span class="pl-spacer"></span>
          <button type="button" class="pl-btn pl-csv">${ICON.csv}<span>CSV出力</span></button>
          <button type="button" class="pl-btn pl-excel">${ICON.excel}<span>Excel出力</span></button>
          <button type="button" class="pl-btn pl-ledger">${ICON.book}<span>有給管理簿</span></button>
        </div>
        <div class="pl-table-wrap"><table class="pl-table"><thead><tr><th>日付</th><th>区分</th><th>時刻・時間</th><th class="pl-c">日数</th><th class="pl-c">状態</th><th>備考</th><th class="pl-c">操作</th></tr></thead><tbody></tbody></table></div>
        <div class="pl-foot">
          <div class="pl-foot-item"><p class="pl-label">欠勤換算</p><p class="pl-value pl-absence"></p><p class="pl-sub pl-absence-sub"></p></div>
          <span class="pl-vrule pl-foot-deduction" aria-hidden="true"></span>
          <div class="pl-foot-item pl-foot-deduction"><p class="pl-label">給与控除参考額</p><p class="pl-value pl-deduction"></p><p class="pl-sub pl-deduction-sub"></p></div>
        </div>
        <p class="pl-foot-note">給与控除参考額は、社内ルール（基本給÷20×欠勤・欠勤換算の日数）による試算です。給与には自動で反映しません。社労士等の確認が済むまで、実際の給与控除には使わないでください。</p>
      </div>

      <dialog class="pl-dialog pl-record-dialog" aria-labelledby="plRecordTitle">
        <form class="pl-form" autocomplete="off" novalidate>
          <h3 id="plRecordTitle" class="pl-dialog-title">勤怠登録</h3>
          <p class="pl-dialog-emp"></p>
          <div class="pl-fields">
            <label class="pl-field"><span>区分</span><select name="kind"></select></label>
            <label class="pl-field"><span class="pl-date-label">日付</span><input type="date" name="date" required></label>
            <div class="pl-field pl-f-part"><span>時間帯</span><div class="pl-seg" role="radiogroup" aria-label="時間帯"></div></div>
            <label class="pl-field pl-f-special"><span>特別休暇の種類</span><select name="special_kind"></select></label>
            <label class="pl-field pl-f-time"><span class="pl-time-label">時刻</span><input type="time" name="time" step="60"></label>
            <div class="pl-field pl-f-minutes"><span>実労働時間</span><div class="pl-hm"><input type="number" name="hours" min="0" max="24" step="1" inputmode="numeric" aria-label="時間"><span>時間</span><input type="number" name="mins" min="0" max="59" step="1" inputmode="numeric" aria-label="分"><span>分</span></div></div>
            <label class="pl-field pl-f-swap"><span>振替休日</span><input type="date" name="swap_date"></label>
            <label class="pl-field pl-f-note"><span>備考</span><textarea name="note" rows="2" maxlength="1000"></textarea></label>
            <div class="pl-field pl-f-mode"><span>登録の方法</span><div class="pl-seg pl-mode" role="radiogroup" aria-label="登録の方法"></div></div>
          </div>
          <p class="pl-calc" aria-live="polite"></p>
          <p class="pl-record-state"></p>
          <p class="pl-form-error" role="alert"></p>
          <div class="pl-dialog-buttons">
            <button type="button" class="pl-btn pl-btn-danger pl-delete">削除</button>
            <button type="button" class="pl-btn pl-approve">承認</button>
            <button type="button" class="pl-btn pl-reject">却下</button>
            <button type="button" class="pl-btn pl-cancel-approval">取消</button>
            <span class="pl-spacer"></span>
            <button type="button" class="pl-btn pl-close">閉じる</button>
            <button type="submit" class="pl-btn pl-btn-navy pl-save">保存</button>
          </div>
        </form>
      </dialog>

      <dialog class="pl-dialog pl-settings-dialog" aria-labelledby="plSettingsTitle">
        <div class="pl-settings-inner">
          <h3 id="plSettingsTitle" class="pl-dialog-title">設定</h3>
          <p class="pl-dialog-emp"></p>
          <section class="pl-set-block">
            <h4 class="pl-h4">有給の付与</h4>
            <p class="pl-help">付与日・日数・有効期限は従業員ごとに登録します（14日は入力の初期値です。変更できます）。「既存残」は、使い始める前から残っている有給です（もとの付与日・有効期限を入れてください）。</p>
            <div class="pl-set-table-wrap"><table class="pl-set-table pl-grant-table"><thead><tr><th>種類</th><th>付与日</th><th>日数</th><th>有効期限</th><th>使用済み</th><th>メモ</th><th></th></tr></thead><tbody></tbody></table></div>
            <form class="pl-set-form pl-grant-form" autocomplete="off" novalidate>
              <label class="pl-field"><span>種類</span><select name="kind"><option>付与</option><option>既存残</option></select></label>
              <label class="pl-field"><span>付与日</span><input type="date" name="grant_date"></label>
              <label class="pl-field"><span>日数</span><input type="number" name="days" min="0.5" max="40" step="0.5"></label>
              <label class="pl-field"><span>有効期限</span><input type="date" name="expires_on"></label>
              <label class="pl-field pl-f-wide"><span>メモ</span><input type="text" name="memo" maxlength="200"></label>
              <div class="pl-set-buttons"><button type="button" class="pl-btn pl-grant-reset">クリア</button><button type="submit" class="pl-btn pl-btn-navy pl-grant-save">付与を追加</button></div>
              <p class="pl-form-error pl-grant-error" role="alert"></p>
            </form>
          </section>
          <section class="pl-set-block">
            <h4 class="pl-h4">勤務時間・基本給</h4>
            <p class="pl-help">変更するときは、新しい「適用開始日」で追加します。それより前の日は、前の設定のまま計算します（過去の集計は変わりません）。休憩の時間帯は、遅刻・早退の時間から休憩を除くためと、半休の午前・午後の区切りに使います。</p>
            <div class="pl-set-table-wrap"><table class="pl-set-table pl-setting-table"><thead><tr><th>適用開始日</th><th>始業</th><th>終業</th><th>休憩</th><th>基本給</th><th></th></tr></thead><tbody></tbody></table></div>
            <form class="pl-set-form pl-setting-form" autocomplete="off" novalidate>
              <label class="pl-field"><span>適用開始日</span><input type="date" name="effective_from"></label>
              <label class="pl-field"><span>始業</span><input type="time" name="work_start"></label>
              <label class="pl-field"><span>終業</span><input type="time" name="work_end"></label>
              <label class="pl-field"><span>休憩開始</span><input type="time" name="break_start"></label>
              <label class="pl-field"><span>休憩終了</span><input type="time" name="break_end"></label>
              <label class="pl-field"><span>基本給（円）</span><input type="number" name="base_salary" min="0" step="1" inputmode="numeric"></label>
              <div class="pl-set-buttons"><button type="button" class="pl-btn pl-setting-reset">クリア</button><button type="submit" class="pl-btn pl-btn-navy pl-setting-save">設定を追加</button></div>
              <p class="pl-form-error pl-setting-error" role="alert"></p>
            </form>
          </section>
          <section class="pl-set-block">
            <h4 class="pl-h4">年度の確定（毎年10月31日）</h4>
            <p class="pl-help">年度が終わったら（11月1日以降）、その年度の集計を確定して控えを残します。確定後に記録を直した場合は、もう一度確定すると新しい控えが追加されます（前の控えも残ります）。</p>
            <p class="pl-close-state"></p>
            <div class="pl-set-buttons"><button type="button" class="pl-btn pl-btn-navy pl-close-period">この年度を確定する</button></div>
            <p class="pl-form-error pl-close-error" role="alert"></p>
          </section>
          <div class="pl-dialog-buttons"><span class="pl-spacer"></span><button type="button" class="pl-btn pl-settings-close">閉じる</button></div>
        </div>
      </dialog>`;
    host.append(section);
    const $ = s => section.querySelector(s);
    const recordDialog = $('.pl-record-dialog'), settingsDialog = $('.pl-settings-dialog');

    /* ---------- 状態（メモリだけ） ---------- */
    let state = 'idle';           // idle | loading | ok | error | denied
    let data = null;              // { employees, records, grants, settings, closings }
    let employeeId = null, periodYear = C.periodOf(todayStr()).year, month = todayStr().slice(0, 7);
    let generation = 0, busy = false;
    let editing = null;           // 編集中の記録（新規なら null）
    let grantEditing = null, settingEditing = null, expiryTouched = false;

    const visible = () => !section.classList.contains('system-view-hidden');
    const setStatus = (text, kind = '') => { const s = $('.pl-status'); s.textContent = text; s.className = 'pl-status' + (kind ? ' pl-' + kind : ''); };
    const employee = () => (data ? data.employees.find(e => e.id === employeeId) : null);
    const empData = () => ({ records: data.records.filter(r => r.employee_id === employeeId), grants: data.grants.filter(g => g.employee_id === employeeId), settings: data.settings.filter(s => s.employee_id === employeeId) });

    /* ---------- メニューの表示・権限 ---------- */
    // 本人（米山）の画面か。ボタンの出し分けに使う（本当の許可はデータベースが決める）
    const selfMode = () => API.role() === 'self';
    let lastRole = null;
    function applyAccess() {
      const r = API.role(), ok = r !== null;
      if (link) {
        link.hidden = !ok;
        if (!ok && link.classList.contains('active')) link.classList.remove('active'); // 次の人に、この画面が開いたまま残らないように
      }
      if (r !== lastRole) { forget(); applyMode(); } // 管理する人 ⇔ 本人 に変わったら、前の人の内容を残さない
      lastRole = r;
      if (!ok) { forget(); section.classList.add('system-view-hidden'); }
    }
    // 本人の画面では、管理用のボタン・控除額を出さない
    function applyMode() {
      const self = selfMode();
      section.classList.toggle('pl-self', self);
      $('.pl-add span').textContent = self ? '有給申請' : '勤怠登録';
      for (const s of ['.pl-open-settings', '.pl-csv', '.pl-excel', '.pl-ledger', '.pl-foot-note']) $(s).hidden = self;
      section.querySelectorAll('.pl-foot-deduction').forEach(e => { e.hidden = self; });
      $('.pl-breakdown').hidden = !self;
      if (self) { $('.pl-deduction').replaceChildren(); $('.pl-deduction-sub').textContent = ''; }
    }
    function forget() {
      generation++; data = null; state = 'idle'; employeeId = null; editing = null; grantEditing = null; settingEditing = null; busy = false;
      if (recordDialog.open) recordDialog.close(); if (settingsDialog.open) settingsDialog.close();
      $('.pl-table tbody').replaceChildren(); $('.pl-grant-view tbody').replaceChildren(); $('.pl-emps').replaceChildren(); $('.pl-main').hidden = true;
      section.querySelectorAll('form').forEach(f => f.reset());
      setStatus('');
    }

    /* ---------- 読み込み ---------- */
    async function load(keepMessage) {
      if (!API.canUse()) { state = 'denied'; render(); return; }
      const my = ++generation; state = data ? 'ok' : 'loading'; if (!data) render();
      try {
        const result = await API.load();
        if (my !== generation) return;
        if (result.role !== API.role()) return; // 読み込みの途中で、管理する人 ⇔ 本人 が入れ替わった
        data = result; state = 'ok'; dataStamp++;
        if (!data.employees.some(e => e.id === employeeId)) employeeId = data.employees.length ? [...data.employees].sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))[0].id : null;
        render(); if (!keepMessage) setStatus('');
      } catch (error) {
        if (my !== generation) return;
        if (error && error.code === '42501') { state = 'denied'; data = null; }
        else if (!data) state = 'error';
        render();
        if (state === 'error') setStatus('勤怠情報を読み込めませんでした。時間をおいて、もう一度この画面を開いてください。', 'error');
        else if (state === 'denied') setStatus('有給管理を使う権限がありません。', 'error');
        else setStatus('最新の情報を読み込めませんでした（画面は前回の内容です）。', 'error');
      }
    }

    /* ---------- 画面の描画 ---------- */
    function render() {
      const ready = state === 'ok' && data && employeeId;
      $('.pl-main').hidden = !ready;
      $('.pl-add').disabled = !ready || busy; $('.pl-open-settings').disabled = !ready || busy;
      if (state === 'loading') setStatus('読み込んでいます…');
      if (state === 'ok' && data && !data.employees.length) setStatus(selfMode() ? '従業員の登録が見つかりません。管理者に連絡してください。' : '管理する従業員が登録されていません。', 'error');
      if (!ready) return;
      renderEmployees(); renderPeriods(); renderSummary(); renderMonths(); renderTable();
      if (selfMode()) renderBreakdown();
      else if (settingsDialog.open) renderSettings();
    }
    function renderEmployees() {
      const box = $('.pl-emps'); box.replaceChildren();
      for (const e of [...data.employees].sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))) {
        const b = el('button', 'pl-emp' + (e.id === employeeId ? ' pl-on' : ''), e.name); b.type = 'button'; b.setAttribute('aria-pressed', String(e.id === employeeId));
        b.addEventListener('click', () => { if (employeeId === e.id) return; employeeId = e.id; render(); });
        box.append(b);
      }
    }
    function renderPeriods() {
      const sel = $('.pl-period'), now = C.periodOf(todayStr()).year;
      const years = new Set([2026, now, now + 1, periodYear]);
      for (const r of data.records) if (C.isDate(r.date)) years.add(C.periodOf(r.date).year);
      for (const g of data.grants) if (C.isDate(g.grant_date)) years.add(C.periodOf(g.grant_date).year);
      const list = [...years].filter(y => y >= 2000).sort((a, b) => a - b);
      sel.replaceChildren(...list.map(y => { const p = C.periodFromYear(y); const o = el('option', '', `${slash(p.start)} 〜 ${slash(p.end)}`); o.value = String(y); return o; }));
      sel.value = String(periodYear);
    }
    function card(k, value, sub) { const c = $(`.pl-card[data-k="${k}"]`); c.querySelector('.pl-value').innerHTML = value; c.querySelector('.pl-sub').textContent = sub || ''; }
    // 「14日」の数字と単位を分けて表示（数字だけ大きく）
    const big = (num, unit) => `<span class="pl-num">${num}</span><span class="pl-unit">${unit}</span>`;
    const bigDays = h => { const v = h / 2; return big(Number.isInteger(v) ? String(v) : v.toFixed(1), '日'); };
    const bigTime = min => { const m = Math.max(0, min), h = Math.floor(m / 60), r = m % 60; return h && r ? big(h, '時間') + big(r, '分') : h ? big(h, '時間') : big(r, '分'); };
    function renderSummary() {
      const today = todayStr();
      const S = C.summarize(data, employeeId, periodYear, today);
      const P = S.paid, K = S.comp, L = S.lateEarly, A = S.absence;
      card('paidTotal', bigDays(P.totalH), P.carryH ? `うち繰越 ${C.fmtDays(P.carryH)}` : P.totalH ? '' : selfMode() ? 'まだ付与が登録されていません' : '設定から付与を登録してください');
      card('paidUsed', bigDays(P.usedActualH), [P.usedPlannedH ? `取得予定 ${C.fmtDays(P.usedPlannedH)}（承認済）` : '', P.pendingH ? `申請中 ${C.fmtDays(P.pendingH)}` : ''].filter(Boolean).join('・'));
      if (selfMode()) card('paidLeft', bigDays(P.remainingH), [`申請中 ${C.fmtDays(P.pendingH)}`, `いま申請できる日数 ${C.fmtDays(P.availableH)}`, P.expiredH ? `失効 ${C.fmtDays(P.expiredH)}` : ''].filter(Boolean).join('\n'));
      else card('paidLeft', bigDays(P.remainingH), ['追加で取得できる日数', P.expiredH ? `失効 ${C.fmtDays(P.expiredH)}` : ''].filter(Boolean).join('・'));
      card('compTotal', bigDays(K.totalH), K.carryH ? `うち繰越 ${C.fmtDays(K.carryH)}` : '');
      card('compUsed', bigDays(K.usedActualH), K.usedPlannedH ? `取得予定 ${C.fmtDays(K.usedPlannedH)}（承認済）` : '');
      card('compLeft', bigDays(K.remainingH), '');
      const le = $('.pl-card[data-k="lateEarly"]');
      le.querySelector('.pl-value').innerHTML = bigTime(L.accumulated);
      le.querySelector('.pl-bar span').style.width = Math.min(100, L.accumulated / C.RULES.dayMinutes * 100) + '%';
      le.querySelector('.pl-meter-text').textContent = `${C.fmtMinutes(L.accumulated)} / 8時間`;
      le.querySelector('.pl-sub').textContent = [`欠勤換算 ${C.fmtDays(A.convertedH)}`, `実際の遅刻・早退 計${C.fmtMinutes(L.actualMinutes)}`,
        L.yearEndRound ? `年度末の端数 ${C.fmtMinutes(L.yearEndRound.remainder)}（${L.yearEndRound.roundedUp ? '欠勤1日相当' : '切り捨て'}）` : ''].filter(Boolean).join('\n');
      const hw = $('.pl-card[data-k="holiday"]');
      hw.querySelector('.pl-value').innerHTML = bigTime(K.holidayAcc);
      hw.querySelector('.pl-bar span').style.width = Math.min(100, K.holidayAcc / C.RULES.dayMinutes * 100) + '%';
      hw.querySelector('.pl-meter-text').textContent = `${C.fmtMinutes(K.holidayAcc)} / 8時間`;
      hw.querySelector('.pl-sub').textContent = `この年度の休日出勤 計${C.fmtMinutes(K.holidayMinutesIn)}\n6時間以上は1回で代休1日（それ未満は8時間ごとに代休1日）`;

      // 欠勤・控除（確定済みの年度は、確定時の控えの金額を表示する）
      const closing = latestClosing();
      $('.pl-absence').innerHTML = bigDays(A.totalH);
      $('.pl-absence-sub').textContent = `欠勤 ${C.fmtDays(A.absentH)}＋遅刻・早退の換算 ${C.fmtDays(A.convertedH)}`;
      if (selfMode()) { /* 本人には控除額を出さない（基本給もデータベースから届かない） */ }
      else if (closing) {
        $('.pl-deduction').innerHTML = big(yen(closing.snapshot.absence.deduction_reference_yen), '円');
        $('.pl-deduction-sub').textContent = `確定時の金額（${slash(String(closing.closed_at || '').slice(0, 10))} 確定）`;
      } else {
        $('.pl-deduction').innerHTML = big(yen(A.deduction), '円');
        $('.pl-deduction-sub').textContent = A.salaryMissing && A.totalH ? '基本給が未設定の日は計算に含めていません' : A.salaryMissing ? '基本給は設定から登録します' : '';
      }

      // お知らせ（年5日・確定・注意）
      const notes = $('.pl-notes'); notes.replaceChildren();
      for (const f of P.fiveDay) {
        const done = f.shortH === 0;
        notes.append(el('p', 'pl-note' + (done ? ' pl-note-ok' : ''), `年5日の取得（付与日 ${slash(f.grantDate)}〜${slash(f.until)}）：取得 ${C.fmtDays(f.takenH)}・取得予定 ${C.fmtDays(f.plannedH)}` + (done ? '（5日に達しています）' : `・あと ${C.fmtDays(f.shortH)}`)));
      }
      for (const x of P.expiringSoon) notes.append(el('p', 'pl-note pl-note-warn', `${slash(x.date)} に有効期限が来る有給が ${C.fmtDays(x.halves)} あります（期限の近いものから使われます）。`));
      if (closing) {
        const diff = C.snapshotDiff(closing.snapshot, C.closingSnapshot(S));
        notes.append(el('p', 'pl-note' + (diff.length ? ' pl-note-warn' : ' pl-note-ok'), `この年度は確定済みです（${slash(String(closing.closed_at || '').slice(0, 10))}${closing.closed_by_name ? '・' + closing.closed_by_name : ''}）。` + (diff.length ? '確定後に記録が変更されています。必要なら設定から確定し直してください。' : '')));
      }
      // 設定・付与の確認を促す注意は、管理する人だけに出す（本人には直せないため）
      if (!selfMode()) for (const w of S.warnings) notes.append(el('p', 'pl-note pl-note-warn', w));
      // データベース側の集計と照合する（一致しないときだけお知らせを出す）
      const key = verifyKey(), v = verified.get(key);
      if (v === 'ng') notes.append(el('p', 'pl-note pl-note-warn pl-verify-ng', '画面の集計とデータベースの集計が一致しません。画面を読み込み直してください。直らない場合は、この画面の操作を止めて管理者に連絡してください。'));
      if (!v) verifyWithServer(key, compareSnapshot(S));
    }
    // 照合に使う集計の控え。本人の画面は控除の参考額を比べない（データベースも本人には返さない）
    function compareSnapshot(S) {
      const snap = C.closingSnapshot(S);
      if (selfMode()) delete snap.absence.deduction_reference_yen;
      return snap;
    }
    let dataStamp = 0;
    const verified = new Map(); // 照合の結果：'pending' | 'ok' | 'ng' | 'error'
    const verifyKey = () => `${employeeId}:${periodYear}:${dataStamp}`;
    async function verifyWithServer(key, snap) {
      verified.set(key, 'pending');
      const my = generation, emp = employeeId, year = periodYear;
      try {
        const srv = await API.serverSummary(emp, year);
        if (my !== generation) return;
        const diff = [...C.snapshotDiff(srv, snap), ...C.snapshotDiff(snap, srv)];
        verified.set(key, diff.length ? 'ng' : 'ok');
        if (diff.length && key === verifyKey() && data) renderSummary();
      } catch { verified.set(key, 'error'); }
    }
    function latestClosing() {
      const P = C.periodFromYear(periodYear);
      return (data.closings || []).filter(c => c.employee_id === employeeId && c.period_start === P.start && c.snapshot)
        .sort((a, b) => String(b.closed_at).localeCompare(String(a.closed_at)))[0] || null;
    }
    function renderMonths() {
      const sel = $('.pl-month'), P = C.periodFromYear(periodYear);
      const opts = [el('option', '', '年度すべて')]; opts[0].value = 'all';
      let d = P.start;
      for (let i = 0; i < 12; i++) { const ym = d.slice(0, 7); const o = el('option', '', `${ym.slice(0, 4)}年${Number(ym.slice(5))}月`); o.value = ym; opts.push(o); d = nextMonth(d); }
      sel.replaceChildren(...opts);
      if (month !== 'all' && !(month >= P.start.slice(0, 7) && month <= P.end.slice(0, 7))) month = 'all';
      sel.value = month;
    }
    const nextMonth = d => { const [y, m] = d.split('-').map(Number); return m === 12 ? `${y + 1}-01-01` : `${y}-${pad(m + 1)}-01`; };
    function visibleRecords() {
      const P = C.periodFromYear(periodYear);
      return data.records.filter(r => r.employee_id === employeeId && !r.deleted_at && C.isDate(r.date) && r.date >= P.start && r.date <= P.end && (month === 'all' || r.date.slice(0, 7) === month))
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : String(a.created_at || '').localeCompare(String(b.created_at || ''))));
    }
    function renderTable() {
      const tbody = $('.pl-table tbody'); tbody.replaceChildren();
      const rows = visibleRecords(), ED = empData();
      const self = selfMode();
      if (!rows.length) { const tr = el('tr', 'pl-empty'); const td = el('td', '', self ? 'この期間の記録はありません。［有給申請］から申請できます。' : 'この期間の記録はありません。［勤怠登録］から登録できます。'); td.colSpan = 7; tr.append(td); tbody.append(tr); return; }
      for (const r of rows) {
        const tr = el('tr'); tr.dataset.id = r.id;
        tr.append(el('td', 'pl-date', C.md(r.date)), el('td', '', r.kind), el('td', '', C.describeRecord(r, ED)), el('td', 'pl-c', C.dayCount(r)));
        const st = el('td', 'pl-c'); st.append(el('span', 'pl-badge pl-badge-' + ({ 承認済: 'ok', 申請中: 'wait', 却下: 'ng', 取消: 'off', 取下げ: 'off' }[r.status] || 'off'), r.status)); tr.append(st);
        tr.append(el('td', 'pl-note-cell', r.note || ''));
        const ops = el('td', 'pl-c pl-ops');
        if (self) {
          // 本人：自分が申請した、申請中の有給だけ取り下げできる（ほかの記録は見るだけ）
          if (r.mine === true && r.kind === '有給' && r.status === '申請中') ops.append(iconButton('pl-op-withdraw', ICON.undo, `${C.md(r.date)} 有給の申請を取り下げ`, () => withdraw(r)));
          tr.append(ops); tbody.append(tr); continue;
        }
        if (r.status === '申請中') {
          ops.append(iconButton('pl-op-approve', ICON.check, `${C.md(r.date)} ${r.kind}を承認`, () => changeStatus(r, '承認済')));
          ops.append(iconButton('pl-op-reject', ICON.cross, `${C.md(r.date)} ${r.kind}を却下`, () => changeStatus(r, '却下')));
        }
        ops.append(iconButton('pl-op-edit', ICON.edit, `${C.md(r.date)} ${r.kind}を編集`, () => openRecord(r)));
        ops.append(iconButton('pl-op-delete', ICON.trash, `${C.md(r.date)} ${r.kind}を削除`, () => removeRecord(r)));
        tr.append(ops); tbody.append(tr);
      }
    }
    // 本人用：有給の内訳（付与ごとの使用済み・申請中・残り。期限の近い付与から使う）
    function renderBreakdown() {
      const tbody = $('.pl-grant-view tbody'); tbody.replaceChildren();
      const ED = empData();
      const sim = C.simulatePaid(ED.grants, ED.records, null);
      const simP = C.simulatePaid(ED.grants, ED.records.map(r => (!r.deleted_at && r.kind === '有給' && r.status === '申請中' ? { ...r, status: '承認済' } : r)), null);
      const used = new Map(sim.grants.map(x => [x.g.id, x])), usedP = new Map(simP.grants.map(x => [x.g.id, x.used]));
      const grants = ED.grants.filter(g => !g.deleted_at).sort((a, b) => (a.grant_date < b.grant_date ? -1 : a.grant_date > b.grant_date ? 1 : 0));
      if (!grants.length) { const tr = el('tr', 'pl-empty'); const td = el('td', '', 'まだ付与が登録されていません。'); td.colSpan = 7; tr.append(td); tbody.append(tr); return; }
      for (const g of grants) {
        const x = used.get(g.id) || { used: 0, left: Math.round(g.days * 2) };
        const pending = Math.max(0, (usedP.get(g.id) || 0) - x.used);
        const tr = el('tr');
        tr.append(el('td', '', g.kind), el('td', '', slash(g.grant_date)), el('td', 'pl-c', C.fmtDays(Math.round(g.days * 2))), el('td', '', slash(g.expires_on)),
          el('td', 'pl-c', C.fmtDays(x.used)), el('td', 'pl-c', C.fmtDays(pending)), el('td', 'pl-c', C.fmtDays(x.left)));
        tbody.append(tr);
      }
    }
    function iconButton(cls, svg, label, fn) { const b = el('button', 'pl-icon-btn ' + cls); b.type = 'button'; b.innerHTML = svg; b.setAttribute('aria-label', label); b.title = label; b.disabled = busy; b.addEventListener('click', fn); return b; }

    /* ---------- 保存などの共通処理 ---------- */
    function errorMessage(error) {
      if (error && error.outcome === 'uncertain') return '通信が途切れたため、保存できたかどうかを確認できませんでした。最新の情報を読み込み直しました。内容を確認してください。';
      if (error && error.code === '40001') return 'ほかの端末で先に変更されています。最新の情報を読み込み直しました。もう一度確認してください。';
      if (error && error.code === '42501') return '有給管理を使う権限がありません。';
      if (error && error.code === '23505') return '前回の操作で、すでに登録されていました（二重登録は防止しました）。最新の情報を読み込み直しました。';
      if (error && error.code === 'P0001' && error.message) return error.message; // データベースの確認で止まった理由（日本語）
      return `処理できませんでした：${(error && error.message) || '不明なエラー'}`;
    }
    async function run(task, okMessage, errorTarget) {
      if (busy) return false;
      busy = true; render();
      try { await task(); busy = false; await load(true); setStatus(okMessage, 'ok'); return true; }
      catch (error) {
        busy = false; const msg = errorMessage(error);
        if (errorTarget) errorTarget.textContent = msg; else setStatus(msg, 'error');
        if (error && (error.outcome === 'uncertain' || error.code === '40001' || error.code === '23505')) await load(true);
        else render();
        return false;
      }
    }
    async function changeStatus(r, status, fromDialog) {
      const next = { ...r, status };
      const errors = status === '承認済' ? C.validateRecord(next, data) : C.validateRemoval(r, data);
      const target = fromDialog ? $('.pl-record-dialog .pl-form-error') : null;
      if (errors.length) { if (target) target.textContent = errors.join('\n'); else setStatus(errors.join(' '), 'error'); return; }
      const ok = await run(() => API.setStatus(r.id, r.version, status), `${C.md(r.date)} の${r.kind}を「${status}」にしました。`, target);
      if (ok && fromDialog) recordDialog.close();
    }
    // 本人：申請中の有給を取り下げる（記録は「取下げ」として残る）
    async function withdraw(r) {
      if (!selfMode() || r.status !== '申請中') return;
      if (!window.confirm(`${slash(r.date)} の有給の申請を取り下げますか？\n（記録は「取下げ」として残り、集計からは外れます。取り下げたあとで元に戻すことはできません）`)) return;
      await run(() => API.withdraw(r.id, r.version), `${C.md(r.date)} の有給の申請を取り下げました。`);
    }
    async function removeRecord(r, fromDialog) {
      const errors = C.validateRemoval(r, data);
      const target = fromDialog ? $('.pl-record-dialog .pl-form-error') : null;
      if (errors.length) { if (target) target.textContent = errors.join('\n'); else setStatus(errors.join(' '), 'error'); return; }
      if (!window.confirm(`${slash(r.date)} の${r.kind}の記録を削除しますか？\n（記録は「削除済み」として残り、集計からは外れます）`)) return;
      const ok = await run(() => API.deleteRecord(r.id, r.version), `${C.md(r.date)} の${r.kind}を削除しました。`, target);
      if (ok && fromDialog) recordDialog.close();
    }

    /* ---------- 勤怠登録・編集のポップアップ ---------- */
    const F = $('.pl-form');
    F.elements.kind.replaceChildren(...C.KINDS.map(k => { const o = el('option', '', k); o.value = k; return o; }));
    F.elements.special_kind.replaceChildren(...C.SPECIAL_KINDS.map(k => { const o = el('option', '', k); o.value = k; return o; }));
    function makeSeg(box, name, values, labels) {
      box.replaceChildren(...values.map((v, i) => { const lab = el('label', 'pl-seg-item'); const inp = document.createElement('input'); inp.type = 'radio'; inp.name = name; inp.value = v; lab.append(inp, el('span', '', labels ? labels[i] : v)); return lab; }));
    }
    makeSeg($('.pl-f-part .pl-seg'), 'part', C.PARTS, ['全日', '午前休', '午後休']);
    makeSeg($('.pl-mode'), 'mode', ['承認済', '申請中'], ['承認済として登録', '申請として登録']);
    const radio = name => { const r = F.querySelector(`input[name="${name}"]:checked`); return r ? r.value : ''; };
    const setRadio = (name, v) => F.querySelectorAll(`input[name="${name}"]`).forEach(r => { r.checked = r.value === v; });
    function formRow() {
      const kind = F.elements.kind.value;
      const row = { employee_id: employeeId, kind, date: F.elements.date.value, note: F.elements.note.value.trim() };
      if (C.DAY_KINDS.includes(kind)) row.part = radio('part');
      if (kind === '特別休暇') row.special_kind = F.elements.special_kind.value;
      if (kind === '遅刻' || kind === '早退') row.time = F.elements.time.value;
      if (kind === '休日出勤') { const h = F.elements.hours.value, m = F.elements.mins.value; row.minutes = (h === '' && m === '') ? null : (Number(h || 0) * 60 + Number(m || 0)); }
      if (kind === '休日振替') row.swap_date = F.elements.swap_date.value;
      return row;
    }
    function syncForm() {
      const kind = F.elements.kind.value;
      const show = (cls, on) => { $(cls).hidden = !on; };
      show('.pl-f-part', C.DAY_KINDS.includes(kind));
      show('.pl-f-special', kind === '特別休暇');
      show('.pl-f-time', kind === '遅刻' || kind === '早退');
      show('.pl-f-minutes', kind === '休日出勤');
      show('.pl-f-swap', kind === '休日振替');
      show('.pl-f-mode', !editing && !selfMode());
      $('.pl-date-label').textContent = kind === '休日振替' ? '元の休日（出勤した日）' : kind === '休日出勤' ? '休日出勤日' : '日付';
      $('.pl-time-label').textContent = kind === '遅刻' ? '実際の出勤時刻' : '実際の退勤時刻';
      F.querySelector('.pl-form-error').textContent = '';
      // 計算の見本（その場で計算して表示する。保存するまで集計には入らない）
      const row = formRow(), calc = $('.pl-calc'); calc.textContent = '';
      if ((kind === '遅刻' || kind === '早退') && C.isDate(row.date) && C.isTime(row.time)) {
        const ED = empData(); const rec = { ...row, id: editing ? editing.id : '__new__', status: '承認済' };
        const m = C.lateEarlyMinutes(rec, [...ED.records.filter(r => r.id !== rec.id), rec], ED.settings);
        calc.textContent = m.problem ? m.problem : `${kind}の時間：${C.fmtMinutes(m.actual)}（${m.counted ? '1時間を超えるため、全時間を累積します' : '1時間以内のため、記録のみです'}）`;
      } else if (kind === '休日出勤' && Number.isInteger(row.minutes) && row.minutes > 0) {
        calc.textContent = row.minutes >= C.RULES.holidayFullMinutes ? '6時間以上のため、代休1日を付与します（超えた時間は累積しません）。' : `6時間未満のため、${C.fmtMinutes(row.minutes)}を累積します（8時間ごとに代休1日）。`;
      } else if (kind === '有給' && editing === null) {
        const S = C.summarize(data, employeeId, C.isDate(row.date) ? C.periodOf(row.date).year : periodYear, todayStr());
        calc.textContent = selfMode()
          ? `いま申請できる有給：${C.fmtDays(S.paid.availableH)}（有給残数 ${C.fmtDays(S.paid.remainingH)} − 申請中 ${C.fmtDays(S.paid.pendingH)}）`
          : `いま追加で取得できる有給：${C.fmtDays(S.paid.remainingH)}`;
      }
    }
    function openRecord(r) {
      if (!data || !employeeId) return;
      const self = selfMode();
      if (self && r) return; // 本人は申請の修正をしない（取り下げてから申請し直す）
      editing = r || null; F.reset();
      $('.pl-record-dialog .pl-dialog-emp').textContent = `従業員：${employee().name}`;
      $('#plRecordTitle').textContent = self ? '有給申請' : r ? '勤怠の編集' : '勤怠登録';
      $('.pl-save').textContent = self ? '申請する' : '保存';
      if (r) {
        F.elements.kind.value = r.kind; F.elements.date.value = r.date || ''; setRadio('part', r.part || '全日');
        F.elements.special_kind.value = r.special_kind || C.SPECIAL_KINDS[0]; F.elements.time.value = r.time || '';
        F.elements.hours.value = r.minutes != null ? Math.floor(r.minutes / 60) : ''; F.elements.mins.value = r.minutes != null ? r.minutes % 60 : '';
        F.elements.swap_date.value = r.swap_date || ''; F.elements.note.value = r.note || '';
        F.elements.kind.disabled = true; // 区分を変えるときは、削除して登録し直す（集計の取り違えを防ぐ）
        const who = [r.created_by_name ? `登録：${r.created_by_name} ${slash(String(r.created_at || '').slice(0, 10))}` : '', r.approved_by_name ? `承認：${r.approved_by_name} ${slash(String(r.approved_at || '').slice(0, 10))}` : '', r.updated_by_name ? `最終更新：${r.updated_by_name} ${slash(String(r.updated_at || '').slice(0, 10))}` : ''].filter(Boolean).join('　');
        $('.pl-record-state').textContent = `状態：${r.status}` + (who ? `　${who}` : '');
      } else {
        F.elements.kind.disabled = self; F.elements.kind.value = '有給'; setRadio('part', '全日'); setRadio('mode', self ? '申請中' : '承認済'); // 本人は有給だけ
        F.elements.date.value = todayStr(); $('.pl-record-state').textContent = self ? '申請すると「申請中」になり、承認されると有給残数から引かれます。' : '';
      }
      $('.pl-delete').hidden = !r; $('.pl-approve').hidden = !(r && r.status === '申請中'); $('.pl-reject').hidden = !(r && r.status === '申請中');
      $('.pl-cancel-approval').hidden = !(r && r.status === '承認済');
      syncForm(); recordDialog.showModal();
    }
    F.addEventListener('input', syncForm); F.addEventListener('change', syncForm);
    F.addEventListener('submit', async e => {
      e.preventDefault(); if (busy) return;
      if (selfMode()) { await submitApplication(); return; }
      const row = formRow(), status = editing ? editing.status : (radio('mode') || '承認済');
      const id = editing ? editing.id : (F.dataset.pendingId || (F.dataset.pendingId = newId())); // 同じ登録の再送で二重にならないよう、IDを保存成功まで使い回す
      const errors = C.validateRecord({ ...row, id, status }, data);
      if (errors.length) { F.querySelector('.pl-form-error').textContent = errors.join('\n'); return; }
      const payload = { ...row }; if (!editing) payload.status = status;
      const ok = await run(() => API.saveRecord(id, editing ? editing.version : 0, payload), editing ? `${C.md(row.date)} の${row.kind}を保存しました。` : `${C.md(row.date)} の${row.kind}を登録しました。`, F.querySelector('.pl-form-error'));
      if (ok) { delete F.dataset.pendingId; recordDialog.close(); }
    });
    // 本人の有給の申請（日付・全日/午前/午後・備考だけを送る。区分・状態・従業員はデータベースが決める）
    async function submitApplication() {
      const row = { ...formRow(), kind: '有給' };
      const id = F.dataset.pendingId || (F.dataset.pendingId = newId()); // 再送で二重にならないよう、IDを申請成功まで使い回す
      const errors = C.validateApplication({ ...row, id }, data);
      if (errors.length) { F.querySelector('.pl-form-error').textContent = errors.join('\n'); return; }
      const ok = await run(() => API.applyLeave(id, row), `${C.md(row.date)} の有給を申請しました（承認されるまで「申請中」です）。`, F.querySelector('.pl-form-error'));
      if (ok) { delete F.dataset.pendingId; recordDialog.close(); }
    }
    recordDialog.addEventListener('close', () => { editing = null; delete F.dataset.pendingId; });
    $('.pl-close').addEventListener('click', () => recordDialog.close());
    $('.pl-delete').addEventListener('click', () => editing && removeRecord(editing, true));
    $('.pl-approve').addEventListener('click', () => editing && changeStatus(editing, '承認済', true));
    $('.pl-reject').addEventListener('click', () => editing && changeStatus(editing, '却下', true));
    $('.pl-cancel-approval').addEventListener('click', () => { if (editing && window.confirm('承認を取り消しますか？（集計から外れます。記録は「取消」として残ります）')) changeStatus(editing, '取消', true); });

    /* ---------- 設定のポップアップ ---------- */
    const GF = $('.pl-grant-form'), SF = $('.pl-setting-form');
    function resetGrantForm() {
      grantEditing = null; GF.reset(); expiryTouched = false;
      GF.elements.kind.value = '付与'; GF.elements.days.value = '14';
      GF.querySelector('.pl-grant-save').textContent = '付与を追加'; GF.querySelector('.pl-grant-error').textContent = '';
    }
    function resetSettingForm() {
      settingEditing = null; SF.reset();
      SF.elements.work_start.value = C.RULES.defaultWork.work_start; SF.elements.work_end.value = C.RULES.defaultWork.work_end;
      SF.querySelector('.pl-setting-save').textContent = '設定を追加'; SF.querySelector('.pl-setting-error').textContent = '';
    }
    GF.elements.grant_date.addEventListener('change', () => { if (!expiryTouched && C.isDate(GF.elements.grant_date.value)) GF.elements.expires_on.value = C.defaultExpiry(GF.elements.grant_date.value); });
    GF.elements.expires_on.addEventListener('input', () => { expiryTouched = true; });
    function renderSettings() {
      if (!data || !employeeId) return;
      settingsDialog.querySelector('.pl-dialog-emp').textContent = `従業員：${employee().name}`;
      const ED = empData(), sim = C.simulatePaid(ED.grants, ED.records, null), usedBy = new Map(sim.grants.map(x => [x.g.id, x.used]));
      const gt = $('.pl-grant-table tbody'); gt.replaceChildren();
      const grants = ED.grants.filter(g => !g.deleted_at).sort((a, b) => (a.grant_date < b.grant_date ? -1 : 1));
      if (!grants.length) { const tr = el('tr', 'pl-empty'); const td = el('td', '', 'まだ登録されていません。'); td.colSpan = 7; tr.append(td); gt.append(tr); }
      for (const g of grants) {
        const tr = el('tr');
        tr.append(el('td', '', g.kind), el('td', '', slash(g.grant_date)), el('td', '', C.fmtDays(Math.round(g.days * 2))), el('td', '', slash(g.expires_on)), el('td', '', C.fmtDays(usedBy.get(g.id) || 0)), el('td', '', g.memo || ''));
        const ops = el('td', 'pl-ops');
        ops.append(iconButton('pl-op-edit', ICON.edit, `${slash(g.grant_date)}の付与を編集`, () => {
          grantEditing = g; expiryTouched = true;
          GF.elements.kind.value = g.kind; GF.elements.grant_date.value = g.grant_date; GF.elements.days.value = String(g.days); GF.elements.expires_on.value = g.expires_on; GF.elements.memo.value = g.memo || '';
          GF.querySelector('.pl-grant-save').textContent = '付与を更新'; GF.querySelector('.pl-grant-error').textContent = '';
        }));
        ops.append(iconButton('pl-op-delete', ICON.trash, `${slash(g.grant_date)}の付与を削除`, async () => {
          const errors = C.validateGrantRemoval(g, data); const target = GF.querySelector('.pl-grant-error');
          if (errors.length) { target.textContent = errors.join('\n'); return; }
          if (!window.confirm(`${slash(g.grant_date)} の付与（${C.fmtDays(Math.round(g.days * 2))}）を削除しますか？`)) return;
          if (await run(() => API.deleteGrant(g.id, g.version), '付与を削除しました。', target)) resetGrantForm();
        }));
        tr.append(ops); gt.append(tr);
      }
      const stb = $('.pl-setting-table tbody'); stb.replaceChildren();
      const settings = ED.settings.filter(s => !s.deleted_at).sort((a, b) => (a.effective_from < b.effective_from ? -1 : 1));
      if (!settings.length) { const tr = el('tr', 'pl-empty'); const td = el('td', '', `まだ登録されていません（それまでは始業${C.RULES.defaultWork.work_start}・終業${C.RULES.defaultWork.work_end}で計算し、休憩の時間帯と基本給は未設定として扱います）。`); td.colSpan = 6; tr.append(td); stb.append(tr); }
      for (const s of settings) {
        const tr = el('tr');
        tr.append(el('td', '', slash(s.effective_from)), el('td', '', s.work_start), el('td', '', s.work_end), el('td', '', s.break_start ? `${s.break_start}〜${s.break_end}` : '未設定'), el('td', '', s.base_salary != null ? yen(s.base_salary) + '円' : '未設定'));
        const ops = el('td', 'pl-ops');
        ops.append(iconButton('pl-op-edit', ICON.edit, `${slash(s.effective_from)}の設定を編集`, () => {
          settingEditing = s;
          for (const k of ['effective_from', 'work_start', 'work_end', 'break_start', 'break_end']) SF.elements[k].value = s[k] || '';
          SF.elements.base_salary.value = s.base_salary != null ? String(s.base_salary) : '';
          SF.querySelector('.pl-setting-save').textContent = '設定を更新'; SF.querySelector('.pl-setting-error').textContent = '';
        }));
        ops.append(iconButton('pl-op-delete', ICON.trash, `${slash(s.effective_from)}の設定を削除`, async () => {
          if (!window.confirm(`${slash(s.effective_from)} から適用の設定を削除しますか？`)) return;
          const errs = C.validateSettingChange(employeeId, empData().settings.filter(x => !x.deleted_at && x.id !== s.id), data);
          if (errs.length) { SF.querySelector('.pl-setting-error').textContent = errs.join('\n'); return; }
          if (await run(() => API.deleteSetting(s.id, s.version), '設定を削除しました。', SF.querySelector('.pl-setting-error'))) resetSettingForm();
        }));
        tr.append(ops); stb.append(tr);
      }
      // 年度の確定
      const P = C.periodFromYear(periodYear), closing = latestClosing(), ended = todayStr() > P.end;
      $('.pl-close-state').textContent = `対象：${slash(P.start)} 〜 ${slash(P.end)}　` + (closing ? `確定済み（${slash(String(closing.closed_at || '').slice(0, 10))}${closing.closed_by_name ? '・' + closing.closed_by_name : ''}）` : ended ? '未確定' : '年度の途中のため、まだ確定できません');
      const btn = $('.pl-close-period'); btn.disabled = !ended || busy; btn.textContent = closing ? 'もう一度確定する' : 'この年度を確定する';
    }
    function openSettings() { if (!data || !employeeId || selfMode()) return; resetGrantForm(); resetSettingForm(); $('.pl-close-error').textContent = ''; renderSettings(); settingsDialog.showModal(); }
    GF.addEventListener('submit', async e => {
      e.preventDefault(); if (busy) return;
      const row = { employee_id: employeeId, kind: GF.elements.kind.value, grant_date: GF.elements.grant_date.value, days: GF.elements.days.value === '' ? NaN : Number(GF.elements.days.value), expires_on: GF.elements.expires_on.value, memo: GF.elements.memo.value.trim() };
      const id = grantEditing ? grantEditing.id : (GF.dataset.pendingId || (GF.dataset.pendingId = newId()));
      const errors = C.validateGrant({ ...row, id }, data); const target = GF.querySelector('.pl-grant-error');
      if (errors.length) { target.textContent = errors.join('\n'); return; }
      if (await run(() => API.saveGrant(id, grantEditing ? grantEditing.version : 0, row), grantEditing ? '付与を更新しました。' : '付与を追加しました。', target)) { delete GF.dataset.pendingId; resetGrantForm(); }
    });
    SF.addEventListener('submit', async e => {
      e.preventDefault(); if (busy) return;
      const v = k => SF.elements[k].value;
      const row = { employee_id: employeeId, effective_from: v('effective_from'), work_start: v('work_start'), work_end: v('work_end'), break_start: v('break_start') || null, break_end: v('break_end') || null, base_salary: v('base_salary') === '' ? null : Number(v('base_salary')) };
      const errors = C.checkSetting(row); const target = SF.querySelector('.pl-setting-error');
      const others = data.settings.filter(s => s.employee_id === employeeId && !s.deleted_at && (!settingEditing || s.id !== settingEditing.id));
      if (!errors.length && others.some(s => s.effective_from === row.effective_from)) errors.push('同じ適用開始日の設定がすでにあります。その行を編集してください。');
      const id = settingEditing ? settingEditing.id : (SF.dataset.pendingId || (SF.dataset.pendingId = newId()));
      if (!errors.length) errors.push(...C.validateSettingChange(employeeId, [...others, { ...row, id }], data));
      if (errors.length) { target.textContent = errors.join('\n'); return; }
      if (await run(() => API.saveSetting(id, settingEditing ? settingEditing.version : 0, row), settingEditing ? '設定を更新しました。' : '設定を追加しました。', target)) { delete SF.dataset.pendingId; resetSettingForm(); }
    });
    $('.pl-grant-reset').addEventListener('click', resetGrantForm);
    $('.pl-setting-reset').addEventListener('click', resetSettingForm);
    $('.pl-close-period').addEventListener('click', async () => {
      const P = C.periodFromYear(periodYear); if (todayStr() <= P.end || busy) return;
      if (!window.confirm(`${employee().name}さんの ${slash(P.start)}〜${slash(P.end)} の集計を確定しますか？\n（確定時の集計の控えが残ります。あとで記録を直しても、控えは変わりません）`)) return;
      const snapshot = C.closingSnapshot(C.summarize(data, employeeId, periodYear, todayStr()));
      await run(() => API.closePeriod(employeeId, P.start, snapshot), '年度の集計を確定しました。', $('.pl-close-error'));
    });
    $('.pl-settings-close').addEventListener('click', () => settingsDialog.close());

    /* ---------- 出力（CSV・Excel・有給管理簿） ---------- */
    function exportRows() {
      const ED = empData(), name = employee().name;
      return visibleRecords().map(r => {
        const m = (r.kind === '遅刻' || r.kind === '早退') ? C.lateEarlyMinutes(r, ED.records, ED.settings, { approvedOnly: true }) : null;
        return {
          従業員: name, 日付: r.date, 区分: r.kind, 内容: C.describeRecord(r, ED), 時間帯: r.part || '', 特別休暇の種類: r.special_kind || '', 時刻: r.time || '',
          '時間（分）': m && !m.problem ? m.actual : r.kind === '休日出勤' ? (r.minutes || 0) : '', 累積の対象: m && !m.problem ? (m.counted ? '対象' : '記録のみ') : '',
          日数: C.DAY_KINDS.includes(r.kind) ? C.halves(r.part) / 2 : '', 振替休日: r.swap_date || '', 状態: r.status, 備考: r.note || '',
          登録者: r.created_by_name || '', 登録日時: r.created_at || '', 承認者: r.approved_by_name || '', 承認日時: r.approved_at || '', 最終更新者: r.updated_by_name || '', 最終更新日時: r.updated_at || ''
        };
      });
    }
    function ledgerRows() {
      // 有給管理簿：基準日（付与日）・付与日数・有効期限・取得した日（時季）と日数・残日数
      const ED = empData(), name = employee().name, sim = C.simulatePaid(ED.grants, ED.records, null), today = todayStr();
      const recById = new Map(ED.records.map(r => [r.id, r]));
      const out = [];
      for (const x of sim.grants.slice().sort((a, b) => (a.g.grant_date < b.g.grant_date ? -1 : 1))) {
        const uses = sim.uses.filter(u => u.grantId === x.g.id);
        const base = { 従業員: name, 種類: x.g.kind, '基準日（付与日）': x.g.grant_date, 付与日数: Number(x.g.days), 有効期限: x.g.expires_on };
        if (!uses.length) out.push({ ...base, 取得日: '', 取得日数: '', 区分: '', 残日数: x.left / 2 });
        uses.forEach((u, i) => { const r = recById.get(u.recordId); out.push({ ...base, 取得日: r ? r.date : '', 取得日数: u.halves / 2, 区分: r && r.date > today ? '取得予定' : '取得実績', 残日数: i === uses.length - 1 ? x.left / 2 : '' }); });
      }
      return out;
    }
    const fileBase = () => { const P = C.periodFromYear(periodYear); return `${employee().name}_${P.start.slice(0, 4)}年度` + (month === 'all' ? '' : `_${month}`); };
    function toCsv(records) {
      if (!records.length) return '';
      const heads = Object.keys(records[0]);
      const line = vs => vs.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',');
      return '\uFEFF' + [line(heads), ...records.map(r => line(heads.map(h => (typeof r[h] === 'number' ? r[h] : safeCell(String(r[h]))))))].join('\r\n') + '\r\n';
    }
    function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
    function excel(rows, sheet, name) {
      if (typeof XLSX === 'undefined') { setStatus('Excel出力の部品を読み込めませんでした。CSV出力をお使いください。', 'error'); return false; }
      const wb = XLSX.utils.book_new(); const ws = XLSX.utils.json_to_sheet(rows.map(r => { const o = {}; for (const [k, v] of Object.entries(r)) o[k] = typeof v === 'string' ? safeCell(v) : v; return o; }));
      XLSX.utils.book_append_sheet(wb, ws, sheet); XLSX.writeFile(wb, name); return true;
    }
    // 出力は管理する人だけ（本人の画面にはボタンを出さない。念のため押されても何もしない）
    for (const s of ['.pl-csv', '.pl-excel', '.pl-ledger']) $(s).addEventListener('click', e => { if (selfMode()) e.stopImmediatePropagation(); });
    $('.pl-csv').addEventListener('click', () => { const rows = exportRows(); if (!rows.length) { setStatus('出力する記録がありません。', 'error'); return; } download(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }), `勤怠履歴_${fileBase()}.csv`); setStatus(`勤怠履歴（${rows.length}件）をCSVで出力しました。`, 'ok'); });
    $('.pl-excel').addEventListener('click', () => { const rows = exportRows(); if (!rows.length) { setStatus('出力する記録がありません。', 'error'); return; } if (excel(rows, '勤怠履歴', `勤怠履歴_${fileBase()}.xlsx`)) setStatus(`勤怠履歴（${rows.length}件）をExcelで出力しました。`, 'ok'); });
    $('.pl-ledger').addEventListener('click', () => {
      const rows = ledgerRows(); if (!rows.length) { setStatus('有給の付与が登録されていないため、管理簿を出力できません。', 'error'); return; }
      const name = `有給管理簿_${employee().name}`;
      if (typeof XLSX !== 'undefined') { if (excel(rows, '有給管理簿', name + '.xlsx')) setStatus('有給管理簿をExcelで出力しました（付与ごとの取得日・日数・残日数）。', 'ok'); }
      else { download(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }), name + '.csv'); setStatus('有給管理簿をCSVで出力しました。', 'ok'); }
    });

    /* ---------- 画面の操作 ---------- */
    $('.pl-add').addEventListener('click', () => openRecord(null));
    $('.pl-open-settings').addEventListener('click', openSettings);
    $('.pl-period').addEventListener('change', e => { periodYear = Number(e.target.value); month = 'all'; render(); });
    $('.pl-month').addEventListener('change', e => { month = e.target.value; renderTable(); });

    // 画面を開いたら読み込む（開くたびに最新を読み直す）
    // 有給管理を開いている間だけ、画面最上部の共通操作バー（表示月・全期間表示・CSV/Excel出力）を隠す（分割管理と同じ作り）。
    const syncTopBar = () => document.body.classList.toggle('paid-leave-active', visible());
    syncTopBar();
    new MutationObserver(() => { syncTopBar(); if (visible()) { if (!API.canUse()) { state = 'denied'; render(); setStatus('有給管理を使う権限がありません。', 'error'); return; } if (state !== 'loading') load(); } })
      .observe(section, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('sales-permissions-changed', applyAccess);
    applyAccess();
  });
})();
