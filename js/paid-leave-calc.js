/* 有給管理：計算のルールだけ（画面・通信は持たない。テストしやすくするため独立させている）
   ・すべて「承認済」の記録だけを数える（申請中・却下・取消・取下げ・削除済みは数えない）。
     例外：本人の申請できる日数（availableH）と申請の確認（validateApplication）は、申請中の有給も引いて数える。
     遅刻・早退の時間は承認済の半休だけで計算する（申請中の半休で集計が変わらない）。入力の確認では申請中の半休も見て、
     半休と同じ日の遅刻・早退が矛盾しないこと（登録・編集・申請・承認・設定の変更のどれでも）を確かめる。
   ・日数は 0.5 日単位。内部では「半日 = 1」の整数で数え、小数の誤差を出さない。
   ・時刻は "HH:MM"、日付は "YYYY-MM-DD"（日本時間の暦日）。今日の日付は引数で受け取る（テストで固定できるように）。
   ・社内ルール（遅刻・早退の換算、代休の付与、控除の参考額）は下の RULES にまとめてある。 */
(() => {
  'use strict';

  const RULES = Object.freeze({
    periodStartMonth: 11,        // 年度：11月1日〜翌年10月31日
    dayMinutes: 480,             // 1日 = 実働8時間
    lateThreshold: 60,           // 遅刻・早退：1回ごとに60分以内は記録のみ。超えたら全時間を累積
    yearEndRoundUp: 240,         // 年度末の端数：4時間以上は欠勤1日相当、未満は切り捨て
    holidayFullMinutes: 360,     // 休日出勤：6時間以上なら代休1日（超過分は累積しない）
    deductionDivisor: 20,        // 控除の参考額：基本給 ÷ 20 × 日数（社内ルールによる試算）
    defaultWork: Object.freeze({ work_start: '10:00', work_end: '19:00', break_start: null, break_end: null, base_salary: null })
  });

  const KINDS = Object.freeze(['有給', '代休', '欠勤', '特別休暇', '遅刻', '早退', '休日出勤', '休日振替']);
  const DAY_KINDS = Object.freeze(['有給', '代休', '欠勤', '特別休暇']);   // 全日・午前・午後で取る区分
  const PARTS = Object.freeze(['全日', '午前', '午後']);
  const STATUSES = Object.freeze(['申請中', '承認済', '却下', '取消', '取下げ']);   // 取下げ：本人が承認前に取り下げた申請
  const SPECIAL_KINDS = Object.freeze(['忌引き', 'その他']);

  /* ---------- 日付・時刻 ---------- */
  const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
  function isDate(s) {
    const m = DATE_RE.exec(String(s || '')); if (!m) return false;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
  }
  const isTime = s => TIME_RE.test(String(s || ''));
  const toMin = s => { const m = TIME_RE.exec(String(s || '')); return m ? +m[1] * 60 + +m[2] : null; };
  function addDays(date, n) {
    const [y, m, d] = date.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d + n));
    return t.toISOString().slice(0, 10);
  }
  function addYears(date, n) {
    const [y, m, d] = date.split('-').map(Number);
    const last = new Date(Date.UTC(y + n, m, 0)).getUTCDate();   // 2/29 → 2/28
    return `${y + n}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
  }
  // 有効期限の初期値：付与日から2年（付与日の2年後の前日まで）
  const defaultExpiry = grantDate => addDays(addYears(grantDate, 2), -1);
  function periodOf(date) {
    const [y, m] = date.split('-').map(Number); const sy = m >= RULES.periodStartMonth ? y : y - 1;
    return periodFromYear(sy);
  }
  function periodFromYear(sy) {
    const mm = String(RULES.periodStartMonth).padStart(2, '0');
    const start = `${sy}-${mm}-01`;
    return { year: sy, start, end: addDays(addYears(start, 1), -1) };
  }
  const inRange = (d, s, e) => d >= s && d <= e;

  /* ---------- 半日単位の数え方 ---------- */
  const halves = part => (part === '全日' ? 2 : part === '午前' || part === '午後' ? 1 : 0);
  const fromHalves = h => h / 2;
  const fmtDays = h => { const v = h / 2; return (Number.isInteger(v) ? String(v) : v.toFixed(1)) + '日'; };
  function fmtMinutes(min) {
    const m = Math.max(0, Math.round(min || 0)); const h = Math.floor(m / 60), r = m % 60;
    return h && r ? `${h}時間${r}分` : h ? `${h}時間` : `${r}分`;
  }

  const live = r => r && !r.deleted_at;
  const approved = r => live(r) && r.status === '承認済';
  const holds = r => live(r) && (r.status === '承認済' || r.status === '申請中');  // 同じ日の重なりの確認に使う
  const asApproved = r => (live(r) && r.kind === '有給' && r.status === '申請中' ? { ...r, status: '承認済' } : r);   // 申請中の有給を、承認済と同じに数える
  const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : String(a.created_at || '').localeCompare(String(b.created_at || '')) || String(a.id).localeCompare(String(b.id)));

  /* ---------- 個人別設定（適用開始日つきの履歴） ---------- */
  // その日に使う設定。登録がなければ初期案（10:00〜19:00・休憩の時間帯は未設定・基本給は未設定）
  function settingAt(settings, date) {
    const list = (settings || []).filter(s => live(s) && s.effective_from <= date)
      .sort((a, b) => (a.effective_from < b.effective_from ? 1 : a.effective_from > b.effective_from ? -1 : 0));
    return list[0] ? { ...RULES.defaultWork, ...list[0], isDefault: false } : { ...RULES.defaultWork, isDefault: true };
  }
  function checkSetting(s) {
    const errors = [];
    if (!isDate(s.effective_from)) errors.push('適用開始日を入力してください。');
    const ws = toMin(s.work_start), we = toMin(s.work_end);
    if (ws === null || we === null) errors.push('始業・終業の時刻を入力してください。');
    else if (ws >= we) errors.push('終業は始業より後の時刻にしてください。');
    const hasBs = s.break_start != null && s.break_start !== '', hasBe = s.break_end != null && s.break_end !== '';
    if (hasBs !== hasBe) errors.push('休憩は開始と終了の両方を入力してください（未設定にする場合は両方とも空欄）。');
    if (hasBs && hasBe) {
      const bs = toMin(s.break_start), be = toMin(s.break_end);
      if (bs === null || be === null) errors.push('休憩の時刻が正しくありません。');
      else if (bs >= be) errors.push('休憩の終了は開始より後の時刻にしてください。');
      else if (ws !== null && we !== null && (bs <= ws || be >= we)) errors.push('休憩は始業と終業の間の時刻にしてください。');
    }
    if (s.base_salary != null && s.base_salary !== '' && !(Number.isInteger(Number(s.base_salary)) && Number(s.base_salary) >= 0 && Number(s.base_salary) <= 100000000)) errors.push('基本給は0以上の整数（円）で入力してください。');
    return errors;
  }

  /* ---------- 遅刻・早退の分数 ---------- */
  // [from, to) の間で、休憩の時間帯と重ならない分数
  function workMinutesBetween(from, to, s) {
    if (to <= from) return 0;
    let total = to - from;
    const bs = toMin(s.break_start), be = toMin(s.break_end);
    if (bs !== null && be !== null) total -= Math.max(0, Math.min(to, be) - Math.max(from, bs));
    return total;
  }
  // 同じ日の半休（午前・午後）を見て、その日の「始業・終業」を決める。休憩が未設定だと半休の区切りが分からない
  // approvedOnly：承認済の休みだけを見る（集計・表示用。承認前の申請で遅刻・早退の時間が変わらないように）。
  //               指定しないときは申請中も見る（入力の確認用。申請が承認されても矛盾しないように）
  function scheduleFor(date, records, settings, ignoreId, approvedOnly) {
    const s = settingAt(settings, date);
    const sameDay = (records || []).filter(r => (approvedOnly ? approved(r) : holds(r)) && r.id !== ignoreId && r.date === date && DAY_KINDS.includes(r.kind));
    const am = sameDay.some(r => r.part === '午前'), pm = sameDay.some(r => r.part === '午後'), full = sameDay.some(r => r.part === '全日');
    const hasBreak = toMin(s.break_start) !== null && toMin(s.break_end) !== null;
    let start = toMin(s.work_start), end = toMin(s.work_end), problem = '';
    if (full || (am && pm)) problem = 'この日は1日休みとして登録されています。';
    else if ((am || pm) && !hasBreak) problem = '半休と同じ日の遅刻・早退は、設定で休憩の時間帯を登録してから入力してください（午前・午後の区切りに使います）。';
    else { if (am) start = toMin(s.break_end); if (pm) end = toMin(s.break_start); }
    return { setting: s, start, end, am, pm, hasBreak, problem };
  }
  // 遅刻・早退1件の分数（actual：実際に不就労だった分数、counted：累積に入る分数）
  // opts.approvedOnly：集計・表示では true（承認済の半休だけで始業・終業を決める）
  function lateEarlyMinutes(rec, records, settings, opts) {
    const sc = scheduleFor(rec.date, records, settings, rec.id, !!(opts && opts.approvedOnly));
    const t = toMin(rec.time);
    if (sc.problem || t === null) return { actual: 0, counted: 0, problem: sc.problem || '時刻が正しくありません。' };
    let actual = 0;
    if (rec.kind === '遅刻') { if (t <= sc.start || t >= sc.end) return { actual: 0, counted: 0, problem: `出勤時刻は ${hhmm(sc.start)} より後、${hhmm(sc.end)} より前にしてください。` }; actual = workMinutesBetween(sc.start, t, sc.setting); }
    else { if (t >= sc.end || t <= sc.start) return { actual: 0, counted: 0, problem: `退勤時刻は ${hhmm(sc.start)} より後、${hhmm(sc.end)} より前にしてください。` }; actual = workMinutesBetween(t, sc.end, sc.setting); }
    return { actual, counted: actual > RULES.lateThreshold ? actual : 0, problem: '' };
  }
  const hhmm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

  /* ---------- 有給（期限が近いものから使う） ---------- */
  // 付与ごとの残りを、承認済の有給を日付順に引いて求める。足りない記録は shortages に入る
  function simulatePaid(grants, records, untilDate) {
    const gs = (grants || []).filter(live).map(g => ({ g, left: Math.round(Number(g.days) * 2), used: 0 }))
      .sort((a, b) => (a.g.expires_on < b.g.expires_on ? -1 : a.g.expires_on > b.g.expires_on ? 1 : a.g.grant_date < b.g.grant_date ? -1 : a.g.grant_date > b.g.grant_date ? 1 : String(a.g.id).localeCompare(String(b.g.id))));
    const uses = []; const shortages = [];
    const recs = (records || []).filter(r => approved(r) && r.kind === '有給' && (!untilDate || r.date < untilDate)).sort(byDate);
    for (const r of recs) {
      let need = halves(r.part);
      for (const x of gs) {
        if (!need) break;
        if (x.left <= 0 || r.date < x.g.grant_date || r.date > x.g.expires_on) continue;
        const take = Math.min(need, x.left); x.left -= take; x.used += take; need -= take;
        uses.push({ recordId: r.id, grantId: x.g.id, halves: take });
      }
      if (need) shortages.push({ recordId: r.id, date: r.date, halves: need });
    }
    return { grants: gs, uses, shortages };
  }

  /* ---------- 代休（休日出勤から付与。失効・リセットなし） ---------- */
  function simulateComp(records) {
    const events = [];
    let acc = 0;
    const work = (records || []).filter(r => approved(r) && r.kind === '休日出勤').sort(byDate);
    for (const r of work) {
      const min = Math.max(0, Math.round(Number(r.minutes) || 0));
      if (min >= RULES.holidayFullMinutes) events.push({ date: r.date, recordId: r.id, earn: 2, reason: '6時間以上' });
      else {
        acc += min;
        while (acc >= RULES.dayMinutes) { acc -= RULES.dayMinutes; events.push({ date: r.date, recordId: r.id, earn: 2, reason: '累積8時間' }); }
      }
      events.push({ date: r.date, recordId: r.id, accAfter: acc });
    }
    return { events, accumulated: acc };
  }

  /* ---------- 年度の集計 ---------- */
  function summarize(data, employeeId, periodYear, today) {
    const P = periodFromYear(periodYear);
    const mine = arr => (arr || []).filter(x => x.employee_id === employeeId);
    const grants = mine(data.grants).filter(live), records = mine(data.records).filter(live), settings = mine(data.settings).filter(live);
    const warnings = [];

    // 有給
    const before = simulatePaid(grants, records, P.start);           // 年度の初日より前の分だけ引いた残り
    // 年度末（10/31）までの記録だけを引いた残り。翌年度の取得で、この年度の残数・確定値が変わらないようにする
    const all = simulatePaid(grants, records, addDays(P.end, 1));
    const leftBefore = new Map(before.grants.map(x => [x.g.id, x.left]));
    const leftAll = new Map(all.grants.map(x => [x.g.id, x.left]));
    let carryH = 0, grantH = 0;
    for (const g of grants) {
      if (g.grant_date < P.start && g.expires_on >= P.start) carryH += leftBefore.get(g.id) || 0;
      if (inRange(g.grant_date, P.start, P.end)) grantH += Math.round(Number(g.days) * 2);
    }
    const paidRecs = records.filter(r => approved(r) && r.kind === '有給' && inRange(r.date, P.start, P.end));
    const usedActualH = paidRecs.filter(r => r.date <= today).reduce((s, r) => s + halves(r.part), 0);
    const usedPlannedH = paidRecs.filter(r => r.date > today).reduce((s, r) => s + halves(r.part), 0);
    const pendingH = records.filter(r => r.status === '申請中' && r.kind === '有給' && inRange(r.date, P.start, P.end)).reduce((s, r) => s + halves(r.part), 0);
    // この年度の中で期限が来る（来た）付与の、使われなかった残り＝失効
    let expiredH = 0, expiringSoon = [];
    for (const g of grants) {
      const left = leftAll.get(g.id) || 0;
      if (left > 0 && inRange(g.expires_on, P.start, P.end)) {
        if (g.expires_on < today) expiredH += left; else expiringSoon.push({ date: g.expires_on, halves: left });
      }
    }
    // 今の時点で使える残り（年度末までに期限が来るものは、期限前まで使える）
    // 終わった年度は「年度末の翌日にも有効な分」（10/31で失効した分は除く。繰越＋付与−消化−失効＝残数）
    const refDate = today < P.start ? P.start : today;
    const remainingH = grants.filter(g => (today > P.end ? g.grant_date <= P.end && g.expires_on > P.end : g.grant_date <= refDate && g.expires_on >= refDate))
      .reduce((s, g) => s + (leftAll.get(g.id) || 0), 0);
    // 本人が申請できる日数：申請中の有給も承認済と同じに引いた残り（データベースの lv_self_apply と同じ考え方。足りない分があれば 0）
    const withPending = simulatePaid(grants, records.map(asApproved), null);
    const leftP = new Map(withPending.grants.map(x => [x.g.id, x.left]));
    const availableH = withPending.shortages.length ? 0
      : grants.filter(g => g.grant_date <= refDate && g.expires_on >= refDate).reduce((s, g) => s + (leftP.get(g.id) || 0), 0);
    const shortages = all.shortages.filter(s => inRange(s.date, P.start, P.end));
    if (shortages.length) warnings.push(`有給の残日数を超えている承認済の記録があります（${shortages.map(s => s.date.slice(5).replace('-', '/')).join('・')}）。付与の登録を確認してください。`);

    // 年5日の取得（付与10日以上の付与日から1年間）
    const fiveDay = grants.filter(g => (g.kind || '付与') === '付与' && Number(g.days) >= 10 && inRange(g.grant_date, P.start, P.end))
      .sort((a, b) => (a.grant_date < b.grant_date ? -1 : 1)).map(g => {
        const until = addDays(addYears(g.grant_date, 1), -1);
        const rs = records.filter(r => approved(r) && r.kind === '有給' && inRange(r.date, g.grant_date, until));
        const takenH = rs.filter(r => r.date <= today).reduce((s, r) => s + halves(r.part), 0);
        const plannedH = rs.filter(r => r.date > today).reduce((s, r) => s + halves(r.part), 0);
        return { grantDate: g.grant_date, until, takenH, plannedH, shortH: Math.max(0, 10 - takenH - plannedH) };
      });

    // 代休
    const comp = simulateComp(records);
    const compEarnBefore = comp.events.filter(e => e.earn && e.date < P.start).reduce((s, e) => s + e.earn, 0);
    const compEarnIn = comp.events.filter(e => e.earn && inRange(e.date, P.start, P.end)).reduce((s, e) => s + e.earn, 0);
    const compRecs = records.filter(r => approved(r) && r.kind === '代休');
    const compUsedBefore = compRecs.filter(r => r.date < P.start).reduce((s, r) => s + halves(r.part), 0);
    const compIn = compRecs.filter(r => inRange(r.date, P.start, P.end));
    const compUsedActualH = compIn.filter(r => r.date <= today).reduce((s, r) => s + halves(r.part), 0);
    const compUsedPlannedH = compIn.filter(r => r.date > today).reduce((s, r) => s + halves(r.part), 0);
    const compCarryH = compEarnBefore - compUsedBefore;
    const compRemainingH = compCarryH + compEarnIn - compUsedActualH - compUsedPlannedH;
    const accEvents = comp.events.filter(e => e.accAfter !== undefined && e.date <= P.end);
    const holidayAcc = accEvents.length ? accEvents[accEvents.length - 1].accAfter : 0;
    const holidayMinutesIn = records.filter(r => approved(r) && r.kind === '休日出勤' && inRange(r.date, P.start, P.end)).reduce((s, r) => s + (Number(r.minutes) || 0), 0);
    if (compRemainingH < 0) warnings.push('代休の消化が付与を超えています。記録を確認してください。');

    // 遅刻・早退（年度ごとに累積。8時間ごとに欠勤1日相当、年度末に端数処理してリセット）
    const le = records.filter(r => approved(r) && (r.kind === '遅刻' || r.kind === '早退') && inRange(r.date, P.start, P.end)).sort(byDate);
    let accLE = 0, actualLE = 0; const conversions = []; let leProblems = 0;
    for (const r of le) {
      const m = lateEarlyMinutes(r, records, settings, { approvedOnly: true });
      if (m.problem) { leProblems++; continue; }
      actualLE += m.actual;
      if (!m.counted) continue;
      accLE += m.counted;
      while (accLE >= RULES.dayMinutes) { accLE -= RULES.dayMinutes; conversions.push({ date: r.date, halves: 2, reason: '累積8時間' }); }
    }
    const yearEnded = today > P.end;
    let yearEndRound = null;
    if (yearEnded) {
      yearEndRound = { remainder: accLE, roundedUp: accLE >= RULES.yearEndRoundUp };
      if (yearEndRound.roundedUp) conversions.push({ date: P.end, halves: 2, reason: '年度末の端数（4時間以上）' });
    }
    if (leProblems) warnings.push(`計算できない遅刻・早退の記録が${leProblems}件あります（休憩の時間帯の設定や、同じ日の休暇を確認してください）。`);

    // 欠勤と控除の参考額（その日に適用されていた基本給を使う）
    const absences = records.filter(r => approved(r) && r.kind === '欠勤' && inRange(r.date, P.start, P.end)).sort(byDate);
    const absentH = absences.reduce((s, r) => s + halves(r.part), 0);
    const convertedH = conversions.reduce((s, c) => s + c.halves, 0);
    // 誤差を出さないよう「基本給×半日数」の合計を整数で出し、最後に 2×20 で割って1円未満を切り捨てる（データベースと同じ計算）
    let numer = 0, salaryMissing = false;
    for (const item of [...absences.map(r => ({ date: r.date, halves: halves(r.part) })), ...conversions]) {
      const sal = settingAt(settings, item.date).base_salary;
      if (sal == null || sal === '') { salaryMissing = true; continue; }
      numer += Number(sal) * item.halves;
    }
    const deduction = Math.floor(numer / (2 * RULES.deductionDivisor));
    if (!settings.some(s => toMin(s.break_start) !== null)) warnings.push('休憩の時間帯が未設定です（遅刻・早退の時間から休憩を除くために使います）。設定から登録してください。');

    return {
      period: P, today,
      paid: { grantH, carryH, totalH: grantH + carryH, usedActualH, usedPlannedH, pendingH, expiredH, expiringSoon, remainingH, availableH, shortages, fiveDay },
      comp: { carryH: compCarryH, earnedH: compEarnIn, totalH: compCarryH + compEarnIn, usedActualH: compUsedActualH, usedPlannedH: compUsedPlannedH, remainingH: compRemainingH, holidayAcc, holidayMinutesIn },
      lateEarly: { accumulated: yearEnded ? 0 : accLE, actualMinutes: actualLE, conversions, yearEndRound, count: le.length },
      absence: { absentH, convertedH, totalH: absentH + convertedH, deduction, salaryMissing: salaryMissing || !settings.some(s => s.base_salary != null && s.base_salary !== '') },
      warnings
    };
  }

  // 年度確定の控え（確定時の値。あとから基本給や記録を変えても、この控えは変わらない）
  function closingSnapshot(sum) {
    return {
      v: 1, period_start: sum.period.start, period_end: sum.period.end,
      paid: { granted: fromHalves(sum.paid.grantH), carried: fromHalves(sum.paid.carryH), used: fromHalves(sum.paid.usedActualH + sum.paid.usedPlannedH), expired: fromHalves(sum.paid.expiredH), remaining: fromHalves(sum.paid.remainingH) },
      comp: { earned: fromHalves(sum.comp.earnedH), used: fromHalves(sum.comp.usedActualH + sum.comp.usedPlannedH), remaining: fromHalves(sum.comp.remainingH), holiday_acc_minutes: sum.comp.holidayAcc },
      late_early: { actual_minutes: sum.lateEarly.actualMinutes, converted_days: fromHalves(sum.absence.convertedH), year_end_remainder_minutes: sum.lateEarly.yearEndRound ? sum.lateEarly.yearEndRound.remainder : null },
      absence: { absent_days: fromHalves(sum.absence.absentH), converted_days: fromHalves(sum.absence.convertedH), total_days: fromHalves(sum.absence.totalH), deduction_reference_yen: sum.absence.deduction }
    };
  }
  // 確定時と今の計算が違う項目（確定後に記録を直したときの表示用）
  function snapshotDiff(saved, now) {
    const out = [];
    const walk = (a, b, path) => {
      for (const k of Object.keys(b || {})) {
        const av = a ? a[k] : undefined, bv = b[k];
        if (bv && typeof bv === 'object') walk(av, bv, path + k + '.');
        else if (av !== bv) out.push(path + k);
      }
    };
    walk(saved, now, ''); return out;
  }

  /* ---------- 入力の確認（保存前。サーバー側でも同じ確認をする） ---------- */
  // rec：保存しようとしている記録（status は保存後の状態）。data：今のデータ全体
  function validateRecord(rec, data) {
    const errors = [];
    const records = (data.records || []).filter(r => r.employee_id === rec.employee_id && live(r) && r.id !== rec.id);
    const settings = (data.settings || []).filter(s => s.employee_id === rec.employee_id && live(s));
    const grants = (data.grants || []).filter(g => g.employee_id === rec.employee_id && live(g));
    if (!KINDS.includes(rec.kind)) errors.push('区分を選んでください。');
    if (!isDate(rec.date)) errors.push('日付を入力してください。');
    if (!STATUSES.includes(rec.status)) errors.push('状態が正しくありません。');
    if (String(rec.note || '').length > 1000) errors.push('備考は1000文字以内にしてください。');
    if (errors.length) return errors;
    const counts = ['承認済', '申請中'].includes(rec.status);
    if (DAY_KINDS.includes(rec.kind)) {
      if (!PARTS.includes(rec.part)) errors.push('全日・午前・午後のどれかを選んでください。');
      if (rec.kind === '特別休暇' && !SPECIAL_KINDS.includes(rec.special_kind)) errors.push('特別休暇の種類を選んでください。');
      if (counts && PARTS.includes(rec.part)) {
        const same = records.filter(r => holds(r) && r.date === rec.date && DAY_KINDS.includes(r.kind));
        const clash = same.some(r => r.part === '全日' || rec.part === '全日' || r.part === rec.part);
        if (clash) errors.push('同じ日に、重なる休暇・欠勤がすでに登録されています（1日に登録できるのは、午前と午後で合わせて1日分までです）。');
        const le = records.filter(r => holds(r) && r.date === rec.date && (r.kind === '遅刻' || r.kind === '早退'));
        if (le.length && rec.part === '全日') errors.push('同じ日に遅刻・早退が登録されています。1日休みにする場合は、先にそちらを削除してください。');
        // 半休：同じ日の遅刻・早退が、この半休を入れても成り立つか（例：11:25 出勤の遅刻がある日に午前休は入れられない）
        if (!clash && rec.part !== '全日') {
          for (const x of le) {
            const m = lateEarlyMinutes(x, [...records, rec], settings);
            if (m.problem) { errors.push(leaveConflictMessage(x, m.problem)); break; }
          }
        }
      }
    } else if (rec.kind === '遅刻' || rec.kind === '早退') {
      if (!isTime(rec.time)) errors.push(rec.kind === '遅刻' ? '実際の出勤時刻を入力してください。' : '実際の退勤時刻を入力してください。');
      else if (counts) {
        if (records.some(r => holds(r) && r.date === rec.date && r.kind === rec.kind)) errors.push(`同じ日に${rec.kind}がすでに登録されています。`);
        const m = lateEarlyMinutes(rec, [...records, rec], settings);
        if (m.problem) errors.push(m.problem);
        if (!m.problem) {
          const other = records.find(r => holds(r) && r.date === rec.date && (r.kind === '遅刻' || r.kind === '早退') && r.kind !== rec.kind);
          if (other) {
            const late = rec.kind === '遅刻' ? rec : other, early = rec.kind === '早退' ? rec : other;
            if (toMin(late.time) >= toMin(early.time)) errors.push('遅刻の出勤時刻は、同じ日の早退の退勤時刻より前にしてください。');
          }
        }
      }
    } else if (rec.kind === '休日出勤') {
      const min = Number(rec.minutes);
      if (!Number.isInteger(min) || min < 1 || min > 1440) errors.push('実労働時間を入力してください（1分〜24時間）。');
      if (counts && records.some(r => holds(r) && r.date === rec.date && r.kind === '休日出勤')) errors.push('同じ日に休日出勤がすでに登録されています。');
    } else if (rec.kind === '休日振替') {
      if (!isDate(rec.swap_date)) errors.push('振替休日の日付を入力してください。');
      else if (rec.swap_date === rec.date) errors.push('元の休日と振替休日は、別の日にしてください。');
    }
    // 保存した後の状態で、有給・代休の残りが足りているか（データベースの lv_assert_balances と同じ確認）
    if (!errors.length) errors.push(...balanceErrors(grants, [...records, rec]));
    return errors;
  }
  // 本人の有給の申請（区分は有給・状態は申請中に固定）。ふつうの確認に加えて「有給残数 − 申請中の日数」を超えないこと
  function validateApplication(rec, data) {
    const app = { ...rec, kind: '有給', status: '申請中' };
    const errors = validateRecord(app, data);
    if (errors.length) return errors;
    const others = (data.records || []).filter(r => r.employee_id === app.employee_id && live(r) && r.id !== app.id);
    const grants = (data.grants || []).filter(g => g.employee_id === app.employee_id && live(g));
    if (simulatePaid(grants, [...others, app].map(asApproved), null).shortages.length) {
      errors.push('申請できる日数を超えています（有給残数から申請中の日数を引いた日数までしか申請できません）。');
    }
    return errors;
  }
  // 代休：日付順に「付与＋、消化−」をたどり、どの時点でもマイナスにならないこと（同じ日は付与を先に数える）
  function compBalanceOk(records) {
    const comp = simulateComp(records);
    const ev = [...comp.events.filter(e => e.earn).map(e => ({ date: e.date, d: e.earn, o: 0 })),
      ...records.filter(r => approved(r) && r.kind === '代休').map(r => ({ date: r.date, d: -halves(r.part), o: 1 }))]
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.o - b.o));
    let bal = 0; for (const e of ev) { bal += e.d; if (bal < 0) return false; }
    return true;
  }
  function balanceErrors(grants, records) {
    const errors = [];
    if (simulatePaid(grants, records, null).shortages.length) errors.push('有給の残日数が足りません（期限内の付与がない、または使い切っています）。設定で付与を確認してください。');
    if (!compBalanceOk(records)) errors.push('代休の残日数が足りません（その日までに付与された代休を超えています）。');
    return errors;
  }
  // 記録を取り消す・削除する・却下するときに、残りがマイナスにならないか（休日出勤をなくして代休が足りなくなる場合など）
  function validateRemoval(rec, data) {
    const rest = (data.records || []).filter(r => r.employee_id === rec.employee_id && live(r) && r.id !== rec.id);
    const grants = (data.grants || []).filter(g => g.employee_id === rec.employee_id && live(g));
    return balanceErrors(grants, rest).length ? ['この記録をなくすと、すでに承認した代休（または有給）が付与を超えてしまいます。先に代休・有給の記録を確認してください。'] : [];
  }
  function validateGrant(g, data) {
    const errors = [];
    if (!isDate(g.grant_date)) errors.push('付与日を入力してください。');
    const d = Number(g.days);
    if (!(d > 0 && d <= 40 && Math.round(d * 2) === d * 2)) errors.push('付与日数は0.5日単位で、0.5〜40日の間で入力してください。');
    if (!isDate(g.expires_on)) errors.push('有効期限を入力してください。');
    else if (isDate(g.grant_date) && g.expires_on < g.grant_date) errors.push('有効期限は付与日より後にしてください。');
    if (!['付与', '既存残'].includes(g.kind)) errors.push('種類を選んでください。');
    if (String(g.memo || '').length > 200) errors.push('メモは200文字以内にしてください。');
    if (errors.length) return errors;
    const others = (data.grants || []).filter(x => x.employee_id === g.employee_id && live(x) && x.id !== g.id);
    if (others.some(x => x.grant_date === g.grant_date && x.kind === g.kind)) errors.push('同じ付与日・同じ種類の付与がすでに登録されています（二重付与の防止）。');
    // 付与を変えたり減らしたりして、承認済の有給が足りなくならないか
    const sim = simulatePaid([...others, g], (data.records || []).filter(r => r.employee_id === g.employee_id), null);
    if (sim.shortages.length) errors.push('この内容にすると、承認済の有給が残日数を超えてしまいます。');
    return errors;
  }
  // 半休と同じ日の遅刻・早退が合わないときの文（データベースの lv_check_record と同じ文）
  function leaveConflictMessage(x, problem) {
    return `同じ日の${x.kind}（${x.kind === '遅刻' ? '出勤' : '退勤'} ${x.time}）と時間が合わないため、この半休は登録できません（${String(problem).replace(/。$/, '')}）。先に${x.kind}の記録を確認してください。`;
  }
  // 勤務時間・休憩の設定を変える（追加・編集・削除）と、登録済みの遅刻・早退（承認済・申請中）が成り立たなくならないか
  // newSettings：変更した後のその従業員の設定すべて
  function validateSettingChange(employeeId, newSettings, data) {
    const records = (data.records || []).filter(r => r.employee_id === employeeId && live(r));
    for (const x of records.filter(r => holds(r) && (r.kind === '遅刻' || r.kind === '早退')).sort(byDate)) {
      const m = lateEarlyMinutes(x, records, newSettings);
      if (m.problem) return [settingConflictMessage(x, m.problem)];
    }
    return [];
  }
  function settingConflictMessage(x, problem) {
    return `この設定にすると、登録済みの${x.kind}（${x.date.replace(/-/g, '/')} ${x.time}）と時間が合わなくなります（${String(problem).replace(/。$/, '')}）。先に${x.kind}の記録を確認してください。`;
  }
  function validateGrantRemoval(g, data) {
    const others = (data.grants || []).filter(x => x.employee_id === g.employee_id && live(x) && x.id !== g.id);
    const sim = simulatePaid(others, (data.records || []).filter(r => r.employee_id === g.employee_id), null);
    return sim.shortages.length ? ['この付与を削除すると、承認済の有給が残日数を超えてしまいます。'] : [];
  }

  /* ---------- 表示用 ---------- */
  function describeRecord(r, data) {
    if (DAY_KINDS.includes(r.kind)) return (r.kind === '特別休暇' ? (r.special_kind || '') + '・' : '') + (r.part === '全日' ? '全日' : r.part === '午前' ? '午前休' : r.part === '午後' ? '午後休' : '');
    if (r.kind === '遅刻' || r.kind === '早退') {
      const m = lateEarlyMinutes(r, (data.records || []).filter(x => x.employee_id === r.employee_id), (data.settings || []).filter(x => x.employee_id === r.employee_id), { approvedOnly: true });
      if (m.problem) return `${r.time || ''} / 計算できません`;
      return `${r.time} / ${fmtMinutes(m.actual)}` + (m.counted ? '' : '（記録のみ）');
    }
    if (r.kind === '休日出勤') return fmtMinutes(Number(r.minutes) || 0) + (Number(r.minutes) >= RULES.holidayFullMinutes ? '（代休1日）' : '（累積）');
    if (r.kind === '休日振替') return `元の休日 ${md(r.date)} → 振替休日 ${md(r.swap_date)}`;
    return '';
  }
  const md = d => (d ? d.slice(5).replace('-', '/') : '');
  const dayCount = r => (DAY_KINDS.includes(r.kind) ? fmtDays(halves(r.part)) : '—');

  window.PaidLeaveCalc = Object.freeze({
    RULES, KINDS, DAY_KINDS, PARTS, STATUSES, SPECIAL_KINDS,
    isDate, isTime, toMin, addDays, addYears, defaultExpiry, periodOf, periodFromYear, halves, fmtDays, fmtMinutes, md,
    settingAt, checkSetting, scheduleFor, lateEarlyMinutes, simulatePaid, simulateComp, summarize, closingSnapshot, snapshotDiff,
    validateRecord, validateApplication, validateRemoval, validateGrant, validateGrantRemoval, validateSettingChange, describeRecord, dayCount
  });
})();
