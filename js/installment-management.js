(() => {
  const categories = ['クレジットカード','ポケットカード','現金受領','スムーズ','その他'];
  // 担当者は3名のみ。閲覧専用の利用者は担当者には選べない（SQLのCHECKと一致させる）。
  const staffs = ['吉田','矢部','米山'];
  function nextMonth(value, delta) {
    const [y,m] = value.split('-').map(Number), d = new Date(y,m-1+delta,1);
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
  }
  // 着金：着金日あり＝着金済み／空＝未着金。振込：振込日あり＝振込済み（振込額も必ず入っている）。
  // 金額は円単位の整数。BigIntで誤差なく合計する。手数料＝登録金額－振込額（振込済みの案件だけ）
  function totals(rows) {
    return rows.filter(r=>!r.deleted_at).reduce((s,r)=>{
      const n=BigInt(r.amount), paid=isPaid(r), sent=isTransferred(r), t=sent&&r.transfer_amount!=null?BigInt(r.transfer_amount):0n;
      s.registered+=n; s.count++;
      if(paid){s.paid+=n;s.paidCount++;}else{s.unpaid+=n;s.unpaidCount++;}
      if(sent){s.transferred+=t;s.fee+=n-t;s.transferredCount++;}
      // 振込なし（現金受領で振込が発生しない案件）は、未振込・立替中に入れない。着金日があれば完了
      if(paid&&!sent&&!noTransfer(r)){s.untransferred+=n;s.untransferredCount++;}   // 未振込：着金済みだが管理会社へ未振込（振り込み漏れに注意）
      if(sent&&!paid){s.advanced+=t;s.advancedCount++;}             // 立替中：振込済みだが未着金（回収待ち。金額は立て替えた振込額）
      if(paid&&(sent||noTransfer(r)))s.doneCount++;
      return s;
    },{registered:0n,paid:0n,unpaid:0n,transferred:0n,fee:0n,untransferred:0n,advanced:0n,count:0,paidCount:0,unpaidCount:0,transferredCount:0,untransferredCount:0,advancedCount:0,doneCount:0});
  }
  const isPaid = row => !!row.payment_date;
  const isTransferred = row => !!row.transfer_date;
  // 振込なし（2026-12 追加）：現金受領で振込が発生しない案件。値がない（古いデータ）は「振込あり」として扱う
  const noTransfer = row => row.transfer_required === false;
  // 状態：key（判定）・label（表示）・tone（色）。状態が増えたら、ここに足すだけで表示・色が付く
  const STATUSES = {
    pending: { label: '未着金・未振込', tone: 'warn' },
    untransferred: { label: '未振込', tone: 'alert' },   // 着金済み・未振込 → 振り込み漏れ防止のため目立たせる
    advanced: { label: '立替中', tone: 'info' },         // 振込済み・未着金 → 回収待ちとして目立たせる
    done: { label: '完了', tone: 'ok' },
    noTransferPending: { label: '未着金', tone: 'warn' },          // 振込なし・着金日なし
    noTransferDone: { label: '完了（振込なし）', tone: 'ok' }     // 振込なし・着金日あり
  };
  const statusOf = row => noTransfer(row) ? (isPaid(row) ? 'noTransferDone' : 'noTransferPending') : isPaid(row) ? (isTransferred(row) ? 'done' : 'untransferred') : (isTransferred(row) ? 'advanced' : 'pending');
  const feeOf = row => isTransferred(row) && row.transfer_amount != null ? BigInt(row.amount) - BigInt(row.transfer_amount) : null;
  const statusLabel = row => STATUSES[statusOf(row)].label;
  // 月間集計の列：key（totals の項目）・見出し・種類（count＝件数／yen＝金額）・色。振込日の導入で列が増えたらここに足すだけ
  // countKey がある列は、金額の横に件数も小さく出す
  const BREAKDOWN_COLUMNS = [
    { key: 'count', label: '件数', kind: 'count' },
    { key: 'registered', label: '登録金額', kind: 'yen' },
    { key: 'paid', label: '着金済み（着金日基準）', kind: 'yen', tone: 'ok' },
    { key: 'unpaid', label: '未着金', kind: 'yen', tone: 'warn' },
    { key: 'transferred', label: '振込額', kind: 'yen' },
    { key: 'fee', label: '手数料', kind: 'yen' },
    { key: 'untransferred', countKey: 'untransferredCount', label: '未振込', kind: 'yen', tone: 'alert' },
    { key: 'advanced', countKey: 'advancedCount', label: '立替中', kind: 'yen', tone: 'info' }
  ];
  // 線のアイコン（外部から読み込まず、SVG を直接書く。線幅・大きさを統一）
  const ICONS = {
    prev: '<path d="M15 18l-6-6 6-6"/>', next: '<path d="M9 18l6-6-6-6"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
    download: '<path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M5 20h14"/>',
    plus: '<path d="M12 5v14"/><path d="M5 12h14"/>', inbox: '<path d="M4 13l2.5-7h11L20 13"/><path d="M4 13v5h16v-5h-5l-1.5 2h-3L9 13z"/>',
    clip: '<path d="M20 11.5l-7.8 7.8a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8"/>',
    file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    trash: '<path d="M4 7h16"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/>',
    upload: '<path d="M12 16V5"/><path d="M7 10l5-5 5 5"/><path d="M5 20h14"/>', alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4"/><path d="M12 17v.5"/>'
  };
  const icon = name => `<svg class="im-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
  // 5区分それぞれの集計と、全区分の合計
  function categoryTotals(rows) {
    const live=rows.filter(r=>!r.deleted_at);
    return { rows: categories.map(name=>({category:name,...totals(live.filter(r=>r.category===name))})), all: totals(live) };
  }
  // 着金済み（着金日基準・2026-12 変更）：着金日がその月に入る案件の登録金額を、区分ごとに合計する。
  // 管理月は問わない（11月管理の案件でも12月に着金すれば12月に入る）。削除済み・着金日なしは含めない。年をまたいでも nextMonth で正しく区切る。
  function paidByPaymentDate(cases, month) {
    const start = month + '-01', end = nextMonth(month, 1) + '-01';
    const sums = Object.fromEntries(categories.map(c => [c, 0n]));
    for (const r of cases) {
      if (r.deleted_at || !r.payment_date || r.payment_date < start || r.payment_date >= end || !(r.category in sums)) continue;
      sums[r.category] += BigInt(r.amount);
    }
    return sums;
  }
  // categoryTotals の結果の「着金済み」だけを着金日基準の値に置き換える（ほかの項目はそのまま）
  function applyPaidByPaymentDate(t, sums) {
    if (!sums) return t;
    const rows = t.rows.map(r => ({ ...r, paid: sums[r.category] ?? 0n }));
    return { rows, all: { ...t.all, paid: rows.reduce((s, r) => s + r.paid, 0n) } };
  }
  // 出力用の行（区分の順、同じ区分の中は登録順）
  function exportRows(rows, month) {
    const live=rows.filter(r=>!r.deleted_at);
    return categories.flatMap(name=>live.filter(r=>r.category===name)).map(r=>{const fee=feeOf(r);return {
      '管理月':month,'区分':r.category,'状態':statusLabel(r),'物件名':r.property_name??'','お客様名':r.customer_name??'','担当者':r.staff??'',
      '申請日':r.application_date??'','着金日':r.payment_date??'','振込日':r.transfer_date??'','金額（円）':String(r.amount),
      '振込額（円）':r.transfer_amount==null?'':String(r.transfer_amount),'手数料（円）':fee===null?'':String(fee),'備考':r.memo??''
    };});
  }
  // 表計算ソフトで式として実行されないよう、=+-@ などで始まる文字には先頭に ' を付ける（金額は数字だけなので対象外）
  const MONEY_HEADS = ['金額（円）','振込額（円）','手数料（円）'];
  const safeCell = v => /^[=+\-@\t\r]/.test(v) ? "'"+v : v;
  function toCsv(records) {
    if(!records.length)return '';
    const heads=Object.keys(records[0]);
    const line=values=>values.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(',');
    return '\uFEFF'+[line(heads),...records.map(r=>line(heads.map(h=>MONEY_HEADS.includes(h)?r[h]:safeCell(String(r[h])))))].join('\r\n')+'\r\n';
  }
  const KEEP='入力内容は画面に残しています。';
  function saveErrorMessage(error,isNew){
    if(error?.outcome==='uncertain')return `通信が途切れたため、保存できたかどうかを確認できませんでした。${KEEP}このままもう一度［保存］を押しても、二重登録や上書きにはなりません（すでに保存されていた場合は、そのことをお知らせします）。`;
    if(error?.code==='23505'&&isNew)return '前回の保存で、この案件はすでに登録されていました（二重登録は防止しました）。［閉じる］→［再取得］で一覧を確認してください。';
    if(error?.code==='40001')return `他の端末で変更・削除されたか、前回の保存がすでに反映されています。${KEEP}内容を控えてから［閉じる］→［再取得］で最新の状態を確認してください。`;
    if(error?.code==='42501')return '編集権限がありません。';
    if(error?.code==='23514'&&/振込/.test(error?.message||''))return `${error.message}。${KEEP}`;
    if(/^(23|22)/.test(error?.code||''))return `入力内容が保存の条件に合いません（担当者・日付・金額などを確認してください）。${KEEP}`;
    return `保存できませんでした：${error?.message||'不明なエラー'} ${KEEP}`;
  }
  function removeErrorMessage(error){
    if(error?.outcome==='uncertain')return '通信が途切れたため、削除できたかどうかを確認できませんでした。一覧を再取得しました。案件が残っている場合だけ、もう一度削除してください。';
    if(error?.code==='40001')return '他の端末で変更・削除されています。一覧を再取得しました。最新の内容を確認してください。';
    if(error?.code==='42501')return '削除権限がありません。';
    return `削除できませんでした：${error?.message||'不明なエラー'}`;
  }
  window.InstallmentMath={nextMonth,totals,categoryTotals,paidByPaymentDate,applyPaidByPaymentDate,exportRows,toCsv,statusLabel,categories:[...categories],staffs:[...staffs],statuses:STATUSES,breakdownColumns:BREAKDOWN_COLUMNS,saveErrorMessage,removeErrorMessage};
  document.addEventListener('DOMContentLoaded',()=>{
    // 機能オフのときは、メニュー・画面・画面切替の登録をすべて行わない。
    if(window.HimenaviInstallmentEnabled!==true)return;
    const host=document.querySelector('main .container');if(!host)return;
    if(typeof SYSTEM_VIEW_SECTIONS==='object'&&SYSTEM_VIEW_SECTIONS)SYSTEM_VIEW_SECTIONS.installmentManagement=['installmentManagementSection'];
    const salesLink=document.querySelector('.sidebar-link[data-view="salesManagement"]');
    if(salesLink&&!document.querySelector('.sidebar-link[data-view="installmentManagement"]')){
      const link=document.createElement('button');link.type='button';link.className='sidebar-link';link.dataset.view='installmentManagement';
      const label=document.createElement('span');label.textContent='　分割管理';link.append(label);salesLink.after(link);
    }
    // 画面全体をカードで囲まない（既存の card は付けない）。上から：見出し → 月と出力 → 月間集計 → 区分タブ → 追加 → 一覧
    const section=document.createElement('section');section.id='installmentManagementSection';section.className='im system-view-hidden';
    section.innerHTML=`<h2 class="im-title">分割管理</h2>
<div class="im-toolbar"><div class="im-monthnav"><button type="button" class="im-prev im-btn" aria-label="前月">${icon('prev')}<span>前月</span></button><input type="month" class="im-month" aria-label="管理月" required min="1900-01" max="9998-12"><button type="button" class="im-next im-btn" aria-label="翌月"><span>翌月</span>${icon('next')}</button><button type="button" class="im-refresh im-btn" aria-label="再取得">${icon('refresh')}<span>再取得</span></button></div><div class="im-export"><button type="button" class="im-csv im-btn">${icon('download')}<span>CSV出力</span></button><button type="button" class="im-excel im-btn">${icon('download')}<span>Excel出力</span></button></div></div>
<p class="im-storage-warn" role="status" hidden></p>
<h3 class="im-section-title">月間集計</h3><div class="im-breakdown"></div>
<div class="im-tabs" role="tablist" aria-label="管理区分"></div>
<div class="im-list-head"><p class="im-status" role="status" aria-live="polite"></p><button type="button" class="im-add im-btn im-btn-primary" disabled>${icon('plus')}<span>案件を追加</span></button></div>
<div class="im-scroll"><table class="im-list"><colgroup><col class="im-col-status"><col class="im-col-property"><col class="im-col-customer"><col class="im-col-attach"><col class="im-col-staff"><col class="im-col-date"><col class="im-col-date"><col class="im-col-date"><col class="im-col-amount"><col class="im-col-amount"><col class="im-col-memo"></colgroup><thead><tr><th>状態</th><th>物件名</th><th>お客様名</th><th class="im-th-attach">添付</th><th>担当者</th><th>申請日</th><th>着金日</th><th>振込日</th><th class="im-num">金額</th><th class="im-num">振込額</th><th>備考</th></tr></thead><tbody></tbody></table></div>
<dialog class="im-edit"><form><h3 class="im-dialog-title">案件の登録・編集</h3><div class="im-fields"></div><p class="im-form-status" role="alert"></p><div class="im-dialog-buttons"><button type="button" class="im-delete im-btn im-btn-danger">削除</button><span class="im-spacer"></span><button type="button" class="im-cancel im-btn">閉じる</button><button type="submit" class="im-save im-btn im-btn-primary">保存</button></div></form></dialog>
<dialog class="im-viewer"><h3 class="im-dialog-title im-viewer-title">添付書類</h3><p class="im-viewer-sub"></p><div class="im-attach im-viewer-attach"><p class="im-attach-warn" hidden></p><ul class="im-attach-list"></ul><p class="im-attach-status" role="status"></p></div><div class="im-dialog-buttons"><span class="im-spacer"></span><button type="button" class="im-viewer-close im-btn">閉じる</button></div></dialog>`;
    host.append(section);
    const $=s=>section.querySelector(s), api=window.InstallmentAPI;
    const today=new Date();let month=`${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}`, category=categories[0], rows=[], loaded=false, busy=false, sequence=0, draft=null, syncedFromTop=false, visible=false;
    $('.im-month').value=month;
    const yen=n=>n.toLocaleString('ja-JP')+' 円';
    const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
    // ===== 添付書類（案件の保存とは別の処理。添付が失敗しても案件データには影響しない） =====
    const AT=window.InstallmentAttachments;
    // attachState：none（未取得）／loading／ok／error。attachments：案件ID → 添付の配列。pending：まだ保存していないファイル
    let attachments=new Map(), attachState='none', usedBytes=0, pending=[];
    // 月間集計の「着金済み」（着金日基準）。paidState：none／loading／ok／error。取れなくても、ほかの集計・一覧には影響させない
    let paidSums=null, paidState='none';
    async function loadPaid(request){
      paidState='loading';
      try{const cases=await api.paidCases(month);if(request!==sequence)return;paidSums=paidByPaymentDate(cases,month);paidState='ok';}
      catch(e){if(request!==sequence)return;paidSums=null;paidState='error';}
      render();
    }
    const attOf=id=>attachments.get(id)||[];
    const sizeText=n=>n<1024?`${n} B`:n<1048576?`${(n/1024).toFixed(1)} KB`:n<1073741824?`${(n/1048576).toFixed(1)} MB`:`${(n/1073741824).toFixed(1)} GB`;
    const smallBtn=(ic,label,fn,cls='')=>{const b=el('button','im-btn im-btn-sm '+cls);b.type='button';b.innerHTML=icon(ic);b.append(el('span','',label));b.onclick=fn;return b;};
    function attachErrorMessage(e){
      if(e?.outcome==='uncertain')return '通信が途切れたため、結果を確認できませんでした。';
      if(e?.code==='42501')return '権限がありません。';
      return e?.message||'不明なエラー';
    }
    // 容量の警告（Storage 全体。既存の書類も含む）。80%以上で表示
    function storageWarning(){
      if(attachState!=='ok'||!AT)return '';
      const ratio=usedBytes/AT.STORAGE_LIMIT_BYTES;if(ratio<AT.WARN_RATIO)return '';
      return `保存容量の使用量が ${Math.floor(ratio*100)}%（${sizeText(usedBytes)} / ${sizeText(AT.STORAGE_LIMIT_BYTES)}）です。容量が足りなくなると、添付書類や案件の書類を保存できなくなります。不要なファイルの整理か、プランの見直しをご検討ください。`;
    }
    async function loadAttachments(request){
      if(!AT)return;
      attachState='loading';refreshAttach();
      try{const r=await AT.list(month);if(request!==sequence)return;attachments=new Map();for(const a of r.rows){if(!attachments.has(a.case_id))attachments.set(a.case_id,[]);attachments.get(a.case_id).push(a);}usedBytes=r.usedBytes;attachState='ok';}
      catch(e){if(request!==sequence)return;attachments=new Map();attachState='error';}
      render();refreshAttach();
    }
    // 開く（プレビュー）／ダウンロード。スマートフォンで別タブがブロックされないよう、押した時点で先にタブを開く
    async function openFile(att,download,status){
      const w=download?null:window.open('','_blank');
      try{
        const url=await AT.url(att,download);
        if(download){const a=document.createElement('a');a.href=url;a.rel='noopener';document.body.append(a);a.click();a.remove();}
        else if(w){w.opener=null;w.location.href=url;}else window.open(url,'_blank','noopener');
        status.textContent='';
      }catch(e){if(w)w.close();status.textContent=e.message||'ファイルを開けませんでした。';}
    }
    function attachItem(att,status,canDelete){
      const li=el('li','im-attach-item');const ic=el('span','im-attach-icon');ic.innerHTML=icon('file');
      const name=el('span','im-attach-name',att.file_name);name.title=att.file_name;
      const actions=el('span','im-attach-actions');
      if(AT.canPreview(att.file_name))actions.append(smallBtn('eye','プレビュー',()=>openFile(att,false,status)));
      actions.append(smallBtn('download','ダウンロード',()=>openFile(att,true,status)));
      if(canDelete)actions.append(smallBtn('trash','削除',()=>removeAttachment(att),'im-btn-danger'));
      li.append(ic,name,el('span','im-attach-size',sizeText(att.size_bytes)),actions);return li;
    }
    // 編集画面の添付欄と、閲覧用の画面を最新にする
    function refreshAttach(message){
      const warn=storageWarning();
      $('.im-storage-warn').hidden=!warn;$('.im-storage-warn').textContent=warn;
      for(const box of section.querySelectorAll('.im-attach')){const w=box.querySelector('.im-attach-warn');w.hidden=!warn;w.textContent=warn;}
      const viewer=$('.im-viewer');
      if(viewer.open&&viewer.dataset.caseId){
        const list=viewer.querySelector('.im-attach-list'),status=viewer.querySelector('.im-attach-status');list.replaceChildren();
        const items=attOf(viewer.dataset.caseId);for(const a of items)list.append(attachItem(a,status,false));
        if(attachState==='ok'&&!items.length)list.append(el('li','im-attach-empty','添付書類はありません。'));
        if(attachState==='error')status.textContent='添付書類を取得できませんでした。［再取得］してください。';
      }
      const box=$('.im-edit .im-attach');if(!box||!draft)return;
      const list=box.querySelector('.im-attach-list'),status=box.querySelector('.im-attach-status');list.replaceChildren();
      const editable=api.canEdit&&!busy;
      if(draft.version>0){
        if(attachState==='loading')list.append(el('li','im-attach-empty','添付書類を読み込み中…'));
        else if(attachState==='error')list.append(el('li','im-attach-empty','添付書類を取得できませんでした（案件の表示・保存には影響ありません）。［再取得］してください。'));
        else for(const a of attOf(draft.id))list.append(attachItem(a,status,editable));
      }
      for(const item of pending){
        const li=el('li','im-attach-item im-attach-pending');li.dataset.state=item.state;
        const ic=el('span','im-attach-icon');ic.innerHTML=icon(item.state==='failed'?'alert':'upload');
        const name=el('span','im-attach-name',item.file.name);name.title=item.file.name;
        const note=el('span','im-attach-note',item.state==='saving'?'保存中…':item.state==='failed'?`保存できませんでした：${item.error}`:'保存待ち（［保存］で保存されます）');
        const actions=el('span','im-attach-actions');
        if(item.state==='failed'&&draft.version>0)actions.append(smallBtn('refresh','再試行',()=>retryItem(item)));
        if(item.state!=='saving')actions.append(smallBtn('trash','取消',()=>{AT.discard(item);pending=pending.filter(p=>p!==item);refreshAttach();}));
        for(const b of actions.querySelectorAll('button'))b.disabled=busy;
        li.append(ic,name,el('span','im-attach-size',sizeText(item.file.size)),note,actions);list.append(li);
      }
      if(draft.version===0&&!pending.length)list.append(el('li','im-attach-empty','添付書類はありません。'));
      else if(draft.version>0&&attachState==='ok'&&!attOf(draft.id).length&&!pending.length)list.append(el('li','im-attach-empty','添付書類はありません。'));
      if(message!==undefined)status.textContent=message;
      const drop=box.querySelector('.im-drop');if(drop){drop.classList.toggle('im-drop-disabled',busy);for(const c of drop.querySelectorAll('button,input'))c.disabled=busy;}
    }
    // ファイルを選んだ／ドロップした：確認して「保存待ち」に加える（この時点では送信しない）
    function addFiles(files){
      if(!draft||!api.canEdit||busy)return;
      const errors=[];
      for(const file of files){
        const reason=AT.check(file);if(reason){errors.push(reason);continue;}
        if(attOf(draft.id).length*(draft.version>0?1:0)+pending.length>=AT.MAX_FILES){errors.push(`1つの案件に添付できるのは${AT.MAX_FILES}ファイルまでです（「${file.name}」は追加していません）。`);continue;}
        pending.push({id:crypto.randomUUID(),caseId:draft.id,file,stage:'upload',state:'queued',error:''});
      }
      refreshAttach(errors.join(' '));
    }
    function buildAttachSection(editable){
      const box=el('div','im-attach');box.append(el('div','im-attach-label','添付書類（任意）'),el('p','im-attach-warn'));
      box.querySelector('.im-attach-warn').hidden=true;
      if(editable){
        const drop=el('div','im-drop'),input=document.createElement('input');
        input.type='file';input.multiple=true;input.accept=AT.accept;input.className='im-attach-input';input.tabIndex=-1;input.setAttribute('aria-hidden','true');
        input.onchange=()=>{addFiles([...input.files]);input.value='';};
        const ic=el('span','im-drop-icon');ic.innerHTML=icon('upload');
        drop.append(ic,el('span','im-drop-text','ここにファイルをドラッグ＆ドロップ'),smallBtn('plus','ファイルを選択',()=>input.click()),
          el('span','im-drop-hint',`PDF・画像・Word・Excel・PowerPoint・テキスト／1ファイル10MB・1案件${AT.MAX_FILES}ファイルまで`),input);
        drop.addEventListener('dragover',e=>{e.preventDefault();if(!busy)drop.classList.add('im-drop-over');});
        drop.addEventListener('dragleave',()=>drop.classList.remove('im-drop-over'));
        drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('im-drop-over');addFiles([...(e.dataTransfer?.files||[])]);});
        box.append(drop);
      }
      box.append(el('ul','im-attach-list'),el('p','im-attach-status'));box.querySelector('.im-attach-status').setAttribute('role','status');
      return box;
    }
    // 保存待ちのファイルを1つずつ保存する。失敗したものは「再試行」できるように残す（案件データには触れない）
    async function uploadPending(){
      let failed=0;
      for(const item of pending.filter(p=>p.state!=='done')){
        item.caseId=draft.id;item.state='saving';refreshAttach();
        try{await AT.upload(item);item.state='done';}
        catch(e){item.state='failed';item.error=attachErrorMessage(e);failed++;}
      }
      pending=pending.filter(p=>p.state!=='done');
      return failed;
    }
    async function retryItem(item){
      if(busy||!draft||draft.version===0)return;
      busy=true;render();setDialogBusy(true);
      item.state='saving';refreshAttach();
      try{await AT.upload(item);item.state='done';pending=pending.filter(p=>p!==item);}
      catch(e){item.state='failed';item.error=attachErrorMessage(e);}
      busy=false;setDialogBusy(false);render();await loadAttachments(sequence);
      refreshAttach(item.state==='done'?`「${item.file.name}」を保存しました。`:'');
    }
    async function removeAttachment(att){
      if(busy||!api.canEdit||!draft)return;
      if(!confirm(`「${att.file_name}」を削除しますか？\n削除したファイルは元に戻せません。`))return;
      busy=true;render();setDialogBusy(true);let message;
      try{await AT.remove(att);message=`「${att.file_name}」を削除しました。`;}
      catch(e){message=`「${att.file_name}」を削除できませんでした：${attachErrorMessage(e)} もう一度［削除］を押すと、続きから処理します。`;}
      busy=false;setDialogBusy(false);render();await loadAttachments(sequence);refreshAttach(message);
    }
    // 一覧の添付の件数。押すと編集画面を開かずに添付書類を確認できる
    function attachCell(row){
      const at=el('td','im-cell-attach'),n=attOf(row.id).length;
      if(attachState==='ok'&&n){
        const b=el('button','im-attach-count');b.type='button';b.innerHTML=icon('clip');b.append(el('span','',String(n)));
        b.title=`添付書類 ${n}件を確認`;b.setAttribute('aria-label',`添付書類 ${n}件を確認`);
        b.onclick=e=>{e.stopPropagation();openViewer(row);};b.onkeydown=e=>e.stopPropagation();at.append(b);
      }else if(attachState==='error'){at.textContent='－';at.title='添付書類を取得できませんでした';}
      return at;
    }
    // 一覧の件数から開く、閲覧用の画面（編集画面を開かずに確認できる）
    function openViewer(row){
      if(busy)return;const v=$('.im-viewer');
      v.dataset.caseId=row.id;v.querySelector('.im-viewer-title').textContent=`添付書類（${attOf(row.id).length}件）`;
      v.querySelector('.im-viewer-sub').textContent=`${row.property_name}／${row.customer_name}`;v.querySelector('.im-attach-status').textContent='';
      v.showModal();refreshAttach();
    }
    $('.im-viewer-close').onclick=()=>{$('.im-viewer').close();};
    // 月間集計（5区分＋合計）。列は BREAKDOWN_COLUMNS から作る。選択中の区分の行は薄く示す
    function breakdown(){
      const box=$('.im-breakdown');box.replaceChildren();
      if(!loaded){box.append(el('p','im-placeholder','未取得'));return;}
      const t=applyPaidByPaymentDate(categoryTotals(rows),paidState==='ok'?paidSums:null),table=el('table','im-breakdown-table');
      const head=el('tr');head.append(el('th','','区分'));
      for(const c of BREAKDOWN_COLUMNS){const th=el('th','im-num',c.label);if(c.key==='paid')th.title='着金日がこの月の案件の合計（管理月は問わない）';head.append(th);}
      const thead=el('thead');thead.append(head);const tbody=el('tbody');
      for(const r of [...t.rows,{category:'合計',...t.all}]){
        const tr=el('tr',r.category==='合計'?'im-breakdown-sum':'');tr.dataset.category=r.category;if(r.category===category)tr.setAttribute('aria-current','true');
        tr.append(el('td','',r.category));
        for(const c of BREAKDOWN_COLUMNS){
          // 着金済み（着金日基準）がまだ取れていない／取れなかったときは、古い基準の数字を出さずに印だけ表示する
          if(c.key==='paid'&&paidState!=='ok'){const td=el('td','im-num',paidState==='error'?'－':'…');td.dataset.col=c.key;td.title=paidState==='error'?'着金済みを取得できませんでした。［再取得］してください':'取得中';tr.append(td);continue;}
          const td=el('td','im-num',c.kind==='count'?`${r[c.key]} 件`:yen(r[c.key]));td.dataset.col=c.key;if(c.tone&&r[c.key])td.dataset.tone=c.tone;if(c.countKey&&r[c.countKey])td.append(el('span','im-cell-count',`${r[c.countKey]}件`));tr.append(td);
        }
        tbody.append(tr);
      }
      table.append(thead,tbody);box.append(table);
    }
    function render(){
      $('.im-tabs').replaceChildren();
      for(const name of categories){
        const b=document.createElement('button');b.type='button';b.setAttribute('role','tab');b.setAttribute('aria-selected',String(name===category));
        b.className='im-tab';b.append(el('span','im-tab-name',name));if(loaded)b.append(el('span','im-tab-count',String(rows.filter(r=>r.category===name&&!r.deleted_at).length)));
        b.dataset.category=name;b.disabled=busy;b.onclick=()=>{category=name;render();};$('.im-tabs').append(b);
      }
      breakdown();
      $('.im-add').disabled=busy||!loaded||!api.canEdit;$('.im-add').hidden=loaded&&!api.canEdit;   // 閲覧のみの人には追加ボタンを出さない
      for(const s of ['.im-prev','.im-next','.im-month','.im-refresh'])$(s).disabled=busy;
      for(const s of ['.im-csv','.im-excel'])$(s).disabled=busy||!loaded;
      $('.im-scroll tbody').replaceChildren();
      for(const row of rows.filter(r=>r.category===category&&!r.deleted_at)){
        const status=statusOf(row),tone=STATUSES[status].tone;
        const tr=document.createElement('tr');tr.className='im-row '+(isPaid(row)?'im-paid':'im-unpaid');tr.dataset.status=status;tr.dataset.tone=tone;tr.tabIndex=0;
        tr.title=api.canEdit?'クリックで編集・削除':'クリックで詳細を表示';
        const st=el('td','im-cell-status'),badge=el('span','im-badge',STATUSES[status].label);badge.dataset.tone=tone;st.append(badge);tr.append(st);
        for(const key of ['property_name','customer_name','staff','application_date','payment_date','transfer_date','amount','transfer_amount','memo']){
          const money=key==='amount'||key==='transfer_amount';
          const td=el('td','im-cell-'+key.replace('_','-'),money?(row[key]==null?'':yen(BigInt(row[key]))):key==='transfer_date'&&noTransfer(row)?'振込なし':row[key]??'');if(money)td.classList.add('im-amount','im-num');tr.append(td);
          if(key==='customer_name')tr.append(attachCell(row));   // 添付の件数は、横に動かさなくても見えるようお客様名の隣に置く
        }
        tr.onclick=()=>open(row);
        tr.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open(row);}};
        $('.im-scroll tbody').append(tr);
      }
      if(loaded&&!$('.im-scroll tbody').children.length){
        const tr=el('tr','im-empty'),td=el('td');td.colSpan=11;
        const ic=el('span','im-empty-icon');ic.innerHTML=icon('inbox');
        td.append(ic,el('strong','',`${Number(month.slice(0,4))}年${Number(month.slice(5,7))}月の「${category}」の案件はありません。`),el('span','im-empty-hint',api.canEdit?'「案件を追加」から登録できます。':'登録された案件がここに表示されます。'));
        tr.append(td);$('.im-scroll tbody').append(tr);
      }
    }
    async function load(){
      const request=++sequence;rows=[];loaded=false;attachments=new Map();attachState='none';paidSums=null;paidState='none';api.reset();render();$('.im-status').textContent='取得中…';
      try{const data=await api.read(month);if(request!==sequence)return;rows=data;loaded=true;$('.im-status').textContent=api.canEdit?'':'閲覧専用です。';}
      catch(e){if(request!==sequence)return;$('.im-status').textContent=e.message;}
      if(request===sequence){paidState=loaded?'loading':'none';render();if(loaded)await Promise.all([loadPaid(request),loadAttachments(request)]);}
    }
    // 閉じる：保存していない添付書類があれば確認してから破棄する（アップロード済みで登録できなかった分は片付ける）
    function close(){
      if(busy)return;
      if(pending.length&&!confirm(`保存していない添付書類が ${pending.length}件あります。破棄して閉じますか？`))return;
      for(const item of pending)AT?.discard(item);
      pending=[];draft=null;$('dialog').close();
    }
    function open(row){
      if(busy)return;
      const editable=api.canEdit;if(!row&&!editable)return;
      draft={id:row?.id||crypto.randomUUID(),version:row?.version||0,month,category,row:row||null};$('.im-fields').replaceChildren();$('.im-form-status').textContent='';
      $('.im-dialog-title').textContent=!editable?'案件の詳細（閲覧のみ）':row?'案件の編集':'案件の登録';
      for(const [key,label,type] of [['property_name','物件名','text'],['customer_name','お客様名','text'],['staff','担当者','select'],['application_date','申請日','date'],['payment_date','着金日（お客様からの入金日・未定の場合は空欄）','date'],['amount','金額（円）','number'],['transfer_date','振込日（弊社から管理会社へ振り込んだ日・未定の場合は空欄）','date'],['transfer_amount','振込額（円・登録金額から手数料を引いた額）','number'],['memo','備考','textarea']]){
        const wrapper=document.createElement('label');wrapper.textContent=label;
        const input=document.createElement(type==='select'?'select':type==='textarea'?'textarea':'input');input.name=key;
        if(type==='select'){
          // 一覧にない既存の担当者値は黙って書き換えず、そのまま表示する（保存時はDBが判定する）。
          const options=row?.staff&&!staffs.includes(row.staff)?[...staffs,row.staff]:staffs;
          for(const name of options){const o=document.createElement('option');o.value=name;o.textContent=name;input.append(o);}
        }
        else if(type!=='textarea')input.type=type;
        input.required=!['payment_date','transfer_date','transfer_amount','memo'].includes(key);
        if(type==='text')input.maxLength=200;
        if(type==='textarea')input.maxLength=10000;
        if(type==='date'){input.min='1900-01-01';input.max='9998-12-31';}
        if(type==='number'){input.min='0';input.max='1000000000000';input.step='1';}
        input.value=row?.[key]??(key==='staff'?staffs[0]:'');input.disabled=!editable;wrapper.append(input);$('.im-fields').append(wrapper);
        if(key==='transfer_amount')$('.im-fields').append(el('p','im-fee'));
      }
      // 現金受領だけ：振込あり・振込なしを選ぶ（振込日の上に置く）。ほかの区分には出さない
      if(draft.category==='現金受領'){
        const wrapper=document.createElement('label');wrapper.className='im-transfer-mode';wrapper.textContent='振込（現金受領のみ）';
        const sel=document.createElement('select');sel.name='transfer_required';
        for(const [v,t] of [['true','振込あり'],['false','振込なし（振込が発生しない）']]){const o=document.createElement('option');o.value=v;o.textContent=t;sel.append(o);}
        sel.value=row?.transfer_required===false?'false':'true';sel.disabled=!editable;
        sel.onchange=()=>{
          const f=$('form').elements;
          if(sel.value==='false'&&(f.transfer_date.value||f.transfer_amount.value)){
            // 振込ありから振込なしへ：入力済みの振込日・振込額は、確認して承認したときだけ消す（手数料の表示も消える）
            if(!confirm('「振込なし」にすると、入力済みの振込日・振込額を消します（手数料も表示されなくなります）。よろしいですか？')){sel.value='true';return;}
          }
          if(sel.value==='false'){f.transfer_date.value='';f.transfer_amount.value='';}
          updateTransferMode();
        };
        wrapper.append(sel);$('.im-fields [name="transfer_date"]').closest('label').before(wrapper);
      }
      // 備考の下に添付書類（閲覧のみの人は一覧だけ）
      pending=[];if(AT)$('.im-fields').append(buildAttachSection(editable));
      updateTransferMode();
      $('.im-save').hidden=!editable;$('.im-delete').hidden=!editable||!row;
      setDialogBusy(false);
      $('dialog').showModal();
      if(AT)refreshAttach('');
    }
    // 手数料＝登録金額－振込額（入力のたびに表示を更新。保存はしない）
    function updateFee(){
      const f=$('form').elements,a=f.amount?.value??'',t=f.transfer_amount?.value??'',box=$('.im-fee');if(!box)return;
      box.textContent=/^\d+$/.test(a)&&/^\d+$/.test(t)?`手数料：${yen(BigInt(a)-BigInt(t))}（登録金額 − 振込額）`:'手数料：振込額を入力すると自動で計算します';
    }
    $('form').addEventListener('input',updateFee);
    // 振込なしのときは振込日・振込額・手数料を隠し、着金日の見出しを「現金を受け取った日」にする
    function updateTransferMode(){
      const f=$('form').elements,nt=f.transfer_required?.value==='false';
      for(const k of ['transfer_date','transfer_amount']){const l=f[k]?.closest('label');if(l)l.hidden=nt;}
      const fee=$('.im-fee');if(fee)fee.hidden=nt;
      const pl=f.payment_date?.closest('label');if(pl)pl.firstChild.textContent=nt?'着金日（現金を受け取った日・未定の場合は空欄）':'着金日（お客様からの入金日・未定の場合は空欄）';
      updateFee();
    }
    function setDialogBusy(on){for(const b of section.querySelectorAll('dialog button'))b.disabled=on;}
    $('form').onsubmit=async e=>{
      e.preventDefault();if(busy||!draft||!api.canEdit)return;
      const values=Object.fromEntries(new FormData($('form')));values.property_name=values.property_name.trim();values.customer_name=values.customer_name.trim();
      if(!values.property_name||!values.customer_name||!/^\d+$/.test(values.amount)){$('.im-form-status').textContent='物件名・お客様名と整数の金額を入力してください。';return;}
      // 振込の有無：現金受領のときだけ送る（true＝振込あり／false＝振込なし）。ほかの区分は送らない（保存済みの値のまま）
      const nt=draft.category==='現金受領'&&values.transfer_required==='false';
      if(draft.category==='現金受領')values.transfer_required=!nt;else delete values.transfer_required;
      if(nt){values.transfer_date='';values.transfer_amount='';}   // 振込なし：振込日・振込額は空欄で保存
      // 振込日と振込額は両方入力か両方空欄。振込額は0円以上・登録金額以下（DBでも同じ条件で確かめる）
      if((values.transfer_date==='')!==(values.transfer_amount==='')){$('.im-form-status').textContent='振込日と振込額は、両方入力するか両方空欄にしてください。';return;}
      if(values.transfer_amount!==''&&(!/^\d+$/.test(values.transfer_amount)||BigInt(values.transfer_amount)>BigInt(values.amount))){$('.im-form-status').textContent='振込額は0円以上、登録金額以下の整数で入力してください。';return;}
      // 振込日・振込額は常に送る（空欄＝null）
      values.transfer_date=values.transfer_date||null;values.transfer_amount=values.transfer_amount===''?null:Number(values.transfer_amount);
      values.amount=Number(values.amount);values.payment_date=values.payment_date||null;values.accounting_month=draft.month+'-01';values.category=draft.category;
      // 既存の案件で、項目を変えずに添付書類だけを追加する場合は、案件の保存（版の更新）を省く
      const base=draft.row||draft.saved;
      const unchanged=!!base&&pending.length>0&&Object.keys(values).every(k=>k==='accounting_month'||k==='category'||String(values[k]??'')===String(base[k]??''));
      busy=true;render();setDialogBusy(true);
      // ① 案件の保存。同じdraft（同じIDと版）で再送するため、再保存しても二重登録・上書きにならない。
      try{
        if(!unchanged){const res=await api.save(draft.id,draft.version,values);draft.version=Number.isInteger(res?.version)?res.version:draft.version+1;draft.saved={...values};}
      }catch(error){$('.im-form-status').textContent=saveErrorMessage(error,draft.version===0);busy=false;setDialogBusy(false);render();refreshAttach();return;}
      // ② 添付書類の保存（案件の保存とは別。失敗しても案件データは保存済みのまま）
      let failed=0;
      if(pending.length){$('.im-form-status').textContent='';failed=await uploadPending();}
      busy=false;
      if(!failed){close();await load();setDialogBusy(false);render();return;}
      // 一部の添付が保存できなかった：画面を開いたまま、再試行できるようにする
      const keepId=draft.id;await load();
      if(draft&&draft.id===keepId){const fresh=rows.find(r=>r.id===keepId);if(fresh){draft.row=fresh;draft.version=fresh.version;}$('.im-delete').hidden=!api.canEdit||!draft.row;}
      $('.im-form-status').textContent=`${unchanged?'':'案件は保存しました。ただし、'}添付書類 ${failed}件を保存できませんでした。各ファイルの［再試行］を押すか、［取消］で取りやめてください。`;
      setDialogBusy(false);render();refreshAttach();
    };
    // 削除は編集画面の中から、確認してから行う
    $('.im-delete').onclick=async()=>{
      const row=draft?.row,n=row?attOf(row.id).length:0;
      if(busy||!row||!api.canEdit||!confirm(`${row.property_name} を削除しますか？`+(n?`\n添付書類 ${n}件も一緒に非表示になります（ファイルは消さずに残し、案件を元に戻すと添付書類も戻ります）。`:'')))return;
      busy=true;render();setDialogBusy(true);let message='';
      try{await api.remove(row.id,draft.version);}catch(e){message=removeErrorMessage(e);}
      busy=false;setDialogBusy(false);for(const item of pending)AT?.discard(item);pending=[];close();await load();if(message)$('.im-status').textContent=message;render();
    };
    // CSV／Excel：表示中の管理月の全5区分を出力する（画面に取得済みのデータだけを使い、どこにも送信しない）
    function download(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
    $('.im-csv').onclick=()=>{
      if(!loaded||busy)return;const data=exportRows(rows,month);
      if(!data.length){$('.im-status').textContent='この月の案件はありません（出力するデータがありません）。';return;}
      download(new Blob([toCsv(data)],{type:'text/csv;charset=utf-8'}),`分割管理_${month}.csv`);$('.im-status').textContent=`${month} の分割管理（${data.length}件）をCSVで出力しました。`;
    };
    $('.im-excel').onclick=()=>{
      if(!loaded||busy)return;
      if(typeof XLSX==='undefined'){$('.im-status').textContent='Excel出力の準備ができていません。ページを再読み込みしてから、もう一度お試しください。';return;}
      const data=exportRows(rows,month);
      if(!data.length){$('.im-status').textContent='この月の案件はありません（出力するデータがありません）。';return;}
      const wb=XLSX.utils.book_new();
      // 金額の列は計算できる数値で出す（空欄はそのまま空欄）
      const list=XLSX.utils.json_to_sheet(data.map(r=>{const o={...r};for(const h of MONEY_HEADS)o[h]=r[h]===''?'':Number(r[h]);return o;}));
      list['!cols']=[10,14,14,24,16,8,12,12,12,14,14,14,30].map(wch=>({wch}));XLSX.utils.book_append_sheet(wb,list,'一覧');
      // 集計シートは画面の月間集計と同じ数字（着金済みは着金日基準。取れていないときは空欄）
      const t=applyPaidByPaymentDate(categoryTotals(rows),paidState==='ok'?paidSums:null),sumRows=[...t.rows,{category:'合計',...t.all}].map(r=>({'区分':r.category,'件数':r.count,'登録金額（円）':Number(r.registered),'着金済み（円）':paidState==='ok'?Number(r.paid):'','未着金（円）':Number(r.unpaid),
        '振込額（円）':Number(r.transferred),'手数料（円）':Number(r.fee),'未振込（件）':r.untransferredCount,'未振込（円）':Number(r.untransferred),'立替中（件）':r.advancedCount,'立替中（円）':Number(r.advanced),'完了（件）':r.doneCount}));
      const sum=XLSX.utils.json_to_sheet(sumRows);sum['!cols']=[14,8,16,16,16,16,14,12,16,12,16,10].map(wch=>({wch}));XLSX.utils.book_append_sheet(wb,sum,'集計');
      XLSX.writeFile(wb,`分割管理_${month}.xlsx`);$('.im-status').textContent=`${month} の分割管理（${data.length}件）をExcelで出力しました。`;
    };
    $('.im-cancel').onclick=close;
    // Esc キーで閉じるときも、保存していない添付書類があれば確認する
    $('dialog').addEventListener('cancel',e=>{e.preventDefault();close();});
    function change(value){if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)||value<'1900-01'||value>'9998-12'){$('.im-month').value=month;return;}month=value;$('.im-month').value=month;load();}
    $('.im-prev').onclick=()=>change(nextMonth(month,-1));$('.im-next').onclick=()=>change(nextMonth(month,1));$('.im-month').onchange=()=>change($('.im-month').value);$('.im-refresh').onclick=load;$('.im-add').onclick=()=>open(null);
    document.addEventListener('sales-permissions-changed',()=>{sequence++;api.reset();rows=[];loaded=false;draft=null;pending=[];attachments=new Map();attachState='none';usedBytes=0;$('dialog').close();$('.im-viewer').close();render();refreshAttach();if(!section.classList.contains('system-view-hidden'))load();});
    // 分割管理を開いている間は、画面上部の「表示月」欄（売上用）を隠し、月の操作を「管理月」に一本化する。
    // 開いた最初の1回だけ、管理月を上部の表示月に合わせる。
    new MutationObserver(()=>{
      const now=!section.classList.contains('system-view-hidden');
      document.body.classList.toggle('installment-management-active',now);
      if(now&&!visible){
        const top=document.getElementById('monthFilter');
        if(!syncedFromTop){syncedFromTop=true;if(top&&/^\d{4}-(0[1-9]|1[0-2])$/.test(top.value)&&top.value>='1900-01'&&top.value<='9998-12'){month=top.value;$('.im-month').value=month;}}
        visible=true;load();
      }
      if(!now)visible=false;
    }).observe(section,{attributes:true,attributeFilter:['class']});
    render();
  });
})();
