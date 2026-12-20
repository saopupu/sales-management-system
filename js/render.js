function getKeyword() {
  const searchInput =
    document.getElementById("searchInput");

  if (!searchInput) {
    return "";
  }

  return searchInput.value
    .toLowerCase()
    .trim();
}

function getSelectedMonth() {
  const monthFilter =
    document.getElementById("monthFilter");

  if (!monthFilter) {
    return "";
  }

  return monthFilter.value;
}

function getSelectedStaff() {
  const staffFilter =
    document.getElementById("staffFilter");

  if (!staffFilter) {
    return "";
  }

  return staffFilter.value;
}

function getSelectedStatus() {
  const statusFilter =
    document.getElementById("statusFilter");

  if (!statusFilter) {
    return "";
  }

  return statusFilter.value;
}
function render() {
  /*
    申込月フィルターの選択肢を更新
  */

  updateApplyMonthFilter();

  /*
    ダッシュボード・集計用データ
  */

  const dashboardData =
    getFilteredData(false);

  /*
    案件一覧用フィルター
  */

  const selectedStaff =
    getSelectedStaff();

  const selectedApplyMonth =
    getSelectedApplyMonth();

  const selectedStatus =
    getSelectedStatus();

  const tableData =
    getFilteredData(true).filter(
      function (sale) {

        /*
          担当者フィルター
        */

        if (
          selectedStaff &&
          sale.staff !== selectedStaff
        ) {
          return false;
        }

        /*
          申込月フィルター
        */

        if (
          selectedApplyMonth &&
          (
            !sale.applyDate ||
            sale.applyDate.slice(
              0,
              7
            ) !== selectedApplyMonth
          )
        ) {
          return false;
        }

        /*
          進捗フィルター
        */

        if (selectedStatus) {

          /*
            進行中
            申込・審査中をまとめて表示
          */

          if (
            selectedStatus === "進行中"
          ) {
            if (
              sale.status !== "申込" &&
              sale.status !== "審査中"
            ) {
              return false;
            }
          }

          /*
            契約済み
            「契約済」「契約済み」の両方に対応
          */

          else if (
            selectedStatus === "契約済み"
          ) {
            if (
              !isContractStatus(sale)
            ) {
              return false;
            }
          }

          /*
            その他の進捗
          */

          else if (
            sale.status !== selectedStatus
          ) {
            return false;
          }
        }

        return true;
      }
    );

  /*
    案件一覧を先に表示
  */

  renderTable(
    tableData
  );

  /*
    ダッシュボード
  */

  try {
    renderDashboard(
      dashboardData
    );
  } catch (error) {
    console.error(
      "ダッシュボード表示エラー",
      error
    );
  }

  /*
    社長用ダッシュボード
  */

  try {
    renderBossDashboard(
      dashboardData
    );
  } catch (error) {
    console.error(
      "社長ダッシュボード表示エラー",
      error
    );
  }

  /*
    担当者別集計
  */

  try {
    renderStaffSummary(
      dashboardData
    );
  } catch (error) {
    console.error(
      "担当者別集計表示エラー",
      error
    );
  }

  /*
    月末実績
  */

  try {
    renderMonthlyPerformance();
  } catch (error) {
    console.error(
      "月末実績表示エラー",
      error
    );
  }

  /*
    アラーム
  */

  try {
    renderAlarm();
  } catch (error) {
    console.error(
      "アラーム表示エラー",
      error
    );
  }
}

/*
  案件一覧の申込月を取得
*/

function getSelectedApplyMonth() {
  const applyMonthFilter =
    document.getElementById(
      "applyMonthFilter"
    );

  if (!applyMonthFilter) {
    return "";
  }

  return applyMonthFilter.value;
}

/*
  申込月フィルターの選択肢を作る
*/

function updateApplyMonthFilter() {
  const select =
    document.getElementById(
      "applyMonthFilter"
    );

  if (!select) {
    return;
  }

  const currentValue =
    select.value;

  const months =
    [
      ...new Set(
        getSalesData()
          .map(function (sale) {
            if (!sale.applyDate) {
              return "";
            }

            return sale.applyDate.slice(
              0,
              7
            );
          })
          .filter(Boolean)
      )
    ]
      .sort()
      .reverse();

  select.innerHTML =
    '<option value="">すべて</option>';

  months.forEach(function (month) {
    const option =
      document.createElement(
        "option"
      );

    option.value =
      month;

    option.textContent =
      month;

    select.appendChild(
      option
    );
  });

  if (
    months.includes(
      currentValue
    )
  ) {
    select.value =
      currentValue;
  }
}

// 申込み人数・成約率用：申込日ベース
function getApplicationMonth(sale) {
  const date = sale.applyDate || "";
  return date ? date.slice(0, 7) : "";
}

// 選択月に申込みされた案件を取得
function getMonthlyApplicationData(selectedMonth) {
  const allData = getSalesData();

  if (!selectedMonth) {
    return allData;
  }

  return allData.filter(function (sale) {
    return getApplicationMonth(sale) === selectedMonth;
  });
}

// 契約件数・売上用：選択月が契約月（契約日、未定は契約予定月）の案件を取得。
// 検索欄の文字では絞り込まない（担当者分析の集計用）
function getContractMonthData(selectedMonth) {
  const allData = getSalesData();

  if (!selectedMonth) {
    return allData;
  }

  return allData.filter(function (sale) {
    return getCaseMonth(sale) === selectedMonth;
  });
}

