/* =========================
   ログインユーザー設定
========================= */

const USER_SETTINGS = {
  "yoshida@ysr-rs.co.jp": {
    name: "吉田",
    role: "member",
    roleLabel: "スタッフ"
  },

  "yabe@ysr-rs.co.jp": {
    name: "矢部",
    role: "member",
    roleLabel: "スタッフ"
  },

  // 早坂さんは 2026-12 に退職したため、利用者から外した（担当者名「早坂」は過去の売上の記録として残す）。
  "yoneyama@ysr-rs.co.jp": {
    name: "米山",
    role: "member",
    roleLabel: "スタッフ"
  },

  // 税理士（2026-12 追加）：売上管理・分割管理だけを閲覧する。メニューは2つだけ表示（limitedMenu）。
  // 編集できる人の一覧（canEditSalesManagement）には入れないので、画面は閲覧のみになる。
  "sasaki@rp-tax.com": {
    name: "佐々木先生",
    nameSuffix: "",
    role: "accountant",
    roleLabel: "税理士",
    limitedMenu: true
  }
};

// メニュー限定の利用者（税理士）か。表示できる画面は売上管理・分割管理だけ（navigation.js が使う）
function isLimitedMenuUser() {
  return Boolean(currentLoginUser && currentLoginUser.limitedMenu);
}

let currentLoginUser = null;


/* =========================
   ユーザー情報を取得
========================= */

function getUserSetting(
  email
) {
  const normalizedEmail =
    String(
      email || ""
    )
      .trim()
      .toLowerCase();

  return (
    Object.prototype.hasOwnProperty.call(USER_SETTINGS, normalizedEmail)
      ? USER_SETTINGS[normalizedEmail] : null
  );
}


/* =========================
   許可された利用者（吉田・矢部・米山）のログイン判定
========================= */

function canUseSalesApp() {
  return Boolean(
    currentLoginUser &&
    currentLoginUser.id &&
    getUserSetting(currentLoginUser.email)
  );
}


// 既存の呼び出しとの互換用。管理者・閲覧者の区別は行わない。
function isAdminUser() { return canUseSalesApp(); }

// 売上管理だけの編集権限。既存案件管理の共通権限は変更しない。
function canEditSalesManagement() {
  if (!canUseSalesApp()) return false;
  const email = String(currentLoginUser.email || "").trim().toLowerCase();
  return ["yoshida@ysr-rs.co.jp", "yabe@ysr-rs.co.jp", "yoneyama@ysr-rs.co.jp"].includes(email);
}

/* =========================
   ログイン画面を表示
========================= */

function showLoginScreen() {
  const loginScreen =
    document.getElementById(
      "loginScreen"
    );

  const appScreen =
    document.getElementById(
      "appScreen"
    );

  if (loginScreen) {
    loginScreen.hidden = false;
  }

  if (appScreen) {
    appScreen.hidden = true;
  }

  currentLoginUser = null;
  applyUserPermissions();
}


/* =========================
   業務画面を表示
========================= */

function showAppScreen(
  user
) {
  if (!user?.id) {
    showLoginScreen();
    return;
  }

  const setting =
    getUserSetting(
      user.email
    );

  if (!setting) {
    alert(
      "このメールアドレスには利用権限が設定されていません。"
    );

    supabaseClient.auth
      .signOut();

    showLoginScreen();

    return;
  }

  currentLoginUser = {
    id:
      user.id,

    email:
      user.email,

    ...setting
  };

  const loginScreen =
    document.getElementById(
      "loginScreen"
    );

  const appScreen =
    document.getElementById(
      "appScreen"
    );

  if (loginScreen) {
    loginScreen.hidden = true;
  }

  if (appScreen) {
    appScreen.hidden = false;
  }

  const userName =
    document.getElementById(
      "loginUserName"
    );

  const userRole =
    document.getElementById(
      "loginUserRole"
    );

  if (userName) {
    userName.textContent =
      currentLoginUser.name +
      (currentLoginUser.nameSuffix ?? "さん");
  }

  if (userRole) {
    userRole.textContent =
      currentLoginUser.roleLabel;
  }

  /*
    権限を画面へ反映
  */

  applyUserPermissions();

  /*
    画面切り替えを再調整
  */

  if (
    typeof refreshSystemNavigation ===
    "function"
  ) {
    refreshSystemNavigation();
  }

  /*
    今日のホームを再表示
  */

  if (
    typeof refreshAlarm ===
    "function"
  ) {
    refreshAlarm();
  } else if (
    typeof renderAlarm ===
    "function"
  ) {
    renderAlarm();
  }
}


