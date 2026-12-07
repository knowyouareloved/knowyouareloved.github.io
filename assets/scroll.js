/* scroll.js: everything that moves when you scroll (hiroyukisen.com)
   ---------------------------------------------------------------------------
   One requestAnimationFrame loop, only while something is on screen. No
   libraries. Without JS, or with prefers-reduced-motion, every element sits
   in its final, readable state: html.sx is only added when motion is allowed.

   Hooks (all optional, use them on any page):
     [data-scramble]        text resolves from katakana + pixel noise when it
                            enters the screen (text nodes only, markup kept)
     [data-reveal]          fades/slides in; data-reveal="left|right|zoom"
     [data-stagger]         children reveal one after another
     [data-parallax="0.2"]  moves at a different speed from the page
     [data-scene]           tall section with a sticky stage; sets --p (0..1)
                            on the section while it scrolls past
     [data-hscroll]         a scene whose .hs__track slides sideways
     [data-marquee]         rows of words that drift and lean with scroll speed
     [data-count="346"]     number counts up once; data-suffix="M+"
     .sx-progress           pixel progress bar at the very top
   Inner pages get scramble + reveal automatically (see auto()).
*/
(function () {
  "use strict";
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var root = document.documentElement;
  if (!reduce) root.classList.add("sx");

  var GLYPHS = "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン░▒▓\\/";
  function rnd(s) { return s.charAt((Math.random() * s.length) | 0); }

  /* ------------------------------------------------------------ scramble */
  function scramble(el) {
    if (el.__sx) return; el.__sx = 1;
    var nodes = [], walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null), n;
    while ((n = walk.nextNode())) if (n.nodeValue.trim()) nodes.push({ n: n, t: n.nodeValue });
    if (!nodes.length) return;
    var total = nodes.reduce(function (a, o) { return a + o.t.length; }, 0);
    var dur = Math.min(1100, 380 + total * 22), t0 = performance.now();
    if (!el.getAttribute("aria-label") && el.tagName !== "A") el.setAttribute("aria-label", el.textContent.replace(/\s+/g, " ").trim());
    (function step(now) {
      var k = Math.min(1, (now - t0) / dur), seen = 0;
      nodes.forEach(function (o) {
        var out = "";
        for (var i = 0; i < o.t.length; i++, seen++) {
          var c = o.t.charAt(i);
          // each letter settles at its own moment, left to right with a little jitter
          var at = (seen / total) * 0.75 + 0.25 * ((seen * 7919) % 13) / 13;
          out += (c === " " || c === "\n" || k >= at) ? c : rnd(GLYPHS);
        }
        o.n.nodeValue = out;
      });
      if (k < 1) requestAnimationFrame(step);
      else { nodes.forEach(function (o) { o.n.nodeValue = o.t; }); el.removeAttribute("aria-label"); }
    })(t0);
  }

  /* ------------------------------------------------------------- counters */
  function count(el) {
    if (el.__ct) return; el.__ct = 1;
    var to = parseFloat(el.dataset.count), suf = el.dataset.suffix || "", t0 = performance.now(), dur = 1500;
    (function step(now) {
      var k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 4);
      el.textContent = Math.round(to * e).toLocaleString("en") + (k > .6 ? suf : "");
      if (k < 1) requestAnimationFrame(step);
    })(t0);
  }

  /* ----------------------------------------------------- on-enter observer */
  var io = ("IntersectionObserver" in window) ? new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      if (!e.isIntersecting) return;
      var el = e.target;
      el.classList.add("in");
      if (el.hasAttribute("data-scramble")) scramble(el);
      if (el.hasAttribute("data-count")) count(el);
      if (el.hasAttribute("data-stagger")) [].forEach.call(el.children, function (c, i) { c.style.transitionDelay = (i * 70) + "ms"; });
      io.unobserve(el);
    });
  }, { rootMargin: "0px 0px -12% 0px" }) : null;

  /* ------------------------------------------------- scroll-linked things */
  var scenes = [], parallax = [], marquees = [], vh = innerHeight, vw = innerWidth;
  var lastY = scrollY, vel = 0, running = false, bar = null;

  function sizeScenes() {
    vh = innerHeight; vw = innerWidth;
    scenes.forEach(function (s) {
      if (s.track) {
        // the section is as tall as the sideways distance plus one screen
        var dist = Math.max(0, s.track.scrollWidth - s.el.querySelector(".hs__stage").clientWidth);
        s.dist = dist;
        s.el.style.height = (dist + vh) + "px";
      }
    });
  }

  function frame() {
    running = false;
    var y = scrollY, dy = y - lastY; lastY = y;
    vel += (dy - vel) * 0.18;
    if (bar) { var max = root.scrollHeight - vh; bar.style.transform = "scaleX(" + (max > 0 ? y / max : 0) + ")"; }

    scenes.forEach(function (s) {
      var r = s.el.getBoundingClientRect();
      if (r.bottom < -50 || r.top > vh + 50) return;
      var span = r.height - vh, p = span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 0;
      if (Math.abs(p - s.p) < 0.0005) return;
      s.p = p; s.el.style.setProperty("--p", p.toFixed(4));
      if (s.track) s.track.style.transform = "translate3d(" + (-p * s.dist).toFixed(1) + "px,0,0)";
      if (s.on) s.on(p);
    });

    parallax.forEach(function (o) {
      var r = o.el.getBoundingClientRect();
      if (r.bottom < -200 || r.top > vh + 200) return;
      var c = (r.top + r.height / 2 - vh / 2);           // distance from screen centre
      o.el.style.transform = "translate3d(0," + (-c * o.k).toFixed(1) + "px,0)";
    });

    var skew = Math.max(-9, Math.min(9, vel * 0.35)), mqOn = false;
    marquees.forEach(function (m) {
      var r = m.el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > vh) return;
      mqOn = true;
      m.x += 0.6 + Math.abs(vel) * 0.9;                  // always drifting, faster when you scroll
      m.rows.forEach(function (row, i) {
        var w = row.firstElementChild.offsetWidth || 1, dir = i % 2 ? 1 : -1;
        var x = ((m.x * (1 + i * .25)) % w);
        row.style.transform = "translate3d(" + (dir < 0 ? -x : x - w).toFixed(1) + "px,0,0) skewX(" + (-skew * dir).toFixed(2) + "deg)";
      });
    });

    if (Math.abs(vel) > 0.05 || mqOn) tick();
  }
  function tick() { if (!running) { running = true; requestAnimationFrame(frame); } }

  /* ------------------------------------------------------ inner-page auto */
  function auto() {
    if (document.body.classList.contains("home")) return;
    document.querySelectorAll("main h1, main h2, .sign b, .ridebar b").forEach(function (h) {
      if (!h.hasAttribute("data-scramble")) h.setAttribute("data-scramble", "");
    });
    document.querySelectorAll("main > *, main section > *, .timeline > li, .pcard, .tile, .chips").forEach(function (el, i) {
      if (el.matches("h1, h2, [data-reveal], dialog, script, template, [hidden], .lb")) return;
      if (el.closest("[data-reveal]")) return;
      el.setAttribute("data-reveal", "");
    });
  }

  function init() {
    if (reduce) return;                                  // static, final state; nothing to do
    auto();
    bar = document.querySelector(".sx-progress i");
    document.querySelectorAll("[data-scramble], [data-reveal], [data-stagger], [data-count]").forEach(function (el) {
      if (io) io.observe(el); else { el.classList.add("in"); }
    });
    document.querySelectorAll("[data-scene], [data-hscroll]").forEach(function (el) {
      var s = { el: el, p: -1, track: el.hasAttribute("data-hscroll") ? el.querySelector(".hs__track") : null };
      s.on = window.SX_SCENES && SX_SCENES[el.id] || null;
      scenes.push(s);
    });
    document.querySelectorAll("[data-parallax]").forEach(function (el) {
      parallax.push({ el: el, k: parseFloat(el.dataset.parallax) || 0.15 });
    });
    document.querySelectorAll("[data-marquee]").forEach(function (el) {
      var rows = [].slice.call(el.querySelectorAll(".mq__row"));
      rows.forEach(function (row) { row.appendChild(row.firstElementChild.cloneNode(true)).setAttribute("aria-hidden", "true"); });
      marquees.push({ el: el, rows: rows, x: 0 });
    });
    sizeScenes();
    addEventListener("resize", function () { sizeScenes(); tick(); }, { passive: true });
    addEventListener("load", function () { sizeScenes(); tick(); });
    addEventListener("scroll", tick, { passive: true });
    tick();
  }

  window.SX = { scramble: scramble, refresh: function () { sizeScenes(); tick(); } };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
