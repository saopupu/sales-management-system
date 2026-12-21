/* 分割案内（スムーズ・ポケットカードの申込URLと案内文をコピーする画面）
   ・申込URLと案内文はプログラムに書かない。ログイン中だけ、Supabase の非公開の保存場所
     （case-documents/templates/installment-guide/config.json）から読み込み、画面の中（メモリ）だけで使う。
   ・読み込んだURLは「https」かつ下の ALLOWED_HOSTS のドメインのときだけ使う。違う・読めないときはコピーできない。
   ・お客様ごとの入力内容は保存しない（データベース・ブラウザの保存領域・履歴に残さない）。ログアウトで消す。
   ・保存場所への書き込み・削除はしない（読み込みだけ）。既存の画面・データ・ルールは変更しない。

   設定ファイル（config.json）の形：
   {
     "version": 1,
     "companies": {
       "smooth": { "url": "https://…", "text": "案内文。【勤務先】【年収】のように書いた所に入力内容が入る。【URL】の所に申込URL" },
       "pocket": { "url": "https://…", "text": "…【利用金額】【分割回数】【現住所】【勤務先】【年収】【預貯金額】…" }
     }
   }
   ・案内文に【URL】がないときは、案内文の最後に1行あけて申込URLを付ける。
   ・申込URLは設定ファイルの文字のまま使う（パラメータを含め、一切変えない）。 */
