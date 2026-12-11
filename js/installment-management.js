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
      if(paid&&!sent){s.untransferred+=n;s.untransferredCount++;}   // 未振込：着金済みだが管理会社へ未振込（振り込み漏れに注意）
      if(sent&&!paid){s.advanced+=t;s.advancedCount++;}             // 立替中：振込済みだが未着金（回収待ち。金額は立て替えた振込額）
      if(paid&&sent)s.doneCount++;
      return s;
    },{registered:0n,paid:0n,unpaid:0n,transferred:0n,fee:0n,untransferred:0n,advanced:0n,count:0,paidCount:0,unpaidCount:0,transferredCount:0,untransferredCount:0,advancedCount:0,doneCount:0});
  }
  const isPaid = row => !!row.payment_date;
  const isTransferred = row => !!row.transfer_date;
  // 状態：key（判定）・label（表示）・tone（色）。状態が増えたら、ここに足すだけで表示・色が付く
  const STATUSES = {
    pending: { label: '未着金・未振込', tone: 'warn' },
    untransferred: { label: '未振込', tone: 'alert' },   // 着金済み・未振込 → 振り込み漏れ防止のため目立たせる
    advanced: { label: '立替中', tone: 'info' },         // 振込済み・未着金 → 回収待ちとして目立たせる
    done: { label: '完了', tone: 'ok' }
  };
  const statusOf = row => isPaid(row) ? (isTransferred(row) ? 'done' : 'untransferred') : (isTransferred(row) ? 'advanced' : 'pending');
  const feeOf = row => isTransferred(row) && row.transfer_amount != null ? BigInt(row.amount) - BigInt(row.transfer_amount) : null;
  const statusLabel = row => STATUSES[statusOf(row)].label;
  // 月間集計の列：key（totals の項目）・見出し・種類（count＝件数／yen＝金額）・色。振込日の導入で列が増えたらここに足すだけ
  // countKey がある列は、金額の横に件数も小さく出す
  const BREAKDOWN_COLUMNS = [
    { key: 'count', label: '件数', kind: 'count' },
    { key: 'registered', label: '登録金額', kind: 'yen' },
    { key: 'paid', label: '着金済み', kind: 'yen', tone: 'ok' },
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
    plus: '<path d="M12 5v14"/><path d="M5 12h14"/>', inbox: '<path d="M4 13l2.5-7h11L20 13"/><path d="M4 13v5h16v-5h-5l-1.5 2h-3L9 13z"/>'
  };
  const icon = name => `<svg class="im-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
  // 5区分それぞれの集計と、全区分の合計
  function categoryTotals(rows) {
    const live=rows.filter(r=>!r.deleted_at);
    return { rows: categories.map(name=>({category:name,...totals(live.filter(r=>r.category===name))})), all: totals(live) };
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
  window.InstallmentMath={nextMonth,totals,categoryTotals,exportRows,toCsv,statusLabel,categories:[...categories],staffs:[...staffs],statuses:STATUSES,breakdownColumns:BREAKDOWN_COLUMNS,saveErrorMessage,removeErrorMessage};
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
<h3 class="im-section-title">月間集計</h3><div class="im-breakdown"></div>
<div class="im-tabs" role="tablist" aria-label="管理区分"></div>
<div class="im-list-head"><p class="im-status" role="status" aria-live="polite"></p><button type="button" class="im-add im-btn im-btn-primary" disabled>${icon('plus')}<span>案件を追加</span></button></div>
<div class="im-scroll"><table class="im-list"><colgroup><col class="im-col-status"><col class="im-col-property"><col class="im-col-customer"><col class="im-col-staff"><col class="im-col-date"><col class="im-col-date"><col class="im-col-date"><col class="im-col-amount"><col class="im-col-amount"><col class="im-col-memo"></colgroup><thead><tr><th>状態</th><th>物件名</th><th>お客様名</th><th>担当者</th><th>申請日</th><th>着金日</th><th>振込日</th><th class="im-num">金額</th><th class="im-num">振込額</th><th>備考</th></tr></thead><tbody></tbody></table></div>
<dialog><form><h3 class="im-dialog-title">案件の登録・編集</h3><div class="im-fields"></div><p class="im-form-status" role="alert"></p><div class="im-dialog-buttons"><button type="button" class="im-delete im-btn im-btn-danger">削除</button><span class="im-spacer"></span><button type="button" class="im-cancel im-btn">閉じる</button><button type="submit" class="im-save im-btn im-btn-primary">保存</button></div></form></dialog>`;
    host.append(section);
    const $=s=>section.querySelector(s), api=window.InstallmentAPI;
    const today=new Date();let month=`${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}`, category=categories[0], rows=[], loaded=false, busy=false, sequence=0, draft=null, syncedFromTop=false, visible=false;
    $('.im-month').value=month;
    const yen=n=>n.toLocaleString('ja-JP')+' 円';
    const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
    // 月間集計（5区分＋合計）。列は BREAKDOWN_COLUMNS から作る。選択中の区分の行は薄く示す
    function breakdown(){
      const box=$('.im-breakdown');box.replaceChildren();
      if(!loaded){box.append(el('p','im-placeholder','未取得'));return;}
      const t=categoryTotals(rows),table=el('table','im-breakdown-table');
      const head=el('tr');head.append(el('th','','区分'));for(const c of BREAKDOWN_COLUMNS)head.append(el('th','im-num',c.label));
      const thead=el('thead');thead.append(head);const tbody=el('tbody');
      for(const r of [...t.rows,{category:'合計',...t.all}]){
        const tr=el('tr',r.category==='合計'?'im-breakdown-sum':'');tr.dataset.category=r.category;if(r.category===category)tr.setAttribute('aria-current','true');
        tr.append(el('td','',r.category));
        for(const c of BREAKDOWN_COLUMNS){const td=el('td','im-num',c.kind==='count'?`${r[c.key]} 件`:yen(r[c.key]));td.dataset.col=c.key;if(c.tone&&r[c.key])td.dataset.tone=c.tone;if(c.countKey&&r[c.countKey])td.append(el('span','im-cell-count',`${r[c.countKey]}件`));tr.append(td);}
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
          const td=el('td','im-cell-'+key.replace('_','-'),money?(row[key]==null?'':yen(BigInt(row[key]))):row[key]??'');if(money)td.classList.add('im-amount','im-num');tr.append(td);
        }
        tr.onclick=()=>open(row);
        tr.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open(row);}};
        $('.im-scroll tbody').append(tr);
      }
      if(loaded&&!$('.im-scroll tbody').children.length){
        const tr=el('tr','im-empty'),td=el('td');td.colSpan=10;
        const ic=el('span','im-empty-icon');ic.innerHTML=icon('inbox');
        td.append(ic,el('strong','',`${Number(month.slice(0,4))}年${Number(month.slice(5,7))}月の「${category}」の案件はありません。`),el('span','im-empty-hint',api.canEdit?'「案件を追加」から登録できます。':'登録された案件がここに表示されます。'));
        tr.append(td);$('.im-scroll tbody').append(tr);
      }
    }
    async function load(){
      const request=++sequence;rows=[];loaded=false;api.reset();render();$('.im-status').textContent='取得中…';
      try{const data=await api.read(month);if(request!==sequence)return;rows=data;loaded=true;$('.im-status').textContent=api.canEdit?'':'閲覧専用です。';}
      catch(e){if(request!==sequence)return;$('.im-status').textContent=e.message;}
      if(request===sequence)render();
    }
    function close(){if(busy)return;draft=null;$('dialog').close();}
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
      updateFee();
      $('.im-save').hidden=!editable;$('.im-delete').hidden=!editable||!row;
      setDialogBusy(false);
      $('dialog').showModal();
    }
    // 手数料＝登録金額－振込額（入力のたびに表示を更新。保存はしない）
    function updateFee(){
      const f=$('form').elements,a=f.amount?.value??'',t=f.transfer_amount?.value??'',box=$('.im-fee');if(!box)return;
      box.textContent=/^\d+$/.test(a)&&/^\d+$/.test(t)?`手数料：${yen(BigInt(a)-BigInt(t))}（登録金額 − 振込額）`:'手数料：振込額を入力すると自動で計算します';
    }
    $('form').addEventListener('input',updateFee);
    function setDialogBusy(on){for(const b of section.querySelectorAll('dialog button'))b.disabled=on;}
    $('form').onsubmit=async e=>{
      e.preventDefault();if(busy||!draft||!api.canEdit)return;
      const values=Object.fromEntries(new FormData($('form')));values.property_name=values.property_name.trim();values.customer_name=values.customer_name.trim();
      if(!values.property_name||!values.customer_name||!/^\d+$/.test(values.amount)){$('.im-form-status').textContent='物件名・お客様名と整数の金額を入力してください。';return;}
      // 振込日と振込額は両方入力か両方空欄。振込額は0円以上・登録金額以下（DBでも同じ条件で確かめる）
      if((values.transfer_date==='')!==(values.transfer_amount==='')){$('.im-form-status').textContent='振込日と振込額は、両方入力するか両方空欄にしてください。';return;}
      if(values.transfer_amount!==''&&(!/^\d+$/.test(values.transfer_amount)||BigInt(values.transfer_amount)>BigInt(values.amount))){$('.im-form-status').textContent='振込額は0円以上、登録金額以下の整数で入力してください。';return;}
      // 振込日・振込額は常に送る（空欄＝null）
      values.transfer_date=values.transfer_date||null;values.transfer_amount=values.transfer_amount===''?null:Number(values.transfer_amount);
      values.amount=Number(values.amount);values.payment_date=values.payment_date||null;values.accounting_month=draft.month+'-01';values.category=draft.category;
      busy=true;render();setDialogBusy(true);
      // 同じdraft（同じIDと版）で再送するため、再保存しても二重登録・上書きにならない。
      try{await api.save(draft.id,draft.version,values);busy=false;close();await load();}
      catch(error){$('.im-form-status').textContent=saveErrorMessage(error,draft.version===0);}
      finally{busy=false;setDialogBusy(false);render();}
    };
    // 削除は編集画面の中から、確認してから行う
    $('.im-delete').onclick=async()=>{
      const row=draft?.row;if(busy||!row||!api.canEdit||!confirm(`${row.property_name} を削除しますか？`))return;
      busy=true;render();setDialogBusy(true);let message='';
      try{await api.remove(row.id,row.version);}catch(e){message=removeErrorMessage(e);}
      busy=false;setDialogBusy(false);close();await load();if(message)$('.im-status').textContent=message;render();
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
      const t=categoryTotals(rows),sumRows=[...t.rows,{category:'合計',...t.all}].map(r=>({'区分':r.category,'件数':r.count,'登録金額（円）':Number(r.registered),'着金済み（円）':Number(r.paid),'未着金（円）':Number(r.unpaid),
        '振込額（円）':Number(r.transferred),'手数料（円）':Number(r.fee),'未振込（件）':r.untransferredCount,'未振込（円）':Number(r.untransferred),'立替中（件）':r.advancedCount,'立替中（円）':Number(r.advanced),'完了（件）':r.doneCount}));
      const sum=XLSX.utils.json_to_sheet(sumRows);sum['!cols']=[14,8,16,16,16,16,14,12,16,12,16,10].map(wch=>({wch}));XLSX.utils.book_append_sheet(wb,sum,'集計');
      XLSX.writeFile(wb,`分割管理_${month}.xlsx`);$('.im-status').textContent=`${month} の分割管理（${data.length}件）をExcelで出力しました。`;
    };
    $('.im-cancel').onclick=close;
    $('dialog').addEventListener('cancel',e=>{if(busy)e.preventDefault();else draft=null;});
    function change(value){if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)||value<'1900-01'||value>'9998-12'){$('.im-month').value=month;return;}month=value;$('.im-month').value=month;load();}
    $('.im-prev').onclick=()=>change(nextMonth(month,-1));$('.im-next').onclick=()=>change(nextMonth(month,1));$('.im-month').onchange=()=>change($('.im-month').value);$('.im-refresh').onclick=load;$('.im-add').onclick=()=>open(null);
    document.addEventListener('sales-permissions-changed',()=>{sequence++;api.reset();rows=[];loaded=false;draft=null;$('dialog').close();render();if(!section.classList.contains('system-view-hidden'))load();});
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
