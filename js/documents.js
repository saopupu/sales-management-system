const CASE_DOCUMENT_BUCKET = "case-documents";

let currentDocumentCaseIndex = null;

// 名前変更できるのはスタッフ（吉田・矢部・米山）だけ。税理士は閲覧のみ。
// 画面ではボタンを止めるだけで、実際の権限は Supabase の関数（cdn_save）が確認する。
function canRenameCaseDocuments() {
  return typeof currentLoginUser !== "undefined" && Boolean(currentLoginUser) &&
    currentLoginUser.role === "member";
}

// 表示名は Supabase の表 case_document_names に、関数 cdn_read / cdn_save を通して読み書きする。
// Storage のファイル・保存パスは変更しない。関数が使えないときは従来の名前で表示する。
let caseDocumentNameAdapter = {
  async getNames(documents) {
    const names = new Map();
    if (!documents.length) return names;
    const { data, error } = await supabaseClient.rpc("cdn_read", {
      p_case_id: documents[0].path.split("/")[0]
    });
    if (error) throw error;
    (data || []).forEach(record => names.set(record.object_id, record));
    return names;
  },
  async saveName(documentRef, stem, expectedVersion) {
    const { data, error } = await supabaseClient.rpc("cdn_save", {
      p_object_id: documentRef.objectId,
      p_object_path: documentRef.path,
      p_stem: stem,
      p_expected_version: expectedVersion
    });
    if (error) {
      console.error("書類名の保存エラー", error);
      if (error.code === "42501") throw new Error("書類名を変更する権限がありません。");
      if (["40001", "22023", "P0002"].includes(error.code)) throw new Error(error.message);
      throw new Error("名前を保存できませんでした。通信状況を確認して、もう一度お試しください。");
    }
    return data;
  }
};

async function getCaseDocumentDisplayNames(documents) {
  if (!caseDocumentNameAdapter) return new Map();
  return caseDocumentNameAdapter.getNames(documents);
}

async function saveCaseDocumentDisplayName(document, stem, expectedVersion) {
  if (!caseDocumentNameAdapter) {
    throw new Error("名前変更の保存先は未接続です。現在は保存できません。");
  }
  return caseDocumentNameAdapter.saveName(document, stem, expectedVersion);
}

// ---- 見た目用のアイコン（線画のSVG・文字を含まない。処理には関係しない） ----
const CASE_DOCUMENT_ICON_PATHS = {
  folder: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2.2 2.3h7.3A2.5 2.5 0 0 1 21 9.8v7.7a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/><path d="M3 10.5h18"/>',
  close: '<path d="M6 6l12 12"/><path d="M18 6L6 18"/>',
  upload: '<path d="M12 15.5V4"/><path d="M7.5 8.5L12 4l4.5 4.5"/><path d="M4.5 14.5V18a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3.5"/>',
  layers: '<path d="M12 3.5l9 4.8-9 4.8-9-4.8z"/><path d="M3 12.6l9 4.8 9-4.8"/>',
  open: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
  rename: '<path d="M4 20h4.2L19.4 8.8a2 2 0 0 0 0-2.8l-1.4-1.4a2 2 0 0 0-2.8 0L4 15.8z"/><path d="M13.8 6l4.2 4.2"/>',
  delete: '<path d="M4 7h16"/><path d="M9.5 7V4.5h5V7"/><path d="M6.5 7l.9 12.2A1.5 1.5 0 0 0 8.9 20.5h6.2a1.5 1.5 0 0 0 1.5-1.3L17.5 7"/><path d="M10 11v6"/><path d="M14 11v6"/>'
};

function caseDocumentIcon(name, strokeWidth) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth || 1.8}" ` +
    `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${CASE_DOCUMENT_ICON_PATHS[name]}</svg>`;
}