// パーセント計算
function calculateRate(numerator, denominator) {
  if (!denominator) {
    return 0;
  }

  return Math.round((numerator / denominator) * 1000) / 10;
}

/* =========================
   月末実績データ
========================= */

const MONTHLY_PERFORMANCE_STORAGE_KEY = "himenaviMonthlyPerformance";

function getDefaultMonthlyPerformance() {
  return {
    inquiryCount: 0,
    assignedCounts: {
      矢部: 0,
      早坂: 0,
      米山: 0,
      吉田: 0
    }
  };
}

function getAllMonthlyPerformance() {
  try {
    const saved = localStorage.getItem(
      MONTHLY_PERFORMANCE_STORAGE_KEY
    );

    return saved ? JSON.parse(saved) : {};
  } catch (error) {
    console.error(
      "月末実績データの読み込みに失敗しました。",
      error
    );

    return {};
  }
}

function getMonthlyPerformance(month) {
  const defaultData = getDefaultMonthlyPerformance();

  if (!month) {
    return defaultData;
  }

  const allPerformance = getAllMonthlyPerformance();
  const saved = allPerformance[month] || {};

  return {
    inquiryCount: Number(saved.inquiryCount) || 0,

    assignedCounts: {
      矢部: Number(saved.assignedCounts?.矢部) || 0,
      早坂: Number(saved.assignedCounts?.早坂) || 0,
      米山: Number(saved.assignedCounts?.米山) || 0,
      吉田: Number(saved.assignedCounts?.吉田) || 0
    }
  };
}
/* =========================
   月判定
========================= */

/*
=========================================
 案件の契約月を取得
=========================================
*/

function getCaseMonth(
  sale
) {
  /*
    契約日が決まっている場合
  */

  const contractDate =
    sale.contractDate || "";

  if (contractDate) {
    return contractDate.slice(
      0,
      7
    );
  }

  /*
    契約日が未確定の場合は
    契約予定月を使用
  */

  const contractPlan =
    sale.contractPlan || "";

  if (
    /^\d{4}-\d{2}$/.test(
      contractPlan
    )
  ) {
    return contractPlan;
  }

  return "";
}


/*
=========================================
 未定案件か判定
=========================================
*/

 function isUndecidedContract(sale) {
  const contractDate =
    sale.contractDate || "";

  const contractPlan =
    sale.contractPlan || "";

  return (
    !contractDate &&
    (
      !contractPlan ||
      contractPlan === "未定"
    )
  );
}
// 仲介手数料売上用：仲介手数料入金日ベース
function getFeePaymentMonth(sale) {
  const date = sale.feePaymentDate || "";
  return date ? date.slice(0, 7) : "";
}

// AD売上用：AD入金日ベース
function getAdPaymentMonth(sale) {
  const date = sale.adPaymentDate || "";
  return date ? date.slice(0, 7) : "";
}
function matchesKeyword(sale, keyword) {
  const targetText = `
    ${sale.applyDate || ""}
    ${sale.contractDate || ""}
    ${sale.contractPlan || ""}
    ${sale.startDate || ""}
    ${sale.staff || ""}
    ${sale.customer || ""}
    ${sale.property || ""}
    ${sale.company || ""}
    ${sale.installment || ""}
    ${sale.status || ""}
    ${sale.adPaymentDate || ""}
    ${sale.feePaymentDate || ""}
    ${sale.memo || ""}
  `.toLowerCase();

  return targetText.includes(keyword);
}


/*
=========================================
 案件を表示月・検索文字で絞り込む
=========================================
*/

function getFilteredData(showUndecided = false) {
  const keyword =
    getKeyword();

  const selectedMonth =
    getSelectedMonth();

  const data =
    getSalesData();

  return data.filter(function (sale) {
    const caseMonth =
      getCaseMonth(sale);

    /*
      月が選択されている場合
    */

    if (selectedMonth) {
      /*
        案件一覧

        契約日未定・契約予定月未入力の案件は
        すべての月に表示
      */

      if (showUndecided) {
        if (
          sale.status === "審査落ち" ||
          sale.status === "キャンセル"
        ) {
          // 終了案件は契約月・未定判定より申込月を優先する。
          if (
            !sale.applyDate ||
            sale.applyDate.slice(0, 7) !== selectedMonth
          ) {
            return false;
          }
        } else if (
          caseMonth !== selectedMonth &&
          !isUndecidedContract(sale)
        ) {
          return false;
        }
      } else {
        /*
          ダッシュボード・集計

          選択した契約月の案件だけを使用
        */

        if (caseMonth !== selectedMonth) {
          return false;
        }
      }
    }

    /*
      キーワード検索
    */

    return matchesKeyword(
      sale,
      keyword
    );
  });
}
function setText(id, text) {
  const element = document.getElementById(id);

  if (element) {
    element.textContent = text;
  }
}

function isContractStatus(sale) {
  const status = sale.status || "申込";
  return status === "契約済" || status === "契約済み";
}

function isStatus(sale, statusName) {
  const status = sale.status || "申込";

  if (statusName === "契約済み") {
    return isContractStatus(sale);
  }

  return status === statusName;
}

