/* 有給管理：データベースとのやりとり（Supabase の関数 lv_* だけを使う。表を直接は読み書きしない）
   ・使える人の判定はデータベース側の関数が行う。
     管理する人（吉田・矢部）は lv_allowed、本人（米山）は lv_self_employee が、ログインIDとメールが両方合うかを確かめる。
     画面側の判定（role）は、メニューと画面の形を決める目安にすぎない。
   ・本人は本人用の関数（lv_self_*）だけを呼ぶ。管理用の関数は画面からも呼ばない（呼んでもデータベースが断る）。
   ・ログイン中の人が途中で変わったら、その結果は使わない。 */
(() => {
  'use strict';
  const FLAG = 'HimenaviPaidLeaveEnabled';
  // メニューを出す人（目安）。本当の許可はデータベースが決める
  const ADMIN_EMAILS = Object.freeze(['yoshida@ysr-rs.co.jp', 'yabe@ysr-rs.co.jp']);   // すべての従業員を管理する
  const SELF_EMAILS = Object.freeze(['yoneyama@ysr-rs.co.jp']);                        // 自分の勤怠を見る・自分の有給を申請する
  const SELF_FUNCTIONS = Object.freeze(['lv_self_read', 'lv_self_apply', 'lv_self_withdraw', 'lv_self_summary_check']);
  const email = () => String((typeof currentLoginUser !== 'undefined' && currentLoginUser && currentLoginUser.email) || '').trim().toLowerCase();
  const identity = () => (typeof currentLoginUser !== 'undefined' && currentLoginUser ? currentLoginUser.id : null);
  // 'admin'（管理する人）・'self'（本人）・null（使えない）
  function role() {
    if (!(window[FLAG] === true && typeof canUseSalesApp === 'function' && canUseSalesApp())) return null;
    if (typeof isLimitedMenuUser === 'function' && isLimitedMenuUser()) return null;   // 税理士は使えない
    const e = email();
    if (ADMIN_EMAILS.includes(e)) return 'admin';
    if (SELF_EMAILS.includes(e)) return 'self';
    return null;
  }
  const canUsePaidLeave = () => role() !== null;
  function failure(message, outcome, code = '') { const e = Error(message); e.outcome = outcome; e.code = code; return e; }
  async function call(name, args = {}) {
    const r = role();
    if (!r || (r === 'self') !== SELF_FUNCTIONS.includes(name)) throw failure('有給管理を使う権限がありません。', 'not-sent');
    const user = identity();
    let response;
    try { response = await supabaseClient.rpc(name, args); }
    catch (error) { throw failure(String((error && error.message) || error || '通信エラー'), 'uncertain'); }
    if (user !== identity() || role() !== r) throw failure('ログイン状態が変わりました。', 'uncertain');
    const { data, error } = response || {};
    if (error) { const code = typeof error.code === 'string' ? error.code : ''; throw failure(String(error.message || '処理できませんでした。'), code ? 'rejected' : 'uncertain', code); }
    return data;
  }
  const arr = v => (Array.isArray(v) ? v : []);
  window.PaidLeaveAPI = Object.freeze({
    canUse: canUsePaidLeave,
    role,
    // 管理する人：すべての従業員の記録・付与・設定・確定を読む／本人：自分の分だけ（基本給・管理者の備考などは届かない）
    async load() {
      const r = role();
      const res = await call(r === 'self' ? 'lv_self_read' : 'lv_read');
      if (!res || res.protocol !== 1 || !Array.isArray(res.employees) || (r === 'self' && res.role !== 'self')) throw Error('有給管理の応答を確認できません。');
      return { role: r, employees: arr(res.employees), records: arr(res.records), grants: arr(res.grants), settings: arr(res.settings), closings: arr(res.closings) };
    },
    saveRecord: (id, version, row) => call('lv_save_record', { p_id: id, p_version: version, p_row: row }),
    setStatus: (id, version, status) => call('lv_set_status', { p_id: id, p_version: version, p_status: status }),
    deleteRecord: (id, version) => call('lv_delete_record', { p_id: id, p_version: version }),
    saveGrant: (id, version, row) => call('lv_save_grant', { p_id: id, p_version: version, p_row: row }),
    deleteGrant: (id, version) => call('lv_delete_grant', { p_id: id, p_version: version }),
    saveSetting: (id, version, row) => call('lv_save_setting', { p_id: id, p_version: version, p_row: row }),
    deleteSetting: (id, version) => call('lv_delete_setting', { p_id: id, p_version: version }),
    closePeriod: (employeeId, periodStart, snapshot) => call('lv_close_period', { p_employee_id: employeeId, p_period_start: periodStart, p_snapshot: snapshot }),
    // 本人：有給の申請（日付・全日/午前/午後・備考だけ）と、申請中の有給の取り下げ
    applyLeave: (id, row) => call('lv_self_apply', { p_id: id, p_row: { date: row.date, part: row.part, note: row.note } }),
    withdraw: (id, version) => call('lv_self_withdraw', { p_id: id, p_version: version }),
    // データベース側で同じ集計をした結果（画面の計算と一致しているかの確認用。読むだけ。本人には控除の参考額を返さない）
    serverSummary: (employeeId, periodYear) => (role() === 'self'
      ? call('lv_self_summary_check', { p_year: periodYear })
      : call('lv_summary_check', { p_employee_id: employeeId, p_year: periodYear }))
  });
})();