// 書類の種類（拡張子）が分かるアイコン。「PDF」などの文字は CSS（data-label）で表示する
function createCaseDocumentFileIcon(extension) {
  const ext = String(extension || "").replace(/^\./, "").toLowerCase();
  const kind = ext === "pdf" ? "pdf" : /^(jpg|jpeg|png|webp|gif)$/.test(ext) ? "image" : "other";
  const icon = document.createElement("span");
  icon.className = "cd-file-icon";
  icon.dataset.kind = kind;
  icon.dataset.label = (ext === "jpeg" ? "jpg" : ext || "file").slice(0, 4).toUpperCase();
  const picture = kind === "image"
    ? '<rect x="12" y="13" width="20" height="15" rx="1.5" fill="currentColor" opacity=".14" stroke="none"/>' +
      '<circle cx="17.5" cy="17.5" r="2.2" fill="currentColor" stroke="none"/>' +
      '<path d="M12.5 27l6-6.5 4 4 3-3 6 5.5" />'
    : "";
  icon.innerHTML =
    '<svg viewBox="0 0 44 52" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    '<path d="M6 3h22l12 12v32a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" fill="#fff"/>' +
    '<path d="M28 3v10a2 2 0 0 0 2 2h10"/>' + picture +
    '<rect x="1" y="31" width="34" height="15" rx="2.5" fill="currentColor" stroke="none"/>' +
    "</svg>";
  return icon;
}

function createStoredDocumentRow(file, sale, record, namesAvailable) {
  const documentRef = {
    bucket: CASE_DOCUMENT_BUCKET,
    path: `${sale.supabaseId}/${file.name}`,
    objectId: file.id
  };
  const extensionIndex = file.name.lastIndexOf(".");
  const extension = extensionIndex >= 0 ? file.name.slice(extensionIndex) : "";
  const fallbackName = file.name.startsWith("basic_ledger_")
    ? "基本台帳.pdf"
    : file.name.replace(/^\\d+_/, "");
  let currentStem = record ? record.display_stem
    : (extension ? fallbackName.slice(0, -extension.length) : fallbackName);
  let version = record ? record.version : 0;
  const canRename = canRenameCaseDocuments();
  const canSave = Boolean(canRename && namesAvailable && caseDocumentNameAdapter && file.id &&
    /^\.(pdf|jpg|jpeg|png|webp)$/i.test(extension));

  const row = document.createElement("div");
  row.className = "cd-row";
  const label = document.createElement("div");
  label.className = "cd-name";
  label.appendChild(createCaseDocumentFileIcon(extension));
  const labelText = document.createElement("span");
  labelText.className = "cd-name-text";
  label.appendChild(labelText);
  function updateLabel() { labelText.textContent = `${currentStem}${extension}`; }
  updateLabel();
  row.appendChild(label);

  const actions = document.createElement("div");
  actions.className = "cd-actions";
  function addButton(text, handler, icon, variant) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `cd-btn cd-btn-${variant}`;
    button.innerHTML = caseDocumentIcon(icon);
    button.appendChild(document.createTextNode(text));
    button.addEventListener("click", handler);
    actions.appendChild(button);
    return button;
  }
  addButton("開く", () => openStoredDocument(file.name), "open", "open");
  const renameButton = addButton("名前変更", () => {
    editor.hidden = false;
    input.value = currentStem;
    message.textContent = canSave ? "拡張子は変更できません。"
      : !canRename ? "名前変更はスタッフのみ可能です（閲覧のみ）。"
      : "この書類は名前を変更できません（表示名の取得失敗、または対象外の形式です）。";
    input.focus();
  }, "rename", "rename");
  const deleteButton = addButton("削除", () => deleteStoredDocument(file.name), "delete", "delete");
  row.appendChild(actions);

  const editor = document.createElement("form");
  editor.hidden = true;
  editor.className = "cd-editor";
  const fieldLabel = document.createElement("label");
  fieldLabel.textContent = "書類名（拡張子を除く） ";
  const input = document.createElement("input");
  input.type = "text";
  input.maxLength = 120;
  input.required = true;
  fieldLabel.appendChild(input);
  const suffix = document.createElement("span");
  suffix.textContent = extension;
  fieldLabel.appendChild(suffix);
  editor.appendChild(fieldLabel);
  const saveButton = document.createElement("button");
  saveButton.type = "submit";
  saveButton.textContent = "保存";
  saveButton.disabled = !canSave;
  const cancelButton = document.createElement("button");
  cancelButton.type = "button";
  cancelButton.textContent = "キャンセル";
  cancelButton.addEventListener("click", () => { editor.hidden = true; });
  const message = document.createElement("p");
  message.setAttribute("role", "status");
  editor.append(saveButton, cancelButton, message);
  editor.addEventListener("submit", async event => {
    event.preventDefault();
    if (!canSave || saveButton.disabled) return;
    const stem = input.value.trim();
    if (!stem || Array.from(stem).length > 120 || stem === "." || stem === ".." ||
        /[\/\\\u0000-\u001f\u007f-\u009f]/.test(stem)) {
      message.textContent = "書類名は1～120文字で入力し、斜線・制御文字は使わないでください。";
      return;
    }
    saveButton.disabled = true;
    cancelButton.disabled = true;
    renameButton.disabled = true;
    deleteButton.disabled = true;
    message.textContent = "保存中...";
    try {
      const saved = await saveCaseDocumentDisplayName(documentRef, stem, version);
      if (!saved || saved.object_id !== documentRef.objectId ||
          saved.object_path !== documentRef.path || saved.version !== version + 1 ||
          saved.display_stem !== stem) {
        throw new Error("保存結果を確認できません。書類一覧を再取得してください。");
      }
      currentStem = saved.display_stem;
      version = saved.version;
      updateLabel();
      editor.hidden = true;
    } catch (error) {
      message.textContent = error.message || "名前を保存できませんでした。";
    } finally {
      saveButton.disabled = !canSave;
      cancelButton.disabled = false;
      renameButton.disabled = false;
      deleteButton.disabled = false;
    }
  });
  row.appendChild(editor);
  return row;
}


