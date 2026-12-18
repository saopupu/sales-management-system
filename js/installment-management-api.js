/* 独立した分割管理専用。既存案件・売上APIは呼び出さない。 */
(() => {
  const allowed = () => typeof canUseSalesApp === 'function' && canUseSalesApp();
  const identity = () => typeof currentLoginUser !== 'undefined' ? currentLoginUser?.id : null;
  let editor = false;
  let generation = 0;
  // outcome: 'not-sent'＝送信前に中止 / 'uncertain'＝送信後に結果不明 / 'rejected'＝サーバーが処理を拒否（code付き）
  function failure(message, outcome, code = '') {
    const error = Error(message);
    error.outcome = outcome;
    error.code = code;
    return error;
  }
  async function call(name, args = {}) {
    if (window.HimenaviInstallmentEnabled !== true || !allowed()) throw failure('分割管理は未導入、または利用権限がありません。', 'not-sent');
    const user = identity();
    let response;
    try {
      response = await supabaseClient.rpc(name, args);
    } catch (error) {
      throw failure(String(error?.message || error || '通信エラー'), 'uncertain');
    }
    if (user !== identity() || !allowed()) throw failure('ログイン状態が変更されました。', 'uncertain');
    const { data, error } = response || {};
    if (error) {
      const code = typeof error.code === 'string' ? error.code : '';
      throw failure(String(error.message || '処理できませんでした。'), code ? 'rejected' : 'uncertain', code);
    }
    return data;
  }
  window.InstallmentAPI = {
    get canEdit() { return editor && allowed() && window.HimenaviInstallmentEnabled === true && canEditSalesManagement(); },
    reset() { editor = false; generation++; },
    async read(month) {
      const request = ++generation;
      editor = false;
      const result = await call('im_read', { p_month: month + '-01' });
      if (request !== generation) throw Error('取得要求が更新されました。');
      if (result?.protocol !== 1 || !Array.isArray(result.rows)) throw Error('分割管理の応答を確認できません。');
      editor = result.can_edit === true;
      return result.rows;
    },
    // 着金日がその月に入る案件（管理月は問わない・削除済みを除く）。月間集計の「着金済み」用。読むだけ。
    // 既存の閲覧ルール（分割管理を閲覧できる人だけが読める）を使う。データベースの変更は不要。
    async paidCases(month) {
      if (window.HimenaviInstallmentEnabled !== true || !allowed()) throw failure('分割管理は未導入、または利用権限がありません。', 'not-sent');
      const user = identity();
      const [y, m] = month.split('-').map(Number), next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
      const out = [];
      for (let from = 0; ; from += 1000) {
        let res;
        try {
          res = await supabaseClient.from('installment_management_cases').select('id,category,amount,payment_date,deleted_at')
            .gte('payment_date', month + '-01').lt('payment_date', next + '-01').is('deleted_at', null).order('id').range(from, from + 999);
        } catch (error) { throw failure(String(error?.message || error || '通信エラー'), 'uncertain'); }
        if (user !== identity() || !allowed()) throw failure('ログイン状態が変更されました。', 'uncertain');
        if (res?.error) throw failure(String(res.error.message || '取得できませんでした。'), 'rejected', String(res.error.code || ''));
        out.push(...(res.data || []));
        if ((res.data || []).length < 1000) break;
      }
      return out;
    },
    async save(id, version, row) {
      if (!this.canEdit) throw failure('編集権限がありません。', 'not-sent');
      return call('im_save', { p_id: id, p_version: version, p_row: row });
    },
    async remove(id, version) {
      if (!this.canEdit) throw failure('削除権限がありません。', 'not-sent');
      return call('im_delete', { p_id: id, p_version: version });
    }
  };

  /* ===== 添付書類（Storage の非公開バケット installment-attachments。既存の書類バケットは使わない） =====
     保存場所は <案件ID>/<添付ID>.<拡張子>。元のファイル名（日本語可）は表に記録する。
     失敗しても案件データには触れない。アップロードと登録はどちらも同じ添付IDで何度でもやり直せる。 */
  const BUCKET = 'installment-attachments';
  // 許可する形式（拡張子→形式）。DBの関数 im_attachment_mime とバケットの許可リストと同じ内容にする
  const TYPES = {
    pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
    heic: 'image/heic', heif: 'image/heif', doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', txt: 'text/plain'
  };
  const PREVIEW = ['pdf', 'jpg', 'jpeg', 'png', 'gif', 'webp'];   // ブラウザで表示できる形式
  const MAX_BYTES = 10 * 1024 * 1024, MAX_FILES = 20;
  // Storage 全体の上限（無料プラン＝1GB）。プランを変えたら、ここだけ直す
  const STORAGE_LIMIT_BYTES = 1024 * 1024 * 1024, WARN_RATIO = 0.8;
  const extOf = name => { const m = /\.([A-Za-z0-9]+)$/.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; };
  const storage = () => {
    const s = typeof supabaseClient !== 'undefined' ? supabaseClient?.storage : null;
    if (!s || typeof s.from !== 'function') throw failure('添付書類の保存先に接続できません。', 'not-sent');
    return s.from(BUCKET);
  };
  const editable = () => window.InstallmentAPI.canEdit;
  window.InstallmentAttachments = {
    MAX_BYTES, MAX_FILES, STORAGE_LIMIT_BYTES, WARN_RATIO, accept: Object.keys(TYPES).map(e => '.' + e).join(','),
    extOf, canPreview: name => PREVIEW.includes(extOf(name)),
    // 選んだファイルの確認。問題があれば理由（文字列）、なければ null
    check(file) {
      const ext = extOf(file?.name);
      if (!TYPES[ext]) return `「${file?.name || ''}」は添付できない形式です（PDF・画像・Word・Excel・PowerPoint・テキストのみ）。`;
      if (!(file.size > 0)) return `「${file.name}」は空のファイルです。`;
      if (file.size > MAX_BYTES) return `「${file.name}」は10MBを超えています（${(file.size / 1024 / 1024).toFixed(1)}MB）。`;
      if (file.name.length > 255) return `「${file.name.slice(0, 30)}…」はファイル名が長すぎます（255文字まで）。`;
      return null;
    },
    async list(month) {
      const result = await call('im_attachment_list', { p_month: month + '-01' });
      if (result?.protocol !== 1 || !Array.isArray(result.rows)) throw Error('添付書類の応答を確認できません。');
      return { rows: result.rows, usedBytes: Number(result.storage_used_bytes) || 0 };
    },
    // 1ファイルの保存：①Storage へアップロード → ②表へ登録。item は { id, caseId, file, stage } で、失敗したら stage を残して再試行に使う
    async upload(item) {
      if (!editable()) throw failure('編集権限がありません。', 'not-sent');
      const ext = extOf(item.file.name), path = `${item.caseId}/${item.id}.${ext}`;
      if (item.stage !== 'register') {
        let res;
        // 形式は拡張子から決めて付け直す（スマートフォン等でブラウザが形式を判定できず「不明」で送るのを防ぐ）
        const body = new Blob([item.file], { type: TYPES[ext] });
        try { res = await storage().upload(path, body, { contentType: TYPES[ext], upsert: false, cacheControl: '3600' }); }
        catch (error) { throw failure(String(error?.message || '通信エラー'), 'uncertain'); }
        const err = res?.error;
        // すでに同じ場所にある＝前回のアップロードが届いていた（同じ添付IDなので本人のファイル）→ 登録へ進む
        if (err && !/exist|duplicate/i.test(String(err.message || '')) && String(err.statusCode || '') !== '409') {
          const size = /size|too large|payload/i.test(String(err.message || '')) || String(err.statusCode || '') === '413';
          throw failure(size ? 'ファイルの容量が大きすぎるか、保存先の容量が不足しています。' : `ファイルを保存できませんでした：${err.message || '不明なエラー'}`, 'rejected', String(err.statusCode || ''));
        }
        item.stage = 'register';
      }
      try { return await call('im_attachment_add', { p_id: item.id, p_case_id: item.caseId, p_file_name: item.file.name, p_ext: ext }); }
      catch (error) { if (error.code === 'P0002') item.stage = 'upload'; throw error; }
    },
    // 登録できなかったファイルを片付ける（失敗しても点検SQLで見つけられるので、ここでは無視する）
    async discard(item) {
      if (item?.stage !== 'register' || !editable()) return;
      try { await storage().remove([`${item.caseId}/${item.id}.${extOf(item.file.name)}`]); } catch { /* 点検で整理 */ }
    },
    // 削除：①Storage のファイル → ②表の記録。どちらも、もう一度実行すれば最後まで進む
    async remove(att) {
      if (!editable()) throw failure('削除権限がありません。', 'not-sent');
      let res;
      try { res = await storage().remove([att.object_path]); }
      catch (error) { throw failure(String(error?.message || '通信エラー'), 'uncertain'); }
      if (res?.error) throw failure(`ファイルを削除できませんでした：${res.error.message || '不明なエラー'}`, 'rejected');
      return call('im_attachment_delete', { p_id: att.id });
    },
    // 開く・ダウンロード用の一時URL（60秒だけ有効）。download=true なら元のファイル名で保存される
    async url(att, download) {
      if (!allowed()) throw failure('利用権限がありません。', 'not-sent');
      const res = await storage().createSignedUrl(att.object_path, 60);
      if (res?.error || !res?.data?.signedUrl) throw Error('ファイルを開けませんでした（削除されたか、権限がありません）。');
      // ダウンロード時の名前は自分で付ける（supabase-js の download オプションは版によって名前を二重に符号化し、日本語名・拡張子が崩れるため）
      return download ? res.data.signedUrl + (res.data.signedUrl.includes('?') ? '&' : '?') + 'download=' + encodeURIComponent(att.file_name) : res.data.signedUrl;
    }
  };
})();