/* =========================
   権限を画面へ反映
========================= */

function applyUserPermissions() {
  const adminOnlyElements =
    document.querySelectorAll(
      ".admin-only"
    );

  adminOnlyElements.forEach(
    function (element) {
      element.hidden =
        !canUseSalesApp();
    }
  );

  document.dispatchEvent(new Event("sales-permissions-changed"));

  document.body.classList.toggle(
    "viewer-mode",
    !canUseSalesApp()
  );

  // 税理士だけ：売上管理・分割管理以外のメニューを隠す（style.css）
  document.body.classList.toggle(
    "limited-menu",
    isLimitedMenuUser()
  );
}


/* =========================
   ログイン処理
========================= */

async function handleLogin(
  event
) {
  event.preventDefault();

  const emailInput =
    document.getElementById(
      "loginEmail"
    );

  const passwordInput =
    document.getElementById(
      "loginPassword"
    );

  const loginButton =
    document.getElementById(
      "loginButton"
    );

  const loginMessage =
    document.getElementById(
      "loginMessage"
    );

  if (
    !emailInput ||
    !passwordInput ||
    !loginButton ||
    !loginMessage
  ) {
    console.error(
      "ログイン画面の部品が見つかりません。"
    );

    return;
  }

  const email =
    emailInput.value
      .trim()
      .toLowerCase();

  const password =
    passwordInput.value;

  if (
    !getUserSetting(
      email
    )
  ) {
    loginMessage.textContent =
      "登録されていないメールアドレスです。";

    return;
  }

  loginButton.disabled = true;

  loginButton.textContent =
    "ログイン中...";

  loginMessage.textContent = "";

  try {
    const {
      data,
      error
    } =
      await supabaseClient.auth
        .signInWithPassword({
          email:
            email,

          password:
            password
        });

    if (error) {
      throw error;
    }

    if (!data.user) {
      throw new Error(
        "ログインユーザーを取得できませんでした。"
      );
    }

    showAppScreen(
      data.user
    );

    passwordInput.value = "";

  } catch (error) {
    console.error(
      "ログインエラー",
      error
    );

    loginMessage.textContent =
      "メールアドレスまたはパスワードが違います。";

  } finally {
    loginButton.disabled = false;

    loginButton.textContent =
      "ログイン";
  }
}


/* =========================
   ログアウト処理
========================= */

async function handleLogout() {
  const confirmed =
    confirm(
      "ログアウトしますか？"
    );

  if (!confirmed) {
    return;
  }

  const {
    error
  } =
    await supabaseClient.auth
      .signOut();

  if (error) {
    console.error(
      "ログアウトエラー",
      error
    );

    alert(
      "ログアウトに失敗しました。"
    );

    return;
  }

  showLoginScreen();
}


/* =========================
   ログイン状態を確認
========================= */

async function initializeAuth() {
  const loginForm =
    document.getElementById(
      "loginForm"
    );

  const logoutButton =
    document.getElementById(
      "logoutButton"
    );

  if (loginForm) {
    loginForm.addEventListener(
      "submit",
      handleLogin
    );
  }

  if (logoutButton) {
    logoutButton.addEventListener(
      "click",
      handleLogout
    );
  }

  const {
    data,
    error
  } =
    await supabaseClient.auth
      .getSession();

  if (error) {
    console.error(
      "ログイン状態確認エラー",
      error
    );

    showLoginScreen();

    return;
  }

  const user =
    data.session?.user;

  if (user) {
    showAppScreen(
      user
    );
  } else {
    showLoginScreen();
  }

  /*
    ログイン状態の変化を監視
  */

  supabaseClient.auth
    .onAuthStateChange(
      function (
        event,
        session
      ) {
        if (
          event ===
            "SIGNED_IN" &&
          session?.user
        ) {
          showAppScreen(
            session.user
          );
        }

        if (
          event ===
          "SIGNED_OUT"
        ) {
          showLoginScreen();
        }
      }
    );
}


/* =========================
   認証機能を開始
========================= */

initializeAuth();
