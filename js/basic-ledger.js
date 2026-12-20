/* =========================
   基本台帳
========================= */

let currentBasicLedgerCaseIndex = null;


/* =========================
   基本台帳を開く
========================= */

function openBasicLedger(index) {

  const sale =
    getSalesData()[index];

  if (!sale) {
    alert(
      "案件データを取得できませんでした。"
    );
    return;
  }

  currentBasicLedgerCaseIndex =
    index;

  // 毎回「新規作成」：画面を作り直すので、前に開いた案件の入力は一切残らない
  createBasicLedgerModal();

  /*
    案件データから自動入力（案件のデータは読むだけで変更しない）
  */

  // 取引年月日：賃料発生日（YYYY-MM-DD の形のときだけ。未登録なら空欄）
  const rentStartDate =
    String(sale.rentStartDate || "");

  setBasicLedgerValue(
    "basicLedgerTransactionDate",
    /^\d{4}-\d{2}-\d{2}$/.test(rentStartDate)
      ? rentStartDate
      : ""
  );

  setBasicLedgerValue(
    "basicLedgerTenantName",
    sale.customer || ""
  );

  // 物件所在地：自動入力しない（開くたびに空欄）
  setBasicLedgerValue(
    "basicLedgerProperty",
    ""
  );

  setBasicLedgerValue(
    "basicLedgerRent",
    sale.rent || ""
  );

  // 報酬額・税額（消費税）：案件の税区分に応じた初期値（手で変更できる）
  const fee =
    getBasicLedgerFeeDefaults(sale);

  setBasicLedgerValue(
    "basicLedgerBrokerageFee",
    fee.fee
  );

  setBasicLedgerValue(
    "basicLedgerTax",
    fee.tax
  );

  const feeLabel =
    document.getElementById("basicLedgerBrokerageFeeLabel");

  if (feeLabel) {
    feeLabel.textContent =
      fee.included ? "報酬額（税込）" : "報酬額";
  }

  const feeNote =
    document.getElementById("basicLedgerFeeNote");

  if (feeNote) {
    feeNote.textContent =
      fee.note;
  }

  setBasicLedgerValue(
    "basicLedgerOtherBroker",
    sale.company || ""
  );
}


/* =========================
   報酬額・税額（消費税）の初期値
   ・税抜入力／税込入力：請求書と同じ計算（invoice.js の getBrokerageInvoiceAmounts）を使う
     （金額と税区分だけを渡すので、案件データや請求書には影響しない）
   ・自由入力：報酬額は登録金額のまま、税額は空欄（推測で換算しない）
   ・税区分未設定・仲介手数料が未登録：空欄（推測で換算しない）
========================= */

function getBasicLedgerFeeDefaults(sale) {

  const rawFee =
    Number(sale && sale.brokerageFee) || 0;

  const taxType =
    (sale && sale.brokerageTaxType) || "";

  if (!(rawFee > 0)) {
    return {
      fee: "",
      tax: "",
      included: false,
      note: "仲介手数料が未登録のため、報酬額・税額を自動入力していません。"
    };
  }

  if (taxType === "free") {
    return {
      fee: String(rawFee),
      tax: "",
      included: false,
      note: "税区分が「自由入力（税反映なし）」のため、税額は自動計算していません。報酬額は登録金額をそのまま表示しています。"
    };
  }

  if (
    taxType !== "taxExcluded" &&
    taxType !== "taxIncluded"
  ) {
    return {
      fee: "",
      tax: "",
      included: false,
      note: "税区分が未設定のため、報酬額・税額を自動入力していません。"
    };
  }

  if (typeof getBrokerageInvoiceAmounts !== "function") {
    return {
      fee: "",
      tax: "",
      included: false,
      note: "税額の計算機能を読み込めなかったため、報酬額・税額を自動入力していません。"
    };
  }

  const amounts =
    getBrokerageInvoiceAmounts({
      brokerageFee: rawFee,
      brokerageTaxType: taxType
    });

  return {
    fee: String(amounts.total),
    tax: String(amounts.tax),
    included: true,
    note: ""
  };
}


/* =========================
   値を入れる
========================= */

function setBasicLedgerValue(
  id,
  value
) {

  const element =
    document.getElementById(id);

  if (element) {
    element.value =
      value ?? "";
  }
}


/* =========================
   画面用アイコン（線画のSVG・文字を含まない。処理には関係しない）
========================= */

