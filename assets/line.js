/* ==========================================================================
   line.js — shared behaviour for every station (page) on the hiro line
   --------------------------------------------------------------------------
   PUBLIC API (window.LINE)
     LINE.stations                 ordered list of stations:
                                   {id, code, en, ja, href}
     LINE.current()                station object for <body data-station="…">
     LINE.prev() / LINE.next()     neighbouring stations (null at ends)
     LINE.tokyoHour()              hour 0–23 in Tokyo (honours ?t=HH for tests)
     LINE.tokyoTime()              "HH:MM" in Tokyo
     LINE.ride(href, label)        depart: doors close, then navigate
     LINE.onDepart(fn)             fn(label) runs before doors close (home uses
                                   it to brake the train)
     LINE.pixels                   the shared dusk-pixel accent generator:
                                   .canvas() 24x24 tile, .frame(), .onTick(fn)
                                   (~8 fps; feeds --px-img / --line in CSS)
   The arcade (/arcade/) is a bonus stop: li.linemap__bonus in the line map,
   deliberately not in LINE.stations so ← / → stay on the main line.
   AUTOMATIC (just include the markup; no calls needed)
     .linebar__menu   toggles .linemap.open (mobile)
     canvas.band__sky gets a Skyline in "band" mode (needs skyline.js first)
     [data-tokyo-clock] text = Tokyo time, updated every 15 s
     [data-led] cycles its .led__msg children every 3.2 s
     ← / → keys ride to the previous / next station
     internal links in .linemap, .ridebar, .sign, .dest, [data-ride] depart
     with the door animation; arriving pages open their doors.
   Without JS everything is plain links. prefers-reduced-motion disables the
   doors and keyboard animation (navigation still works).
   ========================================================================== */
