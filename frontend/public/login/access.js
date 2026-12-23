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

  window.accountHistory = (async () => {
    if (sessionStorage.getItem(guestKey) === "1") return null;
    const auth = await sso;
    const initial = await auth.currentUser();
    if (!initial?.profile?.sub) throw new Error("No active session");
    const owner = initial.profile.sub;
    const endpoint = "https://maaftfxyoydehvzhiscg.supabase.co/rest/v1/da4_history";
    async function request(method, query, body) {
      const user = await auth.currentUser();
      if (user?.profile?.sub !== owner || user.expired) throw new Error("Session changed");
      const response = await fetch(endpoint + query, {
        method,
        cache: "no-store",
        headers: {
          apikey: "sb_publishable_X8D6TOACzpRmV8l2Su8xsA_rA0CO5mk",
          Authorization: "Bearer " + user.access_token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error("History HTTP " + response.status);
      if (method === "GET") return response.json();
    }
    return {
      owner,
      list: () => request("GET", "?select=payload,created_at&order=id.desc&limit=100"),
      append: records => request("POST", "", records.map(payload => ({ payload }))),
      clear: () => request("DELETE", "?user_id=eq." + encodeURIComponent(owner)),
    };
  })();
  window.addEventListener("storage", event => {
    if (event.key?.startsWith("oidc.user:") && !sessionStorage.getItem(guestKey)) {
      const previous = JSON.parse(event.oldValue)?.profile?.sub;
      const next = JSON.parse(event.newValue)?.profile?.sub;
      if (previous !== next) location.reload();
    }
  });

  async function checkAccess() {
    try {
      if (sessionStorage.getItem(guestKey) === "1") return;
      const historyStore = await window.accountHistory;
      if (historyStore) {
        const user = await (await sso).currentUser();
        const showAccount = () => {
          const label = document.querySelector(".project-account");
          if (label) label.textContent = user.profile.email || "Tài khoản HMNC";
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

  window.accountHistory.then(store => {
    if (!store) return;
    document.addEventListener("DOMContentLoaded", setup, { once: true });
    if (document.readyState !== "loading") setup();

    function setup() {
      if (document.getElementById("recent-history")) return;
      const drawer = document.getElementById("project-drawer");
      const link = document.createElement("a");
      link.id = "recent-history";
      link.href = "#recent-history";
      link.textContent = "Lịch sử xem chi tiết phim";
      drawer.querySelector("[data-end-guest]").before(link);
      const panel = document.createElement("dialog");
      panel.style.cssText = "width:min(90vw,540px);max-height:75vh;overflow:auto;border:0;border-radius:16px;padding:24px;color:#193443;background:white";
      const title = document.createElement("h2");
      title.textContent = link.textContent;
      const close = document.createElement("button");
      close.textContent = "Đóng";
      close.onclick = () => panel.close();
      const clear = document.createElement("button");
      clear.textContent = "Xóa lịch sử";
      const list = document.createElement("ol");
      panel.append(title, close, clear, list);
      document.body.append(panel);
      link.onclick = async event => {
        event.preventDefault();
        event.stopPropagation();
        drawer.close();
        panel.showModal();
        list.textContent = "Đang tải…";
        clear.disabled = true;
        try {
          const rows = await store.list();
          list.textContent = rows.length ? "" : "Chưa có lịch sử.";
          for (const {payload, created_at} of rows) {
            const item = document.createElement("li");
            item.style.marginBlock = "12px";
            item.textContent = new Date(created_at).toLocaleString("vi-VN") + " · " + payload.title;
            list.append(item);
          }
          clear.disabled = !rows.length;
        } catch {
          list.textContent = "Không tải được lịch sử. Hãy thử lại.";
        }
      };
      clear.onclick = async () => {
        if (!confirm("Xóa toàn bộ lịch sử của bạn trong dự án này?")) return;
        clear.disabled = true;
        try {
          await store.clear();
          list.textContent = "Chưa có lịch sử.";
        } catch {
          clear.disabled = false;
          alert("Không xóa được lịch sử.");
        }
      };
    }
  }).catch(() => location.replace(login));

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
