/*
=========================================
案件一覧：メモ全文の表示（閲覧のみ）
・メモの保存・編集はしない（データは読むだけ）
・文字は textContent で入れるので、記号も文字のまま表示される
・閉じ方：×ボタン／ウィンドウの外をクリック／Escキー
=========================================
*/

let caseMemoReturnFocus = null;

function closeCaseMemo() {
  const modal = document.getElementById("caseMemoModal");

  if (modal) {
    modal.remove();
  }

  document.removeEventListener("keydown", handleCaseMemoKeydown);

  if (caseMemoReturnFocus && document.contains(caseMemoReturnFocus)) {
    caseMemoReturnFocus.focus();
  }

  caseMemoReturnFocus = null;
}

function handleCaseMemoKeydown(event) {
  if (event.key === "Escape") {
    event.preventDefault();
    closeCaseMemo();
  }
}

function openCaseMemo(index) {
  const sale =
    typeof getSalesData === "function"
      ? getSalesData()[index]
      : null;

  if (!sale) {
    return;
  }

  // 前のウィンドウが残っていれば閉じる
  const old = document.getElementById("caseMemoModal");

  if (old) {
    old.remove();
  }

  caseMemoReturnFocus = document.activeElement;

  const overlay = document.createElement("div");
  overlay.id = "caseMemoModal";
  overlay.className = "case-memo-overlay";

  const dialog = document.createElement("div");
  dialog.className = "case-memo-dialog";
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-labelledby", "caseMemoTitle");

  const head = document.createElement("div");
  head.className = "case-memo-head";

  const titles = document.createElement("div");
  titles.className = "case-memo-titles";

  const title = document.createElement("h3");
  title.id = "caseMemoTitle";
  title.className = "case-memo-title";
  title.textContent = "メモ";

  const sub = document.createElement("p");
  sub.className = "case-memo-sub";
  sub.textContent =
    "お客様名：" + (sale.customer || "—") +
    "　／　物件名：" + (sale.property || "—");

  titles.append(title, sub);

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "case-memo-close";
  closeButton.setAttribute("aria-label", "閉じる");
  closeButton.textContent = "×";
  closeButton.addEventListener("click", closeCaseMemo);

  head.append(titles, closeButton);

  const body = document.createElement("div");
  body.className = "case-memo-body";
  body.tabIndex = 0;
  body.textContent = String(sale.memo ?? "");

  dialog.append(head, body);
  overlay.append(dialog);

  // ウィンドウの外（暗い部分）をクリックしたら閉じる
  overlay.addEventListener("click", function (event) {
    if (event.target === overlay) {
      closeCaseMemo();
    }
  });

  document.body.appendChild(overlay);
  document.addEventListener("keydown", handleCaseMemoKeydown);

  closeButton.focus();
}