(function () {
  "use strict";

  const stations = [
    { id: "home",        code: "HS00", en: "Home",        ja: "始発",   href: "/" },
    { id: "about",       code: "HS01", en: "About",       ja: "自己紹介", href: "/about/" },
    { id: "experience",  code: "HS02", en: "Experience",  ja: "経歴",   href: "/experience/" },
    { id: "projects",    code: "HS03", en: "Projects",    ja: "制作",   href: "/projects/" },
    { id: "photography", code: "HS04", en: "Photography", ja: "写真",   href: "/photography/" },
    { id: "contact",     code: "HS05", en: "Contact",     ja: "連絡",   href: "/contact/" }
  ];
  const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const departHooks = [];

  function tokyoParts() {
    try {
      const f = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Tokyo" });
      const [h, m] = f.format(new Date()).split(":").map(Number);
      return { h: h % 24, m };
    } catch (e) { const d = new Date(); return { h: (d.getUTCHours() + 9) % 24, m: d.getUTCMinutes() }; }
  }
  function tokyoHour() {
    const q = new URLSearchParams(location.search).get("t");
    if (q !== null && q !== "" && !isNaN(+q)) return ((Math.floor(+q) % 24) + 24) % 24;
    return tokyoParts().h;
  }
  function tokyoTime() {
    const p = tokyoParts();
    return String(p.h).padStart(2, "0") + ":" + String(p.m).padStart(2, "0");
  }
  function current() {
    const id = document.body.dataset.station || "home";
    return stations.find(s => s.id === id) || null;
  }
  function neighbour(d) {
    const c = current(); if (!c) return null;
    const i = stations.indexOf(c) + d;
    return stations[i] || null;
  }

  /* ------------------------------------------------------------ pixels
     One shared generator for the line's accent: a 24x24 seamless tile of
     dusk pixels (Fuji palette) where a soft diagonal band of colour drifts
     across the cells, each cell jitters a little and a few twinkle. It is
     painted ~8 times a second, published as --px-img on :root, and every
     line, badge, sign bar and border on the page picks it up through CSS.
     --line (the solid accent for text and thin borders) cycles in step.
     Paused while the tab is hidden; reduced motion gets one still frame.
     Others can listen: LINE.pixels.onTick(fn) is called on every frame with
     the frame number, so small canvases (home arcade preview, the skyline's
     train stripe) animate on this clock instead of their own loops.     */
  const pixels = (function () {
    const N = 24, CELL = 3, FPS = 8;
    // dark -> light along the Fuji dusk: violet rock, rose, sunset, glint
    const RAMP = ["#5a3a7a", "#7a4380", "#a0527c", "#c25e6e", "#dc7466", "#ec8a62", "#f59a72", "#ffb08a"];
    const TWINKLE = ["#e4e7fa", "#fff1d6", "#b4bbe0"];
    // solid accent stops, all >= 4.5:1 on --night (#0b0e1f)
    const INK = [[236, 138, 98], [231, 136, 156], [196, 164, 228], [180, 187, 224], [245, 154, 114]];
    const rgb = RAMP.concat(TWINKLE).map(h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)));
    const listeners = [];
    let cv = null, ctx = null, img = null, frame = 0, timer = 0, jitter = null, last = "";

    function setup() {
      cv = document.createElement("canvas"); cv.width = cv.height = N;
      ctx = cv.getContext("2d");
      if (!ctx) return false;
      img = ctx.createImageData(N, N);
      jitter = new Float32Array(N * N).map(() => Math.random() - .5);
      return true;
    }
    function paint() {
      const t = frame / FPS, d = img.data;
      // re-roll a handful of cells each frame: a slow shimmer, not static noise
      for (let k = 0; k < 14; k++) jitter[(Math.random() * N * N) | 0] = Math.random() - .5;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const i = y * N + x;
        // seamless: integer cycles across the tile in both directions
        const a = (x + y) / N - t * .07;                 // the drifting band
        const b = Math.sin(2 * Math.PI * (2 * x / N - y / N) + t * .5) * .5; // a gentle cross-wave
        let v = 1 - Math.abs(((a % 1) + 1) % 1 * 2 - 1); // triangle 0..1..0
        v = v * .78 + b * .14 + jitter[i] * .3 + .08;
        let c = rgb[Math.max(0, Math.min(RAMP.length - 1, (v * RAMP.length) | 0))];
        if (jitter[i] > .485) c = rgb[RAMP.length + (i % TWINKLE.length)]; // twinkle
        const o = i * 4; d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      const root = document.documentElement.style;
      root.setProperty("--px-img", "url(" + cv.toDataURL("image/png") + ")");
      root.setProperty("--px-size", (N * CELL) + "px");
      // solid accent: ease between stops, one stop every ~6 s
      const p = (t / 6) % INK.length, i0 = p | 0, f = p - i0, A = INK[i0], B = INK[(i0 + 1) % INK.length];
      const s = f * f * (3 - 2 * f);
      const ink = "rgb(" + A.map((v, k) => Math.round(v + (B[k] - v) * s)).join(",") + ")";
      if (ink !== last) { root.setProperty("--line", ink); last = ink; }
      listeners.forEach(fn => { try { fn(frame); } catch (e) { console.warn(e); } });
      frame++;
    }
    function start() { if (!timer && !reduce && !document.hidden) timer = setInterval(paint, 1000 / FPS); }
    function stop() { clearInterval(timer); timer = 0; }
    function init() {
      if (!setup()) return;
      if (reduce) frame = 40; // a settled still frame, not the first one
      paint();
      start();
      document.addEventListener("visibilitychange", () => { document.hidden ? stop() : start(); });
    }
    return {
      init, canvas: () => cv, frame: () => frame, palette: RAMP, fps: FPS,
      onTick(fn) { listeners.push(fn); }
    };
  })();

  function doorsEl() {
    let d = document.querySelector(".doors");
    if (!d) {
      d = document.createElement("div"); d.className = "doors"; d.setAttribute("aria-hidden", "true");
      d.innerHTML = "<i></i><i></i>"; document.body.appendChild(d);
    }
    return d;
  }

  let riding = false;
  function ride(href, label) {
    if (riding) return;
    if (reduce) { location.href = href; return; }
    riding = true;
    let wait = 0;
    departHooks.forEach(fn => { const w = fn(label, href); if (typeof w === "number") wait = Math.max(wait, w); });
    const d = doorsEl();
    setTimeout(() => {
      d.classList.add("closed");
      try { sessionStorage.setItem("hl-arrive", "1"); } catch (e) {}
      setTimeout(() => { location.href = href; }, 440);
    }, wait);
    setTimeout(() => { riding = false; }, wait + 3000); // safety if navigation is cancelled
  }

  function sameSiteHref(a) {
    if (!a || !a.href || a.target === "_blank" || a.hasAttribute("download")) return null;
    const u = new URL(a.href, location.href);
    if (u.origin !== location.origin) return null;
    if (u.pathname === location.pathname && u.hash) return null;
    return u.href;
  }

  function init() {
    try { pixels.init(); } catch (e) { console.warn("pixels failed", e); }

    // current station
    const c = current();
    document.querySelectorAll(".stn").forEach(a => {
      const u = new URL(a.href, location.href);
      if (c && u.pathname === c.href) a.setAttribute("aria-current", "page");
    });

    // mobile line map
    const btn = document.querySelector(".linebar__menu"), map = document.querySelector(".linemap");
    if (btn && map) {
      const label = btn.innerHTML;
      const sync = () => {
        const open = map.classList.contains("open");
        btn.setAttribute("aria-expanded", open ? "true" : "false");
        btn.innerHTML = open ? "✕ Close" : label;
        document.body.style.overflow = open ? "hidden" : "";
      };
      btn.addEventListener("click", () => { map.classList.toggle("open"); sync(); });
      new MutationObserver(sync).observe(map, { attributes: true, attributeFilter: ["class"] });
      document.addEventListener("keydown", e => { if (e.key === "Escape" && map.classList.contains("open")) btn.click(); });
    }

    // skyline band
    const band = document.querySelector("canvas.band__sky");
    if (band && window.Skyline) {
      try { window.LINE.band = window.Skyline.mount(band, { mode: "band", speed: 0.8, seed: 11 }); }
      catch (e) { console.warn("skyline band failed", e); }
    }

    // Tokyo clocks
    const clocks = document.querySelectorAll("[data-tokyo-clock]");
    const tick = () => clocks.forEach(el => { el.textContent = tokyoTime(); });
    if (clocks.length) { tick(); setInterval(tick, 15000); }
    // Madrid clocks (home page footer)
    const mclocks = document.querySelectorAll("[data-madrid-clock]");
    const mtick = () => mclocks.forEach(el => { el.textContent = new Date().toLocaleTimeString("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" }); });
    if (mclocks.length) { mtick(); setInterval(mtick, 15000); }

    // LED panels
    document.querySelectorAll("[data-led]").forEach(led => {
      const msgs = led.querySelectorAll(".led__msg");
      if (msgs.length < 2) { if (msgs[0]) msgs[0].classList.add("on"); return; }
      let i = 0; msgs[0].classList.add("on");
      if (reduce) return;
      setInterval(() => { msgs[i].classList.remove("on"); i = (i + 1) % msgs.length; msgs[i].classList.add("on"); }, 3200);
    });

    // departures
    document.addEventListener("click", e => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target.closest(".linemap a, .ridebar a, .sign a, .dest a, a.dest, [data-ride]");
      const href = sameSiteHref(a); if (!href) return;
      e.preventDefault();
      if (map && map.classList.contains("open")) { map.classList.remove("open"); document.body.style.overflow = ""; }
      ride(href, a.dataset.label || (a.querySelector(".stn__en, b") || a).textContent.trim());
    });

    // keyboard: ← / →
    document.addEventListener("keydown", e => {
      if (e.altKey || e.metaKey || e.ctrlKey) return;
      const t = e.target; if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector("dialog[open]")) return;
      const s = e.key === "ArrowRight" ? neighbour(1) : e.key === "ArrowLeft" ? neighbour(-1) : null;
      if (s) { e.preventDefault(); ride(s.href, s.en); }
    });

    // arrival: doors open
    let arrived = false;
    try { arrived = sessionStorage.getItem("hl-arrive") === "1"; sessionStorage.removeItem("hl-arrive"); } catch (e) {}
    if (arrived && !reduce) {
      const d = doorsEl(); d.classList.add("closed");
      requestAnimationFrame(() => requestAnimationFrame(() => d.classList.remove("closed")));
    }
  }

  // back/forward cache: never come back to a page with closed doors
  window.addEventListener("pageshow", e => {
    if (e.persisted) { const d = document.querySelector(".doors"); if (d) d.classList.remove("closed"); riding = false; }
  });

  window.LINE = {
    stations, current, prev: () => neighbour(-1), next: () => neighbour(1),
    tokyoHour, tokyoTime, ride, onDepart: fn => departHooks.push(fn), pixels
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
