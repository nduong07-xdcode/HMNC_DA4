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
      } catch {
        document.getElementById("status").textContent =
          "HĂ£y cho phĂ©p trĂ¬nh duyá»‡t lÆ°u phiĂªn Ä‘á»ƒ tiáº¿p tá»¥c vá»›i tÆ° cĂ¡ch khĂ¡ch.";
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
  window.addEventListener("pageshow", checkGuest);

  document.addEventListener("DOMContentLoaded", () => {
    const menu = document.querySelector(".project-menu");
    const drawer = menu.querySelector("dialog");
    const api = menu.querySelector("[data-model-api]");
    if (api) {
      const base = typeof API_BASE_URL === "string" ? API_BASE_URL : window.MOVIEMATCH_API_URL;
      api.href = new URL("/docs", base);
    }

    menu.querySelector("[data-end-guest]").addEventListener("click", (event) => {
      event.preventDefault();
      sessionStorage.removeItem(guestKey);
      checkGuest();
    });

    menu.querySelector(".menu-toggle").addEventListener("click", () => drawer.showModal());
    drawer.addEventListener("click", (event) => {
      if (event.target.closest("a, button") || event.clientX < drawer.getBoundingClientRect().left) {
        drawer.close();
      }
    });
  });
})();