function getBrokerageFee(sale) {
  return calculateBrokerageFee(
    sale.brokerageFee,
    sale.brokerageTaxType
  );
}

function getAd(sale) {
  return Number(sale.ad) || 0;
}

// 申込・契約ベースの売上見込み
function getSaleTotal(sale) {
  return getBrokerageFee(sale) + getAd(sale);
}

// 選択月の入金売上
function getMonthlyPaymentTotal(sale, selectedMonth) {
  let total = 0;

  if (!selectedMonth) {
    if (sale.feePaymentDate) {
      total += getBrokerageFee(sale);
    }

    if (sale.adPaymentDate) {
      total += getAd(sale);
    }

    return total;
  }

  if (getFeePaymentMonth(sale) === selectedMonth) {
    total += getBrokerageFee(sale);
  }

  if (getAdPaymentMonth(sale) === selectedMonth) {
    total += getAd(sale);
  }

  return total;
}

function getMonthlyFeePayment(sale, selectedMonth) {
  if (!sale.feePaymentDate) {
    return 0;
  }

  if (!selectedMonth || getFeePaymentMonth(sale) === selectedMonth) {
    return getBrokerageFee(sale);
  }

  return 0;
}

function getMonthlyAdPayment(sale, selectedMonth) {
  if (!sale.adPaymentDate) {
    return 0;
  }

  if (!selectedMonth || getAdPaymentMonth(sale) === selectedMonth) {
    return getAd(sale);
  }

  return 0;
}

function getTaxTypeText(taxType) {
  if (taxType === "free") {
    return "自由入力";
  }

  if (taxType === "taxIncluded") {
    return "税込入力";
  }

  return "税抜入力";
}

function createStaffData() {
  return {
    矢部: {
      applyCount: 0,
      contractCount: 0,
      closedCount: 0,
      rejectedCount: 0,
      cancelCount: 0,
      applicationSales: 0,
      paymentSales: 0,
      unpaidAmount: 0
    },
    早坂: {
      applyCount: 0,
      contractCount: 0,
      closedCount: 0,
      rejectedCount: 0,
      cancelCount: 0,
      applicationSales: 0,
      paymentSales: 0,
      unpaidAmount: 0
    },
    米山: {
      applyCount: 0,
      contractCount: 0,
      closedCount: 0,
      rejectedCount: 0,
      cancelCount: 0,
      applicationSales: 0,
      paymentSales: 0,
      unpaidAmount: 0
    },
    吉田: {
      applyCount: 0,
      contractCount: 0,
      closedCount: 0,
      rejectedCount: 0,
      cancelCount: 0,
      applicationSales: 0,
      paymentSales: 0,
      unpaidAmount: 0
    }
  };
}

/* =========================
   ダッシュボード
========================= */

function renderDashboard(data) {
  const selectedMonth = getSelectedMonth();

  let totalBrokerageFee = 0;
  let totalAd = 0;
  let totalSales = 0;
  let unpaidFeeCount = 0;
  let unpaidAdCount = 0;

  data.forEach(function (sale) {
    const fee = getBrokerageFee(sale);
    const ad = getAd(sale);

    // 売上は入金日ベース
    totalBrokerageFee += getMonthlyFeePayment(sale, selectedMonth);
    totalAd += getMonthlyAdPayment(sale, selectedMonth);
    totalSales += getMonthlyPaymentTotal(sale, selectedMonth);

    if (fee > 0 && !sale.feePaymentDate) {
      unpaidFeeCount++;
    }

    if (ad > 0 && !sale.adPaymentDate) {
      unpaidAdCount++;
    }
  });

  const applyCount = data.filter(function (sale) {
    return isStatus(sale, "申込");
  }).length;

  const contractCount = data.filter(function (sale) {
    return isStatus(sale, "契約済み");
  }).length;

  const rejectedCount = data.filter(function (sale) {
    return isStatus(sale, "審査落ち");
  }).length;

  const cancelCount = data.filter(function (sale) {
    return isStatus(sale, "キャンセル");
  }).length;

  setText("totalSales", formatYen(totalSales));
  setText("totalFee", formatYen(totalBrokerageFee));
  setText("totalAd", formatYen(totalAd));
  setText("unpaidFeeCount", unpaidFeeCount + "件");
  setText("unpaidAdCount", unpaidAdCount + "件");
  setText("dashApplyCount", applyCount + "件");
  setText("dashContractCount", contractCount + "件");
  setText("dashRejectedCount", rejectedCount + "件");
  setText("dashCancelCount", cancelCount + "件");
}