const BASIC_LEDGER_ICON_PATHS = {
  ledger: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><path d="M10 12h6"/><path d="M10 15.5h6"/><path d="M10 19h4"/>',
  close: '<path d="M6 6l12 12"/><path d="M18 6L6 18"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 9.5h17"/><path d="M8 3v4"/><path d="M16 3v4"/><path d="M7.5 13h2"/><path d="M11 13h2"/><path d="M14.5 13h2"/><path d="M7.5 16.5h2"/><path d="M11 16.5h2"/>',
  tag: '<path d="M3.5 12.2V5a1.5 1.5 0 0 1 1.5-1.5h7.2l8.3 8.3a1.5 1.5 0 0 1 0 2.1l-6.9 6.9a1.5 1.5 0 0 1-2.1 0z"/><circle cx="8" cy="8" r="1.4"/>',
  person: '<circle cx="12" cy="8" r="3.8"/><path d="M4.5 20.5c.8-4 3.8-6 7.5-6s6.7 2 7.5 6"/>',
  home: '<path d="M3.5 11L12 4l8.5 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5.5h4V20"/>',
  pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
  ruler: '<path d="M3.5 16.5L16.5 3.5l4 4-13 13z"/><path d="M7 13l1.8 1.8"/><path d="M10 10l1.8 1.8"/><path d="M13 7l1.8 1.8"/>',
  building: '<path d="M4 20.5V5.5l8-2v17"/><path d="M12 8.5l8 2.5v9.5"/><path d="M2.5 20.5h19"/><path d="M7 8h2"/><path d="M7 11.5h2"/><path d="M7 15h2"/><path d="M15 13h2"/><path d="M15 16.5h2"/>',
  tools: '<path d="M14.5 6.5a4 4 0 0 0 5 5l-9 9a2.1 2.1 0 0 1-3-3l9-9a4 4 0 0 1-2-2z" /><path d="M4 4l5 5"/><path d="M3.5 6.5l3-3"/>',
  coins: '<ellipse cx="12" cy="6" rx="7" ry="2.6"/><path d="M5 6v4c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6"/><path d="M5 10v4c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6v-4"/><path d="M5 14v4c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6v-4"/>',
  calculator: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8"/><path d="M8.5 11.5h1"/><path d="M11.5 11.5h1"/><path d="M14.5 11.5h1"/><path d="M8.5 15h1"/><path d="M11.5 15h1"/><path d="M14.5 15h1"/><path d="M8.5 18h1"/><path d="M11.5 18h4"/>',
  percent: '<path d="M18.5 5.5l-13 13"/><circle cx="7.5" cy="7.5" r="2.3"/><circle cx="16.5" cy="16.5" r="2.3"/>',
  broker: '<rect x="3.5" y="7" width="17" height="12.5" rx="2"/><path d="M9 7V5.2A1.7 1.7 0 0 1 10.7 3.5h2.6A1.7 1.7 0 0 1 15 5.2V7"/><path d="M3.5 12.5h17"/>',
  note: '<path d="M14 4.5H6a2 2 0 0 0-2 2V18a2 2 0 0 0 2 2h11.5a2 2 0 0 0 2-2v-8"/><path d="M18.3 3.2a1.8 1.8 0 0 1 2.5 2.5L12.5 14 9 15l1-3.5z"/>',
  pdf: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><path d="M10 12.5h6"/><path d="M10 16h6"/>'
};

function basicLedgerIcon(name, strokeWidth) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth || 1.7}" ` +
    `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${BASIC_LEDGER_ICON_PATHS[name]}</svg>`;
}


/* =========================
   モーダル作成
   ・開くたびに作り直す（前に開いた案件の入力を残さない）
   ・見た目は basic-ledger.css（この画面の中だけに効く）で指定する
   ・項目名・入力欄の ID・ボタンの関数は従来どおり
========================= */