(() => {
  'use strict';
  const FEATURE_FLAG = 'HimenaviInstallmentGuideEnabled';
  const BUCKET = 'case-documents';
  const CONFIG_PATH = 'templates/installment-guide/config.json';
  const MAX_CONFIG_BYTES = 100 * 1024;
  const URL_TOKEN = '【URL】';
  // 申込URLとして認めるドメイン（各社の申込サイト）。この名前と完全に一致するときだけ使う（サブドメイン・似た名前は不可）。
  // ドメイン名は秘密ではないので、ここに書いてよい（申込URLそのものは書かない）。
  const ALLOWED_HOSTS = Object.freeze({
    smooth: Object.freeze(['smooth.jp']),
    pocket: Object.freeze(['neps.pocketcard.co.jp'])
  });
  const REAL_NOTE = 'は、お客様が実際に申告する内容を入力してください。';
  const COMPANIES = [
    { key: 'smooth', name: 'スムーズ', en: 'SMOOTH', note: '勤務先・年収' + REAL_NOTE, fields: [['workplace', '勤務先', '例：株式会社〇〇'], ['income', '年収', '例：350万円']] },
    { key: 'pocket', name: 'ポケットカード', en: 'POCKET CARD', note: '勤務先・年収・預貯金額' + REAL_NOTE, fields: [['amount', '利用金額', '例：150,000円'], ['count', '分割回数', '例：12回'], ['address', '現住所', '例：東京都〇〇区…'], ['workplace', '勤務先', '例：株式会社〇〇'], ['income', '年収', '例：350万円'], ['savings', '預貯金額', '例：50万円']] }
  ];
  const MSG = {
    loading: '申込URLを読み込んでいます…',
    loggedOut: 'ログインすると申込URLを読み込みます。',
    loadError: '申込URLを読み込めませんでした。コピーはできません。時間をおいて、もう一度この画面を開いてください。',
    companyError: 'この会社の申込URLを確認できないため、コピーできません。管理者に連絡してください。'
  };

  const loggedIn = () => typeof canUseSalesApp === 'function' && canUseSalesApp();
  const ICONS = {
    layers: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3.5 3.5 8 12 12.5 20.5 8z"/><path d="m3.5 12 8.5 4.5 8.5-4.5"/><path d="m3.5 16 8.5 4.5 8.5-4.5"/></svg>',
    link: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M10 13.5a4.5 4.5 0 0 0 6.4.4l2.8-2.8a4.5 4.5 0 0 0-6.4-6.4l-1.3 1.3"/><path d="M14 10.5a4.5 4.5 0 0 0-6.4-.4l-2.8 2.8a4.5 4.5 0 0 0 6.4 6.4l1.3-1.3"/></svg>',
    copy: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/></svg>',
    doc: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M13 3.5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h4"/><path d="M13 3.5v4h4"/><path d="M13 3.5 17 7.5v3"/><rect x="13" y="13" width="7" height="7.5" rx="1.5"/><path d="M15 13v-1.2a1.5 1.5 0 0 1 3 0V13"/></svg>'
  };

  /* ---- 設定ファイルの確認（ここを通ったものだけ使う） ---- */
  function hostAllowed(key, hostname) {
    const host = String(hostname || '').toLowerCase();
    return (ALLOWED_HOSTS[key] || []).some(d => host === String(d).toLowerCase());
  }
  function checkUrl(key, url) {
    if (typeof url !== 'string' || !url || url.length > 2000) return false;
    if (/[\s\u0000-\u001f\u007f]/.test(url)) return false; // 空白・改行・制御文字が入っていたら使わない
    let u; try { u = new URL(url); } catch { return false; }
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
    if (!url.toLowerCase().startsWith('https://')) return false;
    return hostAllowed(key, u.hostname);
  }
  function checkText(text) { return typeof text === 'string' && text.trim().length > 0 && text.length <= 4000; }
  // 戻り値：会社ごとに { ok, url, text }（ok=false のときは url・text を持たない）
  function parseConfig(raw) {
    let data; try { data = JSON.parse(String(raw).replace(/^\uFEFF/, '')); } catch { return null; } // 先頭のBOM（メモ帳などで付く印）は無視する
    if (!data || typeof data !== 'object' || data.version !== 1 || !data.companies || typeof data.companies !== 'object') return null;
    const out = {};
    for (const c of COMPANIES) {
      const v = Object.prototype.hasOwnProperty.call(data.companies, c.key) ? data.companies[c.key] : null;
      out[c.key] = v && typeof v === 'object' && checkUrl(c.key, v.url) && checkText(v.text) ? { ok: true, url: v.url, text: v.text } : { ok: false };
    }
    return out;
  }

  /* ---- 案内文を作る（入力が空の所は【項目名】のまま残す） ---- */
  // 戻り値：[{ text, filled|empty|url }] の並び（画面の表示とコピーの両方に使う）
  function buildParts(company, entry, values) {
    const tokens = new Map(company.fields.map(([k, label]) => ['【' + label + '】', k]));
    const pattern = new RegExp([...tokens.keys(), URL_TOKEN].map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
    let template = entry.text;
    if (!template.includes(URL_TOKEN)) template = template.replace(/\s+$/, '') + '\n\n' + URL_TOKEN;
    const parts = []; let last = 0, m;
    while ((m = pattern.exec(template))) {
      if (m.index > last) parts.push({ text: template.slice(last, m.index) });
      if (m[0] === URL_TOKEN) parts.push({ text: entry.url, kind: 'url' });
      else { const v = String(values[tokens.get(m[0])] || '').trim(); parts.push(v ? { text: v, kind: 'filled' } : { text: m[0], kind: 'empty' }); }
      last = m.index + m[0].length;
    }
    if (last < template.length) parts.push({ text: template.slice(last) });
    return parts;
  }
  const partsText = parts => parts.map(p => p.text).join('');
  // 案内文に使われている入力項目のうち、まだ入力していないもの
  function emptyLabels(company, entry, values) {
    return company.fields.filter(([k, label]) => entry.text.includes('【' + label + '】') && !String(values[k] || '').trim()).map(([, label]) => label);
  }

  /* ---- クリップボードへコピー ---- */
  async function copyToClipboard(text) {
    try {
      if (navigator.clipboard && window.isSecureContext && typeof navigator.clipboard.writeText === 'function') { await navigator.clipboard.writeText(text); return true; }
    } catch { /* 下の予備の方法を試す */ }
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.setAttribute('aria-hidden', 'true'); ta.tabIndex = -1;
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0';
    document.body.append(ta); ta.select(); ta.setSelectionRange(0, text.length);
    let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove(); return ok;
  }

  /* ---- 画面 ---- */
  document.addEventListener('DOMContentLoaded', () => {
    if (window[FEATURE_FLAG] !== true) return; // 機能オフのときはメニュー・画面を作らない
    const host = document.querySelector('main .container'); if (!host) return;
    if (typeof SYSTEM_VIEW_SECTIONS === 'object' && SYSTEM_VIEW_SECTIONS) SYSTEM_VIEW_SECTIONS.installmentGuide = ['installmentGuideSection'];
    const anchor = document.querySelector('.sidebar-link[data-view="viewingRequest"]');
    if (anchor && !document.querySelector('.sidebar-link[data-view="installmentGuide"]')) {
      const link = document.createElement('button'); link.type = 'button'; link.className = 'sidebar-link'; link.dataset.view = 'installmentGuide';
      const label = document.createElement('span'); label.textContent = '　分割案内'; link.append(label); anchor.after(link);
    }

    const section = document.createElement('section');
    section.id = 'installmentGuideSection'; section.className = 'ig system-view-hidden'; section.setAttribute('aria-labelledby', 'igTitle');
    section.innerHTML = `
      <div class="ig-hero">
        <span class="ig-hero-icon">${ICONS.layers}</span><span class="ig-hero-rule" aria-hidden="true"></span>
        <div class="ig-hero-text"><h2 id="igTitle" class="ig-title">分割案内</h2><p class="ig-subtitle" lang="en">INSTALLMENT GUIDE</p></div>
      </div>
      <div class="ig-body">
        <div class="ig-heading"><span class="ig-heading-icon">${ICONS.link}</span><h3>分割申込URL</h3></div>
        <div class="ig-lead"><p>ご案内に使用する申込URLをコピーしてご利用ください。</p><span class="ig-lead-rule" aria-hidden="true"></span></div>
        <p class="ig-note">お客様の情報は、案内文に入れるためだけに使います。保存されません（ログアウトすると消えます）。</p>
        <p class="ig-status" role="status" aria-live="polite"></p>
        <div class="ig-cards"></div>
      </div>`;
    const $ = s => section.querySelector(s);
    const cardsArea = $('.ig-cards');
    const cards = new Map(); // key → { company, el, inputs: Map, values() }

    for (const company of COMPANIES) {
      const el = document.createElement('article'); el.className = 'ig-card'; el.dataset.company = company.key;
      el.innerHTML = `
        <div class="ig-card-top">
          <div class="ig-brand"><h4 class="ig-brand-name"></h4><p class="ig-brand-en" lang="en"></p></div>
          <div class="ig-card-main">
            <span class="ig-common">${ICONS.link}<span>共通URL</span></span>
            <div class="ig-actions">
              <button type="button" class="ig-btn ig-copy-url" disabled>${ICONS.copy}<span>URLコピー</span></button>
              <button type="button" class="ig-btn ig-btn-gold ig-copy-text" disabled>${ICONS.doc}<span>案内文コピー</span></button>
            </div>
          </div>
        </div>
        <div class="ig-card-detail">
          <form class="ig-form" autocomplete="off" novalidate><p class="ig-detail-title">お客様ごとの入力</p><p class="ig-field-note"></p><div class="ig-fields"></div></form>
          <div class="ig-preview-area"><p class="ig-detail-title">コピーされる案内文</p><div class="ig-preview"></div></div>
          <p class="ig-card-status" role="status" aria-live="polite"></p>
        </div>`;
      el.querySelector('.ig-brand-name').textContent = company.name;
      el.querySelector('.ig-brand-en').textContent = company.en;
      el.querySelector('.ig-field-note').textContent = company.note;
      el.setAttribute('aria-label', company.name);
      const fieldsArea = el.querySelector('.ig-fields'); const inputs = new Map();
      company.fields.forEach(([k, label, placeholder], i) => {
        const id = `ig-${company.key}-${k}`;
        const wrap = document.createElement('div'); wrap.className = 'ig-field';
        const lab = document.createElement('label'); lab.htmlFor = id; lab.textContent = label;
        const input = document.createElement('input');
        Object.assign(input, { type: 'text', id, name: `ig_${company.key}_${i}`, placeholder, maxLength: k === 'address' ? 120 : 60, autocomplete: 'off', spellcheck: false });
        input.setAttribute('autocapitalize', 'off'); input.setAttribute('data-lpignore', 'true'); input.setAttribute('data-form-type', 'other');
        input.addEventListener('input', () => renderCard(company.key));
        wrap.append(lab, input); fieldsArea.append(wrap); inputs.set(k, input);
      });
      el.querySelector('.ig-form').addEventListener('submit', e => e.preventDefault());
      cards.set(company.key, { company, el, inputs, values: () => Object.fromEntries([...inputs].map(([k, inp]) => [k, inp.value])) });
      el.querySelector('.ig-copy-url').addEventListener('click', () => copyUrl(company.key));
      el.querySelector('.ig-copy-text').addEventListener('click', () => copyGuide(company.key));
      cardsArea.append(el);
    }
    host.append(section);

    /* ---- 状態（メモリだけ） ---- */
    let state = 'idle'; // idle | loading | ok | error | logged-out
    let config = null;  // parseConfig の結果
    let generation = 0; // ログアウト・再読み込みで古い読み込み結果を捨てるための番号
    const statusTimers = new Map();
    const setStatus = (text, kind = '') => { const s = $('.ig-status'); s.textContent = text; s.className = 'ig-status' + (kind ? ' ig-' + kind : ''); };
    function setCardStatus(key, text, kind = '') {
      const s = cards.get(key).el.querySelector('.ig-card-status');
      s.textContent = text; s.className = 'ig-card-status' + (kind ? ' ig-' + kind : '');
      clearTimeout(statusTimers.get(key));
      if (kind === 'ok') statusTimers.set(key, setTimeout(() => { if (s.textContent === text) { s.textContent = ''; s.className = 'ig-card-status'; } }, 6000));
    }

    function renderCard(key) {
      const card = cards.get(key), entry = config && config[key];
      const usable = state === 'ok' && entry && entry.ok;
      card.el.classList.toggle('ig-unavailable', !usable);
      card.el.querySelector('.ig-copy-url').disabled = !usable;
      card.el.querySelector('.ig-copy-text').disabled = !usable;
      const preview = card.el.querySelector('.ig-preview');
      preview.replaceChildren();
      if (!usable) {
        const p = document.createElement('span'); p.className = 'ig-preview-empty';
        p.textContent = state === 'loading' ? '読み込み中…' : state === 'ok' ? 'この会社の案内文は表示できません。' : '申込URLを読み込むと、ここに案内文が表示されます。';
        preview.append(p); return;
      }
      for (const part of buildParts(card.company, entry, card.values())) {
        if (!part.kind) { preview.append(document.createTextNode(part.text)); continue; }
        const span = document.createElement('span'); span.className = 'ig-part-' + part.kind; span.textContent = part.text; preview.append(span);
      }
    }
    function renderAll() {
      for (const key of cards.keys()) {
        renderCard(key);
        const entry = config && config[key];
        if (state === 'ok' && !(entry && entry.ok)) setCardStatus(key, MSG.companyError, 'error');
        else if (state !== 'ok') setCardStatus(key, '');
      }
      if (state === 'loading') setStatus(MSG.loading);
      else if (state === 'error') setStatus(MSG.loadError, 'error');
      else if (state === 'logged-out') setStatus(MSG.loggedOut);
      else setStatus('');
    }

    async function loadConfig() {
      if (!loggedIn()) { state = 'logged-out'; config = null; renderAll(); return; }
      if (state === 'loading' || state === 'ok') return;
      const my = ++generation; state = 'loading'; config = null; renderAll();
      let result = null;
      try {
        const client = typeof supabaseClient !== 'undefined' ? supabaseClient : null;
        if (!client || !client.storage || typeof client.storage.from !== 'function') throw Error('unavailable');
        const { data, error } = await client.storage.from(BUCKET).download(CONFIG_PATH);
        if (error || !data || typeof data.text !== 'function' || !data.size || data.size > MAX_CONFIG_BYTES) throw Error('missing');
        result = parseConfig(await data.text());
      } catch { result = null; }
      if (my !== generation) return; // 途中でログアウト等があった
      if (!loggedIn()) { state = 'logged-out'; config = null; renderAll(); return; }
      if (result) { state = 'ok'; config = result; } else { state = 'error'; config = null; }
      renderAll();
    }
    function forget() { generation++; config = null; state = 'idle'; for (const c of cards.values()) { c.inputs.forEach(inp => { inp.value = ''; }); } for (const t of statusTimers.values()) clearTimeout(t); statusTimers.clear(); }

    async function copyUrl(key) {
      const entry = config && config[key];
      if (state !== 'ok' || !entry || !entry.ok || !checkUrl(key, entry.url)) { setCardStatus(key, MSG.companyError, 'error'); return; }
      const ok = await copyToClipboard(entry.url);
      setCardStatus(key, ok ? '申込URLをコピーしました。' : 'コピーできませんでした。もう一度お試しください。', ok ? 'ok' : 'error');
    }
    async function copyGuide(key) {
      const card = cards.get(key), entry = config && config[key];
      if (state !== 'ok' || !entry || !entry.ok || !checkUrl(key, entry.url)) { setCardStatus(key, MSG.companyError, 'error'); return; }
      const values = card.values(), missing = emptyLabels(card.company, entry, values);
      if (missing.length && !window.confirm(`未入力の項目があります（${missing.join('・')}）。\nこのままコピーしますか？\n（未入力の所は【${missing[0]}】のように残ります）`)) { setCardStatus(key, 'コピーを取りやめました。'); return; }
      const ok = await copyToClipboard(partsText(buildParts(card.company, entry, values)));
      setCardStatus(key, ok ? '案内文（申込URLを含む）をコピーしました。' : 'コピーできませんでした。もう一度お試しください。', ok ? 'ok' : 'error');
    }

    // 画面を開いたときに読み込む（失敗していたら、開き直すたびに読み直す）
    const visible = () => !section.classList.contains('system-view-hidden');
    new MutationObserver(() => { if (visible()) { if (state !== 'ok' && state !== 'loading') { if (state === 'error') state = 'idle'; loadConfig(); } } }).observe(section, { attributes: true, attributeFilter: ['class'] });
    // ログアウトしたら、読み込んだ申込URL・案内文と入力内容を消す。ログインしたら（画面が開いていれば）読み込む
    document.addEventListener('sales-permissions-changed', () => {
      if (!loggedIn()) { forget(); state = 'logged-out'; renderAll(); return; }
      if (state === 'logged-out') state = 'idle';
      if (visible()) loadConfig(); else renderAll();
    });
    renderAll();
  });

  window.HimenaviInstallmentGuide = { ALLOWED_HOSTS, COMPANIES, CONFIG_PATH, checkUrl, parseConfig, buildParts, partsText, emptyLabels };
})();
