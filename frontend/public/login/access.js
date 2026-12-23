(() => {
  const script = document.currentScript;
  const root = new URL("../", script.src);
  const login = new URL("login/index.html", root);
  const guestKey = "hmnc:guest:" + root.pathname;

  const sso = import(new URL("./sso.mjs", script.src));

  if (script.hasAttribute("data-login-page")) {
    const status = document.getElementById("status");
    const ssoButton = document.getElementById("sign-in-sso");
    const destination = new URL(root);
    const params = new URLSearchParams(location.search);
    const isCallback = params.has("state") && (params.has("code") || params.has("error"));
    destination.search = params.get("query") || "";
    destination.hash = params.get("view") || "";
    document.getElementById("continue-as-guest").addEventListener("click", () => {
      try {
        sessionStorage.setItem(guestKey, "1");
        sessionStorage.setItem(guestKey + ":welcome", "1");
        location.replace(destination);
      } catch {
        status.textContent = "Hãy cho phép trình duyệt lưu phiên khách.";
      }
    });

    if (!ssoButton) return;

    sso.then(async (auth) => {
      if (!auth.configured) {
        status.textContent = "Đăng nhập SSO chưa được cấu hình cho dự án này.";
        return;
      }

      if (isCallback) {
        status.textContent = "Đang xác minh đăng nhập…";
        try {
          const user = await auth.finishSignIn();
          destination.search = user.state?.search || "";
          destination.hash = user.state?.hash || "";
          sessionStorage.removeItem(guestKey);
          location.replace(destination);
          return;
        } catch {
          history.replaceState(null, "", login);
          status.textContent = "Không thể hoàn tất đăng nhập. Bạn có thể thử lại hoặc dùng chế độ khách.";
        }
      }

      ssoButton.disabled = false;
      ssoButton.addEventListener("click", async () => {
        ssoButton.disabled = true;
        status.textContent = "Đang mở trang đăng nhập chung…";
        try {
          await auth.beginSignIn(destination);
        } catch {
          status.textContent = "Không thể mở trang đăng nhập chung. Vui lòng thử lại.";
          ssoButton.disabled = false;
        }
      });
    }).catch(() => {
      status.textContent = "Không thể tải SSO. Bạn vẫn có thể dùng chế độ khách.";
    });
    return;
  }

  async function checkAccess() {
    try {
      if (sessionStorage.getItem(guestKey) === "1") return;
      const user = await (await sso).currentUser();
      if (user?.profile?.sub && !user.expired) {
        const showAccount = () => {
          const logout = document.querySelector("[data-end-guest]");
          if (logout) logout.lastChild.textContent = " Đăng xuất khỏi dự án";
        };
        if (document.readyState === "loading") {
          document.addEventListener("DOMContentLoaded", showAccount, { once: true });
        } else {
          showAccount();
        }
        return;
      }
    } catch {
      // The login page still provides guest access when SSO is unavailable.
    }
    login.search = "";
    if (location.search) login.searchParams.set("query", location.search);
    if (location.hash) login.searchParams.set("view", location.hash);
    document.documentElement.style.visibility = "hidden";
    location.replace(login);
  }

  async function endAccess() {
    const isGuest = sessionStorage.getItem(guestKey) === "1";
    if (!isGuest) await (await sso).endSession();
    sessionStorage.removeItem(guestKey);
    sessionStorage.removeItem(guestKey + ":welcome");
    location.replace(login);
  }

  void checkAccess();
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) void checkAccess();
  });

  document.addEventListener("DOMContentLoaded", () => {
    const welcome = document.getElementById("welcomeDialog");
    if (!welcome || document.documentElement.style.visibility === "hidden") return;
    const pending = guestKey + ":welcome";
    if (sessionStorage.getItem(pending) !== "1") return;
    welcome.showModal();
    sessionStorage.removeItem(pending);
    welcome.addEventListener("click", (event) => {
      if (event.target === welcome) welcome.close();
    });
  });

  document.addEventListener("click", async (event) => {
    const menu = event.target.closest(".project-menu");
    if (!menu) return;
    const drawer = menu.querySelector("dialog");
    if (event.target.closest(".menu-toggle")) {
      drawer.showModal();
      return;
    }
    if (event.target.closest("[data-end-guest]")) {
      event.preventDefault();
      await endAccess();
      return;
    }
    if (event.target.closest("a, button") || event.clientX < drawer.getBoundingClientRect().left) {
      drawer.close();
    }
  });

  document.addEventListener("DOMContentLoaded", () => {
    const api = document.querySelector(".project-menu [data-model-api]");
    if (api) {
      const base = typeof API_BASE_URL === "string" ? API_BASE_URL : window.MOVIEMATCH_API_URL;
      api.href = new URL("/docs", base);
    }
  });
})();