function renderBossDashboard(data) {
  const selectedMonth =
    getSelectedMonth();

  /*
    契約予定売上用

    契約日未定の案件は
    どの表示月でも予定売上へ含める
  */

  const contractScheduleData =
    getFilteredData(false);

  /*
    申込日が表示月の案件
  */

  const monthlyApplicationData =
    getMonthlyApplicationData(
      selectedMonth
    );

  let applyDateSales = 0;
  let contractScheduleSales = 0;
  let paymentSales = 0;

  let unpaidFeeCount = 0;
  let unpaidFeeAmount = 0;

  let unpaidAdCount = 0;
  let unpaidAdAmount = 0;


  /*
    申込ベース売上

    申込日が表示月で、
    審査落ち・キャンセル以外を集計
  */

  monthlyApplicationData.forEach(
    function (sale) {

      if (
        isStatus(
          sale,
          "審査落ち"
        ) ||
        isStatus(
          sale,
          "キャンセル"
        )
      ) {
        return;
      }

      applyDateSales +=
        getSaleTotal(sale);
    }
  );


  /*
    契約予定売上

    契約日または契約予定月が
    表示月の案件に加えて、

    契約日未定の案件も
    売上見込みへ含める

    審査落ち・キャンセルは除外
  */

  const contractScheduleCheck = [];
const undecidedTotal = {
  count: 0,
  amount: 0
};
contractScheduleData.forEach(
  function (sale) {

    const isContractPlan =
      isStatus(
        sale,
        "契約予定"
      );

    const isContracted =
      isContractStatus(
        sale
      );

    if (
      !isContractPlan &&
      !isContracted
    ) {
      return;
    }

    const brokerageFee =
      getBrokerageFee(sale);

    const ad =
      getAd(sale);

    const total =
      getSaleTotal(sale);

    contractScheduleSales +=
      total;
if (isUndecidedContract(sale)) {
  undecidedTotal.count++;
  undecidedTotal.amount += total;
}
    contractScheduleCheck.push({
      担当: sale.staff || "",
      お客様: sale.customer || "",
      ステータス: sale.status || "申込",
      契約日: sale.contractDate || "",
      契約予定月: sale.contractPlan || "",
      仲介手数料入力額:
        Number(sale.brokerageFee) || 0,
      税区分:
        getTaxTypeText(
          sale.brokerageTaxType
        ),
      仲介手数料計算後:
        brokerageFee,
      AD:
        ad,
      合計:
        total,
      未定案件:
        isUndecidedContract(sale)
          ? "はい"
          : ""
    });
    if (!isUndecidedContract(sale)) {
  console.log(
    sale.customer,
    sale.contractDate || sale.contractPlan,
    formatYen(total)
  );
}
  }
);


console.table(
  contractScheduleCheck,
  [
    "担当",
    "お客様",
    "ステータス",
    "契約日",
    "契約予定月",
    "仲介手数料計算後",
    "AD",
    "合計",
    "未定案件"
  ]
);

console.log(
  "契約予定売上：",
  contractScheduleSales
);
console.log(
  "未定案件",
  undecidedTotal.count + "件",
  formatYen(undecidedTotal.amount)
);
console.log(JSON.stringify(contractScheduleCheck, null, 2));

  /*
    入金実績・未入金

    dataは契約日・契約予定月を基準に
    表示月で絞り込まれた案件
  */

  data.forEach(function (sale) {
    const fee =
      getBrokerageFee(sale);

    const ad =
      getAd(sale);

    /*
      入金日ベースの売上実績
    */

    paymentSales +=
      getMonthlyPaymentTotal(
        sale,
        selectedMonth
      );

    /*
      仲介手数料未入金
    */

    if (
      fee > 0 &&
      !sale.feePaymentDate
    ) {
      unpaidFeeCount++;

      unpaidFeeAmount +=
        fee;
    }

    /*
      AD未入金
    */

    if (
      ad > 0 &&
      !sale.adPaymentDate
    ) {
      unpaidAdCount++;

      unpaidAdAmount +=
        ad;
    }
  });


  /*
    申込日ベースの件数集計
  */

  const applyCount =
    monthlyApplicationData.length;

  const contractCount =
    monthlyApplicationData.filter(
      function (sale) {
        return isContractStatus(
          sale
        );
      }
    ).length;

  const rejectedCount =
    monthlyApplicationData.filter(
      function (sale) {
        return isStatus(
          sale,
          "審査落ち"
        );
      }
    ).length;

  const cancelCount =
    monthlyApplicationData.filter(
      function (sale) {
        return isStatus(
          sale,
          "キャンセル"
        );
      }
    ).length;

  const contractRate =
    calculateRate(
      contractCount,
      applyCount
    );


  /*
    金額表示
  */

  setText(
    "bossApplyDateSales",
    formatYen(
      applyDateSales
    )
  );

  setText(
    "bossApplicationSales",
    formatYen(
      contractScheduleSales
    )
  );

  setText(
    "bossPaymentSales",
    formatYen(
      paymentSales
    )
  );


  /*
    件数表示
  */

  setText(
    "bossApplyCount",
    applyCount + "件"
  );

  setText(
    "bossContractCount",
    contractCount + "件"
  );

  setText(
    "bossContractRate",
    contractRate + "%"
  );

  setText(
    "bossRejectedCount",
    rejectedCount + "件"
  );

  setText(
    "bossCancelCount",
    cancelCount + "件"
  );


  /*
    仲介手数料未入金表示
  */

  const bossUnpaidFee =
    document.getElementById(
      "bossUnpaidFee"
    );

  if (bossUnpaidFee) {
    bossUnpaidFee.innerHTML = `
      <div class="unpaid-count">
        ${unpaidFeeCount}件
      </div>

      <div class="unpaid-money">
        ${formatYen(
          unpaidFeeAmount
        )}
      </div>
    `;
  }


  /*
    AD未入金表示
  */

  const bossUnpaidAd =
    document.getElementById(
      "bossUnpaidAd"
    );

  if (bossUnpaidAd) {
    bossUnpaidAd.innerHTML = `
      <div class="unpaid-count">
        ${unpaidAdCount}件
      </div>

      <div class="unpaid-money">
        ${formatYen(
          unpaidAdAmount
        )}
      </div>
    `;
  }


  /*
    担当者ランキング
  */

  renderStaffRanking(data);
}

  

