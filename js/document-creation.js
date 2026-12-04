/* =========================
   書類作成（INsupport利用規約兼申込同意書）
   - 原本PDFは変更しない。原本はサイト（公開リポジトリ）には置かない。
     ログイン中の利用者だけが、Supabase の非公開の保存場所（case-documents/templates/）から読み込む。
     まだ登録されていない・読めない場合は、端末にある原本PDFを選んで使う（サーバーへは送らない）。
     どちらの場合も、原本のSHA256が登録値と一致するときだけ使う。
   - 印刷用PDFは、ブラウザのメモリ内で「原本＋入力文字」をその都度作る（pdf-lib）。
   - 入力文字は端末の明朝体で高解像度の画像として描き、原本の記入欄の座標に重ねる（日本語の文字化けを防ぐ）。
   - 乙（正式名称）は原本に印字済みの「インサポート」をそのまま使う固定項目（追記・上書き・白塗りはしない）。
   - 入力内容・作ったPDFは、データベース・ブラウザの保存領域に保存せず、外部へ送信しない。ログアウト・クリアで破棄する。
   - 署名・同意を代わりに行う機能ではない（氏名は手入力の文字として印字するだけ）。
========================= */
(() => {
  const FEATURE_FLAG = 'HimenaviDocumentCreationEnabled';
  const TEMPLATE_BUCKET = 'case-documents';
  const TEMPLATE_PATH = 'templates/insupport-terms-original.pdf';
  // 原本のSHA256（読み込んだ原本がこれと違えば使わない＝差し替え・破損・別のPDFの検出）
  const ORIGINAL_SHA256 = '948ceee87fbaf24a1f113dad4050720907340e26de8bd356a8dbe857ebc3a6d0';
  const PDF_LIB_SRC = 'vendor/pdf-lib/1.17.1/pdf-lib.min.js';
  const PDFJS_SRC = 'vendor/pdfjs/4.10.38/pdf.min.mjs';
  const PDFJS_WORKER_SRC = 'vendor/pdfjs/4.10.38/pdf.worker.min.mjs';
  const FIXED_PARTY = 'インサポート';

  // 原本の記入欄の座標（単位：ポイント、原点は左下。pdf.js で原本の文字位置を読み取って決めた値）
  //   申込日：令和[年数]年[月]月[日]日 … 「令和」「年」「月」「日」の間の空白の中央に数字を置く
  //   【利用者】氏名（署名）： の右 / 電話番号： の右（右余白 x=565.15 まで）
  const LAYOUT = {
    fontSize: 7.92,
    minFontSize: 5,
    dateBaseline: 116.71,
    dateGaps: { year: [351.91, 368.14], month: [376.06, 392.28], day: [400.20, 416.06] },
    name: { x: 402.13, y: 86.45, maxRight: 565.15 },
    phone: { x: 345.99, y: 74.57, maxRight: 565.15 }
  };
  const FONT_FAMILY = '"Yu Mincho","YuMincho","Hiragino Mincho ProN","Hiragino Mincho Pro","MS Mincho","MS PMincho","Noto Serif JP","Noto Serif CJK JP","Source Han Serif JP",serif';
  const RENDER_SCALE = 8; // 文字画像の倍率（7.92pt → 約63px。印刷で約576dpi相当）

  let pdfLibPromise = null, pdfjsPromise = null, originalBytes = null, originalSource = '';
  let currentBlobUrl = null, renderSeq = 0, previewTimer = null, openedWindow = null;

  function absolute(path) { return new URL(path, document.baseURI).href; }
  function userError(message, extra = {}) { return Object.assign(Error(message), { userFacing: true }, extra); }
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script'); s.src = absolute(src); s.async = true;
      s.onload = resolve; s.onerror = () => reject(Error('部品を読み込めませんでした: ' + src));
      document.head.append(s);
    });
  }
  function getPdfLib() {
    if (!pdfLibPromise) pdfLibPromise = (window.PDFLib ? Promise.resolve() : loadScript(PDF_LIB_SRC)).then(() => {
      if (!window.PDFLib) throw Error('PDF部品（pdf-lib）を初期化できませんでした。');
      return window.PDFLib;
    }).catch(e => { pdfLibPromise = null; throw e; });
    return pdfLibPromise;
  }
  function getPdfjs() {
    if (!pdfjsPromise) pdfjsPromise = import(absolute(PDFJS_SRC)).then(m => {
      m.GlobalWorkerOptions.workerSrc = absolute(PDFJS_WORKER_SRC);
      return m;
    }).catch(e => { pdfjsPromise = null; throw e; });
    return pdfjsPromise;
  }
  async function sha256Hex(bytes) {
    const d = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  const loggedIn = () => typeof canUseSalesApp === 'function' && canUseSalesApp();

  /* ---- 原本の読み込み（ログイン中だけ。サイトには置かない） ---- */
  async function acceptOriginal(bytes, source) {
    if (!crypto.subtle) throw userError('この端末のブラウザでは原本の確認（SHA256）ができないため、作成できません。');
    if ((await sha256Hex(bytes)) !== ORIGINAL_SHA256) throw userError('選んだPDFは登録済みの原本と内容が違うため使えません（原本はそのままのファイルを選んでください）。');
    originalBytes = bytes; originalSource = source;
    return bytes;
  }
  async function getOriginalBytes() {
    if (!loggedIn()) throw userError('ログインしてから使ってください。');
    if (originalBytes) return originalBytes;
    const client = typeof supabaseClient !== 'undefined' ? supabaseClient : null;
    if (client && client.storage && typeof client.storage.from === 'function') {
      try {
        const { data, error } = await client.storage.from(TEMPLATE_BUCKET).download(TEMPLATE_PATH);
        if (!error && data) {
          const bytes = new Uint8Array(await data.arrayBuffer());
          if (crypto.subtle && (await sha256Hex(bytes)) !== ORIGINAL_SHA256) {
            throw userError('保存場所の原本PDFが登録済みの原本と内容が違うため使いません（管理者に連絡してください）。下の「原本PDFを選択」から、端末に保存してある原本を選ぶこともできます。', { needLocalFile: true });
          }
          return await acceptOriginal(bytes, 'storage');
        }
      } catch (e) { if (e.userFacing) throw e; }
    }
    throw userError('原本PDFを読み込めません。下の「原本PDFを選択」から、端末に保存してある原本を選んでください（サーバーへは送信しません）。', { needLocalFile: true });
  }
  function forgetOriginal() { originalBytes = null; originalSource = ''; }

  /* ---- 和暦（令和）への変換 ---- */
  function toReiwa(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3];
    const dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
    if (y < 2019 || (y === 2019 && mo < 5)) return { error: '令和（2019年5月1日）より前の日付は選べません。' };
    return { year: String(y - 2018), month: String(mo), day: String(d) };
  }
  function todayValue() {
    const n = new Date();
    return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0');
  }

  /* ---- 文字を画像にする（端末の明朝体。日本語の文字化けを防ぐ） ---- */
  function textImage(text, fontSizePt) {
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
    const px = fontSizePt * RENDER_SCALE;
    ctx.font = px + 'px ' + FONT_FAMILY;
    const m = ctx.measureText(text);
    const ascent = Math.max(m.actualBoundingBoxAscent || 0, px * 0.88), descent = Math.max(m.actualBoundingBoxDescent || 0, px * 0.12);
    const left = Math.max(0, m.actualBoundingBoxLeft || 0);
    const width = Math.ceil(Math.max(m.width, (m.actualBoundingBoxRight || 0) + left)) + 2;
    canvas.width = Math.max(1, width); canvas.height = Math.ceil(ascent + descent) + 2;
    ctx.font = px + 'px ' + FONT_FAMILY; ctx.fillStyle = '#000'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(text, left + 1, Math.ceil(ascent) + 1);
    return {
      dataUrl: canvas.toDataURL('image/png'),
      widthPt: canvas.width / RENDER_SCALE, heightPt: canvas.height / RENDER_SCALE,
      baselineFromBottomPt: (canvas.height - (Math.ceil(ascent) + 1)) / RENDER_SCALE,
      advancePt: m.width / RENDER_SCALE
    };
  }
  // 最大幅に収まるよう、必要なら文字を小さくする（最小 5pt。収まらなければ null）
  function fitTextImage(text, maxWidthPt) {
    for (let size = LAYOUT.fontSize; size >= LAYOUT.minFontSize - 1e-9; size -= 0.25) {
      const img = textImage(text, size);
      if (img.widthPt <= maxWidthPt) return img;
    }
    return null;
  }

  /* ---- 入力の確認 ---- */
  function validate(values) {
    const errors = [];
    const reiwa = toReiwa(values.date);
    if (!reiwa) errors.push('申込日を正しく入力してください。');
    else if (reiwa.error) errors.push(reiwa.error);
    if (values.phone && !/^[0-9０-９+＋()（）\-－ー‐ 　]+$/.test(values.phone)) errors.push('電話番号は数字・ハイフン・括弧・＋だけで入力してください。');
    return { errors, reiwa: reiwa && !reiwa.error ? reiwa : null };
  }

  /* ---- 印刷用PDFを作る（原本は変更しない。乙は原本の印字のまま） ---- */
  async function buildPdf(values) {
    const { errors, reiwa } = validate(values);
    if (errors.length) throw userError(errors.join(' '));
    const [PDFLib, original] = await Promise.all([getPdfLib(), getOriginalBytes()]);
    const doc = await PDFLib.PDFDocument.load(original.slice(), { updateMetadata: false });
    const page = doc.getPage(0);
    async function place(text, x, baselineY, maxRight, label) {
      if (!text) return;
      const img = fitTextImage(text, maxRight - x);
      if (!img) throw userError(label + 'が長すぎて記入欄に収まりません。');
      const png = await doc.embedPng(img.dataUrl);
      page.drawImage(png, { x: x - 1 / RENDER_SCALE, y: baselineY - img.baselineFromBottomPt, width: img.widthPt, height: img.heightPt });
    }
    async function placeCentered(text, [left, right], baselineY) {
      const img = fitTextImage(text, right - left);
      if (!img) throw userError('申込日の数字が記入欄に収まりません。');
      const png = await doc.embedPng(img.dataUrl);
      const x = left + ((right - left) - img.advancePt) / 2 - 1 / RENDER_SCALE;
      page.drawImage(png, { x, y: baselineY - img.baselineFromBottomPt, width: img.widthPt, height: img.heightPt });
    }
    await placeCentered(reiwa.year, LAYOUT.dateGaps.year, LAYOUT.dateBaseline);
    await placeCentered(reiwa.month, LAYOUT.dateGaps.month, LAYOUT.dateBaseline);
    await placeCentered(reiwa.day, LAYOUT.dateGaps.day, LAYOUT.dateBaseline);
    await place(values.name, LAYOUT.name.x, LAYOUT.name.y, LAYOUT.name.maxRight, '氏名');
    await place(values.phone, LAYOUT.phone.x, LAYOUT.phone.y, LAYOUT.phone.maxRight, '電話番号');
    return { bytes: await doc.save({ updateFieldAppearances: false }) };
  }

  /* ---- 画面 ---- */
  document.addEventListener('DOMContentLoaded', () => {
    if (window[FEATURE_FLAG] !== true) return; // 機能オフのときはメニュー・画面を作らない
    const host = document.querySelector('main .container'); if (!host) return;
    if (typeof SYSTEM_VIEW_SECTIONS === 'object' && SYSTEM_VIEW_SECTIONS) SYSTEM_VIEW_SECTIONS.documentCreation = ['documentCreationSection'];
    const anchor = document.querySelector('.sidebar-link[data-view="installmentManagement"]') || document.querySelector('.sidebar-link[data-view="salesManagement"]');
    if (anchor && !document.querySelector('.sidebar-link[data-view="documentCreation"]')) {
      const link = document.createElement('button'); link.type = 'button'; link.className = 'sidebar-link'; link.dataset.view = 'documentCreation';
      const label = document.createElement('span'); label.textContent = '　書類作成'; link.append(label); anchor.after(link);
    }
    const section = document.createElement('section');
    section.id = 'documentCreationSection'; section.className = 'card dc system-view-hidden';
    section.innerHTML = `
      <div class="section-title-area"><div><h2>書類作成</h2>
        <p class="section-description">INsupport利用規約兼申込同意書（原本PDF）に、申込日・氏名・電話番号を重ねて印刷・保存します。入力内容は保存・送信されません。</p></div></div>
      <div class="dc-layout">
        <form class="dc-form" autocomplete="off" novalidate>
          <div class="form-group"><label for="dcApplyDate">申込日</label><input type="date" id="dcApplyDate" name="applyDate" required min="2019-05-01" max="2118-12-31"><small class="dc-note dc-reiwa"></small></div>
          <div class="form-group"><label for="dcParty">乙（正式名称）</label><input type="text" id="dcParty" value="${FIXED_PARTY}" readonly aria-readonly="true" tabindex="-1" class="dc-fixed"><small class="dc-note">固定項目です。原本に印字されている「インサポート」をそのまま使います（追記・上書きはしません）。</small></div>
          <div class="form-group"><label for="dcUserName">【利用者】氏名（署名）</label><input type="text" id="dcUserName" name="userName" maxlength="40" autocomplete="off"><small class="dc-note">手入力の文字を印字するだけです。本人の署名・同意を代わりに行うものではありません。署名・同意は、印刷した書面にご本人が行ってください。</small></div>
          <div class="form-group"><label for="dcPhone">電話番号</label><input type="tel" id="dcPhone" name="phone" maxlength="20" inputmode="tel" autocomplete="off"></div>
          <div class="form-group dc-local" hidden><label for="dcOriginal">原本PDFを選択</label><input type="file" id="dcOriginal" accept="application/pdf,.pdf"><small class="dc-note">端末に保存してある原本（INsupport利用規約）を選んでください。この端末の中だけで使い、サーバーへは送信しません。</small></div>
          <p class="dc-status" role="status" aria-live="polite"></p>
          <div class="button-area dc-buttons">
            <button type="button" class="dc-print">印刷</button>
            <button type="button" class="dc-save">PDF保存</button>
            <button type="button" class="dc-clear">入力内容のクリア</button>
          </div>
        </form>
        <div class="dc-preview-area"><h3>PDFプレビュー</h3><div class="dc-preview"><canvas aria-label="印刷用PDFのプレビュー"></canvas></div></div>
      </div>`;
    host.append(section);
    const $ = s => section.querySelector(s), form = $('.dc-form'), canvas = $('canvas');
    const readValues = () => ({ date: $('[name="applyDate"]').value, name: $('[name="userName"]').value.trim(), phone: $('[name="phone"]').value.trim() });

    function setStatus(text, error = false) { $('.dc-status').textContent = text; $('.dc-status').classList.toggle('dc-error', error); }
    function revoke() { if (currentBlobUrl) { URL.revokeObjectURL(currentBlobUrl); currentBlobUrl = null; } }
    function clearCanvas() { canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height); }
    function closeOutputs() {
      revoke(); clearCanvas();
      section.querySelectorAll('.dc-print-frame').forEach(f => f.remove());
      if (openedWindow && !openedWindow.closed) { try { openedWindow.close(); } catch {} }
      openedWindow = null;
    }
    function resetForm() { $('[name="applyDate"]').value = todayValue(); $('[name="userName"]').value = ''; $('[name="phone"]').value = ''; $('#dcOriginal').value = ''; }
    function updateNotes() { const r = toReiwa(readValues().date); $('.dc-reiwa').textContent = r && !r.error ? `印刷時：令和${r.year}年${r.month}月${r.day}日` : (r && r.error) || ''; }
    function showError(e) {
      if (e && e.needLocalFile) $('.dc-local').hidden = false;
      setStatus(e && e.userFacing ? e.message : '作成できませんでした：' + ((e && e.message) || e), true);
    }
    // 押した時点の入力内容から作る。作成中に入力が変わったら使わない（変更前の内容で印刷・保存しない）
    async function makePdfFor(values) {
      const result = await buildPdf(values);
      if (JSON.stringify(readValues()) !== JSON.stringify(values)) throw userError('作成中に入力内容が変更されたため中止しました。もう一度押してください。');
      revoke();
      currentBlobUrl = URL.createObjectURL(new Blob([result.bytes], { type: 'application/pdf' }));
      return { ...result, url: currentBlobUrl };
    }
    async function renderPreview() {
      const seq = ++renderSeq; updateNotes(); setStatus('プレビューを作成中…');
      try {
        const result = await makePdfFor(readValues()); if (seq !== renderSeq) return;
        const pdfjs = await getPdfjs();
        const pdf = await pdfjs.getDocument({ data: result.bytes.slice(), isEvalSupported: false }).promise;
        const pg = await pdf.getPage(1); if (seq !== renderSeq) { pdf.destroy(); return; }
        const box = $('.dc-preview'), cssWidth = Math.max(240, box.clientWidth || 600);
        const base = pg.getViewport({ scale: 1 }), scale = cssWidth / base.width, ratio = Math.min(window.devicePixelRatio || 1, 3);
        const vp = pg.getViewport({ scale: scale * ratio });
        canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
        canvas.style.width = cssWidth + 'px'; // 高さは CSS（height:auto）で縦横比を保つ
        await pg.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
        pdf.destroy();
        if (seq === renderSeq) { $('.dc-local').hidden = originalSource !== 'local'; setStatus('プレビューを更新しました。' + (originalSource === 'local' ? '（端末で選んだ原本を使用）' : '')); }
      } catch (e) { if (seq === renderSeq) showError(e); }
    }
    function schedulePreview() { clearTimeout(previewTimer); previewTimer = setTimeout(renderPreview, 300); }
    form.addEventListener('input', e => {
      if (e.target && e.target.id === 'dcOriginal') return;
      revoke(); // 入力が変わったら、作成済みのPDF（変更前の内容）はすぐ使えなくする
      updateNotes(); schedulePreview();
    });
    form.addEventListener('submit', e => e.preventDefault());
    $('#dcOriginal').addEventListener('change', async () => {
      const file = $('#dcOriginal').files && $('#dcOriginal').files[0]; if (!file) return;
      try { await acceptOriginal(new Uint8Array(await file.arrayBuffer()), 'local'); setStatus('原本を確認しました。'); schedulePreview(); }
      catch (e) { $('#dcOriginal').value = ''; showError(e); }
    });

    const isTouch = () => window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    $('.dc-print').onclick = async () => {
      const values = readValues();
      // スマートフォンでは端末のPDF表示（共有→プリント）で印刷する。ポップアップ防止のため先に新しいタブを開く。
      if (openedWindow && !openedWindow.closed) { try { openedWindow.close(); } catch {} }
      const win = isTouch() ? window.open('', '_blank') : null; openedWindow = win;
      try {
        setStatus('印刷用PDFを作成中…'); const result = await makePdfFor(values);
        if (win) { win.location.href = result.url; setStatus('新しいタブのPDFから印刷してください（共有→プリント）。'); return; }
        section.querySelectorAll('.dc-print-frame').forEach(f => f.remove());
        const frame = document.createElement('iframe'); frame.className = 'dc-print-frame'; frame.src = result.url;
        frame.onload = () => { try { frame.contentWindow.focus(); frame.contentWindow.print(); setStatus('印刷画面を開きました。'); } catch { openedWindow = window.open(result.url, '_blank'); setStatus('新しいタブのPDFから印刷してください。'); } };
        section.append(frame);
      } catch (e) { if (win) { try { win.close(); } catch {} openedWindow = null; } showError(e); }
    };
    $('.dc-save').onclick = async () => {
      const values = readValues();
      try {
        setStatus('PDFを作成中…'); const result = await makePdfFor(values);
        const a = document.createElement('a'); a.href = result.url; a.download = 'INsupport利用規約兼申込同意書_' + values.date.replaceAll('-', '') + '.pdf';
        document.body.append(a); a.click(); a.remove(); setStatus('PDFを保存しました（端末のダウンロード先）。');
      } catch (e) { showError(e); }
    };
    $('.dc-clear').onclick = () => {
      clearTimeout(previewTimer); renderSeq++; closeOutputs(); resetForm(); updateNotes();
      setStatus('入力内容をクリアしました。'); schedulePreview();
    };
    // ログアウトしたら、入力内容・作成済みPDF・開いたタブ・読み込んだ原本を破棄する
    document.addEventListener('sales-permissions-changed', () => {
      if (loggedIn()) return;
      clearTimeout(previewTimer); renderSeq++; closeOutputs(); resetForm(); forgetOriginal(); updateNotes();
      $('.dc-local').hidden = true; setStatus('');
    });
    // 画面を開いたときにプレビューを作る（部品は開いたときだけ読み込む）
    new MutationObserver(() => { if (!section.classList.contains('system-view-hidden')) schedulePreview(); }).observe(section, { attributes: true, attributeFilter: ['class'] });
    resetForm(); updateNotes();
  });
  window.HimenaviDocumentCreation = { toReiwa, LAYOUT, buildPdf, ORIGINAL_SHA256, TEMPLATE_BUCKET, TEMPLATE_PATH, _forgetOriginal: forgetOriginal };
})();
