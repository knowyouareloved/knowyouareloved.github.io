/* 駅長室 · station master's office — hiroyukisen.com/hq
   ---------------------------------------------------------------------------
   SECURITY MODEL
   - This page is public and holds no private data. Everything private lives
     in hq.json inside a PRIVATE GitHub repo (default knowyouareloved/hq).
   - Reading/writing it needs a fine-grained GitHub token. The token is stored
     on this device only, encrypted with AES-256-GCM under a key derived from
     Hiro's password (PBKDF2-SHA256, 600k iterations, random salt). A wrong
     password fails the GCM tag, so there is nothing to compare against.
   - The password and decrypted token live only in memory, never in storage
     or URLs. The page auto-locks after 20 idle minutes (reload = wipe).
   - Strict CSP (see index.html): only same-origin scripts, only
     api.github.com for network calls. All data is escaped before rendering.
   --------------------------------------------------------------------------- */
(function () {
  "use strict";

  /* ---------------------------------------------------------------- utils */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const now = () => Date.now();
  const iso = () => new Date().toISOString();
  const uid = p => p + "_" + Math.random().toString(36).slice(2, 9);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const TZ = "Europe/Madrid";
  const fmt = (d, o) => new Intl.DateTimeFormat("en-GB", Object.assign({ timeZone: TZ }, o)).format(d);
  const ymd = d => fmt(d, { year: "numeric", month: "2-digit", day: "2-digit" }).split("/").reverse().join("-");
  function dur(ms, long) {
    const neg = ms < 0; ms = Math.abs(ms);
    const d = Math.floor(ms / 864e5), h = Math.floor(ms % 864e5 / 36e5), m = Math.floor(ms % 36e5 / 6e4);
    const s = d ? `${d}d ${h}h` : h ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
    return long && neg ? s + " ago" : s;
  }
  function ago(t) { const m = Math.round((now() - t) / 6e4); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago"; }
  function toast(msg, bad) {
    const t = document.createElement("div"); t.className = "toast" + (bad ? " bad" : ""); t.textContent = msg;
    $("#toasts").appendChild(t); setTimeout(() => t.remove(), 3600);
  }
  // wall-clock time in a zone -> epoch ms (two-pass offset correction)
  function zoned(y, mo, d, h, mi, tz) {
    let t = Date.UTC(y, mo - 1, d, h, mi);
    for (let k = 0; k < 2; k++) {
      const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(t));
      const g = n => +p.find(x => x.type === n).value;
      const asUTC = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"));
      t += Date.UTC(y, mo - 1, d, h, mi) - asUTC;
    }
    return t;
  }

  /* --------------------------------------------------------------- crypto */
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const utf8b64 = str => { const b = enc.encode(str); let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
  const b64utf8 = s => dec.decode(unb64(s.replace(/\s/g, "")));
  const ITER = 600000;
  async function deriveKey(pw, salt, iter) {
    const base = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: iter || ITER, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  async function seal(key, text) { const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(text)); return { iv: b64(iv), ct: b64(ct) }; }
  async function open(key, box) { return dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(box.iv) }, key, unb64(box.ct))); }

  const VKEY = "hq.vault.v1", CKEY = "hq.cache.v1", AKEY = "hq.attempts";
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { } },
  };

  /* --------------------------------------------------------------- session */
  const S = { key: null, token: null, repo: null, data: null, sha: null, etag: null, dirty: false, saving: false, lastSync: 0, kaze: null, runs: null, prs: null };

  /* --------------------------------------------------------------- github */
  async function gh(path, opts = {}) {
    const r = await fetch("https://api.github.com" + path, Object.assign({ cache: "no-store" }, opts, {
      headers: Object.assign({ "Accept": "application/vnd.github+json", "Authorization": "Bearer " + S.token, "X-GitHub-Api-Version": "2022-11-28" }, opts.headers || {}),
    }));
    return r;
  }
  async function pull() {
    const r = await gh(`/repos/${S.repo}/contents/hq.json`, S.etag ? { headers: { "If-None-Match": S.etag } } : {});
    if (r.status === 304) return null;
    if (!r.ok) throw new Error(r.status === 404 ? "hq.json not found in " + S.repo : "GitHub said " + r.status);
    S.etag = r.headers.get("ETag");
    const j = await r.json();
    return { sha: j.sha, data: JSON.parse(b64utf8(j.content)) };
  }
  const LISTS = ["deadlines", "todos", "pipeline", "saved", "focus"];
  function merge(local, remote) {
    if (!local) return remote;
    const out = Object.assign({}, remote);
    const deleted = new Set([...(local.deleted || []), ...(remote.deleted || [])]);
    LISTS.forEach(k => {
      const m = new Map();
      (remote[k] || []).forEach(x => m.set(x.id, x));
      (local[k] || []).forEach(x => { const r = m.get(x.id); if (!r || Date.parse(x.updated || 0) > Date.parse(r.updated || 0)) m.set(x.id, x); });
      out[k] = [...m.values()].filter(x => !deleted.has(x.id));
    });
    out.courses = [...new Set([...(remote.courses || []), ...(local.courses || [])])];
    out.deleted = [...deleted].slice(-500);
    return out;
  }
  async function push(retry) {
    S.saving = true; syncPill("saving");
    const body = { message: "hq: update from the dashboard", content: utf8b64(JSON.stringify(Object.assign({}, S.data, { updated: iso() }), null, 1)), sha: S.sha };
    const r = await gh(`/repos/${S.repo}/contents/hq.json`, { method: "PUT", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
    if (r.status === 409 || r.status === 422) {
      if (retry) throw new Error("conflict");
      S.etag = null; const rem = await pull(); S.data = merge(S.data, rem.data); S.sha = rem.sha; return push(true);
    }
    if (!r.ok) throw new Error("GitHub said " + r.status);
    const j = await r.json(); S.sha = j.content.sha; S.etag = null; S.dirty = false; S.saving = false; S.lastSync = now();
    cache(); syncPill("ok");
  }
  let saveT = 0;
  function save() {
    S.dirty = true; syncPill("pending"); render();
    clearTimeout(saveT); saveT = setTimeout(() => push().catch(e => { S.saving = false; syncPill("bad", e.message); toast("Couldn't save to GitHub. Retrying in 30 s.", true); saveT = setTimeout(save, 30000); }), 1200);
  }
  async function cache() { if (S.key && S.data) store.set(CKEY, Object.assign(await seal(S.key, JSON.stringify(S.data)), { sha: S.sha })); }
  function syncPill(state, msg) {
    const p = $("#sync"); if (!p) return;
    const dot = p.querySelector(".dot"), t = p.querySelector("span");
    dot.className = "dot " + ({ ok: "live", saving: "info", pending: "warn", bad: "bad", off: "idle" }[state] || "idle");
    t.textContent = state === "ok" ? "synced" : state === "saving" ? "saving…" : state === "pending" ? "unsaved" : state === "bad" ? "sync error" : "offline";
    p.title = msg || "Private repo: " + S.repo;
    $("#footSync").textContent = S.lastSync ? `Private repo ${S.repo} · last sync ${ago(S.lastSync)}` : `Private repo ${S.repo}`;
  }

  /* ----------------------------------------------------------------- gate */
  function showGate() {
    const v = store.get(VKEY);
    $("#gate").hidden = false; $("#app").hidden = true;
    $("#unlock").hidden = !v; $("#setup").hidden = !!v;
    setTimeout(() => (v ? $("#pw") : $("#npw")).focus(), 50);
  }
  async function setup(e) {
    e.preventDefault();
    const pw = $("#npw").value, pw2 = $("#npw2").value, tok = $("#tok").value.trim(), repo = $("#repo").value.trim().replace(/^https?:\/\/github\.com\//, "");
    const msg = $("#setupMsg"); msg.className = "gate__msg";
    if (pw.length < 10) return (msg.textContent = "Use at least 10 characters.");
    if (pw !== pw2) return (msg.textContent = "The two passwords don't match.");
    if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(tok)) return (msg.textContent = "That doesn't look like a GitHub token.");
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return (msg.textContent = "Repo should look like owner/name.");
    const btn = $("#setupBtn"); btn.disabled = true; btn.textContent = "Checking with GitHub…";
    try {
      S.token = tok; S.repo = repo;
      const r = await gh(`/repos/${repo}`);
      if (r.status === 401) throw new Error("GitHub didn't accept that token.");
      if (r.status === 404) throw new Error("This token can't see " + repo + ". Give it access to that repo.");
      const info = await r.json();
      if (!info.private) throw new Error(repo + " is public. Your data has to live in a private repo.");
      const got = await pull();
      btn.textContent = "Encrypting…";
      const salt = crypto.getRandomValues(new Uint8Array(16));
      S.key = await deriveKey(pw, salt, ITER);
      const box = await seal(S.key, JSON.stringify({ token: tok, repo }));
      store.set(VKEY, Object.assign({ v: 1, salt: b64(salt), iter: ITER }, box));
      S.data = got.data; S.sha = got.sha; S.lastSync = now(); cache();
      $("#npw").value = $("#npw2").value = $("#tok").value = "";
      enter();
    } catch (err) {
      S.token = null; msg.textContent = err.message; btn.disabled = false; btn.textContent = "Lock it in →";
    }
  }
  async function unlock(e) {
    e.preventDefault();
    const v = store.get(VKEY), msg = $("#unlockMsg"), btn = $("#unlockBtn"), card = $("#unlock");
    const att = store.get(AKEY) || { n: 0, t: 0 };
    const wait = att.n >= 5 ? Math.min(300, 2 ** (att.n - 4) * 5) * 1000 - (now() - att.t) : 0;
    if (wait > 0) { msg.textContent = `Too many tries. Wait ${Math.ceil(wait / 1000)} s.`; return; }
    btn.disabled = true; btn.textContent = "Checking your pass…"; msg.textContent = "";
    try {
      const key = await deriveKey($("#pw").value, unb64(v.salt), v.iter);
      const sec = JSON.parse(await open(key, v));
      S.key = key; S.token = sec.token; S.repo = sec.repo;
      store.del(AKEY); $("#pw").value = "";
      const c = store.get(CKEY);
      if (c) { try { S.data = JSON.parse(await open(key, c)); S.sha = c.sha; } catch (x) { /* stale cache */ } }
      enter();
    } catch (err) {
      store.set(AKEY, { n: att.n + 1, t: now() });
      card.classList.remove("shake"); void card.offsetWidth; card.classList.add("shake");
      msg.textContent = "Pass rejected. 改札を通れません。"; btn.disabled = false; btn.textContent = "Open the gate →";
      $("#pw").select();
    }
  }
  function enter() {
    const f = $("#flaps");
    $("#gate").hidden = true; $("#app").hidden = false;
    if (!reduce) { f.classList.add("open"); setTimeout(() => f.classList.remove("open"), 900); }
    boot();
  }
  function lock() { S.token = S.key = S.data = null; location.replace("/hq/"); }

  /* -------------------------------------------------------------- boot/app */
  let booted = false;
  async function boot() {
    if (!booted) { wire(); booted = true; }
    if (S.data) render(); else syncPill("off");
    try {
      const got = await pull();
      if (got) { S.data = S.dirty ? merge(S.data, got.data) : got.data; S.sha = got.sha; }
      S.lastSync = now(); cache(); syncPill("ok"); render();
    } catch (e) { syncPill("bad", e.message); toast(e.message, true); }
    loadGitHub();
    setInterval(poll, 90000);
    setInterval(loadGitHub, 120000);
    setInterval(tick, 1000);
    tick();
  }
  async function poll() {
    if (!S.token || S.dirty || S.saving) return;
    try { const got = await pull(); if (got && got.sha !== S.sha) { S.data = got.data; S.sha = got.sha; cache(); render(); toast("Updated from your repo"); } S.lastSync = now(); syncPill("ok"); } catch (e) { syncPill("bad", e.message); }
  }

  /* GitHub activity: kaze progress, open PRs, recent Actions runs */
  const REPOS = ["kaze", "tokyo-comps", "knowyouareloved.github.io", "spendscape"];
  async function loadGitHub() {
    try {
      const [log, prs] = await Promise.all([
        gh("/repos/knowyouareloved/kaze/contents/LOG.md", { headers: { Accept: "application/vnd.github.raw+json" } }).then(r => r.ok ? r.text() : ""),
        gh("/repos/knowyouareloved/kaze/pulls?state=open&per_page=20").then(r => r.ok ? r.json() : []),
      ]);
      const days = [...log.matchAll(/\*\*day (\d+) · (\d{4}-\d{2}-\d{2})\*\*/g)].map(m => +m[1]);
      S.kaze = { done: new Set(days), max: days.length ? Math.max(...days) : 0 };
      S.prs = prs.map(p => ({ n: p.number, title: p.title, url: p.html_url, at: Date.parse(p.created_at) }));
      const runs = await Promise.all(REPOS.map(r => gh(`/repos/knowyouareloved/${r}/actions/runs?per_page=6`).then(x => x.ok ? x.json() : { workflow_runs: [] }).then(j => (j.workflow_runs || []).map(w => ({ repo: r, name: w.name, status: w.status, concl: w.conclusion, at: Date.parse(w.run_started_at || w.created_at), url: w.html_url, event: w.event })))));
      S.runs = runs.flat().sort((a, b) => b.at - a.at).slice(0, 8);
      render();
    } catch (e) { /* offline: keep what we have */ }
  }

  /* -------------------------------------------------------------- derived */
  const D = () => S.data || {};
  const upcoming = () => (D().deadlines || []).filter(d => !d.done).map(d => Object.assign({ t: Date.parse(d.at) }, d)).filter(d => d.t > now() - 12 * 36e5).sort((a, b) => a.t - b.t);
  function nextRun(a) {
    if (a.kind === "once") { const t = Date.parse(a.at); return t > now() ? t : null; }
    const c = a.cron; const base = new Date();
    for (let k = 0; k < 8; k++) {
      const d = new Date(base.getTime() + k * 864e5);
      const [y, mo, dd] = ymd(d).split("-").map(Number);
      const wd = new Date(Date.UTC(y, mo - 1, dd)).getUTCDay();
      if (!c.days.includes(wd)) continue;
      const t = zoned(y, mo, dd, c.h, c.m, c.tz || TZ);
      if (t > now()) return t;
    }
    return null;
  }
  const savedRows = () => (D().saved || []).map(s => s.id === "s_kaze" && S.kaze ? Object.assign({}, s, { count: S.kaze.done.size }) : s);
  const savedMin = () => savedRows().reduce((a, s) => a + (+s.count || 0) * (+s.perMin || 0), 0);
  const KAZE0 = zoned(2026, 12, 6, 0, 0, TZ);
  const kazeToday = () => Math.floor((now() - KAZE0) / 864e5) + 1;

  /* --------------------------------------------------------------- render */
  function render() {
    if (!S.data) return;
    renderHello(); renderKPIs(); renderDepartures(); renderNeeds(); renderPipeline(); renderTodos(); renderStudy(); renderAgents(); renderSaved(); renderKaze();
    syncPill(S.dirty ? "pending" : S.saving ? "saving" : "ok");
  }
  function renderHello() {
    const h = +fmt(new Date(), { hour: "numeric", hourCycle: "h23" });
    const g = h < 5 ? "Still up" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
    $("#greet").innerHTML = `${g}, <em>Hiro.</em>`;
    const up = upcoming().filter(d => d.t > now());
    const next = up[0];
    const open = (D().todos || []).filter(t => !t.done).length;
    const live = (D().pipeline || []).filter(p => p.stage === "interview").length;
    $("#brief").textContent = next
      ? `Next departure: ${next.title}, in ${dur(next.t - now())}. ${open} to-dos open, ${live} interview processes running.`
      : `Nothing scheduled. ${open} to-dos open.`;
  }
  function renderKPIs() {
    const h = savedMin() / 60;
    $("#kSaved").innerHTML = `${Math.round(h).toLocaleString("en")}<small>h</small>`;
    const P = D().pipeline || [];
    const iv = P.filter(p => p.stage === "interview").length, pr = P.filter(p => p.stage === "progress").length;
    $("#kLive").textContent = iv + pr;
    $("#kLiveSub").textContent = `${iv} at interview · ${pr} in progress · ${P.length} contacted`;
    const running = (S.runs || []).filter(r => r.status === "in_progress" || r.status === "queued").length;
    $("#kAgents").innerHTML = `${running}<small>running</small>`;
    const nx = (D().agents || []).map(a => ({ a, t: nextRun(a) })).filter(x => x.t).sort((x, y) => x.t - y.t)[0];
    $("#kAgentsSub").textContent = nx ? `${(D().agents || []).length} scheduled · next: ${nx.a.name} in ${dur(nx.t - now())}` : `${(D().agents || []).length} scheduled`;
    const kd = S.kaze ? S.kaze.max : 0;
    $("#kKaze").innerHTML = `day ${kd}<small>/60</small>`;
    $("#kKazeSub").textContent = S.prs ? (S.prs.length ? `${S.prs.length} PR${S.prs.length > 1 ? "s" : ""} waiting for you` : "nothing waiting for review") : "loading…";
    $("#kKazeBar").style.width = (kd / 60 * 100) + "%";
  }

  /* departures: split-flap board */
  const FLAP = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:·";
  const PHONE = () => matchMedia("(max-width: 640px)").matches;
  function flaps(text, cls, n) {
    const t = String(text).toUpperCase().slice(0, n).padEnd(n, " ");
    return `<span class="flaps ${cls || ""}" data-final="${esc(t)}">${[...t].map(c => `<span>${c === " " ? "&nbsp;" : esc(c)}</span>`).join("")}</span>`;
  }
  let flapped = new Set();
  function animateFlaps(root) {
    if (reduce) return;
    $$(".flaps", root).forEach(f => {
      const key = f.dataset.final; if (flapped.has(key)) return; flapped.add(key);
      [...f.children].forEach((sp, i) => {
        const fin = sp.textContent; if (fin.trim() === "") return;
        let k = 0; const steps = 3 + (i % 5);
        const it = setInterval(() => {
          sp.classList.remove("flip"); void sp.offsetWidth; sp.classList.add("flip");
          sp.textContent = ++k >= steps ? fin : FLAP[(Math.random() * FLAP.length) | 0];
          if (k >= steps) clearInterval(it);
        }, 70 + i * 6);
      });
    });
  }
  function status(t) {
    const d = t - now();
    if (d < 0) return `<span class="st gone">DEPARTED</span>`;
    if (d < 3 * 36e5) return `<span class="st boarding">BOARDING</span>`;
    if (d < 24 * 36e5) return `<span class="st soon">TODAY</span>`;
    if (d < 48 * 36e5) return `<span class="st soon">TOMORROW</span>`;
    return `<span class="st ontime">ON TIME</span>`;
  }
  function whenLabel(d) {
    const day = fmt(new Date(d.t), { weekday: "short", day: "2-digit" });
    const tm = d.allDay ? "--:--" : fmt(new Date(d.t), { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    return PHONE() ? day.split(" ")[1] + " " + tm : day + " " + tm;
  }
  function renderDepartures() {
    const rows = upcoming().slice(0, 8);
    const tb = $("#depBody");
    tb.innerHTML = rows.length ? rows.map(d => `<tr class="row" data-dep="${esc(d.id)}" tabindex="0" title="${esc(d.note || "")}">
      <td>${flaps(whenLabel(d), "", PHONE() ? 8 : 12)}</td><td>${flaps(d.title, "dest", PHONE() ? 9 : 24)}</td><td><span class="kind ${esc(d.kind)}">${esc(d.kind)}</span></td>
      <td class="mono" style="color:#f2d48c;white-space:nowrap" data-cd="${d.t}">${dur(d.t - now(), true)}</td><td>${status(d.t)}</td></tr>`).join("")
      : `<tr><td colspan="5" class="empty">Nothing on the board. Add an exam or interview.</td></tr>`;
    animateFlaps(tb);
  }

  /* needs you */
  function renderNeeds() {
    const out = [], today = ymd(new Date());
    upcoming().filter(d => d.t > now() && d.t - now() < 48 * 36e5).forEach(d => out.push({ ic: "発", t: d.title, s: `${d.kind} in ${dur(d.t - now())}${d.note ? " · " + d.note : ""}`, act: () => editDeadline(d.id) }));
    (D().todos || []).filter(t => !t.done && t.due && t.due <= today).forEach(t => out.push({ ic: "!", t: t.text, s: t.due < today ? "overdue since " + t.due : "due today", act: () => editTodo(t.id) }));
    (S.prs || []).forEach(p => out.push({ ic: "風", t: `Review kaze PR #${p.n}`, s: p.title, href: p.url }));
    (D().pipeline || []).filter(p => (p.stage === "progress" || p.stage === "interview") && /draft|send|book|follow up|write|submit/i.test(p.next || "")).slice(0, 4)
      .forEach(p => out.push({ ic: "就", t: p.firm, s: p.next, act: () => editFirm(p.id) }));
    const box = $("#needs");
    box.innerHTML = out.length ? out.slice(0, 7).map((n, i) => n.href
      ? `<a class="need" href="${esc(n.href)}" target="_blank" rel="noopener noreferrer"><span class="need__ic">${n.ic}</span><span><b>${esc(n.t)}</b><small>${esc(n.s)}</small></span><span class="go">↗</span></a>`
      : `<button class="need" type="button" data-need="${i}"><span class="need__ic">${n.ic}</span><span style="text-align:left"><b>${esc(n.t)}</b><small>${esc(n.s)}</small></span><span class="go">›</span></button>`).join("")
      : `<div class="empty">All clear. Nothing needs you right now.</div>`;
    $$("[data-need]", box).forEach(b => b.addEventListener("click", () => out[+b.dataset.need].act()));
  }

  /* pipeline */
  const STAGES = [["interview", "Interview"], ["progress", "In progress"], ["replied", "Replied"], ["sent", "Sent"], ["offer", "Offer"], ["closed", "Closed"]];
  const STAGE_NAME = Object.fromEntries([...STAGES, ["draft", "Draft"]]);
  let pView = null, pQuery = "", pCity = "";
  function renderPipeline() {
    const P = D().pipeline || [];
    $("#pipeSrc").textContent = D().sources && D().sources.pipeline ? "from " + D().sources.pipeline.split(",")[0] : "";
    const count = s => P.filter(p => p.stage === s || (s === "sent" && p.stage === "draft")).length;
    $("#funnel").innerHTML = STAGES.map(([k, n]) => `<button type="button" class="f-${k}" data-stage="${k}" aria-pressed="${pView === k}"><b>${count(k)}</b><small>${n}</small></button>`).join("");
    $$("#funnel button").forEach(b => b.addEventListener("click", () => { pView = pView === b.dataset.stage ? null : b.dataset.stage; renderPipeline(); }));
    const q = pQuery.toLowerCase();
    const match = p => (!pCity || p.city === pCity) && (!q || [p.firm, p.next, p.notes, p.contact, p.channel].join(" ").toLowerCase().includes(q));
    const kb = $("#kanban");
    if (pView || q) {
      const list = P.filter(p => match(p) && (!pView || p.stage === pView || (pView === "sent" && p.stage === "draft"))).sort((a, b) => (b.last || "").localeCompare(a.last || ""));
      kb.style.gridTemplateColumns = "1fr";
      kb.innerHTML = `<div class="col" style="max-height:none"><h3><span>${pView ? STAGE_NAME[pView] : "Search results"}</span><span>${list.length}</span></h3><div class="list-compact">${list.map(p =>
        `<button type="button" data-firm="${esc(p.id)}"><span><b style="font-weight:600">${esc(p.firm)}</b> <span class="dim">· ${esc(p.next || p.notes || "")}</span></span><span class="chip">${esc(STAGE_NAME[p.stage] || p.stage)}</span><span class="dim">${esc(p.city)} · ${esc((p.last || "").slice(5))}</span></button>`).join("") || '<div class="empty">No firms match.</div>'}</div></div>`;
    } else {
      const cols = ["interview", "progress", "replied", "offer"];
      kb.style.gridTemplateColumns = "";
      kb.innerHTML = cols.map(s => {
        const items = P.filter(p => (p.stage === s || (s === "offer" && p.stage === "draft")) && match(p)).sort((a, b) => (b.last || "").localeCompare(a.last || ""));
        return `<div class="col" data-col="${s}"><h3><span>${STAGE_NAME[s]}${s === "offer" ? " · draft" : ""}</span><span>${items.length}</span></h3>${items.map(p => `
          <div class="card-p ${s === "interview" ? "hot" : ""}" draggable="true" data-firm="${esc(p.id)}" tabindex="0">
            <b>${esc(p.firm)}</b><div class="meta"><span class="chip">${esc(p.city)}</span><span>${esc(p.channel)}</span><span>${esc((p.last || "").slice(5))}</span></div>
            ${p.next || p.notes ? `<div class="nx">${esc(p.next || p.notes)}</div>` : ""}</div>`).join("") || `<div class="empty">${s === "offer" ? "Your first offer lands here." : "Nothing here."}</div>`}</div>`;
      }).join("");
      // drag & drop between stages
      $$(".card-p", kb).forEach(c => c.addEventListener("dragstart", e => { e.dataTransfer.setData("text/plain", c.dataset.firm); e.dataTransfer.effectAllowed = "move"; }));
      $$(".col", kb).forEach(col => {
        col.addEventListener("dragover", e => { e.preventDefault(); col.classList.add("drop"); });
        col.addEventListener("dragleave", () => col.classList.remove("drop"));
        col.addEventListener("drop", e => {
          e.preventDefault(); col.classList.remove("drop");
          const p = (D().pipeline || []).find(x => x.id === e.dataTransfer.getData("text/plain"));
          if (p && p.stage !== col.dataset.col) { p.stage = col.dataset.col; p.last = ymd(new Date()); p.updated = iso(); toast(`${p.firm} → ${STAGE_NAME[p.stage]}`); save(); }
        });
      });
    }
    $$("[data-firm]", kb).forEach(el => { el.addEventListener("click", () => editFirm(el.dataset.firm)); el.addEventListener("keydown", e => { if (e.key === "Enter") editFirm(el.dataset.firm); }); });
  }

  /* todos */
  const TAGS = ["all", "internships", "school", "kaze", "life"];
  let tTab = "all";
  function parseTodo(raw) {
    let text = raw.trim(), tag = "life", due = "";
    const tm = text.match(/#(\w+)/); if (tm) { tag = tm[1].toLowerCase(); text = text.replace(tm[0], "").trim(); }
    const d = new Date(), day = 864e5, W = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
    const rx = [
      [/\btoday\b/i, () => d],
      [/\btomorrow\b/i, () => new Date(+d + day)],
      [/\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b/i, m => { const w = W.indexOf(m[1].toLowerCase()); return new Date(+d + (((w - d.getDay()) + 7) % 7 || 7) * day); }],
      [/\b(\d{1,2}) (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i, m => dateFrom(+m[1], m[2])],
      [/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* (\d{1,2})\b/i, m => dateFrom(+m[2], m[1])],
    ];
    for (const [r, f] of rx) { const m = text.match(r); if (m) { due = ymd(f(m)); text = text.replace(m[0], "").replace(/\s{2,}/g, " ").trim(); break; } }
    if (!tm) tag = /intern|interview|email|apply|cv|ie agreement/i.test(text) ? "internships" : /exam|study|class|homework|assignment/i.test(text) ? "school" : /kaze|pr\b/i.test(text) ? "kaze" : "life";
    return { text, tag, due };
  }
  function dateFrom(dd, mon) {
    const M = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(mon.slice(0, 3).toLowerCase());
    const y = new Date().getFullYear(); let d = new Date(y, M, dd, 12); if (+d < now() - 864e5) d = new Date(y + 1, M, dd, 12); return d;
  }
  function renderTodos() {
    const T = D().todos || [], today = ymd(new Date());
    $("#ttabs").innerHTML = TAGS.map(t => `<button type="button" data-t="${t}" aria-pressed="${tTab === t}">${t}${t === "all" ? "" : " " + T.filter(x => x.tag === t && !x.done).length}</button>`).join("");
    $$("#ttabs button").forEach(b => b.addEventListener("click", () => { tTab = b.dataset.t; renderTodos(); }));
    const list = T.filter(t => tTab === "all" || t.tag === tTab).sort((a, b) => (a.done - b.done) || (a.due || "9").localeCompare(b.due || "9") || (a.created || "").localeCompare(b.created || ""));
    const recentDone = t => !t.done || now() - Date.parse(t.updated) < 864e5 * 2;
    $("#todos").innerHTML = list.filter(recentDone).map(t => `<li class="todo ${t.done ? "done" : ""}" data-id="${esc(t.id)}">
      <input type="checkbox" ${t.done ? "checked" : ""} aria-label="Done">
      <span class="txt"><span class="tag ${esc(t.tag)}">${esc(t.tag)}</span>${esc(t.text)}</span>
      ${t.due ? `<span class="due ${t.due < today && !t.done ? "over" : t.due === today ? "today" : ""}">${t.due === today ? "today" : esc(fmt(new Date(t.due + "T12:00:00"), { day: "numeric", month: "short" }))}</span>` : "<span></span>"}
      <button class="x" type="button" aria-label="Delete">×</button></li>`).join("") || `<li class="empty">Nothing here. Enjoy it.</li>`;
    $$("#todos .todo").forEach(li => {
      const t = T.find(x => x.id === li.dataset.id);
      li.querySelector("input").addEventListener("change", e => { t.done = e.target.checked; t.updated = iso(); if (t.done) toast("Done. お疲れさま。"); save(); });
      li.querySelector(".txt").addEventListener("click", () => editTodo(t.id));
      li.querySelector(".x").addEventListener("click", () => { D().todos = T.filter(x => x !== t); (D().deleted = D().deleted || []).push(t.id); save(); });
    });
  }

  /* exams + focus */
  function courses() { return [...new Set([...(D().courses || []), ...(D().deadlines || []).filter(d => d.kind === "exam").map(d => d.title.replace(/ (final|midterm|exam).*$/i, ""))])]; }
  function renderStudy() {
    const ex = (D().deadlines || []).filter(d => d.kind === "exam" && !d.done).map(d => Object.assign({ t: Date.parse(d.at) }, d)).filter(d => d.t > now() - 864e5).sort((a, b) => a.t - b.t);
    $("#exams").innerHTML = ex.map(d => `<div class="exam" data-dep="${esc(d.id)}" tabindex="0"><span><b>${esc(d.title)}</b><br><small class="dim">${esc(fmt(new Date(d.t), { weekday: "long", day: "numeric", month: "long" }))}${d.allDay ? " · time not set" : " · " + fmt(new Date(d.t), { hour: "2-digit", minute: "2-digit" })}</small></span><span class="cd" data-cd="${d.t}">${dur(d.t - now())}</span></div>`).join("") || `<div class="empty">No exams on the board. Add one with “+ exam”.</div>`;
    $$("#exams [data-dep]").forEach(el => el.addEventListener("click", () => editDeadline(el.dataset.dep)));
    const sel = $("#fCourse"), cur = sel.value;
    sel.innerHTML = [...courses(), "kaze", "Internship prep", "Other"].map(c => `<option>${esc(c)}</option>`).join("");
    if (cur) sel.value = cur;
    // this week (Mon..Sun, Madrid)
    const F = D().focus || [], d0 = new Date(), dow = (d0.getDay() + 6) % 7;
    const days = [...Array(7)].map((_, i) => ymd(new Date(+d0 - (dow - i) * 864e5)));
    const mins = days.map(k => F.filter(f => f.date === k).reduce((a, f) => a + f.minutes, 0));
    const mx = Math.max(60, ...mins);
    $("#week").innerHTML = days.map((k, i) => `<div title="${mins[i]} min"><i style="height:${Math.max(2, mins[i] / mx * 70)}px"></i><small>${"MTWTFSS"[i]}</small></div>`).join("");
  }
  const FOC = { end: 0, len: 0, start: 0 };
  function focusStart(m) { FOC.len = m * 6e4; FOC.start = now(); FOC.end = now() + FOC.len; $("#fLabel").textContent = $("#fCourse").value; toast(`Focus: ${m} min of ${$("#fCourse").value}. Phone face down.`); }
  function focusStop(completed) {
    if (!FOC.end) return;
    const m = Math.round((Math.min(now(), FOC.end) - FOC.start) / 6e4); FOC.end = 0;
    if (m >= 5) { (D().focus = D().focus || []).push({ id: uid("f"), date: ymd(new Date()), course: $("#fCourse").value, minutes: m, updated: iso() }); save(); }
    if (completed) { chime(); toast(`Session done: ${m} min logged. Take 5.`); }
    $("#fTime").textContent = "25:00"; $("#fLabel").textContent = "ready"; $("#ringArc").style.strokeDashoffset = 276.46;
  }
  function chime() { try { const a = new AudioContext(); [660, 880, 990].forEach((f, i) => { const o = a.createOscillator(), g = a.createGain(); o.frequency.value = f; o.connect(g); g.connect(a.destination); g.gain.setValueAtTime(.0001, a.currentTime + i * .18); g.gain.exponentialRampToValueAtTime(.12, a.currentTime + i * .18 + .02); g.gain.exponentialRampToValueAtTime(.0001, a.currentTime + i * .18 + .5); o.start(a.currentTime + i * .18); o.stop(a.currentTime + i * .18 + .55); }); } catch (e) { } }

  /* agents */
  function renderAgents() {
    const A = D().agents || [];
    $("#agents").innerHTML = A.map(a => {
      const t = nextRun(a);
      const period = a.kind === "once" ? 7 * 864e5 : (a.cron.days.length === 7 ? 864e5 : 7 * 864e5);
      const pct = t ? Math.max(2, 100 - (t - now()) / period * 100) : 100;
      return `<div class="agent"><div class="agent__top"><i class="dot ${t ? "idle" : "info"}"></i><b>${esc(a.name)}</b></div>
        <div class="nextrun" data-cd="${t || ""}">${t ? dur(t - now()) : "done"}<small>${t ? "until next run · " + esc(fmt(new Date(t), { weekday: "short", hour: "2-digit", minute: "2-digit" })) : ""}</small></div>
        <div class="bar"><i style="width:${pct}%"></i></div><p>${esc(a.what)}</p></div>`;
    }).join("") || `<div class="empty">No agents yet.</div>`;
    const R = S.runs || [];
    const running = R.filter(r => r.status !== "completed").length;
    $("#agLive").innerHTML = `<i class="dot ${running ? "live" : "idle"}"></i><span>${running ? running + " running now" : "all quiet"}</span>`;
    $("#runs").innerHTML = R.length ? `<small class="dim" style="padding:0 10px">Recent GitHub jobs</small>` + R.map(r => {
      const st = r.status !== "completed" ? "live" : r.concl === "success" ? "" : r.concl === "failure" ? "bad" : "idle";
      return `<a class="run" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer"><i class="dot ${st}"></i><span>${esc(r.name)} <span class="dim">· ${esc(r.repo)}</span></span><small>${r.status !== "completed" ? "running" : esc(r.concl || "")} · ${ago(r.at)}</small></a>`;
    }).join("") : "";
  }

  /* time saved */
  let shownSaved = 0;
  function renderSaved() {
    const rows = savedRows(), total = savedMin(), h = total / 60, mx = Math.max(...rows.map(s => s.count * s.perMin), 1);
    const target = Math.round(h);
    if (!reduce && shownSaved !== target) {
      const from = shownSaved, t0 = performance.now();
      (function step(t) { const k = Math.min(1, (t - t0) / 1400), e = 1 - Math.pow(1 - k, 4); $("#svBig").innerHTML = `${Math.round(from + (target - from) * e).toLocaleString("en")}<small>hours</small>`; if (k < 1) requestAnimationFrame(step); })(t0);
      shownSaved = target;
    } else $("#svBig").innerHTML = `${target.toLocaleString("en")}<small>hours</small>`;
    $("#svEq").textContent = `≈ ${Math.round(h / 8)} working days of 8 hours, or ${(h / 24).toFixed(1)} days nonstop.`;
    $("#svList").innerHTML = rows.map(s => `<div class="sv" data-sv="${esc(s.id)}" tabindex="0"><div class="l"><span>${esc(s.what)}</span><span>${Math.round(s.count * s.perMin / 60)} h</span></div><div class="bar"><i style="width:${s.count * s.perMin / mx * 100}%"></i></div><small>${esc(s.note || "")}</small></div>`).join("");
    $$("#svList [data-sv]").forEach(el => el.addEventListener("click", () => editSaved(el.dataset.sv)));
  }

  /* kaze */
  function renderKaze() {
    const today = kazeToday(), done = S.kaze ? S.kaze.done : new Set();
    $("#days").innerHTML = [...Array(60)].map((_, i) => `<i class="${done.has(i + 1) ? "done" : ""} ${i + 1 === today ? "today" : ""}" title="day ${i + 1}${done.has(i + 1) ? " · done" : ""}"></i>`).join("");
    const P = S.prs;
    $("#prs").innerHTML = P == null ? `<div class="empty">Loading pull requests…</div>` : P.length
      ? P.map(p => `<a class="need" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer"><span class="need__ic">風</span><span><b>PR #${p.n} · ${esc(p.title)}</b><small>opened ${ago(p.at)} · review it and merge (your 20 minutes)</small></span><span class="go">↗</span></a>`).join("")
      : `<div class="empty">No pull requests waiting. Next build at 18:43.</div>`;
  }

  /* ---------------------------------------------------------- 1 s ticker */
  function tick() {
    $$("[data-clock]").forEach(el => { el.textContent = new Date().toLocaleTimeString("en-GB", { timeZone: el.dataset.clock, hour: "2-digit", minute: "2-digit" }); });
    $$("[data-cd]").forEach(el => {
      const t = +el.dataset.cd; if (!t) return;
      const txt = dur(t - now(), true);
      const small = el.querySelector("small");
      if (small) el.firstChild.nodeValue = txt; else el.textContent = txt;
    });
    if (FOC.end) {
      const left = FOC.end - now();
      if (left <= 0) return focusStop(true);
      const m = Math.floor(left / 6e4), s = Math.floor(left % 6e4 / 1000);
      $("#fTime").textContent = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
      $("#ringArc").style.strokeDashoffset = 276.46 * (left / FOC.len);
    }
    if (now() - lastAct > IDLE) lock();
  }

  /* --------------------------------------------------------------- drawer */
  function drawer(title, sub, fields, onSave, extra) {
    const body = $("#drBody");
    body.innerHTML = `<h2 id="drTitle">${esc(title)}</h2><div class="sub">${esc(sub || "")}</div><form id="drForm">${fields.map(f => `
      <div class="field"><label for="f_${f.k}">${esc(f.label)}</label>${f.type === "select"
        ? `<select id="f_${f.k}">${f.options.map(o => `<option value="${esc(o[0])}" ${o[0] === f.v ? "selected" : ""}>${esc(o[1])}</option>`).join("")}</select>`
        : f.type === "textarea" ? `<textarea id="f_${f.k}">${esc(f.v || "")}</textarea>`
        : `<input id="f_${f.k}" type="${f.type || "text"}" value="${esc(f.v == null ? "" : f.v)}" ${f.step ? `step="${f.step}"` : ""}>`}${f.help ? `<small>${esc(f.help)}</small>` : ""}</div>`).join("")}
      <div class="acts"><button class="btn-hq" type="submit">Save</button>${extra ? extra.map((x, i) => `<button class="btn-hq btn-hq--ghost" type="button" data-x="${i}">${esc(x.label)}</button>`).join("") : ""}</div></form>`;
    $("#drForm").addEventListener("submit", e => { e.preventDefault(); const v = {}; fields.forEach(f => v[f.k] = $("#f_" + f.k).value); onSave(v); closeDrawer(); });
    (extra || []).forEach((x, i) => $(`[data-x="${i}"]`, body).addEventListener("click", () => { x.fn(); closeDrawer(); }));
    $("#scrim").classList.add("on"); $("#drawer").classList.add("on");
    setTimeout(() => { const f = $("#drForm input, #drForm select, #drForm textarea"); if (f) f.focus(); }, 60);
  }
  function closeDrawer() { $("#scrim").classList.remove("on"); $("#drawer").classList.remove("on"); }
  const KINDS = [["interview", "Interview"], ["exam", "Exam"], ["deadline", "Deadline"], ["followup", "Follow-up"], ["kaze", "kaze"]];
  function localParts(t) { const d = new Date(t); return [ymd(d), fmt(d, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })]; }
  function editDeadline(id, preset) {
    const L = D().deadlines = D().deadlines || [];
    const d = L.find(x => x.id === id) || Object.assign({ id: uid("d"), title: "", at: new Date(now() + 864e5).toISOString(), kind: "deadline", note: "", allDay: false }, preset || {});
    const [date, time] = localParts(Date.parse(d.at));
    drawer(L.includes(d) ? "Edit departure" : "New departure", "Times are Madrid time.", [
      { k: "title", label: "What", v: d.title }, { k: "kind", label: "Type", type: "select", options: KINDS, v: d.kind },
      { k: "date", label: "Date", type: "date", v: date }, { k: "time", label: "Time (leave empty if not known yet)", type: "time", v: d.allDay ? "" : time },
      { k: "note", label: "Notes", type: "textarea", v: d.note },
    ], v => {
      if (!v.title.trim()) return;
      const [y, m, dd] = v.date.split("-").map(Number), [hh, mi] = (v.time || "00:00").split(":").map(Number);
      Object.assign(d, { title: v.title.trim(), kind: v.kind, note: v.note, allDay: !v.time, at: new Date(zoned(y, m, dd, hh, mi, TZ)).toISOString(), updated: iso() });
      if (!L.includes(d)) L.push(d);
      if (d.kind === "exam") { const c = d.title.replace(/ (final|midterm|exam).*$/i, ""); D().courses = [...new Set([...(D().courses || []), c])]; }
      flapped.clear(); save();
    }, L.includes(d) ? [{ label: "Mark done", fn: () => { d.done = true; d.updated = iso(); save(); } }, { label: "Delete", fn: () => { D().deadlines = L.filter(x => x !== d); (D().deleted = D().deleted || []).push(d.id); save(); } }] : null);
  }
  function editFirm(id) {
    const L = D().pipeline = D().pipeline || [];
    const p = L.find(x => x.id === id) || { id: uid("p"), firm: "", stage: "sent", channel: "Email", city: "Tokyo", contact: "", last: ymd(new Date()), next: "", notes: "" };
    const mail = /@/.test(p.contact) ? p.contact.split(/[\s/]+/).find(s => s.includes("@")) : "";
    drawer(p.firm || "New firm", `${p.channel || ""} · last activity ${p.last || "—"}`, [
      { k: "firm", label: "Firm", v: p.firm }, { k: "stage", label: "Stage", type: "select", options: [...STAGES, ["draft", "Draft ready"]], v: p.stage },
      { k: "city", label: "City", v: p.city }, { k: "contact", label: "Contact", v: p.contact },
      { k: "next", label: "Next step", type: "textarea", v: p.next }, { k: "notes", label: "Notes", type: "textarea", v: p.notes },
    ], v => {
      if (!v.firm.trim()) return;
      const changed = v.stage !== p.stage || v.next !== p.next;
      Object.assign(p, { firm: v.firm.trim(), stage: v.stage, city: v.city, contact: v.contact, next: v.next, notes: v.notes, updated: iso() });
      if (changed) p.last = ymd(new Date());
      if (!L.includes(p)) L.push(p);
      save();
    }, [
      ...(mail ? [{ label: "Copy email", fn: () => navigator.clipboard.writeText(mail).then(() => toast("Copied " + mail)) }] : []),
      { label: "Add follow-up to-do", fn: () => { (D().todos = D().todos || []).push({ id: uid("t"), text: `${p.firm}: ${p.next || "follow up"}`, tag: "internships", due: "", done: false, created: iso(), updated: iso() }); save(); toast("Added to your to-dos"); } },
    ]);
  }
  function editTodo(id) {
    const t = (D().todos || []).find(x => x.id === id); if (!t) return;
    drawer("Edit to-do", "", [
      { k: "text", label: "To-do", type: "textarea", v: t.text },
      { k: "tag", label: "Tag", type: "select", options: TAGS.slice(1).map(x => [x, x]), v: t.tag },
      { k: "due", label: "Due", type: "date", v: t.due },
    ], v => { Object.assign(t, { text: v.text.trim() || t.text, tag: v.tag, due: v.due, updated: iso() }); save(); });
  }
  function editSaved(id) {
    const s = (D().saved || []).find(x => x.id === id); if (!s) return;
    drawer(s.what, "An estimate: how many times × how long each would take by hand.", [
      { k: "what", label: "What", v: s.what }, { k: "count", label: "How many", type: "number", v: s.count, help: s.id === "s_kaze" ? "Counted automatically from kaze's LOG." : "" },
      { k: "perMin", label: "Minutes each, by hand", type: "number", v: s.perMin }, { k: "note", label: "Note", v: s.note },
    ], v => { Object.assign(s, { what: v.what, count: +v.count || 0, perMin: +v.perMin || 0, note: v.note, updated: iso() }); save(); },
      [{ label: "Delete", fn: () => { D().saved = D().saved.filter(x => x !== s); (D().deleted = D().deleted || []).push(s.id); save(); } }]);
  }

  /* -------------------------------------------------------------- palette */
  let palItems = [], palSel = 0;
  function palOpen() { $("#pal").classList.add("on"); $("#scrim").classList.add("on"); $("#palIn").value = ""; palFill(""); $("#palIn").focus(); }
  function palClose() { $("#pal").classList.remove("on"); if (!$("#drawer").classList.contains("on")) $("#scrim").classList.remove("on"); }
  function palFill(q) {
    const ql = q.trim().toLowerCase(), cmds = [
      ["Add a to-do", "command", () => { palClose(); $("#tin").focus(); }],
      ["Add an exam", "command", () => { palClose(); editDeadline(null, { kind: "exam" }); }],
      ["Add an interview / deadline", "command", () => { palClose(); editDeadline(null, { kind: "interview" }); }],
      ["Start a 25-minute focus session", "command", () => { palClose(); focusStart(25); }],
      ["Go to the internship line", "jump", () => { palClose(); $("#pipelinePanel").scrollIntoView({ behavior: "smooth" }); }],
      ["Sync now", "command", () => { palClose(); poll(); loadGitHub(); }],
      ["Lock the office", "command", lock],
    ];
    let items = [];
    if (q.startsWith("+") && q.length > 1) items.push([`Add to-do: “${q.slice(1).trim()}”`, "to-do", () => { addTodo(q.slice(1)); palClose(); }]);
    items.push(...cmds.filter(c => !ql || c[0].toLowerCase().includes(ql)));
    if (ql) {
      (D().pipeline || []).filter(p => (p.firm + " " + (p.next || "")).toLowerCase().includes(ql)).slice(0, 8).forEach(p => items.push([p.firm, STAGE_NAME[p.stage] || p.stage, () => { palClose(); editFirm(p.id); }]));
      (D().todos || []).filter(t => !t.done && t.text.toLowerCase().includes(ql)).slice(0, 4).forEach(t => items.push([t.text, "to-do", () => { palClose(); editTodo(t.id); }]));
      (D().deadlines || []).filter(d => d.title.toLowerCase().includes(ql)).slice(0, 4).forEach(d => items.push([d.title, d.kind, () => { palClose(); editDeadline(d.id); }]));
    }
    palItems = items.slice(0, 12); palSel = 0;
    $("#palList").innerHTML = palItems.map((it, i) => `<li class="${i === 0 ? "sel" : ""}" data-i="${i}"><span>${esc(it[0])}</span><small>${esc(it[1])}</small></li>`).join("") || `<li><span class="dim">Nothing found. Start with + to add “${esc(q)}” as a to-do.</span></li>`;
    $$("#palList li[data-i]").forEach(li => li.addEventListener("click", () => palItems[+li.dataset.i][2]()));
  }
  function addTodo(raw) { const p = parseTodo(raw); if (!p.text) return; (D().todos = D().todos || []).push(Object.assign({ id: uid("t"), done: false, created: iso(), updated: iso() }, p)); save(); toast(`Added${p.due ? " · due " + p.due : ""} · #${p.tag}`); }

  /* ----------------------------------------------------------------- wire */
  const IDLE = 20 * 6e4; let lastAct = now();
  function wire() {
    ["pointerdown", "keydown", "scroll", "touchstart"].forEach(ev => addEventListener(ev, () => { lastAct = now(); }, { passive: true }));
    $("#lock").addEventListener("click", lock);
    $("#openPal").addEventListener("click", palOpen);
    $("#scrim").addEventListener("click", () => { closeDrawer(); palClose(); });
    $("#drClose").addEventListener("click", closeDrawer);
    $("#addDep").addEventListener("click", () => editDeadline(null));
    $("#addExam").addEventListener("click", () => editDeadline(null, { kind: "exam" }));
    $("#addFirm").addEventListener("click", () => editFirm(null));
    $("#depBody").addEventListener("click", e => { const r = e.target.closest("[data-dep]"); if (r) editDeadline(r.dataset.dep); });
    $("#depBody").addEventListener("keydown", e => { const r = e.target.closest("[data-dep]"); if (r && e.key === "Enter") editDeadline(r.dataset.dep); });
    $("#tform").addEventListener("submit", e => { e.preventDefault(); const v = $("#tin").value; if (v.trim()) { addTodo(v); $("#tin").value = ""; } });
    $("#pq").addEventListener("input", e => { pQuery = e.target.value; renderPipeline(); });
    $("#pcity").addEventListener("change", e => { pCity = e.target.value; renderPipeline(); });
    $$("[data-f]").forEach(b => b.addEventListener("click", () => focusStart(+b.dataset.f)));
    $("#fStop").addEventListener("click", () => focusStop(false));
    $("#palIn").addEventListener("input", e => palFill(e.target.value));
    $("#palIn").addEventListener("keydown", e => {
      const lis = $$("#palList li[data-i]");
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); palSel = (palSel + (e.key === "ArrowDown" ? 1 : -1) + lis.length) % Math.max(1, lis.length); lis.forEach((l, i) => l.classList.toggle("sel", i === palSel)); if (lis[palSel]) lis[palSel].scrollIntoView({ block: "nearest" }); }
      if (e.key === "Enter" && palItems[palSel]) { e.preventDefault(); palItems[palSel][2](); }
      if (e.key === "Enter" && !palItems.length && e.target.value.trim()) { addTodo(e.target.value); palClose(); }
    });
    addEventListener("keydown", e => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); $("#pal").classList.contains("on") ? palClose() : palOpen(); return; }
      if (e.key === "Escape") { palClose(); closeDrawer(); return; }
      const t = e.target; if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if ($("#pal").classList.contains("on") || $("#drawer").classList.contains("on")) return;
      if (e.key === "/") { e.preventDefault(); $("#pq").focus(); }
      if (e.key === "L" && e.shiftKey) lock();
      if (e.key.toLowerCase() === "t") { e.preventDefault(); $("#tin").focus(); }
    });
    addEventListener("beforeunload", e => { if (S.dirty) { e.preventDefault(); e.returnValue = ""; } });
    document.addEventListener("visibilitychange", () => { if (!document.hidden && S.token) { poll(); loadGitHub(); } });
  }

  /* ----------------------------------------------------------------- start */
  function start() {
    if (!window.crypto || !crypto.subtle) { $("#gate").innerHTML = '<div class="gate__card"><h1>Secure page</h1><p>This page needs a secure connection (https) and a modern browser.</p></div>'; return; }
    $("#setup").addEventListener("submit", setup);
    $("#unlock").addEventListener("submit", unlock);
    $("#forget").addEventListener("click", () => {
      if (confirm("Forget this device? You'll need your GitHub token again to set it up. Your data stays safe in your private repo.")) { store.del(VKEY); store.del(CKEY); store.del(AKEY); showGate(); }
    });
    showGate();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