function renderStaffRanking(data) {
  const rankingArea = document.getElementById("staffRanking");
  const selectedMonth = getSelectedMonth();

  if (!rankingArea) {
    return;
  }

  const staffTotals = createStaffData();

  data.forEach(function (sale) {
    if (!staffTotals[sale.staff]) {
      return;
    }

    // ランキングは入金売上ベース
    staffTotals[sale.staff].paymentSales += getMonthlyPaymentTotal(sale, selectedMonth);
  });

  const ranking = Object.keys(staffTotals).sort(function (a, b) {
    return staffTotals[b].paymentSales - staffTotals[a].paymentSales;
  });

  let html = "";

  ranking.forEach(function (staff, index) {
    const medal = index === 0 ? "🥇" : index === 1 ? "🥈" : index === 2 ? "🥉" : "④";

    html += `
      <div class="ranking-row">
        <span>${medal} ${staff}</span>
        <strong>${formatYen(staffTotals[staff].paymentSales)}</strong>
      </div>
    `;
  });

  rankingArea.innerHTML = html;
}

/* =========================
   担当者別集計
========================= */

function renderStaffSummary(data) {
  const staffSummary =
    document.getElementById("staffSummary");

  if (!staffSummary) {
    return;
  }

  const selectedMonth = getSelectedMonth();

  // 申込日を基準にした、その月の申込み案件
  const applicationData =
    getMonthlyApplicationData(selectedMonth);

  /*
   * 担当者分析の数字は、画面上部の検索欄の影響を受けないようにする
   * （2026-12 変更）。契約件数・売上は、検索を除いた契約月の案件で集計する。
   */
  data = getContractMonthData(selectedMonth);

  const staffTotals = createStaffData();

  // 保存済みの振り分け人数
  const monthlyPerformance =
    getMonthlyPerformance(selectedMonth);

  /*
   * 申込み人数・契約人数・審査落ち・キャンセルは、
   * ステータスではなく申込日を基準に対象月を決めます。
   */
  /*
  申込み人数・審査落ち・キャンセル
  → 申込日ベース
*/

applicationData.forEach(function (sale) {
  if (!staffTotals[sale.staff]) {
    return;
  }

  staffTotals[sale.staff].applyCount++;

  // 成約件数（申込月基準）：その月の申込のうち、現時点で契約済みのもの。
  // 成約率は、分母（申込件数）と同じ案件で数えたこの件数を使う
  if (isContractStatus(sale)) {
    staffTotals[sale.staff].closedCount++;
  }

  if (isStatus(sale, "審査落ち")) {
    staffTotals[sale.staff].rejectedCount++;
  }

  if (isStatus(sale, "キャンセル")) {
    staffTotals[sale.staff].cancelCount++;
  }
});


/*
  契約人数
  → 契約日・契約予定月ベース
*/

data.forEach(function (sale) {
  if (!staffTotals[sale.staff]) {
    return;
  }

  if (isContractStatus(sale)) {
    staffTotals[sale.staff].contractCount++;
  }
});

  /*
   * 売上と未入金額は、今までどおり
   * 画面に表示されている案件を使って集計します。
   */
  data.forEach(function (sale) {
    if (!staffTotals[sale.staff]) {
      return;
    }

    staffTotals[sale.staff].applicationSales +=
      getSaleTotal(sale);

    staffTotals[sale.staff].paymentSales +=
      getMonthlyPaymentTotal(
        sale,
        selectedMonth
      );

    if (!sale.feePaymentDate) {
      staffTotals[sale.staff].unpaidAmount +=
        getBrokerageFee(sale);
    }

    if (!sale.adPaymentDate) {
      staffTotals[sale.staff].unpaidAmount +=
        getAd(sale);
    }
  });

  staffSummary.innerHTML = "";

  for (const staff in staffTotals) {
    const item = staffTotals[staff];

    // 成約率は、分母・分子とも申込月基準の案件で計算する（100%を超えない）
    const rate = calculateRate(
  item.closedCount,
  item.applyCount
);

const assignedCount =
  Number(
    monthlyPerformance.assignedCounts[staff]
  ) || 0;

const inquiryRate = calculateRate(
  item.closedCount,
  assignedCount
);

    const div = document.createElement("div");

    div.className =
      `staff-card staff-card-${staff}`;

    div.innerHTML = `
      <span>👤 ${staff}</span>

      <div class="staff-mini-grid">

        <p>
          振り分け人数<br>
          <strong>${assignedCount}人</strong>
        </p>

        <p class="staff-apply-count">
          申込件数<br>
          <strong>${item.applyCount}件</strong>
          <small>申込日が当月</small>
        </p>

        <p class="staff-contract-count">
          契約件数<br>
          <strong>${item.contractCount}件</strong>
          <small>契約日（未定は契約予定月）が当月</small>
        </p>

        <p class="staff-closed-count">
          成約件数<br>
          <strong>${item.closedCount}件</strong>
          <small>当月の申込のうち契約済み（現時点）</small>
        </p>

       <p class="staff-inquiry-rate">
  反響成約率（参考値）<br>
  <strong>${inquiryRate}%</strong>
  <small>当月の申込からの成約件数 ÷ 当月の振り分け人数（現時点）。反響日と申込日の月が違う案件があるため目安の値</small>
</p>

<p class="staff-contract-rate">
  申込成約率<br>
  <strong>${rate}%</strong>
  <small>成約件数 ÷ 申込件数（現時点）</small>
</p>

        <p class="staff-rejected-count">
          審査落ち<br>
          <strong>${item.rejectedCount}件</strong>
          <small>当月の申込のうち審査落ち</small>
        </p>

        <p class="staff-cancel-count">
          キャンセル<br>
          <strong>${item.cancelCount}件</strong>
          <small>当月の申込のうちキャンセル</small>
        </p>

      </div>

      <hr>

      <small>売上見込み</small>
<strong>
  ${formatYen(item.applicationSales)}
</strong>

<small>売上実績</small>
<strong>
  ${formatYen(item.paymentSales)}
</strong>

<small>未回収額</small>
<strong>
  ${formatYen(item.unpaidAmount)}
</strong>
    `;

    staffSummary.appendChild(div);
  }
}
/* =========================
   月末実績集計
========================= */