function createBasicLedgerModal() {

  const oldModal =
    document.getElementById(
      "basicLedgerModal"
    );

  if (oldModal) {
    oldModal.remove();
  }

  const modal =
    document.createElement(
      "div"
    );

  modal.id =
    "basicLedgerModal";

  modal.className =
    "bl-modal";

  const field = (id, label, icon, control, full) => `
        <div class="basic-ledger-field${full ? " basic-ledger-full" : ""}">
          <span class="bl-field-icon">${basicLedgerIcon(icon)}</span>
          <label for="${id}"${id === "basicLedgerBrokerageFee" ? ' id="basicLedgerBrokerageFeeLabel"' : ""}>${label}</label>
          ${control}
        </div>`;

  modal.innerHTML = `
    <div class="bl-panel" role="dialog" aria-modal="true" aria-labelledby="basicLedgerTitle">

      <div class="bl-header">
        <span class="bl-ribbon" aria-hidden="true"></span>
        <span class="bl-header-icon">${basicLedgerIcon("ledger", 1.5)}</span>
        <div class="bl-header-text">
          <h2 id="basicLedgerTitle" class="bl-title">基本台帳</h2>
          <div class="bl-subtitle">貸借の媒介・代理に関する取引記録</div>
        </div>
        <button type="button" class="bl-close" onclick="closeBasicLedger()" aria-label="閉じる" title="閉じる">
          ${basicLedgerIcon("close", 2)}
        </button>
      </div>

      <div class="basic-ledger-grid">
${field("basicLedgerTransactionDate", "取引年月日", "calendar",
  `<input type="date" id="basicLedgerTransactionDate">`)}
${field("basicLedgerTransactionType", "取引態様", "tag",
  `<select id="basicLedgerTransactionType">
            <option value="貸借の媒介">貸借の媒介</option>
            <option value="貸借の代理">貸借の代理</option>
          </select>`)}
${field("basicLedgerTenantName", "借主氏名", "person",
  `<input type="text" id="basicLedgerTenantName">`)}
${field("basicLedgerTenantAddress", "借主住所", "home",
  `<input type="text" id="basicLedgerTenantAddress">`)}
${field("basicLedgerLandlordName", "貸主氏名", "person",
  `<input type="text" id="basicLedgerLandlordName">`)}
${field("basicLedgerLandlordAddress", "貸主住所", "home",
  `<input type="text" id="basicLedgerLandlordAddress">`)}
${field("basicLedgerProperty", "物件所在地", "pin",
  `<input type="text" id="basicLedgerProperty">`, true)}
${field("basicLedgerArea", "面積（㎡）", "ruler",
  `<input type="number" step="0.01" id="basicLedgerArea">`)}
${field("basicLedgerStructure", "建物の構造", "building",
  `<input type="text" id="basicLedgerStructure" placeholder="例：鉄筋コンクリート造">`)}
${field("basicLedgerUsage", "用途", "tools",
  `<input type="text" id="basicLedgerUsage" placeholder="例：居住用">`)}
${field("basicLedgerRent", "賃料", "coins",
  `<input type="number" id="basicLedgerRent">`)}
${field("basicLedgerBrokerageFee", "報酬額", "calculator",
  `<input type="number" id="basicLedgerBrokerageFee">`)}
${field("basicLedgerTax", "税額（消費税）", "percent",
  `<input type="number" id="basicLedgerTax">`)}

        <p id="basicLedgerFeeNote" class="bl-note basic-ledger-full" role="status"></p>

${field("basicLedgerOtherBroker", "関与した他の宅地建物取引業者", "broker",
  `<input type="text" id="basicLedgerOtherBroker">`, true)}
${field("basicLedgerRemarks", "特約その他参考事項", "note",
  `<textarea id="basicLedgerRemarks" rows="4"></textarea>`, true)}

      </div>

      <div class="bl-actions">
        <button type="button" class="bl-btn bl-btn-close" onclick="closeBasicLedger()">
          閉じる
        </button>
        <button type="button" class="bl-btn bl-btn-pdf" onclick="createBasicLedgerPdf()">
          ${basicLedgerIcon("pdf", 1.7)}PDF作成・保存
        </button>
      </div>

    </div>
  `;


  document.body.appendChild(
    modal
  );
}


/* =========================
   閉じる
========================= */

function closeBasicLedger() {

  const modal =
    document.getElementById(
      "basicLedgerModal"
    );

  if (modal) {
    modal.style.display =
      "none";
  }
}

/* =========================
   基本台帳PDF作成
   ＋案件書類へ自動保存
========================= */

