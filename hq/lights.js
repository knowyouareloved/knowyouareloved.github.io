/* lights on / lights out, shared with the rest of the site (same localStorage key).
   A separate small file because it must run before the first paint and the page's
   security policy allows no inline script. */
(function () {
  "use strict";
  var root = document.documentElement, KEY = "hs.lights";
  function get() { try { return localStorage.getItem(KEY) === "on"; } catch (e) { return root.dataset.lights === "on"; } }
  function set(on) {
    if (on) root.dataset.lights = "on"; else delete root.dataset.lights;
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = on ? "#eef0f2" : "#0a0c0f";
    document.querySelectorAll("[data-lights-toggle]").forEach(function (b) { b.textContent = on ? "lights out" : "lights on"; });
  }
  set(get());
  document.addEventListener("DOMContentLoaded", function () { set(root.dataset.lights === "on"); });
  document.addEventListener("click", function (e) {
    if (!e.target.closest || !e.target.closest("[data-lights-toggle]")) return;
    var on = root.dataset.lights !== "on";
    try { on ? localStorage.setItem(KEY, "on") : localStorage.removeItem(KEY); } catch (x) { /* this visit only */ }
    set(on);
  });
  window.addEventListener("storage", function (e) { if (e.key === KEY) set(e.newValue === "on"); });
})();
