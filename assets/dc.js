/* ==========================================================================
   dc.js: what every page of the data hall shares.
   - DC.racks / DC.aisles: the rack map, the one source of truth
   - ⌘K menu, number keys 1–5, lights on/out
   - "last write" from GitHub, clocks, copy buttons, outside links
   Pages work without it; only the hall drawing and the menu need it.

   Events on document (so pages can join in without editing this file):
     dc:lights  {on}              after the lights change
     dc:go      {rack, event}     before the menu or a key opens a page.
                                  preventDefault() to take over (the hall zooms
                                  first), then call DC.go(rack, {now: true}).
   ========================================================================== */
(function () {
  "use strict";
  var root = document.documentElement, body = document.body;
  var GH = "https://github.com/knowyouareloved", EMAIL = "senhiroyuki99@gmail.com";
  var phone = window.matchMedia("(max-width: 760px), (pointer: coarse)");   // the same line dc.css draws
  var mac = /Mac|iP(hone|ad|od)/.test(navigator.platform || navigator.userAgent);

  /* -------------------------------------------------------------- the map */
  var aisles = [
    { id: "a", key: "1", label: "about", href: "/about/", keywords: "who hiro hiroyuki sen ヒロユキ・セン tokyo madrid bio hobbies" },
    { id: "b", key: "2", label: "experience", href: "/experience/", keywords: "work jobs cv resume career leadership awards" },
    { id: "c", key: "3", label: "projects", href: "/projects/", keywords: "work code built case studies" },
    { id: "d", key: "4", label: "photography", href: "/photography/", keywords: "photos pictures camera architecture gallery" },
    { id: "e", key: "5", label: "contact", href: "/contact/", keywords: "email message hello reach" }
  ];
  function r(code, label, href, keywords, extra) {
    var o = { code: code, aisle: code === "00" ? "0" : code.charAt(0).toLowerCase(), label: label, href: href, out: /^https?:/.test(href), keywords: keywords || "", menu: true };
    for (var k in extra) o[k] = extra[k];
    return o;
  }
  var OFF = { menu: false };    // a place in the hall that the menu already lists another way
  var racks = [
    r("A1", "about", "/about/", "", OFF),
    r("A2", "education", "/about/#education", "ie university madrid st. mary's international school tokyo ib degree study"),
    r("A3", "languages", "/about/#languages", "english japanese mandarin shanghainese spanish"),
    r("A4", "toolbox", "/about/#toolbox", "python r javascript sql mongodb neo4j redis docker linux git duckdb skills stack tools"),
    r("B1", "ieu labs × caixabank am", "/experience/#b1", "finance lab apprentice esg madrid 2025 x asset management"),
    r("B2", "unsplash", "/experience/#b2", "photographer freelance photos 2020"),
    r("B3", "tbwa\\hakuhodo", "/experience/#b3", "marketing intern agency tokyo 2023"),
    r("B4", "kairikiya ramen", "/experience/#b4", "魁力屋 associate manager kitchen tokyo restaurant"),
    r("B5", "guarantee language", "/experience/#b5", "assistant english teacher teaching tokyo"),
    r("C1", "kaze", "/kaze/", "風 wind solar curtailment forecast japan grid energy python duckdb parquet"),
    r("C2", "scott summers", "/Scott-Summers/", "sales forecast japanese companies filings edinet xbrl backtest"),
    r("C3", "spendscape", "/projects/spendscape/", "bank exports ledger columnar engine browser javascript"),
    r("C4", "tokyo comps", "/projects/tokyo-comps/", "edinet xbrl filings pipeline annual reports python"),
    r("C5", "rumu", "/projects/rumu/", "texting coach chat whatsapp line private offline typescript react"),
    r("C6", "fuji clear sky", GH + "/fuji-clear-sky", "mount fuji weather kawaguchiko scikit-learn mlflow github"),
    r("C7", "football analytics", "/projects/coursework/#football", "nosql mongodb neo4j redis coursework soccer"),
    r("C8", "zara smart returns", "/projects/coursework/#zara", "digital transformation bpmn erd coursework"),
    r("C9", "data preparation", "/projects/coursework/#ml", "machine learning imputation scaling encoding building permits coursework"),
    r("D1", "photography", "/photography/", "", OFF),
    r("E1", "email", "/contact/", "", OFF),
    r("E2", "linkedin", "/contact/", "", OFF),
    r("E3", "github", "/contact/", "", OFF),
    r("E4", "unsplash", "/contact/", "", OFF),
    r("00", "legacy", "/arcade/", "arcade old site train line pixel game street")
  ];

  /* ------------------------------------------------------------- going there */
  function find(x) {
    if (!x || typeof x === "object") return x;
    x = String(x).toLowerCase();
    var hit = racks.concat(aisles).filter(function (o) { return (o.code || o.id).toLowerCase() === x; });
    return hit[0];
  }
  function tab(href) {
    var w = window.open(href, "_blank");
    if (w) { try { w.opener = null; } catch (e) {} }
    return !!w;
  }
  /* rack: an entry, or its code ("C1"), or an aisle letter ("c") */
  function go(rack, opt) {
    opt = opt || {}; rack = find(rack);
    if (!rack) return;
    if (opt.tab) { tab(rack.href); return; }
    if (!opt.now) {
      var ev = new CustomEvent("dc:go", { cancelable: true, detail: { rack: rack, event: opt.event || null } });
      if (!document.dispatchEvent(ev)) return;
      if (!rack.out && window.HALL && HALL.fly && HALL.fly(rack.href)) return;     // on the home page the hall zooms there itself
    }
    if (rack.out && tab(rack.href)) return;
    location.assign(rack.href);
  }

  /* ------------------------------------------------------------------ lights */
  function isOn() { return root.dataset.lights === "on"; }
  function showLights() {
    var on = isOn(), meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = on ? "#eef0f2" : "#0a0c0f";
    document.querySelectorAll("[data-lights-toggle]").forEach(function (b) {
      b.removeAttribute("aria-pressed");         // the words say what the switch will do
      b.textContent = on ? "lights out" : "lights on";
    });
  }
  function setLights(on) {
    if (on) root.dataset.lights = "on"; else delete root.dataset.lights;
    showLights();
    document.dispatchEvent(new CustomEvent("dc:lights", { detail: { on: on } }));
  }
  /* lights() switches, lights(true) on, lights(false) out; returns whether they are on */
  function lights(on) {
    if (typeof on !== "boolean") on = !isOn();
    try { on ? localStorage.setItem("hs.lights", "on") : localStorage.removeItem("hs.lights"); } catch (e) {}
    setLights(on);
    return on;
  }
  window.addEventListener("storage", function (e) { if (e.key === "hs.lights") setLights(e.newValue === "on"); });

  /* -------------------------------------------------------------------- copy */
  function copy(text) {
    var old = function () {
      var t = document.createElement("textarea"), box = dlg && dlg.open ? dlg : body, was = document.activeElement;
      t.value = text; t.readOnly = true; t.style.cssText = "position:fixed;top:0;left:0;opacity:0";
      box.appendChild(t); t.select();
      var ok = false; try { ok = document.execCommand("copy"); } catch (e) {}
      t.remove(); if (was && was.focus) was.focus({ preventScroll: true });
      return ok;
    };
    if (!navigator.clipboard) return Promise.resolve(old());
    return navigator.clipboard.writeText(text).then(function () { return true; }, old);
  }

  /* ----------------------------------------------------------------- ⌘K menu */
  var dlg, input, list, say, status, x, shown = [], sel = 0, closing = 0;

  function place(o, extra) {
    var it = { code: o.code || "", label: o.label, words: o.keywords || "", side: "", run: function (e, t) { close(); go(o, { event: e, tab: t }); }, href: o.href };
    for (var k in extra) it[k] = extra[k];
    return it;
  }
  function out(code, label, href, words) {
    return { code: code, label: label, words: words, side: "↗", href: href, run: function () { close(); if (!tab(href)) location.assign(href); } };
  }
  function groups() {
    return [
      { name: "go to", items: aisles.map(function (a) { return place(a, { code: a.id.toUpperCase(), side: a.key, isKey: true }); }) },
      { name: "do", items: [
        { code: "E1", label: "copy email", words: "address mail clipboard " + EMAIL, side: "", stay: true, run: copyEmail },
        { code: "", label: "email me", words: "mail write message contact hire " + EMAIL, side: "", run: function () { close(); location.href = "mailto:" + EMAIL; } },
        { code: "", label: isOn() ? "lights out" : "lights on", words: "theme dark light mode switch toggle color colour lights", side: isOn() ? "dark theme" : "light theme", run: function () { close(); lights(); } },
        { code: "", label: "view source on github", words: "code repo repository website", side: "↗", href: GH + "/knowyouareloved.github.io", run: function () { close(); if (!tab(this.href)) location.assign(this.href); } }
      ] },
      { name: "elsewhere", items: [
        out("E2", "linkedin", "https://linkedin.com/in/hiroyukisen", "profile cv work"),
        out("E3", "github", GH, "code repositories knowyouareloved"),
        out("E4", "unsplash", "https://unsplash.com/@hiroyukisenn", "photos hiroyukisenn")
      ] },
      { name: "racks", items: racks.filter(function (k) { return k.menu; }).map(function (k) { return place(k, { side: k.out ? "↗" : "" }); }) }
    ];
  }
  var JOKES = [
    [/^(sudo|su|rm)\b/, "permission denied. nice try, though."],
    [/^(ls|dir)\b/, "about/  contact/  experience/  photography/  projects/"],
    [/^(kernel ?panic|panic|reboot)$/, "have you tried turning the lights off and on again?"]
  ];

  function norm(s) { return s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\\/g, " ").trim(); }
  /* higher is better, 0 is no match. Every word typed has to land somewhere. */
  function score(it, q) {
    var label = norm(it.label), code = it.code.toLowerCase(), words = " " + norm(it.words);
    if (q === code) return 200;
    if (label === q) return 190;
    if (label.indexOf(q) === 0) return 160 - label.length / 10;
    var total = 0, parts = q.split(/\s+/);
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i], s = 0;
      if ((" " + label).indexOf(" " + p) >= 0) s = 120;
      else if (code === p) s = 110;
      else if (p.length > 2 && label.indexOf(p) >= 0) s = 90;
      else if (words.indexOf(" " + p) >= 0) s = p.length > 1 ? 60 : 30;
      else if (p.length > 2 && words.indexOf(p) >= 0) s = 40;
      else if (p.length > 1 && letters(label, p)) s = 20;
      if (!s) return 0;
      total += s;
    }
    return total / parts.length - label.length / 10;
  }
  function letters(label, p) {                 // "ftbl" finds "football": in order, starting a word
    var w = label.split(/\s+/);
    return w.some(function (_, n) {
      var s = w.slice(n).join(""), at = 0;
      if (s.charAt(0) !== p.charAt(0)) return false;
      for (var i = 0; i < p.length; i++) { at = s.indexOf(p.charAt(i), at) + 1; if (!at) return false; }
      return at <= p.length * 2 + 2;
    });
  }

  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; }
  function build() {
    dlg = el("dialog", "cmdk"); dlg.setAttribute("aria-label", "Command menu"); dlg.tabIndex = -1;
    var bar = el("div", "cmdk__bar");
    input = el("input", "cmdk__in");
    var at = { type: "text", role: "combobox", "aria-expanded": "true", "aria-controls": "cmdk-list", "aria-autocomplete": "list", "aria-label": "Search the hall", placeholder: "where to?", autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: "false", enterkeyhint: "go" };
    for (var k in at) input.setAttribute(k, at[k]);
    x = el("button", "cmdk__x"); x.type = "button";
    bar.append(input, x);
    say = el("p", "cmdk__say");
    list = el("div", "cmdk__list"); list.id = "cmdk-list"; list.setAttribute("role", "listbox"); list.setAttribute("aria-label", "Places and actions"); list.tabIndex = -1;
    status = el("p", "sr"); status.setAttribute("role", "status");
    dlg.append(bar, say, list, status);
    body.appendChild(dlg);

    x.addEventListener("click", close);
    input.addEventListener("input", function () { render(); });
    dlg.addEventListener("keydown", keys);
    dlg.addEventListener("click", function (e) {
      if (e.target === dlg) { close(); return; }                           // the backdrop
      var o = e.target.closest(".cmdk__o"); if (o) pick(+o.dataset.i, e);
    });
    dlg.addEventListener("auxclick", function (e) { var o = e.button === 1 && e.target.closest(".cmdk__o"); if (o) pick(+o.dataset.i, e); });
    list.addEventListener("mousedown", function (e) { if (e.target !== list) e.preventDefault(); });   // the input keeps the focus
    list.addEventListener("pointermove", function (e) {                    // move, not over: scrolling under a still pointer must not steal the choice
      var o = e.pointerType === "mouse" && e.target.closest(".cmdk__o"); if (o && +o.dataset.i !== sel) select(+o.dataset.i, true);
    });
    var still = function (e) { if (!list.contains(e.target)) e.preventDefault(); };
    dlg.addEventListener("wheel", still, { passive: false });
    dlg.addEventListener("touchmove", still, { passive: false });
    dlg.addEventListener("close", function () { clearTimeout(closing); });
    if (window.visualViewport) visualViewport.addEventListener("resize", fit);
  }
  function fit() { if (dlg && dlg.open) dlg.style.setProperty("--vvh", Math.round(visualViewport.height) + "px"); }

  function render() {
    clearTimeout(closing);
    var q = norm(input.value), all = groups(), flat = [], joke = null;
    list.textContent = ""; shown = []; say.textContent = "";
    if (!q) {
      all.forEach(function (g, n) {
        var box = el("div"), h = el("div", "cmdk__h", g.name);
        box.setAttribute("role", "group"); box.setAttribute("aria-labelledby", h.id = "cmdk-g" + n);
        h.setAttribute("role", "presentation");
        box.appendChild(h); g.items.forEach(function (it) { box.appendChild(option(it)); });
        list.appendChild(box);
      });
    } else {
      JOKES.forEach(function (j) { if (j[0].test(q)) joke = j[1]; });
      if (!joke) {
        all.forEach(function (g) { g.items.forEach(function (it) { var s = score(it, q); if (s > 0) flat.push([s, it]); }); });
        flat.sort(function (a, b) { return b[0] - a[0]; });
        if (/^hq$/.test(q)) flat.unshift([999, { code: "", label: "hq · staff only", words: "", side: "", href: "/hq/", run: function () { close(); location.assign("/hq/"); } }]);
        flat.forEach(function (f) { list.appendChild(option(f[1])); });
      }
      say.textContent = joke || (flat.length ? "" : "nothing in that rack.");
    }
    list.hidden = !shown.length;
    status.textContent = q ? say.textContent || shown.length + (shown.length === 1 ? " result" : " results") : "";
    list.scrollTop = 0;
    select(0, true);
  }
  function option(it) {
    var i = shown.length, o = el("div", "cmdk__o"), a = el("span", "cmdk__c", it.code), c = el("span", "cmdk__s" + (it.isKey ? " is-key" : ""), it.side);
    o.id = "cmdk-o" + i; o.dataset.i = i; o.setAttribute("role", "option"); o.setAttribute("aria-selected", "false");
    a.setAttribute("aria-hidden", "true"); c.setAttribute("aria-hidden", "true");
    o.append(a, el("span", "cmdk__l", it.label), c);
    if (it.side === "↗") o.appendChild(el("span", "sr", ", opens a new tab"));
    shown.push({ it: it, el: o, side: c });
    return o;
  }
  function select(i, quiet) {
    if (shown[sel]) shown[sel].el.setAttribute("aria-selected", "false");
    if (!shown.length) { sel = 0; input.removeAttribute("aria-activedescendant"); return; }
    sel = (i + shown.length) % shown.length;
    var o = shown[sel].el;
    o.setAttribute("aria-selected", "true"); input.setAttribute("aria-activedescendant", o.id);
    if (!quiet) { if (sel === 0) list.scrollTop = 0; else o.scrollIntoView({ block: "nearest" }); }
  }
  function pick(i, e) {
    var s = shown[i]; if (!s) return;
    select(i, true);
    if (s.it.href && (e.metaKey || e.ctrlKey || e.button === 1)) { e.preventDefault(); tab(s.it.href); return; }
    s.it.run(e);
  }
  function copyEmail() {
    var s = shown[sel];
    copy(EMAIL).then(function (ok) {
      if (ok) { s.side.textContent = "copied"; status.textContent = "copied " + EMAIL; closing = setTimeout(close, 900); }
      else { s.side.textContent = EMAIL; status.textContent = EMAIL; }
    });
  }
  function keys(e) {
    if (e.isComposing) return;
    var k = e.key;
    if (e.ctrlKey && !e.metaKey && (k === "n" || k === "p")) k = k === "n" ? "ArrowDown" : "ArrowUp";
    if (k === "ArrowDown") { e.preventDefault(); select(sel + 1); }
    else if (k === "ArrowUp") { e.preventDefault(); select(sel - 1); }
    else if (k === "PageDown") { e.preventDefault(); select(Math.min(sel + 8, shown.length - 1)); }
    else if (k === "PageUp") { e.preventDefault(); select(Math.max(sel - 8, 0)); }
    else if (k === "Enter" && !e.target.closest("button")) { e.preventDefault(); if (!e.repeat) pick(sel, e); }
    else if (e.target !== input && k.length === 1 && k !== " " && !e.metaKey && !e.ctrlKey && !e.altKey) input.focus();   // typing always lands in the box
  }
  function open(text) {
    if (!dlg) build();
    if (!dlg.open) {
      if (document.querySelector("dialog[open]")) return;                  // never on top of another dialog
      x.textContent = phone.matches ? "close" : "esc"; x.setAttribute("aria-label", phone.matches ? "close" : "esc, close the menu");
      dlg.showModal();
    }
    input.value = typeof text === "string" ? text : "";
    render(); fit();
    if (phone.matches) dlg.focus({ preventScroll: true }); else input.focus({ preventScroll: true });   // phones: show the list first, not the keyboard
  }
  function close() { if (dlg && dlg.open) dlg.close(); }
  window.addEventListener("pagehide", close);

  /* -------------------------------------------------------------------- keys */
  function typing(t) { return t && t.closest && t.closest("input,textarea,select,[contenteditable]:not([contenteditable=false])"); }
  document.addEventListener("keydown", function (e) {
    if (e.defaultPrevented || e.isComposing) return;
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
      e.preventDefault(); if (dlg && dlg.open) close(); else open();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || typing(e.target) || document.querySelector("dialog[open]")) return;
    if (e.key === "/") { e.preventDefault(); open(); return; }
    var a = aisles.filter(function (x) { return x.key === e.key; })[0];
    if (a && location.pathname !== a.href) go(a, { event: e });
  });

  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-cmdk],[data-lights-toggle],[data-copy]");
    if (!t) return;
    if (t.hasAttribute("data-cmdk")) open();
    else if (t.hasAttribute("data-lights-toggle")) lights();
    else {
      var was = t.dataset.label || (t.dataset.label = t.textContent), text = t.dataset.copy || EMAIL;
      copy(text).then(function (ok) {
        t.textContent = ok ? "copied" : text; speak(ok ? "copied " + text : text);
        clearTimeout(t._dc); t._dc = setTimeout(function () { t.textContent = was; }, ok ? 1800 : 8000);
      });
    }
  });
  var live;
  function speak(s) {
    if (!live) { live = el("p", "sr"); live.setAttribute("role", "status"); body.appendChild(live); }
    live.textContent = ""; setTimeout(function () { live.textContent = s; }, 60);
  }

  /* -------------------------------------------------------------- small facts */
  function ago(ms) {
    var m = Math.max(0, Math.round(ms / 6e4)), h = Math.round(m / 60), d = Math.round(h / 24);
    return m < 1 ? "just now" : m < 60 ? m + " min ago" : h < 24 ? h + " h ago" : d === 1 ? "1 day ago" : d < 60 ? d + " days ago" : Math.round(d / 30.4) + " months ago";
  }
  function lastWrites() {                        // one request for every repo on the page
    var els = [].slice.call(document.querySelectorAll("[data-repo]")), KEY = "dc.writes", c = null;
    if (!els.length) return;
    var fill = function (map) {
      els.forEach(function (n) {
        var iso = map[n.dataset.repo.toLowerCase()]; if (!iso) return;
        n.textContent = "last write " + ago(Date.now() - new Date(iso));
        n.title = new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
        if (n.tagName === "TIME") n.dateTime = iso;
        n.hidden = false;
      });
    };
    try { c = JSON.parse(sessionStorage.getItem(KEY)); } catch (e) {}
    if (c && Date.now() - c.at < 18e5) { fill(c.map); return; }
    var keep = function (map) { try { sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), map: map })); } catch (e) {} };
    fetch("https://api.github.com/users/knowyouareloved/repos?per_page=100&sort=pushed", { headers: { Accept: "application/vnd.github+json" } })
      .then(function (x) { if (!x.ok) throw 0; return x.json(); })
      .then(function (all) { var map = {}; all.forEach(function (o) { map[o.name.toLowerCase()] = o.pushed_at; }); keep(map); fill(map); })
      .catch(function () { keep(c ? c.map : {}); if (c) fill(c.map); });    // quiet, and no second try for half an hour
  }

  function clocks() {
    var els = [].slice.call(document.querySelectorAll("[data-clock]")), timer = 0;
    if (!els.length) return;
    var tick = function () {
      clearTimeout(timer);
      els.forEach(function (n) {
        n.textContent = new Intl.DateTimeFormat("en-GB", { timeZone: n.dataset.clock, hour: "2-digit", minute: "2-digit" }).format(new Date());
      });
      if (!document.hidden) timer = setTimeout(tick, 6e4 - Date.now() % 6e4 + 50);
    };
    document.addEventListener("visibilitychange", tick);
    tick();
  }

  /* these pages have their own look and no fade; Chrome logs an error there unless the fade is dropped here */
  window.addEventListener("pageswap", function (e) {
    var to = e.viewTransition && e.activation && e.activation.entry && e.activation.entry.url;
    if (to && /^\/(hq|arcade|street|kaze|Scott-Summers)(\/|$)/i.test(new URL(to).pathname)) { e.viewTransition.ready.catch(function () {}); e.viewTransition.skipTransition(); }
  });

  /* ------------------------------------------------------------------- start */
  showLights();
  document.querySelectorAll("[data-cmdk]").forEach(function (b) {
    var k = b.querySelector("kbd");
    b.setAttribute("aria-haspopup", "dialog");
    if (!k) return;
    var name = function () { k.textContent = phone.matches ? "menu" : mac ? "⌘K" : "Ctrl K"; b.setAttribute("aria-label", phone.matches ? "menu" : k.textContent + ", open the command menu"); };
    name(); phone.addEventListener("change", name);
  });
  aisles.forEach(function (a) {
    if (body.dataset.aisle !== a.id) return;
    document.querySelectorAll('.top__nav a[href="' + a.href + '"]').forEach(function (n) { n.setAttribute("aria-current", location.pathname === a.href ? "page" : "true"); });
  });
  document.querySelectorAll("a.out").forEach(function (a) {
    a.target = "_blank"; a.rel = "noopener";
    a.appendChild(el("span", "sr", " (opens a new tab)"));
  });
  clocks();
  lastWrites();

  window.DC = { racks: racks, aisles: aisles, find: find, go: go, open: open, close: close, lights: lights, copy: copy };
  document.dispatchEvent(new CustomEvent("dc:ready"));
})();