async function createBasicLedgerPdf() {



  const sale =
    getSalesData()[
      currentBasicLedgerCaseIndex
    ];

  if (!sale) {
    alert(
      "案件データを取得できませんでした。"
    );
    return;
  }


  if (
    sale.supabaseId === null ||
    sale.supabaseId === undefined
  ) {
    alert(
      "この案件はSupabaseに登録されていません。"
    );
    return;
  }


  

  const getValue =
    function (id) {

      const element =
        document.getElementById(id);

      return element
        ? element.value.trim()
        : "";
    };


  const escapeHtml =
    function (value) {

      return String(
        value || ""
      )
        .replace(
          /&/g,
          "&amp;"
        )
        .replace(
          /</g,
          "&lt;"
        )
        .replace(
          />/g,
          "&gt;"
        )
        .replace(
          /"/g,
          "&quot;"
        )
        .replace(
          /'/g,
          "&#039;"
        );
    };


  const formatMoney =
    function (value) {

      if (!value) {
        return "";
      }

      const amount =
        Number(value);

      if (
        Number.isNaN(amount)
      ) {
        return value;
      }

      return (
        amount.toLocaleString(
          "ja-JP"
        ) +
        "円"
      );
    };


  const formatDate =
    function (value) {

      if (!value) {
        return "";
      }

      const parts =
        value.split("-");

      if (
        parts.length !== 3
      ) {
        return value;
      }

      return (
        parts[0] +
        "年" +
        Number(parts[1]) +
        "月" +
        Number(parts[2]) +
        "日"
      );
    };


  /*
    入力内容
  */

  const transactionDate =
    getValue(
      "basicLedgerTransactionDate"
    );

  const transactionType =
    getValue(
      "basicLedgerTransactionType"
    );

  const tenantName =
    getValue(
      "basicLedgerTenantName"
    );

  const tenantAddress =
    getValue(
      "basicLedgerTenantAddress"
    );

  const landlordName =
    getValue(
      "basicLedgerLandlordName"
    );

  const landlordAddress =
    getValue(
      "basicLedgerLandlordAddress"
    );

  const property =
    getValue(
      "basicLedgerProperty"
    );

  const area =
    getValue(
      "basicLedgerArea"
    );

  const structure =
    getValue(
      "basicLedgerStructure"
    );

  const usage =
    getValue(
      "basicLedgerUsage"
    );

  const rent =
    getValue(
      "basicLedgerRent"
    );

  const brokerageFee =
    getValue(
      "basicLedgerBrokerageFee"
    );

  // 報酬額の項目名（税込金額を確定できたときだけ「報酬額（税込）」。画面と同じ表示）
  const brokerageFeeLabelElement =
    document.getElementById(
      "basicLedgerBrokerageFeeLabel"
    );

  const brokerageFeeLabel =
    brokerageFeeLabelElement &&
    brokerageFeeLabelElement.textContent.trim() === "報酬額（税込）"
      ? "報酬額（税込）"
      : "報酬額";

  const consumptionTax =
    getValue(
      "basicLedgerTax"
    );

  const otherBroker =
    getValue(
      "basicLedgerOtherBroker"
    );

  const remarks =
    getValue(
      "basicLedgerRemarks"
    );


  /*
    PDF用の一時HTML
  */

  const pdfArea =
    document.createElement(
      "div"
    );


  pdfArea.style.cssText = `
  width: 185mm;
  padding: 6mm;
  box-sizing: border-box;
  background: #ffffff;
  color: #111827;
  font-family:
    "Yu Gothic",
    "Meiryo",
    sans-serif;
  font-size: 10px;
`;


  pdfArea.innerHTML = `

    <div
      style="
        text-align:center;
        font-size:22px;
        font-weight:700;
        margin-bottom:4px;
      "
    >
      宅地建物取引業者 基本台帳
    </div>

    <div
      style="
        text-align:center;
        color:#64748b;
        font-size:10px;
        margin-bottom:18px;
      "
    >
      貸借取引
    </div>


    <table
  style="
    width:100% !important;
    min-width:0 !important;
    max-width:100% !important;
    border-collapse:collapse !important;
    table-layout:fixed !important;
  "
>

    <colgroup>
  <col style="width:20%;">
  <col style="width:30%;">
  <col style="width:20%;">
  <col style="width:30%;">
</colgroup>

      <tr>

        <th style="${basicLedgerPdfThStyle()}">
          取引年月日
        </th>

        <td style="${basicLedgerPdfTdStyle()}">
          ${escapeHtml(
            formatDate(
              transactionDate
            )
          )}
        </td>

        <th style="${basicLedgerPdfThStyle()}">
          取引態様
        </th>

        <td style="${basicLedgerPdfTdStyle()}">
          ${escapeHtml(
            transactionType
          )}
        </td>

      </tr>


      ${basicLedgerPdfSection(
        "当事者"
      )}


      <tr>

        <th style="${basicLedgerPdfThStyle()}">
          借主氏名
        </th>

        <td style="${basicLedgerPdfTdStyle()}">
          ${escapeHtml(
            tenantName
          )}
        </td>

        <th style="${basicLedgerPdfThStyle()}">
          借主住所
        </th>

        <td style="${basicLedgerPdfTdStyle()}">
          ${escapeHtml(
            tenantAddress
          )}
        </td>

      </tr>


      <tr>

        <th style="${basicLedgerPdfThStyle()}">
          貸主氏名
        </th>

        <td style="${basicLedgerPdfTdStyle()}">
          ${escapeHtml(
            landlordName
          )}
        </td>

        <th style="${basicLedgerPdfThStyle()}">
          貸主住所
        </th>

        <td style="${basicLedgerPdfTdStyle()}">
          ${escapeHtml(
            landlordAddress
          )}
        </td>

      </tr>


      ${basicLedgerPdfSection(
        "物件"
      )}


      <tr>

        <th style="${basicLedgerPdfThStyle()}">
          物件所在地
        </th>

        <td
          colspan="3"
          style="${basicLedgerPdfTdStyle()}"
        >
          ${escapeHtml(
            property
          )}
        </td>

      </tr>


      <tr>

        <th style="${basicLedgerPdfThStyle()}">
          面積
        </th>

        <td style="${basicLedgerPdfTdStyle()}">
          ${
            area
              ? escapeHtml(area) +
                " ㎡"
              : ""
          }
        </td>

        <th style="${basicLedgerPdfThStyle()}">
          建物の構造
        </th>

        <td style="${basicLedgerPdfTdStyle()}">
          ${escapeHtml(
            structure
          )}
        </td>

      </tr>


      <tr>

        <th style="${basicLedgerPdfThStyle()}">
          用途
        </th>

        <td
          colspan="3"
          style="${basicLedgerPdfTdStyle()}"
        >
          ${escapeHtml(
            usage
          )}
        </td>

      </tr>


      ${basicLedgerPdfSection(
        "取引条件・報酬"
      )}


      <tr>

        <th style="${basicLedgerPdfThStyle()}">
          賃料
        </th>

        <td style="${basicLedgerPdfTdStyle()}">
          ${escapeHtml(
            formatMoney(
              rent
            )
          )}
        </td>

        <th style="${basicLedgerPdfThStyle()}">
          ${escapeHtml(
            brokerageFeeLabel
          )}
        </th>

        <td style="${basicLedgerPdfTdStyle()}">
          ${escapeHtml(
            formatMoney(
              brokerageFee
            )
          )}
        </td>

      </tr>


      <tr>

        <th style="${basicLedgerPdfThStyle()}">
          税額（消費税）
        </th>

        <td
          colspan="3"
          style="${basicLedgerPdfTdStyle()}"
        >
          ${escapeHtml(
            formatMoney(
              consumptionTax
            )
          )}
        </td>

      </tr>


      <tr>

        <th style="${basicLedgerPdfThStyle()}">
          関与した他の<br>
          宅地建物取引業者
        </th>

        <td
          colspan="3"
          style="${basicLedgerPdfTdStyle()}"
        >
          ${escapeHtml(
            otherBroker
          )}
        </td>

      </tr>


      <tr>

        <th style="${basicLedgerPdfThStyle()}">
          特約その他<br>
          参考事項
        </th>

        <td
          colspan="3"
          style="
            ${basicLedgerPdfTdStyle()}
            height:75px;
            vertical-align:top;
            white-space:pre-wrap;
          "
        >
          ${escapeHtml(
            remarks
          )}
        </td>

      </tr>

    </table>
  `;


  /*
    画面外に一時配置
  */

　/*
  PDF生成用HTMLを一時配置
*/

pdfArea.style.position = "static";
pdfArea.style.left = "";
pdfArea.style.top = "";
pdfArea.style.zIndex = "";
pdfArea.style.pointerEvents = "none";

document.body.appendChild(
  pdfArea
);

await new Promise(
  resolve =>
    requestAnimationFrame(
      () =>
        requestAnimationFrame(
          resolve
        )
    )
);


/*
  PDF生成中の画面を隠す
*/

const pdfLoading =
  document.createElement("div");

pdfLoading.id =
  "basicLedgerPdfLoading";

pdfLoading.style.cssText = `
  position: fixed;
  inset: 0;
  z-index: 20000;
  background: rgba(255,255,255,0.96);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  font-weight: 700;
  color: #334155;
`;

pdfLoading.innerHTML =
  "📄 基本台帳PDFを作成しています...";

document.body.appendChild(
  pdfLoading
);


  /*
    ファイル名
    日本語をStorageキーに
    使わないよう英数字のみ
  */

  const timestamp =
    Date.now();

  const fileName =
    `basic_ledger_${timestamp}.pdf`;

  const filePath =
    `${sale.supabaseId}/${fileName}`;


  try {

    /*
      PDF生成
  */

/*
  基本台帳を画像として描画
*/

const canvas =
  await html2canvas(
    pdfArea,
    {
      scale: 2,
      backgroundColor: "#ffffff",
      useCORS: true
    }
  );


/*
  jsPDFを取得
*/

const {
  jsPDF
} = window.jspdf;


/*
  A4 PDF作成
*/

const pdf =
  new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4"
  });


