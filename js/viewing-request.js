/* 内見依頼書（書類作成とは独立した画面）
   ・入力内容は画面の中だけで使い、保存・送信しない（データベース・ブラウザの保存領域・履歴に残さない）。
   ・名刺画像はサイト（公開リポジトリ）に置かない。ログイン中だけ Supabase の非公開の保存場所から読み込む。
   ・名刺は担当者ごとに別ファイル。差し替えは保存場所の同じ名前のファイルを入れ替えるだけ（下の CARDS）。
   ・印刷は既存画面の印刷設定（A4横など）の影響を受けないよう、独立した印刷用ページ（PC：見えない枠／スマートフォン：新しいタブ）で行う。 */
(() => {
  'use strict';
  const FEATURE_FLAG = 'HimenaviViewingRequestEnabled';
  const CARD_BUCKET = 'case-documents';
  // 弊社担当者と名刺画像の置き場所（担当者を増やす・差し替えるときはここと保存場所のファイルだけ）
  const CARDS = {
    yabe: { label: '矢部', path: 'templates/business-cards/yabe.png' },
    yoneyama: { label: '米山', path: 'templates/business-cards/yoneyama.png' }
  };
  const DEFAULT_CONTACT = 'ご担当者様';
  const GREETING = ['平素は格別のご高配を賜り、誠にありがとうございます。', 'この度、下記物件の内見をお願いしたく、', '依頼書を送付させていただきます。', 'ご紹介確認のほど、よろしくお願い申し上げます。'];

  const cards = new Map(); // key → { status: 'ok'|'missing'|'loading', url, promise }
  let openedWindow = null;
  const loggedIn = () => typeof canUseSalesApp === 'function' && canUseSalesApp();
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---- 表示用の整形 ---- */
  const toHalf = s => String(s ?? '').replace(/[０-９Ａ-Ｚａ-ｚ－]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).trim();
  // 号室：末尾の「号室」「号」は付けずに数字等だけを表示（ラベルが「号室」のため）
  function roomText(room) { return String(room ?? '').trim().replace(/\s*(号室|号)$/, '').trim(); }
  // 物件名：末尾に号室と同じ番号が（空白区切り、または「号室」付きで）入っていたら外す（号室の重複表示を防ぐ）
  function propertyText(name, room) {
    const n = String(name ?? '').trim(), r = roomText(room);
    if (!n || !r) return { text: n, stripped: false };
    const rr = toHalf(r).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = toHalf(n).match(new RegExp('^(.*?)(?:[\\s\\u3000]+(?:' + rr + ')(?:号室|号)?|(?:' + rr + ')(?:号室|号))$'));
    if (m && m[1].trim()) return { text: n.slice(0, m[1].length).trim(), stripped: true };
    return { text: n, stripped: false };
  }
  // 敬称：担当者名があれば担当者名に「様」（管理会社名には付けない）／管理会社名だけなら「御中」。入力済みの敬称は重ねない
  const COMPANY_TITLE = /[\s　]*(御中|様|殿)$/, PERSON_TITLE = /(様|殿|さん)$/;
  function honorific(company, contact) {
    const c = String(company ?? '').trim(), p = String(contact ?? '').trim();
    if (p) return { company: c.replace(COMPANY_TITLE, '').trim(), contact: PERSON_TITLE.test(p) ? p : p + ' 様' };
    if (!c) return { company: '', contact: '' };
    return { company: COMPANY_TITLE.test(c) ? c : c + ' 御中', contact: '' };
  }
  function dateText(v) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ''); if (!m) return '';
    const d = new Date(+m[1], +m[2] - 1, +m[3]); if (d.getMonth() !== +m[2] - 1) return '';
    return `${+m[1]}年${+m[2]}月${+m[3]}日`;
  }

  /* ---- 書類（A4縦1枚）のHTML。プレビューと印刷で同じものを使う ---- */
  const SHEET_CSS = `
@page{size:A4 portrait;margin:0}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.sheet{width:210mm;height:297mm;padding:6mm;overflow:hidden;color:#1a1a1a;font-family:"Yu Mincho","YuMincho","Hiragino Mincho ProN","Hiragino Mincho Pro","Noto Serif JP","Noto Serif CJK JP","MS PMincho",serif}
.frame{height:100%;border:.3mm solid #333;padding:12mm 13mm 9mm;display:flex;flex-direction:column}
.eyebrow{display:flex;align-items:center;justify-content:center;gap:7mm;font-family:Georgia,"Times New Roman",serif;font-size:9.5pt;letter-spacing:.42em;color:#222}
.eyebrow::before,.eyebrow::after{content:"";width:30mm;border-top:.3mm solid #333}
.title{margin:5mm 0 0;text-align:center;font-size:33pt;font-weight:700;letter-spacing:.32em;padding-left:.32em;line-height:1.2}
.title-rule{width:32mm;margin:4mm auto 0;border-top:.4mm solid #333}
.info{display:grid;grid-template-columns:1fr .3mm .78fr;column-gap:9mm;margin-top:10mm}
.info .divider{background:#333;margin:1mm 0 3mm}
.row{display:flex;align-items:flex-end;gap:4mm;border-bottom:.3mm solid #333;padding:0 1mm 1.6mm;min-height:11mm}
.row+.row{margin-top:5mm}
.lbl{flex:none;font-size:9pt;letter-spacing:.12em;padding-bottom:.6mm;white-space:nowrap}
.info .left .lbl{width:22mm}.info .right .lbl{width:24mm}
.val{flex:1;min-width:0;font-size:14pt;white-space:nowrap;overflow:hidden;line-height:1.3}
.greeting{margin:10mm 0 0;text-align:center;font-size:12pt;line-height:2.05;letter-spacing:.08em}
.band{display:flex;align-items:center;gap:4mm;margin-top:10mm}
.band::before,.band::after{content:"";flex:1;border-top:.3mm solid #333}
.band span{background:#2b2b2b;color:#fff;font-size:12.5pt;letter-spacing:.3em;padding:2.4mm 6mm 2.4mm calc(6mm + .3em)}
.props{margin-top:7mm}
.prop{display:grid;grid-template-columns:1fr 54mm;column-gap:9mm}
.prop+.prop{margin-top:6mm}
.cell{display:flex;align-items:stretch;border-bottom:.3mm solid #333;min-height:11mm}
.cell .lbl{width:30mm;background:#ececec;display:flex;align-items:center;justify-content:center;font-size:10.5pt;padding:0;margin-bottom:-.3mm}
.cell.room .lbl{width:21mm}
.cell .val{display:flex;align-items:center;padding:0 4mm;font-size:15pt}
.cell.room .val{justify-content:center}
.card{margin:auto auto 3mm;width:138mm;border:.3mm solid #333;padding:2mm;background:#fff}
.card img{display:block;width:100%;height:auto}
.card.missing{height:84mm;display:flex;align-items:center;justify-content:center;border-style:dashed;color:#555;font-size:12pt;text-align:center;line-height:1.8;font-family:sans-serif}
`;
  function sheetBody(v, card) {
    const p1 = propertyText(v.property1, v.room1), p2 = propertyText(v.property2, v.room2), names = honorific(v.company, v.contact);
    const staff = CARDS[v.staff];
    let cardHtml;
    if (!staff) cardHtml = '<div class="card missing">弊社担当者を選択してください</div>';
    else if (card && card.status === 'ok') cardHtml = `<div class="card"><img src="${esc(card.url)}" alt="${esc(staff.label)}の名刺"></div>`;
    else if (!card) cardHtml = `<div class="card missing">名刺はログイン中だけ表示します</div>`;
    else if (card.status === 'loading') cardHtml = `<div class="card missing">${esc(staff.label)}の名刺を読み込み中…</div>`;
    else cardHtml = `<div class="card missing">${esc(staff.label)}の名刺は未登録です<br>（名刺画像が登録されるまで印刷できません）</div>`;
    const prop = (p, room) => `<div class="prop"><div class="cell"><span class="lbl">物件名</span><span class="val fit">${esc(p.text)}</span></div><div class="cell room"><span class="lbl">号室</span><span class="val fit">${esc(roomText(room))}</span></div></div>`;
    return `<div class="sheet"><div class="frame">
<div class="eyebrow">PROPERTY VIEWING REQUEST</div>
<h1 class="title">内見依頼書</h1><div class="title-rule"></div>
<div class="info"><div class="left">
<div class="row"><span class="lbl">管理会社</span><span class="val fit">${esc(names.company)}</span></div>
<div class="row"><span class="lbl">ご担当者</span><span class="val fit">${esc(names.contact)}</span></div>
</div><div class="divider"></div><div class="right">
<div class="row"><span class="lbl">内見希望日</span><span class="val fit">${esc(dateText(v.date))}</span></div>
<div class="row"><span class="lbl">希望時間</span><span class="val fit">${esc(v.time.trim())}</span></div>
</div></div>
<p class="greeting">${GREETING.map(esc).join('<br>')}</p>
<div class="band"><span>内見希望物件</span></div>
<div class="props">${prop(p1, v.room1)}${prop(p2, v.room2)}</div>
${cardHtml}
</div></div>`;
  }
  // 欄からはみ出す長い文字は、その欄だけ文字を小さくして1行に収める
  function fitTexts(doc) {
    doc.querySelectorAll('.fit').forEach(el => {
      el.style.fontSize = ''; let size = parseFloat(doc.defaultView.getComputedStyle(el).fontSize);
      while (el.scrollWidth > el.clientWidth + 0.5 && size > 7) { size -= 0.5; el.style.fontSize = size + 'px'; }
    });
  }
  function fullHtml(v, card) {
    return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>内見依頼書</title><style>${SHEET_CSS}</style></head><body>${sheetBody(v, card)}</body></html>`;
  }

  /* ---- 名刺画像（ログイン中だけ、非公開の保存場所から） ---- */
  function forgetCards() { for (const c of cards.values()) if (c.url) URL.revokeObjectURL(c.url); cards.clear(); }
  function loadCard(key) {
    const staff = CARDS[key]; if (!staff) return Promise.resolve(null);
    const known = cards.get(key);
    if (known && (known.status === 'ok' || known.status === 'loading')) return known.promise || Promise.resolve(known);
    const entry = { status: 'loading', url: null };
    cards.set(key, entry); // 先に「読み込み中」として登録する（結果が出るまで画像も「未登録」も出さない）
    entry.promise = (async () => {
      await null;
      try {
        const client = typeof supabaseClient !== 'undefined' ? supabaseClient : null;
        if (!loggedIn() || !client || !client.storage || typeof client.storage.from !== 'function') throw Error('unavailable');
        const { data, error } = await client.storage.from(CARD_BUCKET).download(staff.path);
        if (error || !data || !data.size) throw Error('missing');
        const blob = data.type && data.type.startsWith('image/') ? data : new Blob([data], { type: 'image/png' });
        const url = URL.createObjectURL(blob);
        const ok = await new Promise(res => { const img = new Image(); img.onload = () => res(img.naturalWidth > 0); img.onerror = () => res(false); img.src = url; });
        if (!ok) { URL.revokeObjectURL(url); throw Error('not-image'); }
        if (cards.get(key) !== entry) { URL.revokeObjectURL(url); return entry; } // 途中でログアウト等により破棄された
        entry.status = 'ok'; entry.url = url;
      } catch { if (cards.get(key) === entry) { entry.status = 'missing'; } }
      entry.promise = null; return entry;
    })();
    return entry.promise;
  }

  /* ---- 画面 ---- */
  document.addEventListener('DOMContentLoaded', () => {
    if (window[FEATURE_FLAG] !== true) return; // 機能オフのときはメニュー・画面を作らない
    const host = document.querySelector('main .container'); if (!host) return;
    if (typeof SYSTEM_VIEW_SECTIONS === 'object' && SYSTEM_VIEW_SECTIONS) SYSTEM_VIEW_SECTIONS.viewingRequest = ['viewingRequestSection'];
    const anchor = document.querySelector('.sidebar-link[data-view="documentCreation"]') || document.querySelector('.sidebar-link[data-view="installmentManagement"]') || document.querySelector('.sidebar-link[data-view="salesManagement"]');
    if (anchor && !document.querySelector('.sidebar-link[data-view="viewingRequest"]')) {
      const link = document.createElement('button'); link.type = 'button'; link.className = 'sidebar-link'; link.dataset.view = 'viewingRequest';
      const label = document.createElement('span'); label.textContent = '　内見依頼書'; link.append(label); anchor.after(link);
    }
    const section = document.createElement('section');
    section.id = 'viewingRequestSection'; section.className = 'card vr system-view-hidden';
    const staffOptions = Object.entries(CARDS).map(([k, c]) => `<option value="${esc(k)}">${esc(c.label)}</option>`).join('');
    section.innerHTML = `
      <div class="section-title-area"><div><h2>内見依頼書</h2>
        <p class="section-description">管理会社へ送る内見依頼書（A4縦1枚）を作成して印刷します。入力内容は保存・送信されません。</p></div></div>
      <div class="vr-layout">
        <form class="vr-form" autocomplete="off" novalidate>
          <div class="form-group"><label for="vrCompany">管理会社名</label><input type="text" id="vrCompany" name="company" maxlength="60" autocomplete="off"></div>
          <div class="form-group"><label for="vrContact">管理会社の担当者名</label><input type="text" id="vrContact" name="contact" maxlength="40" autocomplete="off"><small class="vr-note">敬称は自動で付けます。担当者名がある場合は担当者名に「様」（管理会社名には付けません）、担当者名が空欄の場合は管理会社名に「御中」。入力済みの敬称は重ねません。</small></div>
          <div class="vr-two">
            <div class="form-group"><label for="vrDate">内見希望日</label><input type="date" id="vrDate" name="date" min="2000-01-01" max="2099-12-31" autocomplete="off"></div>
            <div class="form-group"><label for="vrTime">内見希望時間</label><input type="text" id="vrTime" name="time" maxlength="20" placeholder="例：14時ごろ" autocomplete="off"></div>
          </div>
          <div class="vr-two vr-prop">
            <div class="form-group"><label for="vrProperty1">物件名①</label><input type="text" id="vrProperty1" name="property1" maxlength="60" autocomplete="off"></div>
            <div class="form-group"><label for="vrRoom1">号室①</label><input type="text" id="vrRoom1" name="room1" maxlength="12" inputmode="text" autocomplete="off"></div>
          </div>
          <div class="vr-two vr-prop">
            <div class="form-group"><label for="vrProperty2">物件名②</label><input type="text" id="vrProperty2" name="property2" maxlength="60" autocomplete="off"></div>
            <div class="form-group"><label for="vrRoom2">号室②</label><input type="text" id="vrRoom2" name="room2" maxlength="12" inputmode="text" autocomplete="off"></div>
          </div>
          <small class="vr-note vr-strip-note" hidden></small>
          <div class="form-group"><label for="vrStaff">弊社担当者</label><select id="vrStaff" name="staff"><option value="">選択してください</option>${staffOptions}</select><small class="vr-note">選んだ担当者の名刺が書類の下部に入ります。</small></div>
          <p class="vr-status" role="status" aria-live="polite"></p>
          <div class="button-area vr-buttons">
            <button type="button" class="vr-print">印刷</button>
            <button type="button" class="vr-clear">入力内容のクリア</button>
          </div>
        </form>
        <div class="vr-preview-area"><h3>プレビュー（A4縦）</h3><div class="vr-preview"><div class="vr-scaler"><iframe class="vr-preview-frame" title="内見依頼書のプレビュー" tabindex="-1"></iframe></div></div></div>
      </div>`;
    host.append(section);
    const $ = s => section.querySelector(s), form = $('.vr-form'), frame = $('.vr-preview-frame');
    const FIELDS = ['company', 'contact', 'date', 'time', 'property1', 'room1', 'property2', 'room2', 'staff'];
    const readValues = () => Object.fromEntries(FIELDS.map(k => [k, form.elements[k].value]));
    const setStatus = (t, err = false) => { $('.vr-status').textContent = t; $('.vr-status').classList.toggle('vr-error', err); };

    // プレビュー：印刷と同じHTMLを、A4の実寸（210mm）で描いて縮小表示する
    frame.srcdoc = fullHtml(readValues(), null);
    function renderPreview() {
      const v = readValues(), card = cards.get(v.staff) || null;
      const doc = frame.contentDocument; if (!doc || !doc.body) return;
      doc.body.innerHTML = sheetBody(v, card); fitTexts(doc);
      const strips = [propertyText(v.property1, v.room1), propertyText(v.property2, v.room2)].map((p, i) => p.stripped ? `物件名${'①②'[i]}の末尾の号室は、号室欄にだけ表示します。` : '').filter(Boolean);
      $('.vr-strip-note').hidden = !strips.length; $('.vr-strip-note').textContent = strips.join(' ');
      resize();
    }
    function resize() {
      // 枠の幅は画面に合わせて CSS（width:100%）で決め、その幅から縮小率を求める（幅を固定しないので画面が狭くなっても追従する）
      const scaler = $('.vr-scaler'), sheetW = 793.7, sheetH = 1122.5; // 210mm×297mm（96dpi）
      const w = scaler.clientWidth; if (!w) return; const s = w / sheetW;
      frame.style.width = sheetW + 'px'; frame.style.height = sheetH + 'px'; frame.style.transform = `scale(${s})`;
      scaler.style.height = (sheetH * s) + 'px';
    }
    frame.addEventListener('load', renderPreview);
    if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe($('.vr-preview'));
    async function selectStaff() {
      const key = form.elements.staff.value;
      if (!CARDS[key] || !loggedIn()) { renderPreview(); return; }
      const pending = loadCard(key); renderPreview(); // 先に「読み込み中」にして、前の担当者の名刺を出さない
      await pending;
      if (form.elements.staff.value === key) { renderPreview(); const c = cards.get(key); if (c && c.status === 'missing') setStatus(`${CARDS[key].label}の名刺画像は未登録です。登録されるまで印刷できません。`, true); }
    }
    form.addEventListener('input', e => { setStatus(''); if (e.target === form.elements.staff) return; renderPreview(); });
    form.elements.staff.addEventListener('change', () => { setStatus(''); selectStaff(); });
    form.addEventListener('submit', e => e.preventDefault());

    function closeOutputs() {
      section.querySelectorAll('.vr-print-frame').forEach(f => f.remove());
      if (openedWindow && !openedWindow.closed) { try { openedWindow.close(); } catch {} }
      openedWindow = null;
    }
    function resetForm() { form.reset(); form.elements.contact.value = DEFAULT_CONTACT; }
    const isTouch = () => window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    // 名刺画像の読み込みを待ってから印刷する（最長3秒。待ち続けて印刷できなくなるのを防ぐ）
    function waitImages(doc) {
      const all = Promise.all([...doc.images].map(img => img.complete && img.naturalWidth ? 0 : new Promise(r => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); })));
      return Promise.race([all, new Promise(r => setTimeout(r, 3000))]);
    }
    $('.vr-print').onclick = async () => {
      const v = readValues(); // 押した時点の入力内容で印刷する
      if (!loggedIn()) return setStatus('ログインしてから使ってください。', true);
      if (!CARDS[v.staff]) return setStatus('弊社担当者を選択してください。', true);
      const card = cards.get(v.staff);
      if (!card || card.status !== 'ok') return setStatus(card && card.status === 'loading' ? '名刺を読み込み中です。少し待ってからもう一度押してください。' : `${CARDS[v.staff].label}の名刺画像は未登録のため印刷できません。`, true);
      const html = fullHtml(v, card);
      closeOutputs();
      if (isTouch()) { // スマートフォン：新しいタブに書類だけを表示して印刷
        const win = window.open('', '_blank'); openedWindow = win;
        if (!win) return setStatus('新しいタブを開けませんでした（ポップアップを許可してください）。', true);
        win.document.open(); win.document.write(html); win.document.close(); fitTexts(win.document);
        setStatus('新しいタブに内見依頼書を開きました。印刷画面が出ない場合は、共有→プリントから印刷してください。');
        await waitImages(win.document); if (openedWindow === win && !win.closed) { try { win.focus(); win.print(); } catch {} }
        return;
      }
      const pf = document.createElement('iframe'); pf.className = 'vr-print-frame'; pf.setAttribute('aria-hidden', 'true'); pf.tabIndex = -1;
      pf.srcdoc = html;
      pf.onload = async () => {
        try { fitTexts(pf.contentDocument); await waitImages(pf.contentDocument); pf.contentWindow.focus(); pf.contentWindow.print(); setStatus('印刷画面を開きました。'); }
        catch { setStatus('印刷画面を開けませんでした。もう一度お試しください。', true); }
      };
      section.append(pf);
    };
    $('.vr-clear').onclick = () => { closeOutputs(); resetForm(); renderPreview(); setStatus('入力内容をクリアしました。'); };
    // ログアウトしたら、入力内容・印刷用ページ・読み込んだ名刺を破棄する
    document.addEventListener('sales-permissions-changed', () => {
      if (loggedIn()) return;
      closeOutputs(); resetForm(); forgetCards(); renderPreview(); setStatus('');
    });
    new MutationObserver(() => { if (!section.classList.contains('system-view-hidden')) { renderPreview(); if (CARDS[form.elements.staff.value]) selectStaff(); } }).observe(section, { attributes: true, attributeFilter: ['class'] });
    resetForm();
  });
  window.HimenaviViewingRequest = { CARDS, CARD_BUCKET, propertyText, roomText, honorific, dateText, fullHtml, _forgetCards: forgetCards };
})();
