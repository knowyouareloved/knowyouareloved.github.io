/* ==========================================================================
   cursor.js: a camera viewfinder.
   An exact centre point and four autofocus brackets. Over a link or control
   the brackets spring out, turn amber and lock round it; a click squeezes
   them once, like a shutter.

   The centre point is a real CSS cursor image, so the system draws it: no lag,
   above everything, gone when the pointer leaves the window. Only the
   brackets are drawn here, in a popover so they also show over <dialog>.
   Self-contained: /hq/ and /arcade/ load it without dc.css.

   Mouse only. Text fields and running text keep the text cursor. With
   prefers-reduced-motion the brackets jump and do not squeeze.

   A canvas can offer its own target: dispatch "dc:aim" on document with
   {detail: {x, y, w, h}} in viewport pixels, or {detail: null}.
   ========================================================================== */
(function () {
  "use strict";
  var mq = window.matchMedia;
  if (!mq || !mq("(any-hover: hover) and (any-pointer: fine)").matches) return;

  var HOT = "a[href],button:not(:disabled),[role=button],[role=tab],[role=menuitem],[role=option],[role=switch],summary,label[for],select,input[type=checkbox],input[type=radio],input[type=submit],input[type=button],input[type=range],[data-ride]";
  var FIELD = "input:not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]):not([type=range]):not([type=file]):not([type=color]),textarea,[contenteditable=''],[contenteditable=true]";
  var PROSE = "p,blockquote,pre,dd,figcaption";
  var REST = 26, PAD = 5, ARM = 7;             // free frame, room round a target, length of a bracket's arm
  var DARK = { ink: "#e8ebef", halo: "rgba(10,12,15,.55)", led: "#ffb43a" };
  var LIGHT = { ink: "#14181d", halo: "rgba(255,255,255,.65)", led: "#b35c00" };

  var root = document.documentElement, still = mq("(prefers-reduced-motion: reduce)");
  var box, corners = [], hot = HOT;
  var P = { x: 0, y: 0, on: false }, target = null, aim = null, look = "";
  /* the brackets are drawn at (goal + off); off springs back to zero, so the
     free frame sits rigidly on the pointer and only changes of goal move softly */
  var goal = { x: 0, y: 0, w: REST, h: REST }, off = [0, 0, 0, 0], vel = [0, 0, 0, 0], raf = 0, last = 0, poll = 0;

  /* ------------------------------------------------------- the centre point */
  function dot(fill, ring, s) {
    var c = document.createElement("canvas"), g = c.getContext("2d"); c.width = c.height = 16 * s; g.scale(s, s);
    g.fillStyle = ring; g.beginPath(); g.arc(8, 8, 3.4, 0, 7); g.fill();
    g.fillStyle = fill; g.beginPath(); g.arc(8, 8, 2.2, 0, 7); g.fill();
    return "url(" + c.toDataURL() + ")";
  }
  function cursor(sel, fill, ring) {           // twice: the plain form for browsers without image-set in cursors
    var a = dot(fill, ring, 1), b = dot(fill, ring, 2);
    return sel + "{cursor:" + a + " 8 8,crosshair!important;cursor:-webkit-image-set(" + a + " 1x," + b + " 2x) 8 8,crosshair!important}";
  }
  function each(list, more) { return ":is(" + list + ")" + (more || ""); }
  /* pages like /hq/ make plain rows clickable with cursor:pointer; read that from their stylesheets */
  function vast(el) { var r = el.getBoundingClientRect(); return r.width * r.height > innerWidth * innerHeight * .4; }     // a stage, not a control
  function pointers() {
    var found = [];
    var walk = function (rules) {
      for (var i = 0; i < rules.length; i++) {
        var q = rules[i];
        if (q.selectorText && q.style && q.style.cursor === "pointer" && !/::|:hover|:active|:focus/.test(q.selectorText)) {
          try { if (![].some.call(document.querySelectorAll(q.selectorText), vast)) found.push(q.selectorText); } catch (e) {}
        } else if (q.cssRules && q.media) walk(q.cssRules);
      }
    };
    for (var i = 0; i < document.styleSheets.length; i++) { try { walk(document.styleSheets[i].cssRules); } catch (e) {} }
    return found;
  }
  function styles() {
    var r = "html.hs-cursor ", css = document.createElement("style");
    hot = [HOT].concat(pointers()).join(",");
    css.textContent =
      cursor("html.hs-cursor," + r + "*", "#fff", "#0a0c0f") +
      r + each(PROSE) + "," + r + each(PROSE, " *") + "{cursor:text!important}" +
      cursor(r + each(hot) + "," + r + each(hot, " *"), "#ffb43a", "#0a0c0f") +
      r + each(FIELD) + "," + r + each(FIELD, " *") + "{cursor:text!important}" +
      r + "iframe{cursor:auto!important}";
    document.head.appendChild(css);
  }

  /* ----------------------------------------------------------- the brackets */
  function make() {
    box = document.createElement("div");
    box.setAttribute("aria-hidden", "true");
    box.style.cssText = "position:fixed;inset:0 auto auto 0;width:0;height:0;margin:0;padding:0;border:0;overflow:visible;background:none;pointer-events:none;z-index:2147483647;opacity:0;transition:opacity .12s linear;color-scheme:normal";
    for (var i = 0; i < 4; i++) {
      var s = document.createElement("div");
      s.style.cssText = "position:absolute;left:0;top:0;width:" + (ARM + 3) + "px;height:" + (ARM + 3) + "px;will-change:transform;transition:none!important";
      /* the corner is drawn once, turned for each place, its outer edge at 1px */
      s.innerHTML = '<svg width="' + (ARM + 3) + '" height="' + (ARM + 3) + '" style="display:block;overflow:visible;max-width:none;transform:rotate(' + [0, 90, 270, 180][i] + 'deg)" fill="none"><path d="M1.75 ' + (ARM + 1) + "V1.75H" + (ARM + 1) + '" stroke-width="3.5"/><path d="M1.75 ' + (ARM + 1) + "V1.75H" + (ARM + 1) + '" stroke-width="1.5"/></svg>';
      corners.push(s); box.appendChild(s);
    }
    document.body.appendChild(box);
    if (box.showPopover) { box.setAttribute("popover", "manual"); raise(); }
  }
  function raise() {                           // back on top after a dialog or another popover opened
    if (!box.showPopover) return;
    try { if (box.matches(":popover-open")) box.hidePopover(); box.showPopover(); } catch (e) {}
  }
  function paint(c, lock) {
    var key = c.ink + lock; if (key === look) return; look = key;
    corners.forEach(function (s) {
      var p = s.firstChild.childNodes;
      p[0].setAttribute("stroke", c.halo); p[1].setAttribute("stroke", lock ? c.led : c.ink);
    });
  }
  function draw() {
    var w = Math.max(10, goal.w + off[2]), h = Math.max(10, goal.h + off[3]), k = ARM + 3;
    var x = goal.x + off[0] - w / 2, y = goal.y + off[1] - h / 2, dpr = window.devicePixelRatio || 1;
    for (var i = 0; i < 4; i++) {
      var cx = i % 2 ? x + w - k + 1 : x - 1, cy = i > 1 ? y + h - k + 1 : y - 1;
      corners[i].style.transform = "translate3d(" + Math.round(cx * dpr) / dpr + "px," + Math.round(cy * dpr) / dpr + "px,0)";
    }
  }
  function frame(now) {
    raf = 0;
    var dt = Math.min(.032, last ? (now - last) / 1000 : .016), busy = false; last = now;
    for (var n = 0; n < 2; n++) for (var i = 0; i < 4; i++) {        // stiff, a touch of overshoot
      vel[i] += (-620 * off[i] - 38 * vel[i]) * dt / 2; off[i] += vel[i] * dt / 2;
      if (Math.abs(off[i]) > .15 || Math.abs(vel[i]) > 4) busy = true;
    }
    if (!busy) { off = [0, 0, 0, 0]; vel = [0, 0, 0, 0]; }
    draw();
    if (busy && P.on) raf = requestAnimationFrame(frame); else last = 0;
  }
  function kick() { if (!raf) raf = requestAnimationFrame(frame); }
  function setGoal(x, y, w, h, soft) {
    if (soft && !still.matches) {
      off[0] += goal.x - x; off[1] += goal.y - y; off[2] += goal.w - w; off[3] += goal.h - h;
    } else if (still.matches) { off = [0, 0, 0, 0]; vel = [0, 0, 0, 0]; }
    goal.x = x; goal.y = y; goal.w = w; goal.h = h;
    if (still.matches) draw(); else kick();
  }

  /* ------------------------------------------------- what is under the pointer */
  function holds(r) { return P.x >= r.left - 1 && P.x <= r.right + 1 && P.y >= r.top - 1 && P.y <= r.bottom + 1; }
  function frameOf(el) {
    var rs = el.getClientRects(), i, arrow = 0, tail = getComputedStyle(el, "::after");
    /* a stretched link (.row__link::after covers its row): the row is the target, also over the words */
    if (tail.position === "absolute" && tail.content !== "none" && rs.length && parseFloat(tail.width) > rs[0].width + 8) rs = [];
    else if (tail.position === "absolute" && tail.content !== "none") arrow = parseFloat(tail.width) || 0;   // a.out's small arrow belongs inside the frame
    for (i = 0; i < rs.length; i++) if (holds(rs[i])) {
      var a = rs[i];
      /* an inline link that wraps a picture or a card: use what it holds, not its line of text */
      if (rs.length === 1 && el.firstElementChild && el.children.length === 1) { var k = el.firstElementChild.getBoundingClientRect(); if (holds(k) && k.height > a.height) a = k; }
      var list = el.closest("[role=listbox]");             // a half scrolled row: only the part that shows
      if (list) { var l = list.getBoundingClientRect(), t = Math.max(a.top, l.top); return { left: a.left, top: t, width: a.width, height: Math.min(a.bottom, l.bottom) - t }; }
      return { left: a.left, top: a.top, width: a.width + (i === rs.length - 1 ? arrow : 0), height: a.height };
    }
    /* not in its own box, so it is stretched over a positioned parent */
    for (var e = el.parentElement, n = 0; e && n < 6; e = e.parentElement, n++) {
      if (getComputedStyle(e).position !== "static") { var b = e.getBoundingClientRect(); return holds(b) ? b : null; }
    }
    return null;
  }
  function isLight(el) {
    for (var e = el, n = 0; e && e.nodeType === 1 && n < 14; e = e.parentElement, n++) {
      var m = getComputedStyle(e).backgroundColor.match(/[\d.]+/g);
      if (m && (m.length < 4 || +m[3] > .5)) return .2126 * m[0] + .7152 * m[1] + .0722 * m[2] > 140;
    }
    return false;
  }
  var locked = null, shade = { el: null, at: 0, light: false };
  function colours(t, now) {                      // colours for what lies round the brackets, not inside them
    if (shade.el !== t || now - shade.at > 400) { shade.el = t; shade.at = now; shade.light = isLight(t); }
    return shade.light ? LIGHT : DARK;
  }
  function read(t) {
    target = t;
    if (!t || t.nodeType !== 1) { show(false); return; }
    var link = t.closest(hot), field = t.closest(FIELD), css = t.style && t.style.cursor;
    if (t.tagName === "IFRAME" || (field && !link) || (link && field && link.contains(field)) || (!link && t.closest(PROSE))) { show(false); return; }
    var c = colours(link && link.parentElement || t, performance.now()), r = null, id = null;
    if (aim && (t.tagName === "CANVAS" || (link && link.classList.contains("hall__spot")))) { r = { left: aim.x, top: aim.y, width: aim.w, height: aim.h }; id = "aim" + [aim.x, aim.y].map(Math.round); }
    else if (link) {
      r = frameOf(link); id = link;
      if (r && r.width > innerWidth * .9 && r.height > innerHeight * .45) r = null;       // the whole screen is not a target
    }
    var was = locked; locked = r ? id : null;
    paint(c, !!(link || r || css === "pointer"));
    if (r) {
      var L = Math.max(r.left - PAD, 4), T = Math.max(r.top - PAD, 4), R = Math.min(r.left + r.width + PAD, innerWidth - 4), B = Math.min(r.top + r.height + PAD, innerHeight - 4);
      var g = { x: (L + R) / 2, y: (T + B) / 2, w: R - L, h: B - T };
      if (was !== locked || Math.abs(g.x - goal.x) + Math.abs(g.y - goal.y) + Math.abs(g.w - goal.w) + Math.abs(g.h - goal.h) > .5) setGoal(g.x, g.y, g.w, g.h, was !== locked && P.shown);
    } else {
      var s = css === "pointer" ? REST - 6 : REST;
      setGoal(P.x, P.y, s, s, (was || goal.w !== s) && P.shown);
    }
    show(true);
  }
  function show(on) {
    if (on === P.shown) return;
    P.shown = on; box.style.opacity = on ? 1 : 0;
    if (!on) locked = null;
  }
  function again() { if (P.on && !document.hidden) read(document.elementFromPoint(P.x, P.y)); }

  /* ------------------------------------------------------------------ events */
  function move(e) {
    if (e.pointerType && e.pointerType !== "mouse") { leave(); root.classList.remove("hs-cursor"); return; }
    if (!P.ready) { P.ready = true; root.classList.add("hs-cursor"); }
    else if (!root.classList.contains("hs-cursor")) root.classList.add("hs-cursor");
    P.x = e.clientX; P.y = e.clientY; P.on = true;
    if (!poll) poll = setInterval(again, 160);           // things move under a still pointer: scrolling, menus, dialogs
    read(e.target === document ? root : e.target);
  }
  function leave() { P.on = false; clearInterval(poll); poll = 0; show(false); }
  function press(e) {
    if (e.pointerType !== "mouse") { leave(); root.classList.remove("hs-cursor"); return; }
    if (e.button || !P.shown || still.matches) return;
    var by = Math.min(9, goal.w * .3, goal.h * .3); vel[2] = vel[3] = 0;
    off[2] = -by; off[3] = -by; kick();
  }

  function start() {
    styles(); make();
    addEventListener("pointermove", move, { passive: true, capture: true });
    addEventListener("pointerdown", press, { passive: true, capture: true });
    addEventListener("scroll", again, { passive: true, capture: true });
    addEventListener("resize", again);
    root.addEventListener("mouseleave", leave);
    addEventListener("blur", function () { if (document.activeElement && document.activeElement.tagName === "IFRAME") leave(); });
    document.addEventListener("dc:aim", function (e) { aim = e.detail; if (P.on && target && (target.tagName === "CANVAS" || target.className === "hall__spot")) read(target); });
    document.addEventListener("dc:lights", function () { shade.el = null; again(); });
    document.addEventListener("fullscreenchange", raise);
    document.addEventListener("toggle", function (e) { if (e.target !== box && e.newState === "open" && e.target.popover) raise(); }, true);
    new MutationObserver(function (list) {
      for (var i = 0; i < list.length; i++) if (list[i].target.tagName === "DIALOG") { if (list[i].target.open) raise(); again(); return; }
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open"] });

    /* carry the frame across a page change, so it doesn't blink out until the next move */
    addEventListener("pagehide", function () { try { if (P.on) sessionStorage.setItem("hs.vf", JSON.stringify([P.x, P.y, Date.now()])); } catch (e) {} leave(); });
    try {
      var s = JSON.parse(sessionStorage.getItem("hs.vf")); sessionStorage.removeItem("hs.vf");
      if (s && Date.now() - s[2] < 4000) move({ clientX: s[0], clientY: s[1], pointerType: "mouse", target: document.elementFromPoint(s[0], s[1]) });
    } catch (e) {}
  }
  if (document.readyState === "complete" || document.readyState === "interactive") start(); else document.addEventListener("DOMContentLoaded", start);
})();