/*
  A4サイズ
*/

const pageWidth =
  pdf.internal.pageSize.getWidth();

const pageHeight =
  pdf.internal.pageSize.getHeight();


/*
  PDF余白
*/

const margin = 10;

const maxWidth =
  pageWidth - margin * 2;

const maxHeight =
  pageHeight - margin * 2;


/*
  Canvasの縦横比
*/

const canvasRatio =
  canvas.height /
  canvas.width;


/*
  まず横幅いっぱいに合わせる
*/

let imageWidth =
  maxWidth;

let imageHeight =
  imageWidth *
  canvasRatio;


/*
  高さがA4を超えたら
  高さ基準で縮小
*/

if (
  imageHeight >
  maxHeight
) {

  imageHeight =
    maxHeight;

  imageWidth =
    imageHeight /
    canvasRatio;
}


/*
  A4中央に配置
*/

const imageX =
  (
    pageWidth -
    imageWidth
  ) / 2;

const imageY =
  (
    pageHeight -
    imageHeight
  ) / 2;


/*
  Canvas → JPEG
*/

const imageData =
  canvas.toDataURL(
    "image/jpeg",
    0.98
  );


/*
  PDFへ配置
*/

pdf.addImage(
  imageData,
  "JPEG",
  imageX,
  imageY,
  imageWidth,
  imageHeight
);