/* =========================
   書類画面を開く
========================= */

async function openCaseDocuments(index) {

  const sale = getSalesData()[index];

  if (!sale) {
    alert("案件データを取得できませんでした。");
    return;
  }

  if (
    sale.supabaseId === null ||
    sale.supabaseId === undefined
  ) {
    alert(
      "この案件はまだSupabaseに登録されていないため、書類を保存できません。"
    );
    return;
  }

  currentDocumentCaseIndex = index;

  createDocumentModal();

  const title =
    document.getElementById("caseDocumentTitle");

  if (title) {
    title.textContent =
      `${sale.customer || "案件"} の書類`;
  }

  await loadCaseDocuments();

}


/* =========================
   モーダルを作る
========================= */

function createDocumentModal() {

  let modal =
    document.getElementById(
      "caseDocumentModal"
    );

  if (modal) {
    modal.style.display = "flex";
    return;
  }

  modal =
    document.createElement("div");

  modal.id =
    "caseDocumentModal";

  // 見た目は case-documents.css（この画面の中だけに効く）で指定する
  modal.className = "cd-modal";

  modal.innerHTML = `
    <div class="cd-panel" role="dialog" aria-modal="true" aria-labelledby="caseDocumentTitle">

      <svg class="cd-ribbon" viewBox="0 0 400 128" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="cdRibbonGold1" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stop-color="#e9d9b4" stop-opacity="0"/>
            <stop offset=".45" stop-color="#d8bd85" stop-opacity=".75"/>
            <stop offset="1" stop-color="#b8924f"/>
          </linearGradient>
          <linearGradient id="cdRibbonGold2" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stop-color="#f3e8cf" stop-opacity="0"/>
            <stop offset=".6" stop-color="#ead8ae" stop-opacity=".8"/>
            <stop offset="1" stop-color="#d9bd84"/>
          </linearGradient>
        </defs>
        <path d="M400 0 C 318 8, 236 58, 148 128 L 176 128 C 258 66, 330 22, 400 10 Z" fill="url(#cdRibbonGold1)"/>
        <path d="M356 0 C 290 18, 218 66, 112 128 L 128 128 C 226 72, 296 26, 372 0 Z" fill="url(#cdRibbonGold2)"/>
        <path d="M400 26 C 336 40, 274 80, 214 128 L 222 128 C 282 84, 340 48, 400 36 Z" fill="#e8d6ad" opacity=".55"/>
      </svg>

      <div class="cd-header">
        <span class="cd-header-icon">${caseDocumentIcon("folder", 1.6)}</span>
        <h2 id="caseDocumentTitle" class="cd-title">書類管理</h2>
        <button type="button" class="cd-close" onclick="closeCaseDocuments()" aria-label="閉じる" title="閉じる">
          ${caseDocumentIcon("close", 2)}
        </button>
      </div>

      <h3 class="cd-section-title cd-bar">書類を追加</h3>

      <div class="cd-upload">

        <input
          type="file"
          id="caseDocumentFileInput"
          accept=".pdf,.jpg,.jpeg,.png,.webp"
          aria-label="アップロードするファイルを選択"
        >

        <button type="button" class="cd-upload-button" onclick="uploadCaseDocument()">
          ${caseDocumentIcon("upload", 1.8)}アップロード
        </button>

        <p id="caseDocumentMessage"></p>

      </div>

      <div>

        <h3 class="cd-section-title">
          <span class="cd-section-icon">${caseDocumentIcon("layers", 1.6)}</span>保存済み書類
        </h3>

        <div id="caseDocumentList">
          読み込み中...
        </div>

      </div>

    </div>
  `;

  document.body.appendChild(
    modal
  );

}


