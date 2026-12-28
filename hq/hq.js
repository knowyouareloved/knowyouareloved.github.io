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
  const b64 = buf => { const u = new Uint8Array(buf); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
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
    let content = j.content;
    // GitHub stops inlining files over 1 MB (content "", encoding "none"); the blob API serves up to 100 MB.
    if (!content || j.encoding === "none") {
      const b = await gh(`/repos/${S.repo}/git/blobs/${j.sha}`);
      if (!b.ok) throw new Error("GitHub said " + b.status + " (hq.json blob)");
      content = (await b.json()).content;
    }
    return { sha: j.sha, data: JSON.parse(b64utf8(content)) };
  }
  const LISTS = ["deadlines", "todos", "pipeline", "saved", "focus", "classes", "agentLog", "motions", "findings", "reviews", "credits", "inspections", "inbox"];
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
    const cm = new Map(); [...(local.courseMeta || []), ...(remote.courseMeta || [])].forEach(c => c && c.name && cm.set(c.name.toLowerCase(), Object.assign({}, cm.get(c.name.toLowerCase()) || {}, c)));
    out.courseMeta = [...cm.values()];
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
    // A token that can read hq.json but not write it gets 404 (fine-grained) or 403 (classic) here.
    if (r.status === 403 || r.status === 404) { const e = new Error("GitHub said " + r.status + ": this token can't save"); e.readonly = true; throw e; }
    if (!r.ok) throw new Error("GitHub said " + r.status);
    const j = await r.json(); S.readonly = false; S.sha = j.content.sha; S.etag = null; S.dirty = false; S.saving = false; S.lastSync = now();
    cache(); syncPill("ok");
  }
  let saveT = 0;
  function save() {
    S.dirty = true; syncPill(S.readonly ? "readonly" : "pending"); render();
    cache(); // keep unsaved changes (e.g. a motion decision) on this device until GitHub takes them
    clearTimeout(saveT); saveT = setTimeout(() => push().catch(e => {
      S.saving = false;
      if (e.readonly) { syncPill("readonly"); if (!S.readonly) { S.readonly = true; showReadonly(); } saveT = setTimeout(save, 120000); return; }
      syncPill("bad", e.message); toast("Couldn't save to GitHub. Retrying in 30 s.", true); saveT = setTimeout(save, 30000);
    }), 1200);
  }
  // Explains, once per visit, how to let the token write. Editing a token's permissions on GitHub
  // keeps the same token, so the published pass keeps working and nothing has to be set up again.
  function showReadonly() {
    drawer("HQ can read but can't save", "Your decisions are kept on this device until GitHub accepts them.", [{ k: "info", type: "info", html: `
      <p>Your GitHub token is allowed to <b>read</b> the hq repo but not to <b>write</b> to it, so yes/no on motions, ticks and edits can't reach GitHub (it answers 404).</p>
      <ol class="ro-steps"><li>Open <a href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noopener noreferrer">GitHub → your fine-grained tokens ↗</a> and click the token you made for HQ.</li>
      <li>Click <b>Edit</b>. Under <b>Repository access</b>, make sure these are selected: <b>hq</b>, kaze, kumo, tokyo-comps, spendscape, knowyouareloved.github.io.</li>
      <li>Under <b>Repository permissions</b> set <b>Contents → Read and write</b>. Also <b>Pull requests → Read</b> and <b>Actions → Read</b> (for the kaze and build panels).</li>
      <li>Click <b>Update</b>. The token stays the same, so your password and pass keep working.</li></ol>
      <p class="dim">Keep this tab open: HQ tries again every 2 minutes and saves everything you decided. If you close it, it saves the next time you unlock on this device.</p>` }],
      () => { save(); }, null, { submit: "I've fixed it, try now" });
  }
  async function cache() { if (S.key && S.data) store.set(CKEY, Object.assign(await seal(S.key, JSON.stringify(S.data)), { sha: S.sha, dirty: !!S.dirty })); }
  function syncPill(state, msg) {
    const p = $("#sync"); if (!p) return;
    const dot = p.querySelector(".dot"), t = p.querySelector("span");
    dot.className = "dot " + ({ ok: "live", saving: "info", pending: "warn", bad: "bad", readonly: "bad", off: "idle" }[state] || "idle");
    t.textContent = state === "readonly" ? "can't save" : state === "ok" ? "synced" : state === "saving" ? "saving…" : state === "pending" ? "unsaved" : state === "bad" ? "sync error" : "offline";
    p.title = msg || "Private repo: " + S.repo;
    $("#footSync").textContent = S.lastSync ? `Private repo ${S.repo} · last sync ${ago(S.lastSync)}` : `Private repo ${S.repo}`;
  }

  /* ---------------------------------------------------------- shared pass */
  // pass.json is the same encrypted box as this device's vault (token sealed with Hiro's password,
  // PBKDF2 600k + AES-GCM). Publishing it lets any device open HQ with the password alone.
  // It goes in the public site repo, so the password is the only thing protecting the token.
  const PASS_NEW = "https://github.com/knowyouareloved/knowyouareloved.github.io/new/main/hq?filename=pass.json&value=";
  const PASS_EDIT = "https://github.com/knowyouareloved/knowyouareloved.github.io/edit/main/hq/pass.json";
  async function publishPass() {
    const v = store.get(VKEY); if (!okPass(v)) return toast("This device has no pass to publish.", true);
    const out = JSON.stringify({ v: v.v, salt: v.salt, iter: v.iter, iv: v.iv, ct: v.ct });
    let live = null;
    try { const r = await fetch("/hq/pass.json", { cache: "no-store" }); if (r.ok) live = await r.json(); } catch (e) { /* none yet */ }
    if (live && live.ct === v.ct && live.salt === v.salt) return toast("Already published: every device only needs your password.");
    try { await navigator.clipboard.writeText(out); } catch (e) { /* the link below still carries it for a new file */ }
    if (live) { window.open(PASS_EDIT, "_blank", "noopener"); toast("Copied. On GitHub, replace everything in pass.json with it, then Commit changes."); }
    else { window.open(PASS_NEW + encodeURIComponent(out), "_blank", "noopener"); toast("GitHub opened with pass.json filled in: just press Commit changes."); }
  }

  /* ----------------------------------------------------------------- gate */
  // A device that hasn't been set up borrows the shared pass (/hq/pass.json): the same
  // AES-GCM box as the local vault, so it only opens with Hiro's password.
  const okPass = v => v && v.v === 1 && [v.salt, v.iv, v.ct].every(x => typeof x === "string") && v.iter >= 100000;
  // A pass borrowed from pass.json is marked src:"shared" and refreshed on every visit, so a new
  // token published from one device reaches every other device; a pass set up on this device stays put.
  async function showGate(noShared) {
    const cur = store.get(VKEY);
    if ((!cur || cur.src === "shared") && !noShared) {
      try { const r = await fetch("/hq/pass.json", { cache: "no-store" }); if (r.ok) { const v = await r.json(); if (okPass(v)) store.set(VKEY, Object.assign({}, v, { src: "shared" })); } } catch (e) { /* no shared pass */ }
    }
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
      setTimeout(() => toast("New pass made. Press ⌘K → Publish pass so every device only needs your password."), 1600);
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
      const pw = $("#pw").value;
      const key = await deriveKey(pw, unb64(v.salt), v.iter);
      const sec = JSON.parse(await open(key, v));
      S.key = key; S.token = sec.token; S.repo = sec.repo;
      store.del(AKEY); $("#pw").value = "";
      const c = store.get(CKEY);
      if (c) { try { S.data = JSON.parse(await open(key, c)); S.sha = c.sha; S.dirty = !!c.dirty; } catch (x) { /* stale cache */ } }
      if (v.src !== "shared") { btn.textContent = "Checking with GitHub…"; await healPass(pw); }
      enter();
    } catch (err) {
      store.set(AKEY, { n: att.n + 1, t: now() });
      card.classList.remove("shake"); void card.offsetWidth; card.classList.add("shake");
      msg.textContent = "Pass rejected. 改札を通れません。"; btn.disabled = false; btn.textContent = "Open the gate →";
      $("#pw").select();
    }
  }
  // A pass made on this device long ago may hold an old token GitHub no longer accepts (401) or that can't
  // see the repo (404). If the shared pass opens with the same password and its token works, switch to it.
  async function healPass(pw) {
    try {
      const r0 = await gh(`/repos/${S.repo}`); if (r0.status !== 401 && r0.status !== 404) return;
      const r = await fetch("/hq/pass.json", { cache: "no-store" }); if (!r.ok) return;
      const v2 = await r.json(); if (!okPass(v2)) return;
      const k2 = await deriveKey(pw, unb64(v2.salt), v2.iter), sec2 = JSON.parse(await open(k2, v2));
      const old = S.token; S.token = sec2.token;
      const r1 = await gh(`/repos/${sec2.repo}`); if (!r1.ok) { S.token = old; return; }
      store.set(VKEY, Object.assign({}, v2, { src: "shared" }));
      S.key = k2; S.repo = sec2.repo; cache();
      setTimeout(() => toast("This device had an old GitHub token. Switched to your shared pass."), 1200);
    } catch (e) { /* keep the pass we have */ }
  }
  function enter() {
    const f = $("#flaps");
    $("#gate").hidden = true; $("#app").hidden = false;
    if (!reduce) { f.classList.add("open"); setTimeout(() => f.classList.remove("open"), 900); }
    boot();
  }
  async function lock() {
    // save a change made in the last moments before locking instead of dropping it
    if (S.token && S.data && (S.dirty || S.saving)) {
      clearTimeout(saveT); syncPill("saving");
      try { for (let i = 0; S.saving && i < 50; i++) await new Promise(r => setTimeout(r, 200)); if (S.dirty) await push(); } catch (e) { /* lock anyway */ }
    }
    S.dirty = false; S.token = S.key = S.data = null; location.replace("/hq/");
  }

  /* -------------------------------------------------------------- boot/app */
  let booted = false;
  async function boot() {
    if (!booted) { wire(); booted = true; const sp = $("#sync"); if (sp) sp.addEventListener("click", () => { if (S.readonly) showReadonly(); }); }
    if (S.data) render(); else syncPill("off");
    try {
      const got = await pull();
      if (got) { S.data = S.dirty ? merge(S.data, got.data) : got.data; S.sha = got.sha; }
      S.lastSync = now(); cache(); syncPill("ok"); render();
      if (S.dirty) save(); // changes made last time that GitHub never took: send them now
    } catch (e) {
      // Say plainly that what's on screen is this device's old copy, not the repo.
      const when = S.data && S.data.updated ? " (saved " + String(S.data.updated).slice(0, 16).replace("T", " ") + ")" : "";
      syncPill("bad", e.message); toast(`Couldn't read HQ from GitHub: ${e.message}. You're seeing this device's copy${when}.`, true);
    }
    loadGitHub();
    setInterval(poll, 90000);
    setInterval(loadGitHub, 120000);
    setInterval(tick, 1000);
    tick();
  }
  async function poll() {
    if (!S.token || S.saving || (S.dirty && !S.readonly)) return;
    try { const got = await pull(); if (got && got.sha !== S.sha) { S.data = S.dirty ? merge(S.data, got.data) : got.data; S.sha = got.sha; cache(); render(); toast("Updated from your repo"); } S.lastSync = now(); syncPill("ok"); } catch (e) { syncPill("bad", e.message); }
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
      // kumo's open PRs straight from GitHub, so HQ never waits for an agent to report them.
      // null = the token can't read kumo: fall back to what the agents wrote into hq.json.
      const kr = await gh("/repos/knowyouareloved/kumo/pulls?state=open&per_page=30");
      S.kumo = kr.ok ? (await kr.json()).map(p => ({ n: p.number, title: p.title, url: p.html_url, at: Date.parse(p.created_at), ref: (p.head && p.head.ref) || "" })) : null;
      const runs = await Promise.all(REPOS.map(r => gh(`/repos/knowyouareloved/${r}/actions/runs?per_page=6`).then(x => x.ok ? x.json() : { workflow_runs: [] }).then(j => (j.workflow_runs || []).map(w => ({ repo: r, name: w.name, status: w.status, concl: w.conclusion, at: Date.parse(w.run_started_at || w.created_at), url: w.html_url, event: w.event })))));
      S.runs = runs.flat().sort((a, b) => b.at - a.at).slice(0, 8);
      render();
    } catch (e) { /* offline: keep what we have */ }
  }

  /* -------------------------------------------------------------- derived */
  const D = () => S.data || {};
  // review / mock / practice quizzes and class participation never "need" Hiro
  const UNGRADED = /\b(mock|review quiz|practice|sample|simulacro|participation|attendance)\b/i;
  const counts = d => d.kind !== "ungraded" && d.kind !== "info" && !((!d.kind || d.kind === "assignment") && UNGRADED.test(d.title || ""));
  const upcoming = () => (D().deadlines || []).filter(d => !d.done && counts(d)).map(d => Object.assign({ t: Date.parse(d.at) }, d)).filter(d => d.t > now() - 12 * 36e5).sort((a, b) => a.t - b.t);
  function nextRun(a) {
    if (a.kind === "once") { const t = Date.parse(a.at); return t > now() ? t : null; }
    const c = a.cron; if (!c || !Array.isArray(c.days)) return null;   // on-call agents (e.g. the kumo lead) have no schedule
    const base = new Date();
    for (let k = 0; k < 8; k++) {
      const d = new Date(base.getTime() + k * 864e5);
      const [y, mo, dd] = ymd(d).split("-").map(Number);
      const wd = new Date(Date.UTC(y, mo - 1, dd)).getUTCDay();
      if (!c.days.includes(wd)) continue;
      const ts = [[c.h, c.m]].concat((Array.isArray(c.also) ? c.also : []).map(x => String(x).split(":").map(Number)).filter(x => x.length === 2 && !isNaN(x[0]) && !isNaN(x[1])))
        .map(([h, m]) => zoned(y, mo, dd, h, m, c.tz || TZ)).filter(t => t > now());
      if (ts.length) return Math.min(...ts);
    }
    return null;
  }
  // scheduled times of a cron agent between two instants (motion #1: missed-run check)
  function runsBetween(c, from, to) {
    const out = [];
    for (let t = from - 864e5; t <= to + 864e5; t += 864e5) {
      const [y, mo, dd] = ymd(new Date(t)).split("-").map(Number);
      if (!c.days.includes(new Date(Date.UTC(y, mo - 1, dd)).getUTCDay())) continue;
      [[c.h, c.m]].concat((Array.isArray(c.also) ? c.also : []).map(x => String(x).split(":").map(Number)).filter(x => x.length === 2 && !isNaN(x[0]) && !isNaN(x[1])))
        .forEach(([h, m]) => { const r = zoned(y, mo, dd, h, m, c.tz || TZ); if (r > from && r <= to && !out.includes(r)) out.push(r); });
    }
    return out.sort((a, b) => a - b);
  }
  // "late": the last run ended in an error, or a scheduled run is more than 2 h overdue since last.at.
  // Agents that never ran, one-off and on-call agents are skipped. Returns the time it became late, or 0.
  const GRACE = 2 * 36e5;
  // kumo streams report through PRs, filed once a day by the kumo lead (motion #35): 24 h grace
  const graceOf = a => /^a_kumo_[a-e]$/.test(a.id) ? 24 * 36e5 : a.id === "a_bb" ? 9 * 36e5 : GRACE;
  function lateSince(a) {
    if (!a || a.kind === "once" || !a.cron || !Array.isArray(a.cron.days) || !a.last) return 0;
    const at = Date.parse(a.last.at); if (isNaN(at)) return 0;
    if (a.last.status === "error") return at;
    const g = graceOf(a), due = runsBetween(a.cron, at + 15 * 6e4, now() - g)[0];   // 15 min slack for a run that logs in before its slot
    return due ? due + g : 0;
  }
  const savedRows = () => (D().saved || []).map(s => s.id === "s_kaze" && S.kaze ? Object.assign({}, s, { count: S.kaze.done.size }) : s);
  const savedMin = () => savedRows().reduce((a, s) => a + (+s.count || 0) * (+s.perMin || 0), 0);
  const KAZE0 = zoned(2026, 12, 6, 0, 0, TZ);
  const kazeToday = () => Math.floor((now() - KAZE0) / 864e5) + 1;

  /* --------------------------------------------------------------- render */
  function render() {
    if (!S.data) return;
    renderHello(); renderKPIs(); renderDepartures(); renderNeeds(); renderTodayClasses(); renderAgenda7(); renderTodos();
    renderPipeline(); renderStudy(); renderSchool(); renderCalendar(); renderAgents(); renderSaved(); renderKaze(); renderMotions(); renderMail();
    if (HQB) HQB.refresh();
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
    $("#kSaved").textContent = `${Math.round(h).toLocaleString("en")} h`;
    const P = D().pipeline || [];
    const iv = P.filter(p => p.stage === "interview").length, pr = P.filter(p => p.stage === "progress").length;
    $("#kLive").textContent = iv + pr;
    $("#kLiveSub").textContent = `${iv} at interview · ${pr} in progress · ${P.length} contacted`;
    const wk = events().filter(e => !e.done && counts(e) && e.t > now() && e.t - now() < 7 * 864e5);
    const nAss = wk.filter(e => e.kind === "assignment").length, nEx = wk.filter(e => e.kind === "exam").length;
    $("#kWeek").textContent = wk.length;
    $("#kWeekSub").textContent = wk.length ? `${nAss} assignment${nAss === 1 ? "" : "s"} · ${nEx} exam${nEx === 1 ? "" : "s"} · ${wk.length - nAss - nEx} other` : "a quiet week";
    const kd = S.kaze ? S.kaze.max : 0;
    $("#kKaze").textContent = `day ${kd}/60`;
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
    const tb = $("#depBody"); if (!tb) return;
    tb.innerHTML = rows.length ? rows.map(d => `<tr class="row" data-dep="${esc(d.id)}" tabindex="0" title="${esc(d.note || "")}">
      <td>${flaps(whenLabel(d), "", PHONE() ? 8 : 12)}</td><td>${flaps(d.title, "dest", PHONE() ? 9 : innerWidth < 1280 ? 11 : innerWidth < 1640 ? 14 : 20)}</td><td><span class="kind ${esc(d.kind)}">${esc(d.kind)}</span></td>
      <td class="mono" style="color:#f2d48c;white-space:nowrap" data-cd="${d.t}">${dur(d.t - now(), true)}</td><td>${status(d.t)}</td></tr>`).join("")
      : `<tr><td colspan="5" class="empty">Nothing on the board. Add an exam or interview.</td></tr>`;
    animateFlaps(tb);
  }

  /* needs you: only necessities, collapsible */
  const NKEY = "hq.needs.open";
  function needsItems() {
    const out = [], today = ymd(new Date()), n = now(), D7 = 7 * 864e5, D14 = 14 * 864e5;
    (D().deadlines || []).filter(d => !d.done && counts(d)).map(d => Object.assign({ t: Date.parse(d.at) }, d)).filter(d => !isNaN(d.t)).forEach(d => {
      const exam = d.kind === "exam", left = d.t - n;
      const show = exam ? (left > -3 * 36e5 && left < D14) : (left < D7 && left > -D7);
      if (!show) return;
      const when = left < 0 ? `overdue · was due ${fmt(new Date(d.t), { weekday: "short", day: "numeric", month: "short" })}` : `${d.kind} · in ${dur(left)}`;
      out.push({ t: d.t, title: d.title, sub: [when, d.course].filter(Boolean).join(" · "), act: () => editDeadline(d.id), tick: () => { const x = (D().deadlines || []).find(z => z.id === d.id); if (!x) return; Object.assign(x, { done: true, doneAt: iso(), doneBy: "hiro", updated: iso() }); toast("Ticked off. お疲れさま。"); save(); } });
    });
    (D().todos || []).filter(t => !t.done && t.due && t.due <= today).forEach(t => out.push({ t: Date.parse(t.due + "T09:00:00"), title: t.text || t.title, sub: t.due < today ? "to-do · overdue since " + t.due : "to-do · due today", act: () => editTodo(t.id), tick: () => { t.done = true; t.updated = iso(); toast("Done. お疲れさま。"); save(); } }));
    (S.prs || []).forEach(p => out.push({ t: n, title: `Review kaze PR #${p.n}`, sub: p.title, href: p.url }));
    const kumoVerdict = url => { const rv = (D().reviews || []).filter(r => r && r.pr === url).sort((x, y) => (Date.parse(y.at) || 0) - (Date.parse(x.at) || 0))[0]; return rv ? (rv.verdict === "approve" ? "review desk: ✓ looks good" : "review desk: changes asked") : ""; };
    if (Array.isArray(S.kumo)) S.kumo.forEach(p => {
      const st = /^[a-e]\//.test(p.ref) ? p.ref[0] : "", ag = (D().agents || []).find(a => a && a.id === (st ? "a_kumo_" + st : "a_kumo_lead"));
      out.push({ t: p.at || n, title: `Review kumo PR #${p.n}`, sub: [ag ? ag.name : "kumo", kumoVerdict(p.url) || p.title].filter(Boolean).join(" · "), href: p.url });
    });
    else (D().agents || []).filter(a => a && a.office === "kumo" && a.last && /^https:\/\/github\.com\/knowyouareloved\/kumo\/pull\/\d+$/.test(a.last.pr || "")).forEach(a => {
      const rv = (D().reviews || []).filter(r => r && r.pr === a.last.pr).sort((x, y) => (Date.parse(y.at) || 0) - (Date.parse(x.at) || 0))[0];
      const verdict = rv ? (rv.verdict === "approve" ? "review desk: ✓ looks good" : "review desk: changes asked") : "";
      out.push({ t: Date.parse(a.last.at) || n, title: `Review kumo PR #${a.last.pr.split("/").pop()}`, sub: [a.name, verdict || a.last.summary].filter(Boolean).join(" · "), href: a.last.pr });
    });
    (D().motions || []).filter(m => m && m.status === "awaiting-chair").forEach(m => { const tl = m.tally || {}; out.push({ t: Date.parse(m.at) || n, title: `Motion #${m.no || "?"}: ${m.title || "from the lab"}`, sub: [`lab · passed ${tl.yes || 0}–${tl.no || 0}`, m.area, m.effort ? "effort " + m.effort : ""].filter(Boolean).join(" · "), act: () => openMotion(m.id) }); });
    const late = (D().agents || []).filter(a => { const l = lateSince(a); return l && n - l > 864e5; });
    if (late.length) out.push({ t: Math.min(...late.map(lateSince)), title: late.length === 1 ? `${late[0].name} is late` : `${late.length} agents are late`, sub: late.map(a => a.name).join(", ") + " · no run for over a day, or the last one failed", act: () => { location.hash = "#/agents"; } });
    (D().pipeline || []).filter(p => (p.stage === "progress" || p.stage === "interview") && /draft|send|book|follow up|write|submit/i.test(p.next || "") && !/\b(wait|waiting|submitted|applied)\b/i.test(p.next || "") && !out.some(o => norm(o.title).includes(norm(p.firm)))).slice(0, 3)
      .forEach(p => out.push({ t: n, title: p.firm, sub: p.next, act: () => editFirm(p.id) }));
    return out.sort((a, b) => a.t - b.t);
  }
  function needsOpen(nItems) { let v = null; try { v = localStorage.getItem(NKEY); } catch (e) { } return nItems ? v !== "0" : false; }
  function renderNeeds() {
    const out = needsItems(), box = $("#needs"), btn = $("#needsToggle");
    if (!box) return;
    const open = needsOpen(out.length);
    if (btn) {
      btn.innerHTML = out.length ? `Needs you <span class="needs__n">· ${out.length}</span><span class="chev" aria-hidden="true">›</span>` : `Nothing needs you right now.`;
      btn.setAttribute("aria-expanded", String(open)); btn.disabled = !out.length; btn.classList.toggle("is-calm", !out.length);
    }
    box.hidden = !open;
    box.innerHTML = out.slice(0, 8).map((n, i) => n.href
      ? `<a class="need" href="${esc(n.href)}" target="_blank" rel="noopener noreferrer"><span class="need__tick need__tick--none" aria-hidden="true"></span><span><b>${esc(n.title)}</b><small>${esc(n.sub)}</small></span><span class="go">↗</span></a>`
      : `<div class="need" data-need="${i}">${n.tick ? `<button class="need__tick" type="button" data-tick="${i}" aria-label="Tick off ${esc(n.title)}"></button>` : `<span class="need__tick need__tick--none" aria-hidden="true"></span>`}<button class="need__open" type="button" data-open="${i}"><b>${esc(n.title)}</b><small>${esc(n.sub)}</small></button><span class="go" aria-hidden="true">›</span></div>`).join("")
      + (out.length > 8 ? `<a class="need need--more" href="#/calendar"><span><small>+${out.length - 8} more in the calendar</small></span></a>` : "");
    $$("[data-open]", box).forEach(b => b.addEventListener("click", () => out[+b.dataset.open].act()));
    $$("[data-tick]", box).forEach(b => b.addEventListener("click", e => { e.stopPropagation(); b.classList.add("on"); setTimeout(() => out[+b.dataset.tick].tick(), 180); }));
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

  /* exams */
  function courses() { return [...new Set([...courseList().map(c => c.name), ...(D().deadlines || []).filter(d => d.kind === "exam" && !d.course).map(d => d.title.replace(/ (final|midterm|exam).*$/i, ""))])]; }
  function renderStudy() {
    const T = termsInfo(), cur = currentTerm(T);
    const ex = (D().deadlines || []).filter(d => d.kind === "exam" && !d.done).map(d => Object.assign({ t: Date.parse(d.at) }, d)).filter(d => d.t > now() - 864e5 && (!cur || deadlineTerm(d, T) === cur.key)).sort((a, b) => a.t - b.t);
    $("#exams").innerHTML = ex.slice(0, 6).map(d => `<div class="exam" data-dep="${esc(d.id)}" tabindex="0"><span><b>${esc(d.title)}</b><br><small class="dim">${esc(fmt(new Date(d.t), { weekday: "long", day: "numeric", month: "long" }))}${d.allDay ? " · time not set" : " · " + fmt(new Date(d.t), { hour: "2-digit", minute: "2-digit" })}</small></span><span class="cd" data-cd="${d.t}">${dur(d.t - now())}</span></div>`).join("") || `<div class="empty">No exams left this term.</div>`;
    $$("#exams [data-dep]").forEach(el => el.addEventListener("click", () => editDeadline(el.dataset.dep)));
  }

  /* agents */
  function renderAgents() {
    const A0 = D().agents || [];
    const isCap = a => a.rank === "standing" || a.reportsTo === "chair";
    const groups = [["Standing Committee", "常委", A0.filter(isCap)], ["Departments", "部门", A0.filter(a => !isCap(a))]].filter(g => g[2].length);
    const card = a => {
      const t = nextRun(a);
      const onCall = a.kind === "oncall";
      const period = a.kind === "once" || !(a.cron && Array.isArray(a.cron.days)) ? 7 * 864e5 : (a.cron.days.length === 7 ? 864e5 : 7 * 864e5);
      const pct = t ? Math.max(2, 100 - (t - now()) / period * 100) : onCall ? 0 : 100;
      const late = lateSince(a), why = !late ? "" : a.last.status === "error" ? "the last run ended in an error" : "missed a scheduled run · last report " + ago(Date.parse(a.last.at));
      return `<div class="agent"><div class="agent__top"><i class="dot ${t ? "idle" : "info"}"></i><b>${esc(a.name)}</b>${late ? `<small class="chip" title="${esc(why)}">late</small>` : ""}</div>${a.title ? `<small class="agent__title">${esc(a.title)}${a.titleZh ? " · " + esc(a.titleZh) : ""}</small>` : ""}
        <div class="nextrun" data-cd="${t || ""}">${t ? dur(t - now()) : onCall ? "on call" : "done"}<small>${t ? "until next run · " + esc(fmt(new Date(t), { weekday: "short", hour: "2-digit", minute: "2-digit" })) : onCall ? "works when Hiro opens the chat" : ""}</small></div>
        <div class="bar"><i style="width:${pct}%"></i></div><p>${esc(a.what)}</p></div>`;
    };
    $("#agents").innerHTML = groups.map(([en, zh, list]) => `<h3 class="agroup">${esc(en)} <span class="dim">${esc(zh)} · ${list.length}</span></h3>` + list.map(card).join("")).join("") || `<div class="empty">No agents yet.</div>`;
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
    const P = S.prs, ka = (D().agents || []).find(a => a.id === "a_kaze"), next = ka && nextRun(ka);
    $("#prs").innerHTML = P == null ? `<div class="empty">Loading pull requests…</div>` : P.length
      ? P.map(p => `<a class="need" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer"><span class="need__ic">風</span><span><b>PR #${p.n} · ${esc(p.title)}</b><small>opened ${ago(p.at)} · review it and merge (your 20 minutes)</small></span><span class="go">↗</span></a>`).join("")
      : `<div class="empty">No pull requests waiting.${next ? " Next build at " + esc(fmt(new Date(next), { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })) + "." : ""}</div>`;
  }

  /* ======================================================= dates + events */
  const KCOL = { exam: "#ff8a7a", assignment: "#ffc766", interview: "#7be3ad", deadline: "#f2b36b", kaze: "#c4a4e4", followup: "#8fb6ff", class: "#9aa3b5" };
  const KLABEL = { exam: "Exams", assignment: "Assignments", interview: "Interviews", deadline: "Deadlines", kaze: "kaze", followup: "Follow-ups", class: "Classes" };
  const MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const parseYmd = k => k.split("-").map(Number);
  const addDays = (k, n) => { const [y, m, d] = parseYmd(k); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
  const wday = k => { const [y, m, d] = parseYmd(k); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
  const mondayOf = k => addDays(k, -((wday(k) + 6) % 7));
  const dayLabel = (k, o) => { const [y, m, d] = parseYmd(k); return new Intl.DateTimeFormat("en-GB", Object.assign({ timeZone: "UTC" }, o)).format(new Date(Date.UTC(y, m - 1, d, 12))); };
  const todayK = () => ymd(new Date());
  const hm = s => { const [h, m] = String(s || "0:0").split(":").map(Number); return (h || 0) * 60 + (m || 0); };
  const norm = s => String(s || "").trim().toLowerCase();
  function meta(course) {
    if (!course) return null; const n = norm(course);
    return (D().courseMeta || []).find(c => norm(c.name) === n || (c.code && norm(c.code) === n)) || null;
  }
  const colorOf = (kind, course) => (meta(course) && meta(course).color) || KCOL[kind] || KCOL.deadline;
  const sameCourse = (a, b) => !!a && !!b && (norm(a) === norm(b) || (meta(a) && meta(a) === meta(b)));
  function events() {
    return (D().deadlines || []).map(d => { const t = Date.parse(d.at); return Object.assign({}, d, { t, day: ymd(new Date(t)), c: colorOf(d.kind, d.course) }); }).filter(e => !isNaN(e.t));
  }
  function classesOn(k) {
    const w = wday(k);
    return (D().classes || []).filter(c => +c.day === w && (!c.from || c.from <= k) && (!c.to || c.to >= k)).map(c => {
      const [y, m, d] = parseYmd(k), [sh, sm] = String(c.start).split(":").map(Number), [eh, em] = String(c.end).split(":").map(Number);
      return Object.assign({}, c, { kind: "class", day: k, t: zoned(y, m, d, sh, sm, TZ), tEnd: zoned(y, m, d, eh, em, TZ), title: c.course, c: colorOf("class", c.course) });
    }).sort((a, b) => a.t - b.t);
  }
  function courseList() {
    const seen = new Map(), add = (name, extra) => { if (!name) return; const k = norm(name); if (!seen.has(k)) seen.set(k, Object.assign({ name }, extra || {})); else Object.assign(seen.get(k), extra || {}); };
    (D().courseMeta || []).forEach(c => add(c.name, c));
    (D().courses || []).forEach(n => add(n));
    (D().classes || []).forEach(c => add(c.course));
    (D().deadlines || []).filter(d => d.course).forEach(d => add(d.course));
    return [...seen.values()];
  }
  const evAttrs = e => `style="--c:${esc(e.c)}"`;
  const timeOf = e => e.allDay ? "all day" : fmt(new Date(e.t), { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

  /* ============================================================= today */
  function renderTodayClasses() {
    const k = todayK(), L = classesOn(k), box = $("#todayClasses");
    if (!L.length) {
      let nxt = null; for (let i = 1; i <= 120 && !nxt; i++) { const c = classesOn(addDays(k, i)); if (c.length) nxt = c[0]; }
      box.innerHTML = `<div class="empty">No classes today.${nxt ? ` Next: <b>${esc(nxt.course)}</b>, ${esc(dayLabel(nxt.day, { weekday: "short", day: "numeric", month: "short" }))} at ${esc(nxt.start)}.` : (D().classes || []).length ? "" : " Your timetable appears here once it's added from Blackboard."}</div>`;
      return;
    }
    box.innerHTML = L.map(c => `<div class="tclass ${now() >= c.t && now() < c.tEnd ? "now" : now() >= c.tEnd ? "past" : ""}" style="--c:${esc(c.c)}">
      <div class="tm">${esc(c.start)}<small>${esc(c.end)}</small></div><i></i><div><b>${esc(c.course)}</b><small>${esc(c.room || "")}</small></div></div>`).join("");
  }
  function renderAgenda7() {
    if (!$("#agenda7")) return;
    const k0 = todayK(), E = events().filter(e => !e.done);
    $("#agenda7").innerHTML = [...Array(7)].map((_, i) => {
      const k = addDays(k0, i), ev = E.filter(e => e.day === k).sort((a, b) => a.t - b.t), cl = classesOn(k).length;
      return `<div class="a7 ${i === 0 ? "today" : ""}" data-day="${k}" tabindex="0"><h4>${i === 0 ? "Today" : esc(dayLabel(k, { weekday: "short" }))}<b>${+k.slice(8)}</b></h4>
        ${ev.slice(0, 3).map(e => `<span class="ev" ${evAttrs(e)} title="${esc(e.title)}">${esc(e.title)}</span>`).join("")}${ev.length > 3 ? `<span class="more">+${ev.length - 3} more</span>` : ""}
        ${cl ? `<span class="cls">${cl} class${cl > 1 ? "es" : ""}</span>` : ""}</div>`;
    }).join("");
    $$("#agenda7 [data-day]").forEach(el => { const go = () => { CAL.sel = el.dataset.day; CAL.cursor = el.dataset.day.slice(0, 8) + "01"; location.hash = "#/calendar"; }; el.addEventListener("click", go); el.addEventListener("keydown", e => { if (e.key === "Enter") go(); }); });
  }

  /* ========================================================== calendar */
  const CAL = { view: "month", cursor: null, sel: null, kinds: new Set(Object.keys(KCOL)), courses: null };
  function calVisible(e) {
    if (!CAL.kinds.has(e.kind in KCOL ? e.kind : "deadline")) return false;
    if (CAL.courses && !(e.course ? [...CAL.courses].some(c => sameCourse(c, e.course)) : CAL.courses.has("__none"))) return false;
    return true;
  }
  function calRange() {
    if (CAL.view === "month") { const [y, m] = parseYmd(CAL.cursor), n = new Date(Date.UTC(y, m, 0)).getUTCDate(); return [...Array(n)].map((_, i) => addDays(CAL.cursor, i)); }
    if (CAL.view === "week") { const ws = mondayOf(CAL.sel || CAL.cursor); return [...Array(7)].map((_, i) => addDays(ws, i)); }
    const k0 = CAL.sel || todayK(); return [...Array(60)].map((_, i) => addDays(k0, i));
  }
  function calCourses() {
    const days = calRange(), set = new Set(days), names = [];
    days.forEach(k => classesOn(k).forEach(c => names.push(c.course)));
    events().forEach(e => { if (e.course && set.has(e.day)) names.push(e.course); });
    const cl = courseList().filter(c => names.some(n => sameCourse(n, c.name)));
    if (CAL.courses) {
      const keep = new Set([...CAL.courses].filter(n => n === "__none" || cl.some(c => c.name === n)));
      CAL.courses = !cl.some(c => keep.has(c.name)) || cl.every(c => keep.has(c.name)) ? null : keep;
    }
    return cl;
  }
  function renderCalendar() {
    if (!CAL.cursor) { CAL.cursor = todayK().slice(0, 8) + "01"; CAL.sel = todayK(); }
    // filters: only courses that have classes or deadlines in the range on screen
    const cl = calCourses();
    $("#calFilters").innerHTML = Object.keys(KCOL).map(k => `<button type="button" data-kf="${k}" aria-pressed="${CAL.kinds.has(k)}"><span class="kdot" style="--c:${KCOL[k]}"></span>${KLABEL[k]}</button>`).join("")
      + (cl.length ? `<span class="sep"></span>` + cl.map(c => `<button type="button" data-cf="${esc(c.name)}" aria-pressed="${!CAL.courses || CAL.courses.has(c.name)}"><span class="kdot" style="--c:${esc(c.color || KCOL.class)}"></span>${esc(c.code || c.name)}</button>`).join("") : "");
    $$("#calFilters [data-kf]").forEach(b => b.addEventListener("click", () => { const k = b.dataset.kf; CAL.kinds.has(k) ? CAL.kinds.delete(k) : CAL.kinds.add(k); renderCalendar(); }));
    $$("#calFilters [data-cf]").forEach(b => b.addEventListener("click", () => {
      const n = b.dataset.cf; if (!CAL.courses) CAL.courses = new Set([...cl.map(c => c.name), "__none"]);
      CAL.courses.has(n) ? CAL.courses.delete(n) : CAL.courses.add(n);
      if (cl.every(c => CAL.courses.has(c.name))) CAL.courses = null; renderCalendar();
    }));
    $$(".seg [data-cv]").forEach(b => b.setAttribute("aria-pressed", b.dataset.cv === CAL.view));
    const E = events().filter(calVisible);
    const main = $("#calMain");
    if (CAL.view === "month") {
      const [y, m] = parseYmd(CAL.cursor); $("#calTitle").textContent = `${MON[m - 1]} ${y}`;
      const start = mondayOf(CAL.cursor), nDays = (wday(CAL.cursor) + 6) % 7 + new Date(Date.UTC(y, m, 0)).getUTCDate() > 35 ? 42 : 35;
      const showCls = CAL.kinds.has("class"), tk = todayK();
      let html = `<div class="mgrid">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(d => `<div class="dow">${d}</div>`).join("")}`;
      for (let i = 0; i < nDays; i++) {
        const k = addDays(start, i), ev = E.filter(e => e.day === k).sort((a, b) => (b.allDay - a.allDay) || a.t - b.t);
        const cls = showCls ? classesOn(k).filter(c => !CAL.courses || [...CAL.courses].some(x => sameCourse(x, c.course))) : [];
        html += `<div class="mcell ${k.slice(0, 7) !== CAL.cursor.slice(0, 7) ? "out" : ""} ${k === tk ? "today" : ""} ${k === CAL.sel ? "sel" : ""}" data-day="${k}" tabindex="0" aria-label="${esc(dayLabel(k, { weekday: "long", day: "numeric", month: "long" }))}, ${ev.length} items">
          <div class="n"><b>${+k.slice(8)}</b><span class="marks">${cls.slice(0, 4).map(c => `<i style="--c:${esc(c.c)}"></i>`).join("")}</span></div>
          ${ev.slice(0, 3).map(e => `<span class="chipc ${e.done ? "done" : ""}" ${evAttrs(e)} title="${esc(timeOf(e) + " · " + e.title)}">${e.allDay ? "" : esc(timeOf(e)) + " "}${esc(e.title)}</span>`).join("")}
          ${ev.length > 3 ? `<span class="more">+${ev.length - 3} more</span>` : ""}
          <span class="dots">${ev.slice(0, 5).map(e => `<i style="--c:${esc(e.c)}"></i>`).join("")}</span></div>`;
      }
      main.innerHTML = html + "</div>";
      $$(".mcell", main).forEach(c => { const pick = () => { CAL.sel = c.dataset.day; renderCalendar(); }; c.addEventListener("click", pick); c.addEventListener("keydown", e => { if (e.key === "Enter") pick(); }); });
    } else if (CAL.view === "week") {
      const ws = mondayOf(CAL.sel || CAL.cursor), we = addDays(ws, 6);
      $("#calTitle").textContent = `${+ws.slice(8)} ${dayLabel(ws, { month: "short" })} – ${+we.slice(8)} ${dayLabel(we, { month: "short" })}`;
      const days = [...Array(7)].map((_, i) => addDays(ws, i));
      const dayCls = days.map(k => CAL.kinds.has("class") ? classesOn(k).filter(c => !CAL.courses || [...CAL.courses].some(x => sameCourse(x, c.course))) : []);
      const dayEv = days.map(k => E.filter(e => e.day === k));
      const mins = [...dayCls.flat().map(c => hm(c.start)), ...dayEv.flat().filter(e => !e.allDay).map(e => hm(timeOf(e)))];
      const maxs = [...dayCls.flat().map(c => hm(c.end)), ...dayEv.flat().filter(e => !e.allDay).map(e => hm(timeOf(e)) + 45)];
      const H0 = Math.min(8, ...mins.map(x => Math.floor(x / 60))), H1 = Math.max(20, ...maxs.map(x => Math.ceil(x / 60))), PX = 44, tk = todayK();
      const pos = (a, b) => `top:${(a - H0 * 60) / 60 * PX}px;height:${Math.max(22, (b - a) / 60 * PX - 2)}px`;
      let html = `<div class="wkscroll"><div class="wk"><div class="hd"></div>${days.map(k => `<div class="hd ${k === tk ? "today" : ""}">${esc(dayLabel(k, { weekday: "short" }))}<b>${+k.slice(8)}</b></div>`).join("")}`;
      html += `<div></div><div class="allday">${days.map((k, i) => `<div>${dayEv[i].filter(e => e.allDay).map(e => `<span class="chipc" ${evAttrs(e)} data-ev="${esc(e.id)}">${esc(e.title)}</span>`).join("")}</div>`).join("")}</div>`;
      html += `<div class="hours">${[...Array(H1 - H0)].map((_, i) => `<div>${String(H0 + i).padStart(2, "0")}:00</div>`).join("")}</div>`;
      html += days.map((k, i) => `<div class="col7" style="height:${(H1 - H0) * PX}px">${dayCls[i].map(c => `<div class="blk" style="--c:${esc(c.c)};${pos(hm(c.start), hm(c.end))}"><b>${esc(c.course)}</b><small>${esc(c.start)}–${esc(c.end)}${c.room ? " · " + esc(c.room) : ""}</small></div>`).join("")}
        ${dayEv[i].filter(e => !e.allDay).map(e => { const a = hm(timeOf(e)); return `<div class="blk" data-ev="${esc(e.id)}" style="--c:${esc(e.c)};${pos(a, a + 45)}"><b>${esc(e.title)}</b><small>${esc(timeOf(e))}</small></div>`; }).join("")}
        ${k === tk ? (() => { const n = hm(fmt(new Date(), { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })); return n >= H0 * 60 && n <= H1 * 60 ? `<div class="nowline" style="top:${(n - H0 * 60) / 60 * PX}px"></div>` : ""; })() : ""}</div>`).join("");
      main.innerHTML = html + "</div></div>";
    } else {
      const k0 = CAL.sel || todayK(), tk = todayK();
      $("#calTitle").textContent = `From ${dayLabel(k0, { day: "numeric", month: "short" })}`;
      let html = "", shown = 0;
      for (let i = 0; i < 60 && shown < 40; i++) {
        const k = addDays(k0, i), ev = E.filter(e => e.day === k).sort((a, b) => (b.allDay - a.allDay) || a.t - b.t);
        const cls = CAL.kinds.has("class") ? classesOn(k).filter(c => !CAL.courses || [...CAL.courses].some(x => sameCourse(x, c.course))) : [];
        if (!ev.length && !cls.length) continue; shown++;
        const rows = [...cls.map(c => ({ c: c.c, tm: c.start, title: c.course, sub: `${c.start}–${c.end}${c.room ? " · " + c.room : ""}`, kind: "class" })),
          ...ev.map(e => ({ c: e.c, tm: e.allDay ? "all day" : timeOf(e), title: e.title, sub: [e.course, e.weight, e.note].filter(Boolean).join(" · "), kind: e.kind, id: e.id, link: e.link }))].sort((a, b) => String(a.tm).localeCompare(String(b.tm)));
        html += `<div class="agday ${k === tk ? "today" : ""}"><h4><b>${+k.slice(8)}</b>${esc(dayLabel(k, { weekday: "long" }))} · ${esc(dayLabel(k, { month: "long" }))}</h4>${rows.map(r => `<div class="agrow" ${r.id ? `data-ev="${esc(r.id)}"` : ""} style="--c:${esc(r.c)}"><span class="tm">${esc(r.tm)}</span><i></i><span><b>${esc(r.title)}</b>${r.sub ? `<small>${esc(r.sub)}</small>` : ""}</span><span class="kind ${esc(r.kind)}">${esc(r.kind)}</span></div>`).join("")}</div>`;
      }
      main.innerHTML = `<div class="agl">${html || '<div class="empty">Nothing in the next 60 days with these filters.</div>'}</div>`;
    }
    $$("[data-ev]", main).forEach(el => el.addEventListener("click", ev => { ev.stopPropagation(); editDeadline(el.dataset.ev); }));
    renderCalSide(E);
  }
  function renderCalSide(E) {
    const k = CAL.sel || todayK(), ev = E.filter(e => e.day === k).sort((a, b) => (b.allDay - a.allDay) || a.t - b.t);
    const cls = CAL.kinds.has("class") ? classesOn(k) : [];
    $("#calSide").innerHTML = `<h3>${esc(dayLabel(k, { weekday: "long", day: "numeric", month: "long" }))}</h3><div class="sub">${ev.length} item${ev.length === 1 ? "" : "s"}${cls.length ? ` · ${cls.length} class${cls.length > 1 ? "es" : ""}` : ""}</div>
      ${cls.map(c => `<div class="sitem" style="--c:${esc(c.c)}"><i></i><span><b>${esc(c.course)}</b><small>${esc(c.start)}–${esc(c.end)}${c.room ? " · " + esc(c.room) : ""}</small></span></div>`).join("")}
      ${ev.map(e => `<div class="sitem" data-ev="${esc(e.id)}" style="--c:${esc(e.c)}" tabindex="0"><i></i><span><b>${esc(e.title)}</b><small>${esc(timeOf(e))} · ${esc(e.kind)}${e.course ? " · " + esc(e.course) : ""}${e.weight ? " · " + esc(e.weight) : ""}${e.note ? "<br>" + esc(e.note) : ""}${safeLink(e.link) ? `<br><a href="${esc(e.link)}" target="_blank" rel="noopener noreferrer">open ↗</a>` : ""}</small></span></div>`).join("")}
      ${!ev.length && !cls.length ? '<div class="empty">A free day.</div>' : ""}
      <button class="btn-hq btn-hq--ghost btn-hq--full" type="button" id="calAdd">+ add on this day</button>`;
    $$("#calSide [data-ev]").forEach(el => el.addEventListener("click", e => { if (e.target.tagName !== "A") editDeadline(el.dataset.ev); }));
    $("#calAdd").addEventListener("click", () => { const [y, m, d] = parseYmd(k); editDeadline(null, { at: new Date(zoned(y, m, d, 9, 0, TZ)).toISOString() }); });
  }
  const safeLink = u => /^https:\/\/[^\s"'<>]+$/i.test(String(u || "")) ? u : "";
  function calStep(dir) {
    if (CAL.view === "month") { const [y, m] = parseYmd(CAL.cursor); const d = new Date(Date.UTC(y, m - 1 + dir, 1)); CAL.cursor = d.toISOString().slice(0, 10); }
    else { const base = CAL.sel || CAL.cursor; CAL.sel = addDays(base, dir * (CAL.view === "week" ? 7 : 14)); CAL.cursor = CAL.sel.slice(0, 8) + "01"; }
    renderCalendar();
  }

  /* ============================================================ school */
  const TKEY = "hq.term";
  const termKey = t => String(t || "").split(" · ")[0].trim() || "Other";
  function termsInfo() {
    const M = D().courseMeta || [], byKey = new Map();
    M.forEach(c => { const k = termKey(c.term); if (!byKey.has(k)) byKey.set(k, { key: k, full: c.term || "", names: [] }); byKey.get(k).names.push(c.name); });
    if (courseList().some(c => !meta(c.name)) && !byKey.has("Other")) byKey.set("Other", { key: "Other", full: "", names: [] });
    const T = [...byKey.values()];
    T.forEach(t => {
      const mine = c => { const m = meta(c); return m ? termKey(m.term) === t.key : t.key === "Other"; };
      const ds = [...(D().classes || []).filter(c => mine(c.course)).flatMap(c => [c.from, c.to]), ...(D().deadlines || []).filter(d => d.kind === "exam" && d.course && mine(d.course)).map(d => ymd(new Date(Date.parse(d.at))))].filter(Boolean).sort();
      t.start = ds[0] || null; t.end = ds[ds.length - 1] || null; t.mine = mine;
    });
    return T.sort((a, b) => (a.start ? 0 : 1) - (b.start ? 0 : 1) || String(a.start).localeCompare(String(b.start)) || a.key.localeCompare(b.key));
  }
  function currentTerm(T) {
    let v = null; try { v = localStorage.getItem(TKEY); } catch (e) { }
    if (v && T.some(t => t.key === v)) return T.find(t => t.key === v);
    const tk = todayK(), dated = T.filter(t => t.start);
    return dated.find(t => t.end >= tk) || dated[dated.length - 1] || T[0] || null;
  }
  function deadlineTerm(e, T) {
    const m = e.course && meta(e.course); if (m) return termKey(m.term);
    const k = e.day || ymd(new Date(Date.parse(e.at))), dated = T.filter(t => t.start);
    const hit = dated.find(t => t.start <= k && t.end >= k) || dated.find(t => t.start > k) || dated[dated.length - 1];
    return hit ? hit.key : null;
  }
  function renderSchool() {
    const T = termsInfo(), cur = currentTerm(T), key = cur ? cur.key : null;
    $("#termSeg").innerHTML = T.length > 1 ? T.map(t => `<button type="button" data-term="${esc(t.key)}" aria-pressed="${t.key === key}">${esc(t.key)}</button>`).join("") : "";
    $$("#termSeg [data-term]").forEach(b => b.addEventListener("click", () => { try { localStorage.setItem(TKEY, b.dataset.term); } catch (e) { } renderSchool(); renderStudy(); }));
    const tkS = todayK();
    $("#termSpan").textContent = !cur || !cur.start ? "" : cur.end < tkS ? `ended ${dayLabel(cur.end, { day: "numeric", month: "short" })}` : cur.start <= tkS ? `ends ${dayLabel(cur.end, { day: "numeric", month: "short" })}` : `${dayLabel(cur.start, { day: "numeric", month: "short" })} – ${dayLabel(cur.end, { day: "numeric", month: "short" })}`;
    const inCourse = n => !cur || cur.mine(n);
    const E = events().filter(e => !e.done && e.t > now() && (!cur || deadlineTerm(e, T) === key)), cl = courseList().filter(c => inCourse(c.name));
    $("#termLabel").textContent = cur ? cur.full : "";
    $("#courses").innerHTML = cl.map(c => {
      const mine = E.filter(e => sameCourse(e.course, c.name)).sort((a, b) => a.t - b.t);
      const na = mine.find(e => e.kind === "assignment"), nx = mine.find(e => e.kind === "exam");
      const url = safeLink(c.url);
      return `<div class="course" data-course="${esc(c.name)}" style="--c:${esc(c.color || KCOL.class)}" tabindex="0">
        <div class="ctop"><span class="code">${esc([c.code, c.term].filter(Boolean).join(" · ") || "course")}</span><span class="count">${mine.length} upcoming</span></div>
        <h4>${esc(c.name)}</h4>
        <div class="row"><span>Next assignment</span><span>${na ? esc(na.title) + "<br><small class=\"dim\">" + esc(dayLabel(na.day, { day: "numeric", month: "short" })) + "</small>" : "—"}</span></div>
        <div class="row"><span>Next exam</span><span>${nx ? `<span class="cd" data-cd="${nx.t}">${dur(nx.t - now())}</span>` : "—"}</span></div>
        ${url ? `<a class="bb" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Blackboard ↗</a>` : ""}</div>`;
    }).join("") || `<div class="empty">Courses appear here once they're added from Blackboard.</div>`;
    $$("#courses [data-course]").forEach(el => el.addEventListener("click", e => {
      if (e.target.closest("a")) return;
      CAL.courses = new Set([el.dataset.course]); CAL.view = "agenda"; CAL.sel = todayK(); location.hash = "#/calendar";
    }));
    // timetable
    const C = (D().classes || []).filter(c => inCourse(c.course)), tk = todayK();
    let ref = tk, label = "This week";
    const wkA = mondayOf(tk), wkB = addDays(wkA, 6);
    if (!C.some(c => (!c.from || c.from <= wkB) && (!c.to || c.to >= wkA))) {
      const fut = C.filter(c => c.from && c.from > tk).map(c => c.from).sort()[0];
      const past = C.filter(c => c.to && c.to < tk).map(c => c.to).sort().pop();
      if (fut) { ref = fut; label = `Week of ${dayLabel(mondayOf(fut), { day: "numeric", month: "short" })} (term starts)`; }
      else if (past) { ref = past; label = `Last week of term (${dayLabel(mondayOf(past), { day: "numeric", month: "short" })})`; }
      else label = C.length ? "No classes this week" : "";
    }
    $("#ttLabel").textContent = label;
    const ws = mondayOf(ref), days = [0, 1, 2, 3, 4, 5].map(i => addDays(ws, i));
    const hasSat = C.some(c => +c.day === 6); const dd = hasSat ? days : days.slice(0, 5);
    const occ = dd.map(k => classesOn(k).filter(c => inCourse(c.course)));
    if (!occ.flat().length) { $("#timetable").innerHTML = `<div class="empty">Your weekly timetable appears here once classes are added from Blackboard.</div>`; }
    else {
      const H0 = Math.min(...occ.flat().map(c => Math.floor(hm(c.start) / 60))), H1 = Math.max(...occ.flat().map(c => Math.ceil(hm(c.end) / 60))), PX = 38;
      $("#timetable").innerHTML = `<div class="tt" style="--tdays:${dd.length}"><div class="hd"></div>${dd.map(k => `<div class="hd ${k === tk ? "today" : ""}">${esc(dayLabel(k, { weekday: "short" }))}</div>`).join("")}
        <div class="hours">${[...Array(H1 - H0)].map((_, i) => `<div>${String(H0 + i).padStart(2, "0")}</div>`).join("")}</div>
        ${occ.map(L => `<div class="col7" style="height:${(H1 - H0) * PX}px">${L.map(c => `<div class="blk" style="--c:${esc(c.c)};top:${(hm(c.start) - H0 * 60) / 60 * PX}px;height:${Math.max(20, (hm(c.end) - hm(c.start)) / 60 * PX - 2)}px" title="${esc(c.course + " " + c.start + "–" + c.end)}"><b>${esc((meta(c.course) || {}).code || c.course)}</b><small>${esc(c.start)}${c.room ? " · " + esc(c.room) : ""}</small></div>`).join("")}</div>`).join("")}</div>`;
    }
    // coming up: assignments + exams
    const up = E.filter(e => (e.kind === "assignment" || e.kind === "exam") && counts(e)).sort((a, b) => a.t - b.t).slice(0, 40);
    $("#assignList").innerHTML = up.map(e => `<div class="arow ${e.t - now() < 3 * 864e5 ? "soon" : ""}" data-ev="${esc(e.id)}" style="--c:${esc(e.c)}" tabindex="0">
      <span class="when">${esc(dayLabel(e.day, { weekday: "short", day: "numeric", month: "short" }))}<br><small class="dim">${esc(timeOf(e))}</small></span><i></i>
      <span><b>${esc(e.title)}</b><small>${esc([e.course, e.weight].filter(Boolean).join(" · "))}</small></span>
      <span class="kind ${esc(e.kind)}">${esc(e.kind)}</span><span class="cdn" data-cd="${e.t}">${dur(e.t - now())}</span></div>`).join("") || `<div class="empty">No assignments or exams on file yet.</div>`;
    $$("#assignList [data-ev]").forEach(el => { el.addEventListener("click", () => editDeadline(el.dataset.ev)); el.addEventListener("keydown", e => { if (e.key === "Enter") editDeadline(el.dataset.ev); }); });
  }

  /* ============================================ motions from the research lab */
  function decideMotion(id, decision, note) {
    const m = (D().motions || []).find(x => x.id === id);
    if (!m || (decision !== "accepted" && decision !== "rejected")) return;
    if (m.status !== "awaiting-chair") { toast("That motion was already decided."); return; }
    const at = iso();
    Object.assign(m, { status: decision, decidedAt: at, decidedBy: "hiro", updated: at });
    if (note && note.trim()) m.chairNote = note.trim().slice(0, 400);
    (D().agentLog = D().agentLog || []).unshift({ id: "l_mo_" + Date.now().toString(36), at, agent: "chair", office: "chair", text: `${decision === "accepted" ? "Accepted" : "Rejected"} motion #${m.no || "?"}: ${m.title || ""}`, updated: at });
    toast(S.readonly ? "Kept on this device. It reaches the lab once your token can save." : decision === "accepted" ? "批准. The ministers will build it." : "Rejected. The lab will remember.");
    save();
  }
  // The Motions page: every motion, the waiting ones first with big Yes / No buttons.
  const MO_STATUS = { accepted: "accepted · building soon", rejected: "you said no", done: "built", "build-failed": "build failed", "handed-off": "handed to a minister", archived: "failed in committee" };
  const MO_AREA = { site: "website", hq: "HQ", kaze: "kaze", school: "school", careers: "careers", agents: "agents", life: "life", other: "other" };
  function moRow(m, wait) {
    const tl = m.tally || {}, res = String(m.result || "");
    const verdict = res === "passed" ? `<span class="mo__ok">passed ${esc(tl.yes || 0)}–${esc(tl.no || 0)}</span>` : res === "vetoed" ? `<span class="mo__veto">vetoed</span>` : res ? `<span class="mo__no">failed ${esc(tl.yes || 0)}–${esc(tl.no || 0)}</span>` : "";
    const meta = [verdict, m.area ? esc(MO_AREA[m.area] || m.area) : "", m.effort ? "effort " + esc(m.effort) : "", !wait && m.status ? esc(MO_STATUS[m.status] || m.status) : ""].filter(Boolean).join(" · ");
    return `<article class="mv__row${wait ? " is-wait" : ""}" data-mv="${esc(m.id)}">
      <div class="mv__main"><span class="mv__no">#${esc(m.no || "?")}</span><div><b class="mv__t">${esc(m.title || "motion")}</b><small>${meta}</small>${wait && m.proposal ? `<p>${esc(m.proposal)}</p>` : ""}${!wait && m.buildNote ? `<p class="dim">${esc(m.buildNote)}</p>` : ""}</div></div>
      <div class="mv__acts">${wait ? `<button type="button" class="btn-hq btn-hq--tiny" data-mv-act="accepted" data-id="${esc(m.id)}">Yes · 批准</button><button type="button" class="btn-hq btn-hq--tiny btn-hq--ghost" data-mv-act="rejected" data-id="${esc(m.id)}">No</button>` : ""}<button type="button" class="btn-hq btn-hq--tiny btn-hq--ghost" data-mv-open="${esc(m.id)}">Details</button></div>
    </article>`;
  }
  function renderMotions() {
    const all = (D().motions || []).filter(m => m && m.id).slice().sort((a, b) => (b.no || 0) - (a.no || 0));
    const wait = all.filter(m => m.status === "awaiting-chair"), past = all.filter(m => m.status !== "awaiting-chair");
    const nav = $("#moNav"); if (nav) { nav.hidden = !wait.length; nav.textContent = wait.length; }
    const box = $("#moWait"); if (!box) return;
    box.innerHTML = wait.length ? wait.map(m => moRow(m, true)).join("") : `<p class="dim mo__empty">Nothing waiting. The Review Committee votes every evening at 21:37; what passes lands here.</p>`;
    const allBtn = $("#moAll"); allBtn.hidden = wait.length < 2; allBtn.disabled = false; allBtn.textContent = `Yes to all ${wait.length}`;
    $("#moPast").innerHTML = past.length ? past.map(m => moRow(m, false)).join("") : `<p class="dim mo__empty">Nothing decided yet.</p>`;
    $("#moPastN").textContent = past.length ? `${past.length} decided` : "";
  }
  /* ============================================ mail: Fumi the secretary's desk
     The mailroom agent reads Outlook (it can't be embedded: Outlook refuses to load inside other pages) and
     files a one-line digest of each email into hq.json `inbox` (private repo). This page shows that digest
     like a mail client; "Open in Outlook" goes to the real email. */
  const ML = { f: "all", q: "", sel: null };
  const ML_TAG = { internship: "Internships", school: "School", admin: "Admin", other: "Other" };
  const mailItems = () => (Array.isArray(D().inbox) ? D().inbox : []).filter(m => m && m.id).map(m => Object.assign({ t: Date.parse(m.at) || 0 }, m)).sort((a, b) => b.t - a.t);
  const mlNeeds = m => (m.needs === "reply" || m.needs === "decision") && !m.done;
  function mlWhen(t) { if (!t) return ""; const d = new Date(t), today = ymd(new Date(now())); return ymd(d) === today ? fmt(d, { hour: "2-digit", minute: "2-digit" }) : fmt(d, { day: "numeric", month: "short" }); }
  function mlStatus(m) {
    if (m.done) return ["ok", "answered"];
    if (m.draft && m.needs === "reply") return ["info", "draft ready in Outlook"];
    if (m.needs === "decision") return ["warn", "needs your decision"];
    if (m.needs === "reply") return ["warn", "needs a reply"];
    return ["", "no reply needed"];
  }
  function renderMail() {
    const all = mailItems(), nav = $("#mlNav"), waiting = all.filter(mlNeeds).length;
    if (nav) { nav.hidden = !waiting; nav.textContent = waiting; }
    const list = $("#mlList"); if (!list) return;
    const bb = (D().agents || []).find(a => a && a.id === "a_mail"), seenAt = bb && bb.last && Date.parse(bb.last.at);
    $("#mlSeen").textContent = seenAt ? `your secretary · checked your inbox ${ago(seenAt)}` : "your secretary";
    const counts = { all: all.length, needs: waiting }; Object.keys(ML_TAG).forEach(k => { counts[k] = all.filter(m => m.tag === k).length; });
    $("#mlChips").innerHTML = [["all", "All"], ["needs", "Needs you"]].concat(Object.entries(ML_TAG)).filter(([k]) => k === "all" || k === "needs" || counts[k])
      .map(([k, l]) => `<button type="button" role="tab" class="ml__chip" data-mlf="${k}" aria-selected="${ML.f === k}">${esc(l)} <span>${esc(counts[k])}</span></button>`).join("");
    const q = ML.q.trim().toLowerCase();
    const shown = all.filter(m => ML.f === "all" || (ML.f === "needs" ? mlNeeds(m) : m.tag === ML.f)).filter(m => !q || [m.from, m.org, m.subject, m.summary].join(" ").toLowerCase().includes(q));
    list.innerHTML = shown.map(m => { const [c, st] = mlStatus(m); return `<button type="button" class="ml__row${m.unread ? " is-unread" : ""}${ML.sel === m.id ? " is-sel" : ""}" data-ml="${esc(m.id)}">
      <i class="ml__dot" aria-hidden="true"></i><b class="ml__from">${esc(m.from || "unknown")}</b><span class="ml__subj">${esc(m.subject || "(no subject)")}<span class="dim"> — ${esc(m.summary || "")}</span></span>
      <span class="ml__st ml__st--${c}">${esc(mlNeeds(m) || m.draft ? st : (ML_TAG[m.tag] || ""))}</span><time>${esc(mlWhen(m.t))}</time></button>`; }).join("")
      || `<p class="dim mo__empty">${all.length ? "Nothing matches." : "No mail on the desk yet. Fumi files your inbox here every time the mailroom checks Outlook (08:13, 14:13, 20:13). She can only do that while your computer is on with the desktop app open."}</p>`;
    const sel = all.find(m => m.id === ML.sel);
    $("#mlRead").innerHTML = sel ? mlReadHTML(sel) : `<p class="dim ml__hint">${all.length ? "Pick an email to read Fumi's note on it." : ""}</p>`;
  }
  function mlReadHTML(m) {
    const [c, st] = mlStatus(m), link = /^https:\/\/(outlook\.(cloud\.microsoft|office\.com|live\.com))\//.test(m.link || "") ? m.link : "https://outlook.cloud.microsoft/mail/";
    return `<h3 class="ml__h">${esc(m.subject || "(no subject)")}</h3>
      <p class="ml__meta"><b>${esc(m.from || "unknown")}</b>${m.org ? ` · ${esc(m.org)}` : ""}<br><span class="dim">${m.t ? esc(fmt(new Date(m.t), { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })) : ""}${ML_TAG[m.tag] ? " · " + esc(ML_TAG[m.tag]) : ""}</span></p>
      <p class="ml__st ml__st--${c}">${esc(st)}</p>
      <p class="ml__sum">${esc(m.summary || "")}</p>${m.ask ? `<p class="ml__ask"><b>Fumi:</b> ${esc(m.ask)}</p>` : ""}
      <p class="ml__acts"><a class="btn-hq btn-hq--tiny" href="${esc(link)}" target="_blank" rel="noopener noreferrer">${m.link ? "Open this email in Outlook ↗" : "Open Outlook ↗"}</a></p>
      <p class="dim ml__note">This is Fumi's one-line note, not the email itself. Replies are only ever drafts: nothing is sent without you.</p>`;
  }
  function openMail(id) {
    const m = mailItems().find(x => x.id === id); if (!m) return;
    ML.sel = id;
    if (m.unread) { const x = (D().inbox || []).find(z => z.id === id); if (x) { x.unread = false; x.updated = iso(); save(); } }   // read on HQ only: Outlook stays as it is
    if (matchMedia("(max-width: 900px)").matches) drawer("Mail", "From Fumi's desk", [{ k: "info", type: "info", html: mlReadHTML(m) }], () => { }, null, { submit: "Close" });
    renderMail();
  }
  function openMotion(id) {
    const m = (D().motions || []).find(x => x.id === id); if (!m) return;
    const tl = m.tally || {}, votes = m.votes && typeof m.votes === "object" ? m.votes : {};
    const NAMES = { skeptic: "Skeptic", risk: "Risk-taker", optimist: "Optimist", minimalist: "Minimalist", guardian: "Guardian", futurist: "Futurist" };
    const src = (m.sources || []).filter(x => x && /^https?:\/\//.test(x.url || "")).slice(0, 4).map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.title || x.url)} ↗</a>`).join("<br>");
    const info = `<div class="mo-dr"><p>${esc(m.proposal || "")}</p>${m.why ? `<p class="dim">Why: ${esc(m.why)}</p>` : ""}
      <p class="dim">${m.result === "failed" ? "Failed" : m.result === "vetoed" ? "Vetoed" : "Passed"} ${esc(tl.yes || 0)}–${esc(tl.no || 0)}${tl.abstain ? `, ${esc(tl.abstain)} abstained` : ""}${m.tieBreak ? " (tie broken by the Lab Director)" : ""} · ${esc(m.area || "")}${m.effort ? " · effort " + esc(m.effort) : ""}</p>
      <ul class="mo__votes">${Object.keys(votes).map(k => { const v = votes[k] || {}, vv = String(v.v || "").toLowerCase(); return `<li><b class="mo__v mo__v--${vv === "yes" ? "y" : vv === "no" ? "n" : "a"}">${vv === "yes" ? "✓" : vv === "no" ? "✗" : "–"}</b><span><b>${esc(NAMES[k] || k)}</b> ${esc(v.why || "")}</span></li>`; }).join("")}</ul>${src ? `<p class="mo__src">${src}</p>` : ""}</div>`;
    const waiting = m.status === "awaiting-chair";
    drawer(`Motion #${m.no || "?"}: ${m.title || ""}`, waiting ? "From the Policy Research Office · waiting for your stamp" : "Status: " + (m.status || ""), [{ k: "info", type: "info", html: info }].concat(waiting ? [{ k: "note", label: "Note to the lab (optional)", type: "textarea", v: "" }] : []),
      v => { if (waiting) decideMotion(id, "accepted", v.note); }, waiting ? [{ label: "No", fn: () => decideMotion(id, "rejected", ($("#f_note") || {}).value || "") }] : null, { submit: waiting ? "Yes · 批准" : "Close" });
  }

  /* ====================================================== building (本部) */
  const HQB = window.HQBuilding ? window.HQBuilding({ $, esc, now, dur, ago, fmt, nextRun, zoned, ymd, reduce, D, S, needs: () => S.data ? needsItems().length : null, decideMotion, openMotion }) : null;

  /* ============================================================ routing */
  const ROUTES = { today: ["Today", "発車案内 · TODAY"], calendar: ["Calendar", "時刻表 · CALENDAR"], school: ["School", "学業 · SCHOOL"], internships: ["Internships", "就活 · INTERNSHIPS"], agents: ["Agents", "運行管理 · AGENTS"], building: ["Building", "本部 · BUILDING"], motions: ["Motions", "批准 · MOTIONS"], mail: ["Mail", "郵便 · MAIL"] };
  function route() {
    const r = (location.hash.match(/^#\/(\w+)/) || [])[1];
    const v = ROUTES[r] ? r : "today";
    $$(".view").forEach(s => { s.hidden = s.dataset.view !== v; });
    document.body.dataset.view = v;
    $$("[data-route]").forEach(a => { if (a.dataset.route === v) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    $("#vTitle").textContent = ROUTES[v][0]; $("#vKicker").textContent = ROUTES[v][1];
    document.title = `${ROUTES[v][0]} · 駅長室`;
    if (S.data) { if (v === "calendar") renderCalendar(); if (v === "school") renderSchool(); }
    if (HQB) HQB.setActive(v === "building");
    window.scrollTo({ top: 0 });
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
    if (now() - lastAct > IDLE) lock();
  }

  /* --------------------------------------------------------------- drawer */
  function drawer(title, sub, fields, onSave, extra, opts) {
    const body = $("#drBody");
    body.innerHTML = `<h2 id="drTitle">${esc(title)}</h2><div class="sub">${esc(sub || "")}</div><form id="drForm">${fields.map(f => f.type === "info" ? `<div class="field field--info">${f.html}</div>` : `
      <div class="field"><label for="f_${f.k}">${esc(f.label)}</label>${f.type === "select"
        ? `<select id="f_${f.k}">${f.options.map(o => `<option value="${esc(o[0])}" ${o[0] === f.v ? "selected" : ""}>${esc(o[1])}</option>`).join("")}</select>`
        : f.type === "textarea" ? `<textarea id="f_${f.k}">${esc(f.v || "")}</textarea>`
        : `<input id="f_${f.k}" type="${f.type || "text"}" value="${esc(f.v == null ? "" : f.v)}" ${f.step ? `step="${f.step}"` : ""} ${f.list ? `list="dl_${f.k}"` : ""} ${f.ph ? `placeholder="${esc(f.ph)}"` : ""}>${f.list ? `<datalist id="dl_${f.k}">${f.list.map(o => `<option value="${esc(o)}"></option>`).join("")}</datalist>` : ""}`}${f.help ? `<small>${esc(f.help)}</small>` : ""}</div>`).join("")}
      <div class="acts"><button class="btn-hq" type="submit">${esc((opts && opts.submit) || "Save")}</button>${extra ? extra.map((x, i) => `<button class="btn-hq btn-hq--ghost" type="button" data-x="${i}">${esc(x.label)}</button>`).join("") : ""}</div></form>`;
    $("#drForm").addEventListener("submit", e => { e.preventDefault(); const v = {}; fields.forEach(f => { if (f.type !== "info") v[f.k] = $("#f_" + f.k).value; }); onSave(v); closeDrawer(); });
    (extra || []).forEach((x, i) => $(`[data-x="${i}"]`, body).addEventListener("click", () => { x.fn(); closeDrawer(); }));
    $("#scrim").classList.add("on"); $("#drawer").classList.add("on"); $("#drawer").scrollTop = 0;
    setTimeout(() => { const f = $("#drForm input, #drForm select, #drForm textarea"); if (f) f.focus({ preventScroll: true }); }, 60);
  }
  function closeDrawer() { $("#scrim").classList.remove("on"); $("#drawer").classList.remove("on"); }
  const KINDS = [["assignment", "Assignment"], ["exam", "Exam"], ["interview", "Interview"], ["deadline", "Deadline"], ["followup", "Follow-up"], ["kaze", "kaze"]];
  function localParts(t) { const d = new Date(t); return [ymd(d), fmt(d, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })]; }
  function editDeadline(id, preset) {
    const L = D().deadlines = D().deadlines || [];
    const d = L.find(x => x.id === id) || Object.assign({ id: uid("d"), title: "", at: new Date(now() + 864e5).toISOString(), kind: "deadline", note: "", allDay: false }, preset || {});
    const [date, time] = localParts(Date.parse(d.at));
    drawer(L.includes(d) ? "Edit departure" : "New departure", "Times are Madrid time.", [
      { k: "title", label: "What", v: d.title }, { k: "kind", label: "Type", type: "select", options: KINDS, v: d.kind },
      { k: "course", label: "Course (optional)", v: d.course || "", list: courseList().map(c => c.name) },
      { k: "date", label: "Date", type: "date", v: date }, { k: "time", label: "Time (leave empty if not known yet)", type: "time", v: d.allDay ? "" : time },
      { k: "weight", label: "Weight (optional)", v: d.weight || "", ph: "e.g. 30%" },
      { k: "link", label: "Link (optional)", type: "url", v: d.link || "", ph: "https://…" },
      { k: "note", label: "Notes", type: "textarea", v: d.note },
    ], v => {
      if (!v.title.trim() || !v.date) return;
      const [y, m, dd] = v.date.split("-").map(Number), [hh, mi] = (v.time || "00:00").split(":").map(Number);
      Object.assign(d, { title: v.title.trim(), kind: v.kind, course: v.course.trim(), weight: v.weight.trim(), link: safeLink(v.link.trim()), note: v.note, allDay: !v.time, at: new Date(zoned(y, m, dd, hh, mi, TZ)).toISOString(), updated: iso() });
      if (!L.includes(d)) L.push(d);
      if (d.kind === "exam" && !d.course) { const c = d.title.replace(/ (final|midterm|exam).*$/i, ""); D().courses = [...new Set([...(D().courses || []), c])]; }
      if (d.course) D().courses = [...new Set([...(D().courses || []), d.course])];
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
      ["Go to Today", "jump", () => { palClose(); location.hash = "#/today"; }],
      ["Go to Calendar", "jump", () => { palClose(); location.hash = "#/calendar"; }],
      ["Go to School", "jump", () => { palClose(); location.hash = "#/school"; }],
      ["Go to Internships", "jump", () => { palClose(); location.hash = "#/internships"; }],
      ["Go to Agents", "jump", () => { palClose(); location.hash = "#/agents"; }], ["Go to Building", "jump", () => { palClose(); location.hash = "#/building"; }],
      ["Add an assignment", "command", () => { palClose(); editDeadline(null, { kind: "assignment" }); }],
      ["Sync now", "command", () => { palClose(); poll(); loadGitHub(); }],
      ["Lock the office", "command", lock],
      ["Publish pass (every device: password only)", "command", () => { palClose(); publishPass(); }],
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
    $("#addDep")?.addEventListener("click", () => editDeadline(null));
    $("#addExam").addEventListener("click", () => editDeadline(null, { kind: "exam" }));
    $("#addFirm").addEventListener("click", () => editFirm(null));
    $("#addAssign").addEventListener("click", () => editDeadline(null, { kind: "assignment" }));
    $("#calPrev").addEventListener("click", () => calStep(-1));
    $("#calNext").addEventListener("click", () => calStep(1));
    $("#calToday").addEventListener("click", () => { CAL.sel = todayK(); CAL.cursor = todayK().slice(0, 8) + "01"; renderCalendar(); });
    $$(".seg [data-cv]").forEach(b => b.addEventListener("click", () => { CAL.view = b.dataset.cv; renderCalendar(); }));
    addEventListener("hashchange", route); route();
    $("#depBody")?.addEventListener("click", e => { const r = e.target.closest("[data-dep]"); if (r) editDeadline(r.dataset.dep); });
    $("#depBody")?.addEventListener("keydown", e => { const r = e.target.closest("[data-dep]"); if (r && e.key === "Enter") editDeadline(r.dataset.dep); });
    $("#needsToggle")?.addEventListener("click", () => { const b = $("#needsToggle"), open = b.getAttribute("aria-expanded") !== "true"; try { localStorage.setItem(NKEY, open ? "1" : "0"); } catch (e) { } renderNeeds(); });
    $("#tform").addEventListener("submit", e => { e.preventDefault(); const v = $("#tin").value; if (v.trim()) { addTodo(v); $("#tin").value = ""; } });
    $("#pq").addEventListener("input", e => { pQuery = e.target.value; renderPipeline(); });
    $("#pcity").addEventListener("change", e => { pCity = e.target.value; renderPipeline(); });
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
      if (e.key === "/") { e.preventDefault(); location.hash = "#/internships"; setTimeout(() => $("#pq").focus(), 30); }
      if (e.key === "L" && e.shiftKey) lock();
      if (e.key.toLowerCase() === "t") { e.preventDefault(); location.hash = "#/today"; setTimeout(() => $("#tin").focus(), 30); }
      const R = ["today", "calendar", "school", "internships", "agents", "building", "motions", "mail"][+e.key - 1]; if (R) location.hash = "#/" + R;
    });
    $("[data-view=\"mail\"]")?.addEventListener("click", e => {
      const f = e.target.closest("[data-mlf]"); if (f) { ML.f = f.dataset.mlf; renderMail(); return; }
      const r = e.target.closest("[data-ml]"); if (r) openMail(r.dataset.ml);
    });
    $("#mlQ")?.addEventListener("input", e => { ML.q = e.target.value; renderMail(); });
    $("[data-view=\"motions\"]")?.addEventListener("click", e => {
      const b = e.target.closest("[data-mv-act]"); if (b) { b.disabled = true; decideMotion(b.dataset.id, b.dataset.mvAct); return; }
      const d = e.target.closest("[data-mv-open]"); if (d) { openMotion(d.dataset.mvOpen); return; }
      if (e.target.closest("#moAll")) { const ids = (D().motions || []).filter(m => m && m.status === "awaiting-chair").map(m => m.id); if (ids.length && confirm(`Say yes to all ${ids.length} waiting motions?`)) { e.target.closest("#moAll").disabled = true; ids.forEach(id => decideMotion(id, "accepted")); } }
    });
    addEventListener("beforeunload", e => { if (S.dirty) { e.preventDefault(); e.returnValue = ""; } });
    document.addEventListener("visibilitychange", () => { if (!document.hidden && S.token) { poll(); loadGitHub(); } });
  }

  /* ----------------------------------------------------------------- start */
  function start() {
    if (!window.crypto || !crypto.subtle) { $("#gate").innerHTML = '<div class="gate__card"><h1>Secure page</h1><p>This page needs a secure connection (https) and a modern browser.</p></div>'; return; }
    $("#setup").addEventListener("submit", setup);
    $("#unlock").addEventListener("submit", unlock);
    // "new GitHub token?" swaps the password card for the make-a-pass card; nothing is deleted
    $("#newkey").addEventListener("click", () => { $("#unlock").hidden = true; $("#setup").hidden = false; $("#backpw").hidden = false; setTimeout(() => $("#npw").focus(), 50); });
    $("#backpw").addEventListener("click", () => { $("#setup").hidden = true; $("#unlock").hidden = false; $("#backpw").hidden = true; setTimeout(() => $("#pw").focus(), 50); });
    showGate();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