function getStaffElementSuffix(staff) {
  const suffixMap = {
    矢部: "Yabe",
    早坂: "Hayasaka",
    米山: "Yoneyama",
    吉田: "Yoshida"
  };

  return suffixMap[staff] || "";
}

function setInputValue(id, value) {
  const element = document.getElementById(id);

  if (element) {
    element.value = value;
  }
}

function renderMonthlyPerformance() {
  const selectedMonth = getSelectedMonth();

  const content =
    document.getElementById("monthlyPerformanceContent");

  const notice =
    document.getElementById("monthlyPerformanceNotice");

  if (!content) {
    return;
  }

  // 全期間表示中
  if (!selectedMonth) {
    setText(
      "monthlyPerformanceTitle",
      "表示月を選択してください"
    );

    if (notice) {
      notice.style.display = "block";
      notice.textContent =
        "月を選択すると入力・集計できます。";
    }

    content.style.display = "none";
    return;
  }

  content.style.display = "block";

  if (notice) {
    notice.style.display = "none";
  }

  const yearMonth = selectedMonth.split("-");

  setText(
    "monthlyPerformanceTitle",
    yearMonth[0] +
      "年" +
      Number(yearMonth[1]) +
      "月"
  );

  const performance =
    getMonthlyPerformance(selectedMonth);

  setInputValue(
    "monthlyInquiryCount",
    performance.inquiryCount || ""
  );

  const applicationData =
    getMonthlyApplicationData(selectedMonth);

  const staffNames = [
    "矢部",
    "早坂",
    "米山",
    "吉田"
  ];

  let totalAssignedCount = 0;
  let totalApplicationCount = 0;
  let totalContractCount = 0;

  staffNames.forEach(function (staff) {
    const suffix =
      getStaffElementSuffix(staff);

    const staffApplications =
      applicationData.filter(function (sale) {
        return sale.staff === staff;
      });

  const applyCount =
  staffApplications.length;

const contractCount =
  staffApplications.filter(function (sale) {
    return isContractStatus(sale);
  }).length;

const assignedCount =
  Number(
    performance.assignedCounts[staff]
  ) || 0;

const contractRate =
  calculateRate(
    contractCount,
    applyCount
  );

const inquiryRate =
  calculateRate(
    contractCount,
    assignedCount
  );

    totalAssignedCount += assignedCount;
    totalApplicationCount += applyCount;
    totalContractCount += contractCount;

    setInputValue(
      "assignedCount" + suffix,
      assignedCount || ""
    );

    setText(
      "monthlyApplyCount" + suffix,
      applyCount + "人"
    );

    setText(
      "monthlyContractCount" + suffix,
      contractCount + "人"
    );
setText(
  "monthlyInquiryRate" + suffix,
  inquiryRate + "%"
);
    setText(
      "monthlyContractRate" + suffix,
      contractRate + "%"
    );
  });

  const totalContractRate =
    calculateRate(
      totalContractCount,
      totalApplicationCount
    );

  const inquiryCount =
    Number(performance.inquiryCount) || 0;

  const inquiryApplicationRate =
    calculateRate(
      totalApplicationCount,
      inquiryCount
    );
    const inquiryContractRate =
  calculateRate(
    totalContractCount,
    inquiryCount
  );

  const progressCount =
  applicationData.filter(function (sale) {
    return (
      isStatus(sale, "申込") ||
      isStatus(sale, "審査中") ||
      isStatus(sale, "契約予定")
    );
  }).length;

  const progressData =
  applicationData.filter(function (sale) {
    return (
      isStatus(sale, "申込") ||
      isStatus(sale, "審査中") ||
      isStatus(sale, "契約予定")
    );
  });

console.log("進行中件数:", progressData.length);

console.table(
  progressData.map(function (sale) {
    return {
      申込日: sale.applyDate,
      担当: sale.staff,
      お客様: sale.customer,
      物件: sale.property,
      ステータス: sale.status
    };
  })
);

const expectedContractRate =
  calculateRate(
    totalContractCount + progressCount,
    inquiryCount
  );

  setText(
    "monthlyTotalAssignedCount",
    totalAssignedCount + "人"
  );

  setText(
    "monthlyTotalApplicationCount",
    totalApplicationCount + "人"
  );

  setText(
    "monthlyTotalContractCount",
    totalContractCount + "人"
  );

  setText(
    "monthlyTotalContractRate",
    totalContractRate + "%"
  );

  setText(
  "monthlyProgressCount",
  progressCount + "件"
);

setText(
  "monthlyExpectedContractRate",
  expectedContractRate + "%"
);

  setText(
    "monthlyInquiryApplicationRate",
    inquiryApplicationRate + "%"
  );
  setText(
  "monthlyInquiryContractRate",
  inquiryContractRate + "%"
);
}
/* =========================
   案件一覧
========================= */
function getContractDateDisplay(sale) {

  // 契約済み
  if (sale.contractDate) {
    return sale.contractDate;
  }

  // 契約予定あり
  if (sale.contractPlan) {
    return `
      <span class="contract-plan-text">
        ${sale.contractPlan}予定
      </span>
    `;
  }

  // 契約日未定
  return `
    <span class="contract-undecided">
      未定
    </span>
  `;
}
function renderTable(
  data
) {
  const salesTableBody =
    document.getElementById(
      "salesTableBody"
    );

  const allData =
    getSalesData();

  if (!salesTableBody) {
    return;
  }

  salesTableBody.innerHTML =
    "";
    const salesListCount =
  document.getElementById(
    "salesListCount"
  );

if (salesListCount) {
  salesListCount.textContent =
    "表示件数：" +
    data.length +
    "件";
}

 data.forEach(
  function (
    sale,
    displayIndex
  ) {
      const originalIndex =
        allData.indexOf(
          sale
        );

      const brokerageFeeTaxIncluded =
        getBrokerageFee(
          sale
        );
const totalSales =
  brokerageFeeTaxIncluded +
  (Number(sale.ad) || 0);
      const adPaymentText =
        sale.adPaymentDate
          ? `
            <span class="paid">
              ${sale.adPaymentDate}
            </span>
          `
          : `
            <span class="unpaid">
              未入金
            </span>
          `;

      const feePaymentText =
        sale.feePaymentDate
          ? `
            <span class="paid">
              ${sale.feePaymentDate}
            </span>
          `
          : `
            <span class="unpaid">
              未入金
            </span>
          `;

      const status =
        sale.status ||
        "申込";

      const tr = document.createElement("tr");



      tr.className =
        `case-row status-${status}`;

         tr.innerHTML = `
  <td class="case-fixed-staff">
    <span
      class="
        staff-badge
        staff-${sale.staff || ""}
      "
    >
      ${sale.staff || ""}
    </span>
  </td>

  <td class="case-fixed-customer">
    ${sale.customer || ""}
  </td>
  <td class="case-number-cell">
  ${displayIndex + 1}
</td>

  <td>
    ${sale.applyDate || ""}
  </td>

  <td>
    <span
      class="
        status-badge
        status-${status}
      "
    >
      ${status}
    </span>
  </td>

  <td>
    ${getContractDateDisplay(sale)}
  </td>

  <td>
    ${sale.startDate || ""}
  </td>

  <td>
    ${sale.property || ""}
  </td>

  <td>
    ${sale.company || ""}
  </td>

  <td>
    ${formatYen(
      sale.rent
    )}
  </td>

  <td>
    ${formatYen(
      sale.managementFee
    )}
  </td>

  <td>
    ${formatYen(
      sale.ad
    )}
  </td>

  <td>
    ${adPaymentText}
  </td>

  <td>
    ${formatYen(
      sale.brokerageFee
    )}
  </td>

  <td>
    ${feePaymentText}
  </td>

  <td>
    ${getTaxTypeText(
      sale.brokerageTaxType
    )}
  </td>

  <td>
    ${formatYen(
      brokerageFeeTaxIncluded
    )}
  </td>

 <td class="total-sales-cell">
  ${formatYen(
    totalSales
  )}
</td>

  <td>
    ${sale.installment || "利用なし"}
  </td>

  

<td class="case-memo-cell">
  ${renderCaseMemoCell(sale.memo, originalIndex)}
</td>

<td>
  <button
    type="button"
    class="case-document-button"
    onclick="openCaseDocuments(${originalIndex})"
  >
    <svg class="case-list-button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><path d="M10 12.5h6"/><path d="M10 16h6"/></svg><span>書類</span>
  </button>
</td>

<td>
  <button
    type="button"
    class="case-ledger-button"
    onclick="openBasicLedger(${originalIndex})"
  >
    <svg class="case-list-button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 6.5C10.2 5.2 7.6 4.6 3.5 4.8v13.4c4.1-.2 6.7.4 8.5 1.8 1.8-1.4 4.4-2 8.5-1.8V4.8c-4.1-.2-6.7.4-8.5 1.7z"/><path d="M12 6.5V20"/></svg><span>基本台帳</span>
  </button>
</td>

<td>
  <div class="case-menu-wrap">

      <button
        type="button"
        class="case-menu-button"
        aria-label="案件メニューを開く"
        onclick="
          toggleCaseMenu(
            event,
            ${originalIndex}
          )
        "
      >
        ⋮
      </button>

      <div
        class="case-action-menu"
        id="caseActionMenu-${originalIndex}"
      >

        <button
          type="button"
          onclick="
            event.stopPropagation();
            editSale(${originalIndex});
          "
        >
          ✏️ 編集
        </button>

        <button
          type="button"
          onclick="
            openBrokerageInvoice(
              ${originalIndex}
            );

            closeCaseMenus();
          "
        >
          📄 仲介手数料請求書
        </button>

        <button
          type="button"
          onclick="
            openAdInvoice(
              ${originalIndex}
            );

            closeCaseMenus();
          "
        >
          📄 AD請求書
        </button>
        <button
  type="button"
  onclick="
    openCoverLetter(
      ${originalIndex}
    );

    closeCaseMenus();
  "
>
  📮 管理会社送付状
</button>

        <button
          type="button"
          class="danger"
          onclick="
            deleteSale(
              ${originalIndex}
            );

            closeCaseMenus();
          "
        >
          🗑 削除
        </button>

      </div>

    </div>
  </td>
`;

      salesTableBody.appendChild(
        tr
      );
    }
  );
}