/* =========================
   モーダルを閉じる
========================= */

function closeCaseDocuments() {

  const modal =
    document.getElementById(
      "caseDocumentModal"
    );

  if (modal) {
    modal.style.display =
      "none";
  }

}


/* =========================
   書類アップロード
========================= */

async function uploadCaseDocument() {

  const sale =
    getSalesData()[
      currentDocumentCaseIndex
    ];

  if (!sale) {
    alert(
      "案件データを取得できませんでした。"
    );
    return;
  }

  const input =
    document.getElementById(
      "caseDocumentFileInput"
    );

  const message =
    document.getElementById(
      "caseDocumentMessage"
    );

  if (
    !input ||
    !input.files ||
    !input.files.length
  ) {
    alert(
      "アップロードするファイルを選択してください。"
    );
    return;
  }

  const file =
    input.files[0];

  /*
    20MB制限
  */

  const maxSize =
    20 * 1024 * 1024;

  if (file.size > maxSize) {
    alert(
      "ファイルサイズは20MB以下にしてください。"
    );
    return;
  }

  /*
    ファイル名を安全な形にする
  */

  const extension =
  file.name.includes(".")
    ? file.name.split(".").pop().toLowerCase()
    : "file";

const safeFileName =
  `document_${Date.now()}.${extension}`;

const filePath =
  `${sale.supabaseId}/${safeFileName}`;

  if (message) {
    message.textContent =
      "アップロード中...";
  }

  try {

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
          file,
          {
            upsert: false,
            contentType:
              file.type ||
              undefined
          }
        );

    if (error) {
      throw error;
    }

    if (message) {
      message.textContent =
        "✅ アップロードしました。";
    }

    input.value = "";

    await loadCaseDocuments();

  } catch (error) {

    console.error(
      "書類アップロードエラー",
      error
    );

    if (message) {
      message.textContent =
        "❌ アップロードに失敗しました。";
    }

    alert(
      "書類をアップロードできませんでした。"
    );

  }

}


/* =========================
   保存済み書類一覧
========================= */