/*
  Blob取得
*/

const pdfBlob =
  pdf.output(
    "blob"
  );

    /*
      Supabaseへ保存
    */

    const {
      error
    } =
      await supabaseClient
        .storage
        .from(
          CASE_DOCUMENT_BUCKET
        )
        .upload(
          filePath,
          pdfBlob,
          {
            contentType:
              "application/pdf",

            upsert:
              false
          }
        );


    if (error) {
      throw error;
    }


    alert(
      "✅ 基本台帳PDFを案件の書類に保存しました。"
    );


    /*
      書類モーダルを開く
    */

    closeBasicLedger();

    await openCaseDocuments(
      currentBasicLedgerCaseIndex
    );


  } catch (error) {

    console.error(
      "基本台帳PDF保存エラー:",
      error
    );

    alert(
      "基本台帳PDFの保存に失敗しました。"
    );


  } finally {

  pdfArea.remove();

  const pdfLoading =
    document.getElementById(
      "basicLedgerPdfLoading"
    );

  if (pdfLoading) {
    pdfLoading.remove();
  }

}

}


/* =========================
   PDFセル用CSS
========================= */

function basicLedgerPdfThStyle() {

  return `
    border:1px solid #64748b;
    padding:7px 8px;
    background:#f1f5f9;
    font-weight:700;
    text-align:left;
    vertical-align:middle;
    word-break:break-word;
    white-space:normal !important;
  `;
}


function basicLedgerPdfTdStyle() {

  return `
    border:1px solid #64748b;
    padding:7px 8px;
    vertical-align:middle;
    word-break:break-word;
    white-space:normal !important;
  `;
}


function basicLedgerPdfSection(
  title
) {

  return `
    <tr>
      <th
        colspan="4"
        style="
          border:1px solid #64748b;
          padding:6px 8px;
          background:#e2e8f0;
          font-weight:700;
          text-align:left;
        "
      >
        ${title}
      </th>
    </tr>
  `;
}