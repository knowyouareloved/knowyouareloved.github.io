/* ==========================================================================
   arrival.js — home page title scene.
   The ride outside the window fills the whole screen when you arrive. The
   first scroll, swipe, key press or click zooms it out into the carriage
   window, and the page takes over. Shown once per tab (sessionStorage), never
   with prefers-reduced-motion or when the page opens on a #link. The decision
   is made by a tiny inline script in <head> that adds html.arriving.
   ========================================================================== */
(function () {
  "use strict";
  var root = document.documentElement;
  window.hsArrival = true; // the head script lifts the cover by itself if this never runs
  if (!root.classList.contains("arriving")) {
    var el0 = document.querySelector(".arrival"); if (el0) el0.remove();
    return;
  }
  var el = document.querySelector(".arrival");
  var cv = el && el.querySelector("canvas");
  var win = document.querySelector(".window");
  if (!el || !cv || !win) { root.classList.remove("arriving"); if (el) el.remove(); return; }

  var ride = null, started = false, done = false;
  var DUR = 1250;
  try { if (window.Skyline) ride = window.Skyline.mount(cv, { mode: "full", speed: 1, seed: 7 }); } catch (e) {}
  if (history.scrollRestoration) history.scrollRestoration = "manual";
  scrollTo(0, 0);

  function ease(t) { return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function lerp(a, b, t) { return a + (b - a) * t; }

  function target() { // inside of the window frame, in viewport px
    var r = win.getBoundingClientRect(), bl = win.clientLeft, bt = win.clientTop;
    var rad = parseFloat(getComputedStyle(win).borderTopLeftRadius) || 0;
    return { x: r.left + bl, y: r.top + bt, w: win.clientWidth, h: win.clientHeight, r: Math.max(0, rad - bl) };
  }

  function frame(p, R) {
    var vw = innerWidth, vh = innerHeight, e = ease(p);
    var V = { x: lerp(0, R.x, e), y: lerp(0, R.y, e), w: lerp(vw, R.w, e), h: lerp(vh, R.h, e) };
    var s = Math.max(V.w / vw, V.h / vh);
    var ix = Math.max(0, (vw - V.w / s) / 2), iy = Math.max(0, (vh - V.h / s) / 2);
    el.style.transform = "translate(" + (V.x - ix * s) + "px," + (V.y - iy * s) + "px) scale(" + s + ")";
    el.style.clipPath = "inset(" + iy + "px " + ix + "px round " + (lerp(0, R.r, e) / s) + "px)";
    el.style.opacity = p < .78 ? 1 : Math.max(0, 1 - (p - .78) / .22);
    el.style.setProperty("--cue", Math.max(0, 1 - p * 5));
  }

  function finish() {
    if (done) return; done = true;
    try { sessionStorage.setItem("hs.arrived", "1"); } catch (e) {}
    root.classList.remove("arriving");
    if (ride && ride.destroy) ride.destroy();
    el.remove();
    removeEventListener("wheel", onWheel, { passive: false });
    removeEventListener("touchmove", onTouch, { passive: false });
    removeEventListener("keydown", onKey);
  }

  function go() {
    if (started) return; started = true;
    el.classList.add("is-leaving");
    var R = target(), t0 = performance.now();
    (function step(now) {
      var p = Math.min(1, (now - t0) / DUR);
      frame(p, R);
      if (p < 1) requestAnimationFrame(step); else finish();
    })(t0);
  }

  function onWheel(e) { e.preventDefault(); if (e.deltaY > 2 || e.deltaX > 2) go(); }
  var ty = null;
  function onTouch(e) {
    e.preventDefault();
    var y = e.touches[0].clientY; if (ty === null) ty = y;
    if (ty - y > 12) go();
  }
  function onKey(e) {
    if (["ArrowDown", "PageDown", " ", "Spacebar", "Enter", "ArrowRight", "End"].indexOf(e.key) > -1) { e.preventDefault(); go(); }
    else if (e.key === "Tab" || e.key === "Escape") go();
  }
  addEventListener("wheel", onWheel, { passive: false });
  addEventListener("touchstart", function (e) { ty = e.touches[0].clientY; }, { passive: true });
  addEventListener("touchmove", onTouch, { passive: false });
  addEventListener("keydown", onKey);
  el.addEventListener("click", go);
  addEventListener("resize", function () { if (!started) frame(0, target()); });
  frame(0, target());
})();