async function loadCaseDocuments() {

  const sale =
    getSalesData()[
      currentDocumentCaseIndex
    ];

  const listArea =
    document.getElementById(
      "caseDocumentList"
    );

  if (!sale || !listArea) {
    return;
  }

  listArea.innerHTML =
    "読み込み中...";

  try {

    const {
      data,
      error
    } =
      await supabaseClient
        .storage
        .from(
          CASE_DOCUMENT_BUCKET
        )
        .list(
          String(
            sale.supabaseId
          ),
          {
            limit: 100,
            sortBy: {
              column: "created_at",
              order: "desc"
            }
          }
        );

    if (error) {
      throw error;
    }

    const files =
      (data || []).filter(
        function (item) {
          return item.name;
        }
      );

    if (!files.length) {

      listArea.innerHTML = `
        <p
          style="
            color:#777;
            padding:12px;
          "
        >
          まだ書類はありません。
        </p>
      `;

      return;
    }

    listArea.innerHTML = "";

    const documents = files.map(file => ({
      bucket: CASE_DOCUMENT_BUCKET,
      path: `${sale.supabaseId}/${file.name}`,
      objectId: file.id
    }));
    let names = new Map();
    let namesAvailable = false;
    const notice = document.createElement("p");
    notice.setAttribute("role", "status");
    try {
      names = await getCaseDocumentDisplayNames(documents);
      namesAvailable = Boolean(caseDocumentNameAdapter);
      notice.textContent = namesAvailable ? ""
        : "名前変更は準備中です。表示名の共有保存先は未接続です。";
    } catch (error) {
      notice.textContent = "表示名を取得できません。従来の名前で表示します。名前変更は保存できません。";
    }
    listArea.appendChild(notice);
    files.forEach(file => {
      const record = names.get(file.id);
      const matchingRecord = record && record.object_id === file.id &&
        record.object_path === `${sale.supabaseId}/${file.name}` &&
        record.bucket_id === CASE_DOCUMENT_BUCKET ? record : null;
      listArea.appendChild(createStoredDocumentRow(file, sale, matchingRecord, namesAvailable));
    });
  } catch (error) {

    console.error(
      "書類一覧取得エラー",
      error
    );

    listArea.innerHTML =
      "書類一覧を取得できませんでした。";

  }

}


/* =========================
   書類を開く
========================= */

async function openStoredDocument(
  fileName
) {

  const sale =
    getSalesData()[
      currentDocumentCaseIndex
    ];

  if (!sale) {
    return;
  }

  const filePath =
    `${sale.supabaseId}/${fileName}`;

  try {

    const {
      data,
      error
    } =
      await supabaseClient
        .storage
        .from(
          CASE_DOCUMENT_BUCKET
        )
        .createSignedUrl(
          filePath,
          60
        );

    if (error) {
      throw error;
    }

    window.open(
      data.signedUrl,
      "_blank",
      "noopener,noreferrer"
    );

  } catch (error) {

    console.error(
      "書類表示エラー",
      error
    );

    alert(
      "書類を開けませんでした。"
    );

  }

}


/* =========================
   書類削除
========================= */

async function deleteStoredDocument(
  fileName
) {

  const sale =
    getSalesData()[
      currentDocumentCaseIndex
    ];

  if (!sale) {
    return;
  }

  const ok =
    confirm(
      "この書類を削除しますか？"
    );

  if (!ok) {
    return;
  }

  const filePath =
    `${sale.supabaseId}/${fileName}`;

  try {

    const {
      error
    } =
      await supabaseClient
        .storage
        .from(
          CASE_DOCUMENT_BUCKET
        )
        .remove([
          filePath
        ]);

    if (error) {
      throw error;
    }

    await loadCaseDocuments();

  } catch (error) {

    console.error(
      "書類削除エラー",
      error
    );

    alert(
      "書類を削除できませんでした。"
    );

  }

}
