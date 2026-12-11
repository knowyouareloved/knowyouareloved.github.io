/* ==========================================================================
   cursor.js — the planet cursor.
   An 18 px gold planet sits exactly on the pointer (a small dark dot marks the
   click point), three moons orbit it on tilted paths and it leaves a long trail of
   rainbow pixel stardust. Planet and moons are 50% see-through; the click
   point is a solid dot. Over links and buttons the orbits open up and the
   moons speed up. On light sections the dust is a darker rainbow.
   Only on devices with a real mouse (hover + fine pointer), never with
   prefers-reduced-motion; text fields keep the normal text cursor.
   ========================================================================== */
(function () {
  "use strict";
  var mq = window.matchMedia;
  if (!mq || !mq("(hover: hover) and (pointer: fine)").matches) return;
  if (mq("(prefers-reduced-motion: reduce)").matches) return;

  var R0 = 9;                                   // 18 px planet
  var MOONS = [
    { r: 1.9, sp: 1.6, tilt: .45, rot: -.3, s: 3.2, c: "#fff6d6" },
    { r: 2.6, sp: -1.05, tilt: .3, rot: .5, s: 2.6, c: "#ffe9a3" },
    { r: 3.4, sp: .7, tilt: .55, rot: 1.2, s: 2.2, c: "#ffd36b" }
  ];
  var HOT = "a[href],button,[role=button],[role=tab],[role=menuitem],[role=option],summary,label[for],select,input[type=checkbox],input[type=radio],input[type=submit],input[type=button],input[type=range],[data-ride],[tabindex]:not([tabindex='-1'])";
  var TEXT = "input:not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]):not([type=range]),textarea,[contenteditable=''],[contenteditable=true]";

  var root = document.documentElement;
  var cv = document.createElement("canvas");
  cv.setAttribute("aria-hidden", "true");
  var st = cv.style;
  st.position = "fixed"; st.left = "0"; st.top = "0"; st.width = "100vw"; st.height = "100vh";
  st.pointerEvents = "none"; st.zIndex = "2147483000";
  var g = cv.getContext("2d");
  var W = 0, H = 0, dpr = 1;
  function fit() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  var m = { x: -100, y: -100, on: false }, hot = false, text = false, light = false, h = 0, dust = [];
  var bgCache = new WeakMap();

  function isLight(el) {           // nearest painted background under the pointer
    for (var e = el, n = 0; e && e.nodeType === 1 && n < 12; e = e.parentElement, n++) {
      if (bgCache.has(e)) return bgCache.get(e);
      var c = getComputedStyle(e).backgroundColor, mt = c && c.match(/[\d.]+/g);
      if (mt && (mt.length < 4 || +mt[3] > .5)) {
        var L = (0.2126 * mt[0] + 0.7152 * mt[1] + 0.0722 * mt[2]) / 255 > .6;
        bgCache.set(e, L); return L;
      }
    }
    return false;
  }

  function onMove(e) {
    if (e.pointerType && e.pointerType !== "mouse") { hide(); return; }
    if (!root.classList.contains("hs-cursor")) root.classList.add("hs-cursor");
    var nx = e.clientX, ny = e.clientY;
    var d = m.on ? Math.hypot(nx - m.x, ny - m.y) : 0;
    m.x = nx; m.y = ny; m.on = true;
    var t = e.target && e.target.closest ? e.target : null;
    text = !!(t && t.closest(TEXT));
    hot = !text && !!(t && t.closest(HOT));
    light = t ? isLight(t) : false;
    if (!text) {
      var n = Math.min(5, Math.ceil(d / 4)), now = performance.now(), hue = (now / 2.5) % 360;
      for (var i = 0; i < n; i++) dust.push({
        x: nx + (Math.random() - .5) * R0, y: ny + (Math.random() - .5) * R0,
        vx: (Math.random() - .5) * .4, vy: (Math.random() - .5) * .4 + .15,
        t: now, c: "hsl(" + Math.round(hue + Math.random() * 40) + "," + (light ? "85%,45%" : "95%,70%") + ")", s: Math.random() < .4 ? 4 : 3
      });
      if (dust.length > 600) dust.splice(0, dust.length - 600);
    }
  }
  function hide() { m.on = false; }

  function moon(x, y, mo, t, behind, edge) {
    var R = R0 * mo.r * (1 + h * .55), a = t * mo.sp + mo.rot * 3;
    if ((Math.sin(a) < 0) !== behind) return;
    var px = Math.cos(a) * R, py = Math.sin(a) * R * mo.tilt, ca = Math.cos(mo.rot), sa = Math.sin(mo.rot);
    var X = x + px * ca - py * sa, Y = y + px * sa + py * ca;
    g.fillStyle = edge; g.beginPath(); g.arc(X, Y, mo.s + 1.2, 0, 7); g.fill();
    g.fillStyle = mo.c; g.beginPath(); g.arc(X, Y, mo.s, 0, 7); g.fill();
  }

  var raf = 0;
  function frame(now) {
    raf = 0;
    g.clearRect(0, 0, W, H);
    h += ((hot ? 1 : 0) - h) * .15;
    var life = 1200;
    dust = dust.filter(function (p) { return now - p.t < life; });
    for (var i = 0; i < dust.length; i++) {
      var p = dust[i], a = 1 - Math.pow((now - p.t) / life, 1.6);
      p.x += p.vx; p.y += p.vy;
      g.globalAlpha = a; g.fillStyle = p.c;
      g.fillRect(Math.round(p.x), Math.round(p.y), p.s, p.s);
    }
    g.globalAlpha = 1;
    if (m.on && !text) {
      var x = m.x, y = m.y, t = now / 1000 * (1 + h * 1.2), edge = light ? "#15172a" : "#0b0e1f";
      for (var k = 0; k < 3; k++) {
        var mo = MOONS[k], R = R0 * mo.r * (1 + h * .55);
        g.strokeStyle = light ? "rgba(176,88,122," + (.15 + h * .35) + ")" : "rgba(255,211,107," + (.1 + h * .3) + ")";
        g.lineWidth = 1; g.beginPath(); g.ellipse(x, y, R, R * mo.tilt, mo.rot, 0, 7); g.stroke();
      }
      g.globalAlpha = .5;
      for (k = 0; k < 3; k++) moon(x, y, MOONS[k], t, true, edge);
      var r = R0 * (1 + h * .15);
      g.fillStyle = edge; g.beginPath(); g.arc(x, y, r + 1.5, 0, 7); g.fill();
      g.fillStyle = "#ffd36b"; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      g.fillStyle = "#ffb43a"; g.beginPath(); g.ellipse(x, y + r * .35, r * .92, r * .16, 0, 0, 7); g.fill();
      g.fillStyle = "#fff6d6"; g.beginPath(); g.arc(x - r * .35, y - r * .35, r * .28, 0, 7); g.fill();
      for (k = 0; k < 3; k++) moon(x, y, MOONS[k], t, false, edge);
      g.globalAlpha = 1;
      g.fillStyle = light ? "#15172a" : "#f4f1ea"; g.beginPath(); g.arc(x, y, 2.6, 0, 7); g.fill();
      g.fillStyle = light ? "#f4f1ea" : "#0b0e1f"; g.beginPath(); g.arc(x, y, 1.3, 0, 7); g.fill();
    }
    if (!document.hidden && (m.on || dust.length)) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf && !document.hidden) raf = requestAnimationFrame(frame); }

  function start() {
    var css = document.createElement("style");
    css.textContent = "html.hs-cursor,html.hs-cursor *{cursor:none!important}" +
      "html.hs-cursor " + TEXT.split(",").join(",html.hs-cursor ") + "{cursor:text!important}";
    document.head.appendChild(css);
    fit();
    document.body.appendChild(cv);
    root.classList.add("hs-cursor");
    addEventListener("resize", fit);
    addEventListener("pointermove", function (e) { onMove(e); kick(); }, { passive: true });
    addEventListener("pointerdown", function (e) { if (e.pointerType && e.pointerType !== "mouse") { hide(); root.classList.remove("hs-cursor"); } }, { passive: true });
    document.addEventListener("mouseleave", hide);
    addEventListener("blur", hide);
    document.addEventListener("visibilitychange", kick);
    window.addEventListener("pointerout", function (e) { if (!e.relatedTarget) hide(); });
  }
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();
