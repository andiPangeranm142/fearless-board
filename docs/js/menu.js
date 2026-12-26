// Section menu and scroll reveal. Presentation only: no draft state,
// no data. Safe to remove; the page works without it.
(function () {
  var btn = document.getElementById("menu-btn");
  var panel = document.getElementById("menu-panel");
  if (btn && panel) {
    var close = function () {
      panel.classList.remove("open");
      btn.setAttribute("aria-expanded", "false");
      btn.setAttribute("aria-label", "Open section menu");
    };
    btn.addEventListener("click", function () {
      var open = panel.classList.toggle("open");
      btn.setAttribute("aria-expanded", String(open));
      btn.setAttribute("aria-label", open ? "Close section menu" : "Open section menu");
    });
    panel.addEventListener("click", function (e) {
      if (e.target.closest("a")) close();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && panel.classList.contains("open")) {
        close();
        btn.focus();
      }
    });
  }

  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var bands = document.querySelectorAll("main > section");
  if (reduced || !("IntersectionObserver" in window)) return;
  bands.forEach(function (s) { s.classList.add("reveal"); });
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (en.isIntersecting) {
        en.target.classList.add("revealed");
        io.unobserve(en.target);
      }
    });
  }, { rootMargin: "0px 0px -8% 0px" });
  bands.forEach(function (s) { io.observe(s); });
})();
