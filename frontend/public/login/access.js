(() => {
  const script = document.currentScript;
  const root = new URL("../", script.src);
  const login = new URL("login/index.html", root);
  const guestKey = "hmnc:guest:" + root.pathname;

  if (script.hasAttribute("data-login-page")) {
    document.getElementById("continue-as-guest").addEventListener("click", () => {
      const loginParams = new URL(location.href).searchParams;
      const destination = new URL(root);
      destination.search = loginParams.get("query") ?? "";
      destination.hash = loginParams.get("view") ?? "";

      try {
        sessionStorage.setItem(guestKey, "1");
        sessionStorage.setItem(guestKey + ":welcome", "1");
      } catch {
        document.getElementById("status").textContent =
          "HÄ‚Â£y cho phÄ‚Â©p trÄ‚Â¬nh duyĂ¡Â»â€¡t lĂ†Â°u phiÄ‚Âªn Ă„â€˜Ă¡Â»Æ’ tiĂ¡ÂºÂ¿p tĂ¡Â»Â¥c vĂ¡Â»â€ºi tĂ†Â° cÄ‚Â¡ch khÄ‚Â¡ch.";
        return;
      }
      location.replace(destination);
    });
    return;
  }

  function checkGuest() {
    try {
      if (sessionStorage.getItem(guestKey) === "1") return;
    } catch {
      // The login page can explain why the browser cannot start a guest session.
    }
    login.search = "";
    if (location.search) login.searchParams.set("query", location.search);
    if (location.hash) login.searchParams.set("view", location.hash);
    document.documentElement.style.visibility = "hidden";
    location.replace(login);
  }

  checkGuest();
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
  window.addEventListener("pageshow", checkGuest);

  document.addEventListener("click", (event) => {
    const menu = event.target.closest(".project-menu");
    if (!menu) return;
    const drawer = menu.querySelector("dialog");
    if (event.target.closest(".menu-toggle")) {
      drawer.showModal();
      return;
    }
    if (event.target.closest("[data-end-guest]")) {
      event.preventDefault();
      sessionStorage.removeItem(guestKey);
      checkGuest();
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
