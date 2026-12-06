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
    tokyoHour, tokyoTime, ride, onDepart: fn => departHooks.push(fn)
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