/* =========================
   編集
========================= */

/* =========================
   編集
========================= */

function editSale(
  index
) {
  if (!requireSalesAppPermission()) return;
  const sale =
    getSalesData()[index];

  if (!sale) {
    alert(
      "案件データを取得できませんでした。"
    );

    return;
  }

  /*
    入力画面へ切り替える
  */

  if (
    typeof showSystemView ===
    "function"
  ) {
    showSystemView(
      "form"
    );
  }

  /*
    入力画面が非表示に
    なっている場合の保険
  */

  const formSection =
    document.getElementById(
      "salesFormSection"
    );

  if (formSection) {
    formSection.hidden = false;

    formSection.classList.remove(
      "system-view-hidden"
    );

    formSection.style.removeProperty(
      "display"
    );
  }

  /*
    案件情報をフォームへ反映
  */

  const inputValues = {
    applyDate:
      sale.applyDate || "",

    contractDate:
      sale.contractDate || "",
    
    contractPlan:
      sale.contractPlan || "",

    startDate:
      sale.startDate || "",

    rentStartDate: sale.rentStartDate || "",

    staff:
      sale.staff || "",

    customer:
      sale.customer || "",

    property:
      sale.property || "",

    company:
      sale.company || "",

    rent:
      sale.rent || "",

    managementFee:
      sale.managementFee || "",

    ad:
      sale.ad || "",

    adPaymentDate:
      sale.adPaymentDate || "",

    brokerageFee:
      sale.brokerageFee || "",

    brokerageTaxType:
      sale.brokerageTaxType ||
      "taxExcluded",

    feePaymentDate:
      sale.feePaymentDate || "",

    installment:
      sale.installment ||
      "利用なし",

    status:
      sale.status ||
      "申込",

    memo:
      sale.memo || ""
  };

  Object.entries(
    inputValues
  ).forEach(
    function (
      [
        elementId,
        value
      ]
    ) {
      const element =
        document.getElementById(
          elementId
        );

      if (element) {
        element.value =
          value;
      }
    }
  );

  const editIndexInput =
    document.getElementById(
      "editIndex"
    );

  if (editIndexInput) {
    editIndexInput.value =
      index;
  }

  const submitButton =
    document.getElementById(
      "submitButton"
    );

  if (submitButton) {
    submitButton.textContent =
      "更新する";
  }

  if (
    typeof updateTaxPreview ===
    "function"
  ) {
    updateTaxPreview();
  }

  closeCaseMenus();

  /*
    画面切り替え後に
    入力フォームまで移動
  */

  window.setTimeout(
    function () {
      if (formSection) {
        formSection.scrollIntoView({
          behavior:
            "smooth",

          block:
            "start"
        });
      }
    },
    50
  );
}


/* =========================
   削除
========================= */

async function deleteSale(
  index
) {
  const ok =
    confirm(
      "このデータを削除しますか？"
    );

  if (!ok) {
    return;
  }

  const deleted =
    await deleteSaleData(
      index
    );

  if (!deleted) {
    return;
  }

  render();
}

/*
=========================================
案件一覧：メモ欄（冒頭1行だけ表示・押すと全文）
・文字はそのまま文字として表示する（記号を画面の部品として扱わない）
・全文表示は js/case-memo.js の openCaseMemo（閲覧のみ）
=========================================
*/

function escapeCaseMemoHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderCaseMemoCell(memo, index) {
  const text = String(memo ?? "");

  if (!text.trim()) {
    return '<span class="case-memo-empty">—</span>';
  }

  const lines = text
    .split(/\r\n|\r|\n/)
    .map(function (line) {
      return line.trim();
    })
    .filter(Boolean);

  const preview =
    lines[0] + (lines.length > 1 ? " …" : "");

  return `<button type="button" class="case-memo-button" onclick="openCaseMemo(${Number(index)})" title="クリックでメモ全文を表示">${escapeCaseMemoHtml(preview)}</button>`;
}