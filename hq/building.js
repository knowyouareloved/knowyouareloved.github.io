/* 本部 · BUILDING — hiroyukisen.com/hq
   A pixel-art TOWER run like a party state: the Chairman (Hiro) on the top
   floor, the Standing Committee (the captains) below him, one room per
   ministry under that, and the cadres (crew) at the bottom. Scrolling down
   goes down the chain of command. Memos fly between agents. Each agent is a
   small original animal. Everything is drawn procedurally on <canvas>:
   no images, no external assets. Data is read from the unlocked hq.json via
   the helpers hq.js passes in; every field is optional. */
(function () {
  "use strict";

  window.HQBuilding = function (H) {
    const { $, esc, now, dur, ago, fmt, nextRun, zoned, ymd, reduce, D, S } = H;
    const T = 16;                                   // world tile, in pixels
    const WORK_MS = 25 * 6e4;                       // "working" window after a scheduled run
    const SPECIES = ["shiba", "cat", "tanuki", "fox", "penguin", "owl", "crow", "frog", "rabbit", "hedgehog", "beaver", "redpanda", "crane", "mouse", "panda", "otter", "koala", "sheep", "squirrel"];
    const MEMO_MS = 48 * 36e5;                      // memos younger than this fly around
    const DEF_OFF = [
      { id: "internships", name: "Internships", jp: "就活室", kind: "internships", order: 1 },
      { id: "kaze", name: "kaze lab", jp: "風研究所", kind: "kaze", order: 2 },
      { id: "school", name: "School", jp: "学習室", kind: "school", order: 3 },
      { id: "lab", name: "Saturday lab", jp: "土曜ラボ", kind: "lab", order: 4 },
    ];
    const DEF_MAP = { a_kaze: ["kaze", "crow"], a_sat: ["lab", "owl"], a_calaris: ["internships", "cat"], a_mail: ["mailroom", "rabbit"], a_bugs: ["workshop", "hedgehog"] };
    const LOBBY = { id: "lobby", name: "Lobby", jp: "大堂", kind: "lobby" };
    const KIND = {                                  // floor rug + accent per office kind
      internships: { rug: "#3b2740", edge: "#ffb43a", desks: 6 },
      kaze: { rug: "#173a4c", edge: "#7fd6e8", desks: 2 },
      school: { rug: "#2b2456", edge: "#b9a3ff", desks: 3 },
      lab: { rug: "#24402f", edge: "#8fe39a", desks: 2 },
      research: { rug: "#1d3a38", edge: "#7fe0c8", desks: 2 },
      review: { rug: "#2c2442", edge: "#e8e3f4", desks: 0 },
      kumo: { rug: "#1f2a44", edge: "#9fc3ff", desks: 2 },
      credit: { rug: "#2a1f2f", edge: "#e8b34a", desks: 2 },
      mailroom: { rug: "#40301f", edge: "#f2c46b", desks: 2 },
      workshop: { rug: "#2a3036", edge: "#7fd6e8", desks: 2 },
      lobby: { rug: "#3d1f36", edge: "#ec8a62", desks: 0 },
      chair: { rug: "#5a1a22", edge: "#ffcf5a", desks: 0 },
      committee: { rug: "#4a1620", edge: "#e8b34a", desks: 0 },
      general: { rug: "#3a2230", edge: "#e8574a", desks: 2 },
      cadres: { rug: "#25284f", edge: "#9aa3d5", desks: 2 },
      other: { rug: "#2a2d55", edge: "#8fb6ff", desks: 2 },
    };
    const hash = s => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
    function rng(seed) { let a = seed >>> 0 || 1; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
    const pick = (r, arr) => arr[Math.floor(r() * arr.length)];

    /* ============================================================ sprites */
    const PAL = {
      shiba:   { b: "#e39443", d: "#b8692a", c: "#f7e6c8", o: "#3a2414", ear: "pointy", inn: "#f7e6c8", tail: "curl", cheek: "#ff9c8a", muzzle: 1 },
      cat:     { b: "#aaa4c6", d: "#7d7799", c: "#ecE9f4", o: "#2a2540", ear: "pointy", inn: "#f2a9b8", tail: "long", cheek: "#f2a9b8", stripes: 1 },
      tanuki:  { b: "#9a7652", d: "#6e5238", c: "#ead7b8", o: "#2b1f16", ear: "round", inn: "#4a3626", tail: "stripe", mask: "#4a3626", muzzle: 1 },
      fox:     { b: "#f08236", d: "#c25e1f", c: "#fff3e6", o: "#3a1c0c", ear: "tall", inn: "#2d1a10", tail: "bush", muzzle: 2 },
      penguin: { b: "#2b3157", d: "#1d2240", c: "#f1f2f8", o: "#0b0e22", ear: "none", beak: "#ffb43a", feet: "#ffb43a", face: "peng" },
      owl:     { b: "#93724f", d: "#6b5136", c: "#f1dfbf", o: "#2b1f14", ear: "tuft", beak: "#ffb43a", face: "owl", eye: "#ffb43a" },
      crow:    { b: "#2e3450", d: "#1e2238", c: "#3d4670", o: "#080a16", ear: "none", beak: "#c9ccd8", shine: "#6d7cb3", eyeW: 1 },
      frog:    { b: "#6cc46a", d: "#4b9a4b", c: "#d4f0b6", o: "#16381b", ear: "frog", cheek: "#ff9c8a" },
      rabbit:  { b: "#ece6dc", d: "#c9bfb2", c: "#ffffff", o: "#4a3b38", ear: "bunny", inn: "#f2a9b8", tail: "puff", cheek: "#f7b6c2", nose: "#e8798f" },
      hedgehog:{ b: "#9b7656", d: "#5b3f2b", c: "#f0dcbc", o: "#2a1a10", ear: "none", face: "hog", spines: 1, nose: "#2a1a10" },
      redpanda:{ b: "#c4522a", d: "#7a2c16", c: "#f6efe4", o: "#2a120a", ear: "round", inn: "#f6efe4", tail: "ring", muzzle: 1, rp: 1, belly: "#5a2412" },
      crane:   { b: "#f4f4f0", d: "#c9ccd8", c: "#ffffff", o: "#1c1c26", ear: "none", beak: "#cdb98e", crown: "#d8322a", neck: "#1c1c26", tail: "crane", feet: "#1c1c26" },
      beaver:  { b: "#8e5b34", d: "#653f22", c: "#d9b48a", o: "#2b1a0e", ear: "round", inn: "#653f22", tail: "flat", muzzle: 1, teeth: 1 },
      mouse:   { b: "#e9e6ee", d: "#b9b4c6", c: "#ffffff", o: "#3a3346", ear: "mouse", inn: "#f2a9b8", tail: "mouse", nose: "#e8798f", cheek: "#f7b6c2" },
      panda:   { b: "#f4f4f0", d: "#c9ccd8", c: "#ffffff", o: "#16161e", ear: "round", inn: "#16161e", patch: "#16161e", body: "#16161e", eyeW: 1, muzzle: 1, nose: "#16161e" },
      otter:   { b: "#8a6243", d: "#5e412b", c: "#e8d3b4", o: "#2a1a10", ear: "small", tail: "long", muzzle: 2, nose: "#2a1a10" },
      sheep:   { b: "#f4f1ea", d: "#cfc8b8", c: "#ffffff", o: "#3a3346", ear: "sheep", wool: 1, nose: "#3a3346", cheek: "#f7c9c2" },
      squirrel:{ b: "#c46a2b", d: "#8e4a1c", c: "#f2d3a8", o: "#2b1a0e", ear: "tuft", tail: "bush", muzzle: 1, nose: "#2b1a0e" },
      koala:   { b: "#9aa0ad", d: "#6e7482", c: "#e9ecf2", o: "#22252e", ear: "koala", inn: "#f4f4f0", bignose: "#2a2d38" },
    };
    /* outfits by post: lab coat (+ goggles), the Secretary-General's marshal uniform, the Chairman's gold suit */
    function dress(set, rect, f) {
      if (f.k === "coat") {
        const W = "#f4f6fb", S = "#d6dbe8", a = f.acc || "#7fe0c8";
        rect(4, 11, 8, 2, W); rect(5, 13, 6, 1, W); set(4, 10, W); set(11, 10, W);
        set(7, 11, a); set(8, 11, a); set(7, 12, S); set(8, 12, S); set(7, 13, S);
        set(10, 12, "#c9ccd8"); set(10, 11, "#3a4fb8");                       // pocket + pen
        if (f.gog) { rect(4, 4, 8, 1, "#5b6080"); set(5, 4, "#8fd6ff"); set(6, 4, "#8fd6ff"); set(9, 4, "#8fd6ff"); set(10, 4, "#8fd6ff"); }
        if (f.lead) { set(5, 12, "#ffcf5a"); set(5, 11, "#ffcf5a"); }          // the Director's gold badge
      } else if (f.k === "marshal") {
        const O = "#4a6640", Od = "#34492d", G = "#ffcf5a", Rr = "#d8322a";
        rect(5, 0, 6, 2, O); set(4, 1, O); set(11, 1, O); rect(5, 2, 6, 1, Rr); rect(4, 3, 8, 1, "#1c2418");   // peaked cap
        set(7, 0, G); set(8, 0, G); set(7, 1, G); set(8, 1, G);                                                // cap badge
        rect(5, 10, 6, 1, O); set(5, 10, Rr); set(10, 10, Rr);                                                 // collar + red tabs
        rect(4, 11, 8, 2, O); rect(5, 13, 6, 1, Od);
        set(3, 11, G); set(4, 11, G); set(11, 11, G); set(12, 11, G);                                          // epaulettes
        set(5, 12, Rr); set(6, 12, G); set(5, 13, "#3a8fd6"); set(8, 11, G); set(8, 12, G); set(9, 11, G); set(10, 12, G);   // medals, buttons, braid
      } else if (f.k === "inspector") {             // the credit bureau: navy tunic, red armband, gold buttons
        const N = "#2b3a67", Nd = "#1d2848";
        rect(4, 11, 8, 2, N); rect(5, 13, 6, 1, Nd); set(4, 10, N); set(11, 10, N);
        set(4, 11, "#d8322a"); set(4, 12, "#d8322a"); set(7, 11, "#ffcf5a"); set(7, 12, "#ffcf5a"); set(9, 11, "#e9ecf6");
      } else if (f.k === "hardhat") {               // kumo's builders: hard hat + hi-vis vest
        const Y = "#ffcf3a", Yd = "#d9a400", O = "#ff8a3a", W = "#e9ecf6";
        rect(5, 1, 6, 2, Y); set(4, 2, Y); set(11, 2, Y); rect(3, 3, 10, 1, Yd); set(7, 1, "#fff1b8"); set(8, 1, "#fff1b8");
        rect(4, 11, 8, 2, O); rect(5, 13, 6, 1, O); rect(4, 12, 8, 1, W); set(7, 11, f.acc || "#3a4fb8"); set(8, 11, f.acc || "#3a4fb8");
      } else if (f.k === "gold") {
        const Gd = "#e8b84a", Gl = "#b8862a";
        rect(4, 11, 8, 2, Gd); rect(5, 13, 6, 1, Gd); set(4, 10, Gd); set(11, 10, Gd);
        set(6, 11, Gl); set(9, 11, Gl); set(6, 12, Gl); set(9, 12, Gl);
        set(7, 11, "#ffffff"); set(8, 11, "#ffffff"); set(7, 12, "#d8322a"); set(8, 12, "#d8322a"); set(7, 13, "#a8181f"); set(8, 13, "#a8181f");
        set(5, 12, "#fff1b8"); set(10, 11, "#fff1b8");
      }
    }
    const sprites = new Map();
    function sprite(sp, legs, blink, fit) {
      const key = sp + legs + (blink ? 1 : 0) + (fit ? ":" + fit.k + (fit.acc || "") + (fit.gog ? "g" : "") : "");
      if (sprites.has(key)) return sprites.get(key);
      const P = PAL[sp] || PAL.shiba;
      const g = Array.from({ length: 16 }, () => Array(16).fill(null));
      const set = (x, y, c) => { if (x >= 0 && x < 16 && y >= 0 && y < 16) g[y][x] = c; };
      const sym = (x, y, c) => { set(x, y, c); set(15 - x, y, c); };
      const rect = (x, y, w, h, c) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) set(i, j, c); };
      // tail (behind)
      if (P.tail === "curl") { rect(12, 8, 2, 3, P.b); set(13, 8, P.c); set(12, 11, P.b); }
      if (P.tail === "long") { set(12, 12, P.b); set(13, 12, P.b); set(13, 11, P.b); set(14, 10, P.b); set(14, 9, P.b); set(14, 8, P.d); set(14, 11, P.b); }
      if (P.tail === "stripe") { rect(12, 9, 3, 4, P.b); rect(12, 10, 3, 1, P.d); rect(12, 12, 3, 1, P.d); set(14, 9, null); }
      if (P.tail === "puff") { rect(12, 10, 2, 2, P.c); set(14, 11, P.c); set(12, 12, P.d); }
      if (P.tail === "flat") { rect(11, 11, 4, 3, "#4a3a34"); set(12, 12, "#5e4b43"); set(14, 12, "#5e4b43"); set(13, 13, "#5e4b43"); }
      if (P.tail === "ring") { rect(12, 8, 3, 5, P.b); rect(12, 9, 3, 1, "#eaa57c"); rect(12, 11, 3, 1, "#eaa57c"); set(14, 8, null); set(14, 12, P.d); }
      if (P.tail === "crane") { rect(11, 10, 4, 3, P.neck); set(14, 9, P.neck); }
      if (P.tail === "bush") { rect(12, 8, 3, 5, P.b); rect(13, 7, 2, 1, P.c); set(14, 8, P.c); set(14, 12, null); }
      if (P.tail === "mouse") { set(12, 12, "#e8a0b0"); set(13, 12, "#e8a0b0"); set(14, 11, "#e8a0b0"); set(14, 10, "#e8a0b0"); set(13, 9, "#e8a0b0"); }
      // ears
      if (P.ear === "pointy" || P.ear === "tall") { sym(3, 1, P.ear === "tall" ? P.inn : P.b); sym(3, 2, P.b); sym(4, 2, P.b); sym(3, 3, P.b); sym(4, 3, P.inn); sym(5, 3, P.b); }
      if (P.ear === "round") { sym(3, 2, P.inn); sym(4, 2, P.inn); sym(3, 3, P.inn); sym(4, 3, P.b); }
      if (P.ear === "tuft") { sym(3, 1, P.d); sym(4, 2, P.d); }
      if (P.ear === "mouse") { sym(3, 1, P.b); sym(4, 1, P.b); sym(2, 2, P.b); sym(3, 2, P.inn); sym(4, 2, P.inn); sym(5, 2, P.b); sym(2, 3, P.b); sym(3, 3, P.inn); sym(4, 3, P.inn); sym(2, 4, P.b); }
      if (P.ear === "koala") { sym(2, 2, P.b); sym(3, 2, P.b); sym(1, 3, P.b); sym(2, 3, P.inn); sym(3, 3, P.inn); sym(1, 4, P.b); sym(2, 4, P.inn); sym(1, 5, P.b); }
      if (P.ear === "small") { sym(3, 3, P.d); sym(4, 3, P.d); }
      if (P.ear === "sheep") { sym(2, 5, P.d); sym(2, 6, P.d); sym(3, 6, P.d); }
      if (P.wool) { sym(4, 2, "#ffffff"); sym(6, 1, "#ffffff"); sym(3, 3, "#ffffff"); sym(5, 2, P.d); }
      if (P.ear === "bunny") { for (let y = 0; y <= 3; y++) { sym(4, y, P.b); sym(5, y, y > 0 && y < 3 ? P.inn : P.b); } sym(5, 0, null); }
      // body
      rect(4, 10, 8, 3, P.b); rect(5, 13, 6, 1, P.b);
      if (P.body) { rect(4, 10, 8, 3, P.body); rect(5, 13, 6, 1, P.body); }
      if (P.face === "peng") rect(5, 10, 6, 4, P.c); else if (P.body) { /* dark body, no belly */ } else if (P.belly) rect(6, 11, 4, 3, P.belly); else if (sp !== "crow") rect(6, 11, 4, 3, P.c); else rect(6, 11, 4, 2, P.c);
      // head
      for (let y = 2; y <= 11; y++) for (let x = 1; x <= 14; x++) {
        const a = (x - 7.5) / 5.4, b = (y - 6.6) / 4.3; if (a * a + b * b <= 1) set(x, y, P.b);
      }
      if (P.face === "peng") { for (let y = 5; y <= 10; y++) for (let x = 3; x <= 12; x++) { const a = (x - 7.5) / 4.2, b = (y - 7.6) / 2.9; if (a * a + b * b <= 1) set(x, y, P.c); } }
      if (P.face === "owl") { for (let y = 4; y <= 10; y++) for (let x = 3; x <= 12; x++) { const a = (x - 7.5) / 4.6, b = (y - 7) / 3.2; if (a * a + b * b <= 1) set(x, y, P.c); } }
      if (P.face === "hog") { for (let y = 5; y <= 11; y++) for (let x = 2; x <= 13; x++) { const a = (x - 7.5) / 4.4, b = (y - 8.4) / 2.9; if (a * a + b * b <= 1) set(x, y, P.c); } }
      if (P.spines) {
        for (let x = 2; x <= 13; x++) for (let y = 1; y <= 5; y++) { const a = (x - 7.5) / 6, b = (y - 5.2) / 3.6; if (a * a + b * b <= 1 && y <= 5 - (Math.abs(x - 7.5) > 4 ? -1 : 0)) set(x, y, (x + y) % 2 ? P.d : "#7a5a40"); }
        [2, 5, 8, 11, 13].forEach(x => set(x, x === 2 || x === 13 ? 3 : 1, P.d)); sym(1, 5, P.d); sym(1, 6, P.d);
      }
      if (P.rp) { sym(4, 4, P.c); sym(5, 4, P.c); sym(2, 7, P.c); sym(3, 7, P.c); sym(3, 8, P.c); sym(4, 9, P.c); sym(5, 8, P.d); }
      if (P.crown) { rect(7, 2, 2, 2, P.crown); rect(4, 9, 8, 2, P.neck); }
      if (P.muzzle) { rect(6, 8, 4, 2, P.c); if (P.muzzle === 2) { sym(4, 8, P.c); sym(5, 9, P.c); } }
      if (P.patch) { sym(4, 6, P.patch); sym(5, 6, P.patch); sym(4, 7, P.patch); sym(5, 7, P.patch); sym(4, 8, P.patch); }
      if (P.mask) { sym(4, 6, P.mask); sym(5, 6, P.mask); sym(4, 7, P.mask); sym(3, 7, P.mask); }
      if (P.stripes) { set(7, 3, P.d); set(8, 3, P.d); sym(6, 4, P.d); }
      if (P.shine) { set(6, 4, P.shine); set(7, 3, P.shine); }
      if (P.ear === "frog") {                        // frog: eye bulges on top of the head
        [[3, 7], [10, 13]].forEach(([x0]) => { rect(x0, 2, 3, 3, P.b); });
        if (!blink) { set(4, 3, "#ffffff"); set(5, 3, P.o); set(10, 3, P.o); set(11, 3, "#ffffff"); set(4, 2, "#ffffff"); set(11, 2, "#ffffff"); }
        else { set(4, 3, P.o); set(5, 3, P.o); set(10, 3, P.o); set(11, 3, P.o); }
        rect(6, 8, 4, 1, P.o); set(5, 7, P.o); set(10, 7, P.o);
      } else if (P.face === "owl") {
        if (!blink) { rect(4, 5, 3, 3, P.eye); rect(9, 5, 3, 3, P.eye); set(5, 6, P.o); set(10, 6, P.o); }
        else { rect(4, 6, 3, 1, P.o); rect(9, 6, 3, 1, P.o); }
        set(7, 8, P.beak); set(8, 8, P.beak); set(7, 9, P.beak);
      } else {
        const ec = P.eyeW ? "#eef1ff" : P.o;
        if (!blink) { set(5, 6, ec); set(5, 7, ec); set(10, 6, ec); set(10, 7, ec); if (!P.eyeW) { set(5, 6, "#ffffff"); set(10, 6, "#ffffff"); set(5, 6, P.o); set(10, 6, P.o); } }
        else { set(5, 7, P.o); set(6, 7, P.o); set(9, 7, P.o); set(10, 7, P.o); }
        if (P.beak) { set(7, 8, P.beak); set(8, 8, P.beak); if (sp === "crow") { set(7, 9, P.beak); set(8, 9, "#9ea2b8"); } if (sp === "crane") { set(7, 9, P.beak); set(7, 10, P.beak); } }
        else { set(7, 8, P.o); set(8, 8, P.o); }
      }
      if (P.nose) { set(7, 8, P.nose); set(8, 8, P.nose); }
      if (P.teeth) { set(7, 9, "#ffffff"); set(8, 9, "#ffffff"); set(7, 10, P.o); set(8, 10, P.o); }
      if (P.bignose) { rect(7, 7, 2, 3, P.bignose); set(6, 8, P.bignose); set(9, 8, P.bignose); }
      if (P.cheek) { set(4, 8, P.cheek); set(11, 8, P.cheek); }
      if (fit) dress(set, rect, fit);
      // feet: 0 stand, 1/2 alternate steps
      const fc = P.feet || P.d;
      if (legs !== 1) { set(5, 14, fc); set(6, 14, fc); }
      if (legs !== 2) { set(9, 14, fc); set(10, 14, fc); }
      // outline
      const out = g.map(r => r.slice());
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        if (g[y][x]) continue;
        if ((g[y - 1] || [])[x] || (g[y + 1] || [])[x] || g[y][x - 1] || g[y][x + 1]) out[y][x] = P.o;
      }
      const cv = document.createElement("canvas"); cv.width = cv.height = 16;
      const cx = cv.getContext("2d");
      out.forEach((r, y) => r.forEach((c, x) => { if (c) { cx.fillStyle = c; cx.fillRect(x, y, 1, 1); } }));
      sprites.set(key, cv);
      return cv;
    }

    /* ============================================================== model */
    function prevRun(a) {
      try {
        if (a.kind === "once") { const t = Date.parse(a.at); return t <= now() ? t : null; }
        const c = a.cron; if (!c || !Array.isArray(c.days)) return null;
        for (let k = 0; k < 8; k++) {
          const d = new Date(now() - k * 864e5);
          const [y, mo, dd] = ymd(d).split("-").map(Number);
          const wd = new Date(Date.UTC(y, mo - 1, dd)).getUTCDay();
          if (!c.days.includes(wd)) continue;
          const ts = [[c.h, c.m]].concat((Array.isArray(c.also) ? c.also : []).map(x => String(x).split(":").map(Number)).filter(x => x.length === 2 && !isNaN(x[0]) && !isNaN(x[1])))
            .map(([h, m]) => zoned(y, mo, dd, h, m, c.tz || "Europe/Madrid")).filter(t => t <= now());
          if (ts.length) return Math.max(...ts);
        }
      } catch (e) { /* malformed agent: treat as never run */ }
      return null;
    }
    function safeNext(a) {
      try { if (a.kind === "once" ? !a.at : !(a.cron && Array.isArray(a.cron.days))) return null; return nextRun(a); } catch (e) { return null; }
    }
    const lastOf = a => (a && a.last && typeof a.last === "object") ? a.last : null;
    function workInfo(a, office) {
      const lr = lastOf(a), lt = lr ? Date.parse(lr.at) : NaN;
      if (lr && lr.status === "running") return { on: true, since: isNaN(lt) ? now() : lt };
      const p = prevRun(a);
      if (p && now() - p >= 0 && now() - p < WORK_MS && !(lt >= p)) return { on: true, since: p };
      if (office && office.kind === "kaze" && (S.runs || []).some(r => r.repo === "kaze" && r.status && r.status !== "completed")) return { on: true, since: now() - 5 * 6e4 };
      return { on: false };
    }
    const madridHour = () => +fmt(new Date(), { hour: "numeric", hourCycle: "h23" });
    const isNight = () => { const h = madridHour(); return h >= 23 || h < 7; };

    let M = null;                                   // current model
    function model() {
      const d = D();
      const agents = (Array.isArray(d.agents) ? d.agents : []).filter(a => a && a.id);
      const offs = (Array.isArray(d.offices) && d.offices.length ? d.offices : DEF_OFF).filter(o => o && o.id);
      const offById = new Map(offs.map(o => [o.id, o]));
      let mins = (Array.isArray(d.ministries) && d.ministries.length ? d.ministries : offs.map(o => ({ id: "m_" + o.id, name: o.name, zh: o.jp, captain: null, offices: [o.id] })))
        .filter(m => m && m.id).slice(0, 10);
      const ch = d.chair && typeof d.chair === "object" ? d.chair : {};
      const chairA = { id: "chair", name: ch.name || "Hiro", title: ch.title || "Chairman", titleZh: ch.titleZh || "主席", chair: true,
        what: ch.does ? "Approves: " + String(ch.does).replace(/^approves:\s*/i, "") : "Approves: sends emails, merges PRs, submits." };
      const isCap = a => a.rank === "standing" || a.reportsTo === "chair";
      /* extra floors come from data (hq.json floorDefs): their offices are rooms of their own, and their agents and crews live in them */
      const LABK = new Set(["research", "review"]);
      let FDEFS = (Array.isArray(d.floorDefs) ? d.floorDefs : []).filter(f => f && f.key && Array.isArray(f.offices) && !["chair", "committee", "ministries", "cadres"].includes(f.key));
      if (!FDEFS.length && offs.some(o => LABK.has(o.kind))) FDEFS = [{ key: "lab", name: "Policy Research Office", zh: "中央政策研究室", after: "committee", offices: offs.filter(o => LABK.has(o.kind)).map(o => o.id), per: 2, h: 12 }];
      const direct = new Set(FDEFS.flatMap(f => f.offices).filter(id => offById.has(id)));
      const labOf = a => { const o = offById.get(a.office); return o && direct.has(o.id) ? o : null; };
      mins = mins.filter(m => !((m.offices || []).length && (m.offices || []).every(id => direct.has(id))));
      const sizeOf = (a, cadre) => cadre ? 1 : a.id === "a_sec" ? 1.6 : isCap(a) ? 1.45 : 1.2;
      const fitOf = (a, m) => {
        if (a.id === "a_sec" && !m) return { k: "marshal" };
        const lo = labOf(a); if (!lo) return null;
        if (lo.kind === "kumo") return { k: "hardhat", acc: a.color || (m && m.color) };
        if (lo.kind === "credit") return { k: "inspector" };
        if (!LABK.has(lo.kind)) return null;
        if (!m) return { k: "coat", lead: true, acc: "#ffcf5a" };
        return { k: "coat", acc: m.color || (m.group === "assistant" ? "#b9a3ff" : "#7fe0c8"), gog: m.group === "researcher" };
      };
      const caps = agents.filter(isCap);
      const capOrder = id => { const i = mins.findIndex(m => m.captain === id); return i < 0 ? 99 : i; };
      caps.sort((a, b) => capOrder(a.id) - capOrder(b.id));
      const kindOf = m => { const o = offById.get((m.offices || [])[0]); return m.id === "m_general" || (o && o.kind === "general") ? "general" : (o && o.kind) || "other"; };
      const minOf = a => mins.find(m => (m.offices || []).includes(a.office)) || mins.find(m => m.captain === a.reportsTo) || mins.find(m => m.captain === a.id) || mins[0];
      const spOf = (a, i) => { const def = DEF_MAP[a.id] || []; return SPECIES.includes(a.creature) ? a.creature : (def[1] || SPECIES[hash(a.id || i) % 11]); };
      const members = [];
      const mem = (m) => { members.push(m); return m; };
      // Fumi the secretary sits at the front of the Chairman's office; tapping her opens the Mail page
      const sec = ch.secretary && typeof ch.secretary === "object" ? ch.secretary : {};
      const secA = { id: "secretary", name: sec.name || "Fumi", title: "Secretary", titleZh: "秘书", what: "Keeps your inbox: every email, one line each" };
      const chairM = mem({ id: "chair", name: chairA.name, species: SPECIES.includes(ch.creature) ? ch.creature : "redpanda", role: chairA.title + " · " + chairA.titleZh, agent: chairA, lead: true, office: "chair", chair: true, homeKind: "chair", sz: 2, fit: { k: "gold" } });
      mem({ id: "secretary", name: secA.name, species: SPECIES.includes(sec.creature) ? sec.creature : "crow", role: "Secretary · 秘书 · tap to open your mail", agent: secA, office: "chair", homeKind: "chair", secretary: true, sz: 1.2, fit: null });
      caps.forEach(a => { const mn = minOf(a); mem({ id: a.id, name: a.name || a.id, species: spOf(a), role: a.role || "", title: a.title, titleZh: a.titleZh, agent: a, lead: true, office: "committee", homeKind: mn ? kindOf(mn) : "other", captain: true, sz: sizeOf(a), fit: fitOf(a) }); });
      const deps = agents.filter(a => !isCap(a));
      deps.forEach(a => { if (a.noLead && labOf(a)) return; const mn = minOf(a), lo = labOf(a); mem({ id: a.id, name: a.name || a.id, species: spOf(a), role: a.role || "", title: a.title, titleZh: a.titleZh, agent: a, lead: true, office: lo ? lo.id : mn ? mn.id : "committee", homeKind: lo ? lo.kind : mn ? kindOf(mn) : "other", sz: sizeOf(a), fit: fitOf(a) }); });
      const cadRooms = [];
      [...caps, ...deps].forEach(a => {
        const crew = (Array.isArray(a.crew) ? a.crew : []).filter(m => m && typeof m === "object").slice(0, 12);
        if (!crew.length) return;
        const rid = "cad_" + a.id, mn = minOf(a), lo = labOf(a);
        if (!lo) cadRooms.push({ id: rid, name: (a.name || a.id) + " cadres", jp: "干部", kind: "cadres", boss: a.id });
        crew.forEach((m, i) => { const id = a.id + "/" + (m.id || i); mem({ id, name: m.name || "cadre " + (i + 1), species: SPECIES.includes(m.creature) ? m.creature : SPECIES[hash(id) % 11], role: m.role || "", agent: a, crew: m, lead: !!(a.noLead && lo), office: lo ? lo.id : rid, homeKind: lo ? lo.kind : mn ? kindOf(mn) : "other", sz: 1, fit: fitOf(a, m), seatKey: m.seat || null }); });
      });
      const room = (o, extra) => Object.assign({ jp: "", kind: "other" }, o, extra, { members: members.filter(m => m.office === o.id) });
      const floors = [
        { key: "chair", name: "Chairman", zh: "主席办公室", rooms: [room({ id: "chair", name: "Chairman's office", jp: "主席", kind: "chair" })] },
        { key: "committee", name: "Standing Committee", zh: "常务委员会", rooms: [room({ id: "committee", name: "Standing Committee", jp: "常委", kind: "committee" })] },
        { key: "ministries", name: "Ministries", zh: "部委", rooms: mins.map(m => room({ id: m.id, name: m.name || m.id, jp: m.zh || "", kind: kindOf(m) }, { captain: m.captain })) },
        { key: "cadres", name: "Cadres", zh: "干部", rooms: cadRooms.map(r => room(r)) },
        { key: "lobby", name: "Lobby", zh: "大堂", rooms: [room(LOBBY)] },     // ground floor: reception + the census board
      ];
      FDEFS.slice(0, 6).forEach(fd => {                // data floors go after the floor they name (default: after the committee)
        const rs = fd.offices.map(id => offById.get(id)).filter(Boolean).map(o => room({ id: o.id, name: o.name || o.id, jp: o.jp || "", kind: o.kind }));
        if (!rs.length) return;
        let at = floors.findIndex(f => f.key === (fd.after || "committee")); if (at < 0) at = 1;
        floors.splice(at + 1, 0, { key: String(fd.key), name: fd.name || fd.key, zh: fd.zh || "", rooms: rs, per: Math.max(1, Math.min(5, +fd.per || rs.length)), h: Math.max(9, Math.min(14, +fd.h || 11)) });
      });
      floors.splice(0, floors.length, ...floors.filter(f => f.rooms.length));
      const rooms = floors.flatMap(f => f.rooms.map(r => Object.assign(r, { floorKey: f.key })));
      const memos = (Array.isArray(d.memos) ? d.memos : []).filter(m => m && m.from).map(m => Object.assign({ t: Date.parse(m.at) }, m)).filter(m => !isNaN(m.t)).sort((a, b) => b.t - a.t);
      /* social credit: everyone starts at 100; only entries the court approved (or the Chairman decreed) count.
         The court (review committee), the bureau itself and the Chairman are exempt. */
      const credits = (Array.isArray(d.credits) ? d.credits : []).filter(e => e && e.id && e.agent).map(e => Object.assign({ t: Date.parse(e.at) || 0 }, e)).sort((a, b) => b.t - a.t);
      const exempt = a => { const o = offById.get(a.office); return !!(o && (o.kind === "review" || o.kind === "credit")); };
      const scores = new Map();
      agents.forEach(a => { if (!exempt(a)) scores.set(a.id, { score: 100, week: 0, pending: 0, veto: null }); });
      const wk = Date.now() - 7 * 864e5, PEN = Date.now() - 30 * 864e5;
      // credit restoration: a penalty stops counting after 30 days, or earlier once the court approves a
      // "restoration" for it (the agent fixed the cause). A veto puts an agent under review until the court
      // approves a "clearance" (two clean nights).
      const ok = credits.filter(e => e.status === "approved");
      const restored = new Set(ok.filter(e => e.kind === "restoration" && e.restores).map(e => e.restores));
      const cleared = new Set(ok.filter(e => e.kind === "clearance" && e.clears).map(e => e.clears));
      credits.forEach(e => {
        e.restored = restored.has(e.id); e.expired = (+e.delta || 0) < 0 && !e.restored && e.t < PEN; e.cleared = cleared.has(e.id);
        const id = String(e.agent).split("/")[0], sc = scores.get(id); if (!sc) return;
        if (e.status === "proposed") { sc.pending++; return; }
        if (e.status !== "approved" || e.kind === "restoration" || e.kind === "clearance") return;
        if (e.kind === "veto" && !e.cleared && !sc.veto) sc.veto = e;
        const d = +e.delta || 0; if (d < 0 && (e.restored || e.expired)) return;
        sc.score += d; if (e.t >= wk) sc.week += d;
      });
      members.forEach(m => { const sc = m.agent && scores.get(m.agent.id); if (sc) { m.score = sc; m.star = m.lead && sc.score >= 150 && !sc.veto; m.warn = m.lead && (sc.score < 60 || !!sc.veto); } });
      const inspections = (Array.isArray(d.inspections) ? d.inspections : []).filter(x => x && x.id).map(x => Object.assign({ t: Date.parse(x.at) || 0 }, x)).sort((a, b) => b.t - a.t);
      const motions = (Array.isArray(d.motions) ? d.motions : []).filter(m => m && m.id).map(m => Object.assign({ t: Date.parse(m.at) || 0 }, m)).sort((a, b) => b.t - a.t || (b.no || 0) - (a.no || 0));
      const findings = (Array.isArray(d.findings) ? d.findings : []).filter(f => f && f.id).map(f => Object.assign({ t: Date.parse(f.at) || 0 }, f)).sort((a, b) => b.t - a.t);
      return { rooms, floors, members: members.slice(0, 64), agents, chairA, chairM, memos, mins, motions, findings, credits, scores, inspections };
    }
    /* ============================================================= layout */
    let L = null;                                   // layout: world size, rooms with geometry
    function layout(narrow) {
      const W = narrow ? 24 : 46;
      const x0 = 3, x1 = narrow ? W - 1 : W - 3, CW = x1 - x0;
      const per = { ministries: narrow ? 2 : 5, cadres: narrow ? 2 : 4, lobby: 1 };
      const HH = { chair: 10, committee: 11, ministries: 10, cadres: 9, lobby: 9 };
      const floors = [], geo = []; let y = 2;
      M.floors.forEach(f => {
        const fl = { key: f.key, name: f.name, zh: f.zh, y0: y, rows: [] };
        y += 1;                                     // label slab
        const n = per[f.key] || (f.per ? (narrow ? Math.min(f.per, 1) : f.per) : 1), h = HH[f.key] || f.h || 10;
        for (let i = 0; i < f.rooms.length; i += n) {
          const row = f.rooms.slice(i, i + n);
          const wts = row.map(r => f.key === "cadres" ? Math.max(2, r.members.length + 1) : 1);
          const tot = wts.reduce((a, b) => a + b, 0);
          let x = x0, left = CW;
          row.forEach((r, j) => {
            const w = j === row.length - 1 ? left : Math.round(CW * wts[j] / tot);
            geo.push(furnish(Object.assign({}, r, { X: x, Y: y, w, h, top: f.key === "chair", fi: floors.length })));
            x += w; left -= w;
          });
          fl.rows.push(y);
          y += h;
          if (i + n < f.rooms.length) y += 1;       // thin slab between rows of one floor
        }
        fl.y1 = y; floors.push(fl);
      });
      floors.forEach((fl, i) => { fl.num = floors.length - i; });
      return { W, H: y + 1, rooms: geo, narrow, floors, x0, x1 };
    }
    function furnish(r) {
      const K = KIND[r.kind] || KIND.other;
      r.K = K; r.blocked = new Set(); r.items = []; r.desks = [];
      const bx = (x, y) => r.blocked.add(x + "," + y);
      const fx0 = r.X + 1, fx1 = r.X + r.w - 2, fy0 = r.Y + 2, fy1 = r.Y + r.h - 2;
      r.floor = { fx0, fx1, fy0, fy1 };
      const rnd = rng(hash(r.id));
      // whiteboard on the back wall, left; coffee in the back-right corner
      r.board = { x: (r.X + 1) * T + 6, y: r.Y * T + 6, w: 3 * T - 4, h: 18, tx: r.X + 2, ty: fy0 };
      if (r.id !== "lobby") {
        r.coffee = { tx: fx1, ty: fy0, ax: fx1 - 1, ay: fy0 }; bx(fx1, fy0);
        r.items.push({ kind: "coffee", x: fx1 * T, y: fy0 * T, key: fy0 * T + 15 });
      }
      // plants in the front corners
      [[fx0, fy1], [fx1, fy1]].forEach(([x, y], i) => { if (r.id === "lobby" && i === 1) return; bx(x, y); r.items.push({ kind: "plant", x: x * T, y: y * T, key: y * T + 15, v: Math.floor(rnd() * 3) }); });
      if (r.id === "lobby") {
        // reception counter, sofa, departure board
        const cx = Math.round((fx0 + fx1) / 2) - 1, cy = fy0 + 2;
        for (let i = 0; i < 4; i++) bx(cx + i - 1, cy);
        r.items.push({ kind: "counter", x: (cx - 1) * T, y: cy * T, w: 4 * T, key: cy * T + 12 });
        const sy = fy1 - 1, sx = fx0 + 1;
        for (let i = 0; i < 3; i++) bx(sx + i, sy);
        r.items.push({ kind: "sofa", x: sx * T, y: sy * T, w: 3 * T, key: sy * T + 10 });
        r.seats = [0, 1, 2].map(i => ({ x: (sx + i) * T + 8, y: sy * T + 12, ax: sx + i, ay: sy - 1 }));
        bx(fx1, fy1); r.items.push({ kind: "plant", x: fx1 * T, y: fy1 * T, key: fy1 * T + 15, v: 2 });
        const cw = Math.min(18, r.w - 8);            // the census board: real numbers about the society
        r.board = { x: (r.X + Math.floor((r.w - cw) / 2)) * T, y: r.Y * T + 8, w: cw * T, h: 2 * T - 10, census: true };   // starts below the nameplate
        r.desks = r.seats;
        return r;
      }
      if (r.kind === "chair") {                    // big desk with the approval tray and the seal
        r.board = null;
        const cx = Math.round((fx0 + fx1) / 2), dy = fy0 + 3;
        for (let i = -1; i <= 1; i++) bx(cx + i, dy);
        const desk = { x: cx * T + 8, y: dy * T + 7, ax: cx, ay: dy - 1, dx: cx - 1, dy, big: true };
        r.desks = [desk];
        r.items.push({ kind: "bigdesk", x: (cx - 1) * T, y: dy * T, w: 3 * T, key: dy * T + 8, desk });
        const sy = fy1 - 1, sx = fx0 + 1;
        for (let i = 0; i < 3; i++) bx(sx + i, sy);
        r.items.push({ kind: "sofa", x: sx * T, y: sy * T, w: 3 * T, key: sy * T + 10 });
        r.trayAt = { x: (cx - 1) * T + 4, y: dy * T - 2 };
        if (r.members.length > 1) {                // the secretary's desk: in front of the Chairman, to his right
          const sdx = Math.min(fx1 - 1, cx + 2), sdy = Math.min(fy1 - 1, dy + 2);
          bx(sdx, sdy); bx(sdx + 1, sdy);
          const sd = { x: sdx * T + T, y: sdy * T + 7, ax: sdx, ay: sdy - 1, dx: sdx, dy: sdy, used: false };
          r.desks.push(sd); r.items.push({ kind: "desk", x: sdx * T, y: sdy * T, key: sdy * T + 8, desk: sd, mail: true });
        }
        return r;
      }
      if (r.kind === "committee" || r.kind === "review") {   // long table, seats, one desk each (review: + the vote board)
        r.board = null;
        if (r.kind === "review") { const vw = Math.min(14, r.w - 6); r.board = { x: (r.X + 2) * T, y: r.Y * T + 3, w: vw * T, h: 2 * T - 5, vote: true }; }
        const n = Math.max(1, r.members.length), tw = Math.min(fx1 - fx0 - 3, n * 3 + 1), tx = Math.round((fx0 + fx1 + 1) / 2 - tw / 2), ty = fy0 + 1;
        for (let i = 0; i < tw; i++) { bx(tx + i, ty); bx(tx + i, ty + 1); }
        r.items.push({ kind: "table", x: tx * T, y: ty * T, w: tw * T, key: ty * T + 2 * T - 2, lab: r.kind === "review" });
        r.table = { x: (tx + tw / 2) * T, y: (ty + 1) * T };
        r.seats = r.members.map((m, i) => { const sx = tx + 1 + Math.round(i * (tw - 2) / Math.max(1, n - 1 || 1)); return { tx: Math.min(tx + tw - 1, sx), ty: ty + 2, face: i % 2 ? -1 : 1 }; });
        const dyy = ty + 5, span = fx1 - fx0 - 2, step = Math.max(3, Math.floor(span / n));
        r.members.forEach((m, i) => {
          const dx = Math.min(fx1 - 2, fx0 + 1 + Math.round((span - step * (n - 1) - 2) / 2) + i * step);
          bx(dx, dyy); bx(dx + 1, dyy);
          const desk = { x: dx * T + T, y: dyy * T + 7, ax: dx, ay: dyy - 1, dx, dy: dyy, used: false };
          r.desks.push(desk); r.items.push({ kind: "desk", x: dx * T, y: dyy * T, key: dyy * T + 8, desk });
        });
        if (!r.desks.length) r.desks.push({ x: (fx0 + 2) * T + 8, y: (fy0 + 4) * T + 11, ax: fx0 + 2, ay: fy0 + 4 });
        return r;
      }
      if (r.kind === "research") {                 // flask shelf + microscope bench; whiteboard counts today's findings
        bx(fx0, fy0 + 1); bx(fx0, fy0 + 2);
        r.items.push({ kind: "flasks", x: fx0 * T, y: (fy0 + 1) * T, key: (fy0 + 2) * T + 15 });
        bx(fx0 + 1, fy1); bx(fx0 + 2, fy1); r.items.push({ kind: "scope", x: (fx0 + 1) * T, y: fy1 * T, w: 2 * T, key: fy1 * T + 13 });
        r.board.finds = true; r.board.w = 4 * T - 4;
      }
      if (r.kind === "credit") {                   // filing cabinets of evidence; the rankings board
        bx(fx0, fy0 + 1); bx(fx0, fy0 + 2);
        r.items.push({ kind: "cabinet", x: fx0 * T, y: (fy0 + 1) * T, key: (fy0 + 2) * T + 15 });
        const cw = Math.min(14, r.w - 8);
        r.board = { x: (r.X + Math.floor((r.w - cw) / 2)) * T, y: r.Y * T + 8, w: cw * T, h: 2 * T - 10, rank: true };
      }
      if (r.kind === "kumo") {                     // server racks; the board counts kumo PRs waiting for Hiro
        bx(fx0, fy0 + 1); bx(fx0, fy0 + 2); bx(fx1, fy0 + 1); bx(fx1, fy0 + 2);
        r.items.push({ kind: "rack", room: r, x: fx0 * T, y: (fy0 + 1) * T, key: (fy0 + 2) * T + 15 });
        r.items.push({ kind: "rack", room: r, x: fx1 * T, y: (fy0 + 1) * T, key: (fy0 + 2) * T + 15 });
        r.board.kumo = true; r.board.w = 5 * T - 4;
      }
      if (r.kind === "general") {                  // filing cabinets + mail cart
        bx(fx0, fy0 + 1); bx(fx0, fy0 + 2);
        r.items.push({ kind: "cabinet", x: fx0 * T, y: (fy0 + 1) * T, key: (fy0 + 2) * T + 15 });
        bx(fx0 + 1, fy1); r.items.push({ kind: "cart", x: (fx0 + 1) * T, y: fy1 * T, key: fy1 * T + 14 });
      }
      // special furniture
      if (r.kind === "mailroom") {
        bx(fx0, fy0 + 1); bx(fx0, fy0 + 2);
        r.items.push({ kind: "parcels", x: fx0 * T, y: (fy0 + 1) * T, key: (fy0 + 2) * T + 15 });
        bx(fx0 + 1, fy1); r.items.push({ kind: "cart", x: (fx0 + 1) * T, y: fy1 * T, key: fy1 * T + 14 });
      }
      if (r.kind === "workshop") {
        bx(fx0, fy0 + 1); bx(fx0, fy0 + 2);
        r.items.push({ kind: "rack", room: r, x: fx0 * T, y: (fy0 + 1) * T, key: (fy0 + 2) * T + 15 });
        bx(fx0 + 1, fy1); bx(fx0 + 2, fy1); r.items.push({ kind: "bench", x: (fx0 + 1) * T, y: fy1 * T, w: 2 * T, key: fy1 * T + 13 });
        r.board.bugs = true;
      }
      // desks
      const want = Math.max(K.desks, r.members.length, 1);
      const usableW = fx1 - fx0 - 2;               // keep a lane at each side
      const perRowMax = Math.max(1, Math.floor((usableW + 1) / 3));
      const rowsMax = Math.max(1, Math.floor((fy1 - fy0 - 1) / 3));
      const perRow = Math.min(perRowMax, want <= 3 ? want : Math.max(3, Math.ceil(want / rowsMax)));
      const nRows = Math.min(rowsMax, Math.ceil(want / perRow));
      const blockW = perRow * 3 - 1;
      const startX = fx0 + 1 + Math.max(0, Math.floor((fx1 - fx0 - 1 - blockW) / 2));
      for (let j = 0; j < nRows; j++) for (let i = 0; i < perRow && r.desks.length < want; i++) {
        const dx = startX + i * 3, dy = fy0 + 2 + j * 3;
        if (dx + 1 > fx1 - 1 || dy > fy1 - 1 || r.blocked.has(dx + "," + dy) || r.blocked.has((dx + 1) + "," + dy)) continue;
        bx(dx, dy); bx(dx + 1, dy);
        const desk = { x: dx * T + T, y: dy * T + 7, ax: dx, ay: dy - 1, dx, dy, used: false };
        r.desks.push(desk);
        r.items.push({ kind: "desk", x: dx * T, y: dy * T, key: dy * T + 8, desk, lab: r.kind === "research" });
      }
      if (!r.desks.length) r.desks.push({ x: (fx0 + 2) * T + 8, y: (fy0 + 1) * T + 11, ax: fx0 + 2, ay: fy0 + 1 });
      return r;
    }
    const walk = (r, x, y) => x >= r.floor.fx0 && x <= r.floor.fx1 && y >= r.floor.fy0 && y <= r.floor.fy1 && !r.blocked.has(x + "," + y);
    function bfs(r, sx, sy, gx, gy) {
      if (!walk(r, gx, gy)) return null;
      const k = (x, y) => x + "," + y, prev = new Map([[k(sx, sy), null]]), q = [[sx, sy]];
      while (q.length) {
        const [x, y] = q.shift();
        if (x === gx && y === gy) { const p = []; let c = k(x, y); while (c) { const [a, b] = c.split(",").map(Number); p.unshift([a, b]); c = prev.get(c); } return p.slice(1); }
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy, kk = k(nx, ny);
          if (!prev.has(kk) && walk(r, nx, ny)) { prev.set(kk, k(x, y)); q.push([nx, ny]); }
        }
      }
      return null;
    }
    const tc = (tx, ty) => ({ x: tx * T + 8, y: ty * T + 11 });
    function freeTiles(r) { const a = []; for (let y = r.floor.fy0; y <= r.floor.fy1; y++) for (let x = r.floor.fx0; x <= r.floor.fx1; x++) if (walk(r, x, y)) a.push([x, y]); return a; }

    /* ========================================================= creatures */
    let C = [];                                     // live creatures
    const P = [];                                   // particles
    function syncCreatures() {
      const old = new Map(C.map(c => [c.id, c]));
      C = [];
      L.rooms.forEach(r => {
        r.desks.forEach(d => { d.used = false; });
        r.members.forEach((m, i) => {
          const desk = r.desks[i % r.desks.length];
          const o = old.get(m.id);
          const c = o && o.room.id === r.id && L === o.L ? Object.assign(o, m, { room: r, desk }) : Object.assign({}, m, {
            room: r, desk, L, x: desk.x, y: desk.y, path: [], goal: null, act: "sit", t: 0.5 + Math.random() * 3,
            face: 1, step: 0, phase: Math.random() * 6.28, blinkAt: 1 + Math.random() * 4, blinkT: 0, emitT: 0, partner: null,
            work: { on: false }, workCache: { on: false },
          });
          if (!o || o.L !== L) { c.L = L; c.x = desk.x; c.y = desk.y; c.path = []; c.goal = null; c.act = "sit"; }
          desk.used = true;
          c.seat = r.seats && (r.kind === "committee" || r.kind === "review") ? r.seats[i] || null : null;
          if (c.seat) { c.seat.x = c.seat.tx * T + 8; c.seat.y = c.seat.ty * T + 11; }
          C.push(c);
        });
      });
    }
    function go(c, tx, ty, then) {
      const st = [Math.floor(c.x / T), Math.floor(c.y / T)];
      const p = bfs(c.room, st[0], st[1], tx, ty);
      if (!p) { c.goal = null; c.act = "idle"; c.t = 1 + Math.random() * 2; return false; }
      c.path = p.map(([x, y]) => tc(x, y));
      if (then.px) c.path.push(then.px);
      c.goal = then; c.act = "walk";
      return true;
    }
    const meetOn = r => r && (r.kind === "review" ? L.reviewing : L.meeting);
    function decide(c) {
      const r = c.room, W = c.work;
      c.partner = null;
      if (reduce) { c.act = "sit"; return; }
      if (c.secretary) return go(c, c.desk.ax, c.desk.ay, { act: "type", dur: 2 + Math.random() * 3, px: { x: c.desk.x, y: c.desk.y } });   // Fumi stays at her desk sorting mail, so she's always easy to tap
      if (c.seat && meetOn(r)) return go(c, c.seat.tx, c.seat.ty, { act: "meet", dur: 5 + Math.random() * 6, face: c.seat.face });
      if (W.on) {                                   // rush: desk ↔ whiteboard
        if (c.act === "type" && r.board && r.id !== "lobby") {
          const opts = []; for (let dx = -1; dx <= 3; dx++) for (let dy = 0; dy <= 1; dy++) if (walk(r, r.board.tx + dx, r.board.ty + dy) && !C.some(o => o !== c && o.goal && o.goal.bt === (r.board.tx + dx) + "," + (r.board.ty + dy))) opts.push([r.board.tx + dx, r.board.ty + dy]);
          const bt = opts.length ? opts[Math.floor(Math.random() * opts.length)] : [r.board.tx, r.board.ty];
          return go(c, bt[0], bt[1], { act: "board", dur: 1 + Math.random() * 1.2, face: -1, bt: bt.join() });
        }
        return go(c, c.desk.ax, c.desk.ay, { act: "type", dur: 1.6 + Math.random() * 2.4, px: { x: c.desk.x, y: c.desk.y } });
      }
      if (c.night) return go(c, c.desk.ax, c.desk.ay, { act: "sleep", dur: 30 + Math.random() * 40, px: { x: c.desk.x, y: c.desk.y } });
      const roll = Math.random();
      if (roll < 0.42) return go(c, c.desk.ax, c.desk.ay, { act: r.id === "lobby" ? "sit" : "type", dur: 4 + Math.random() * 7, px: { x: c.desk.x, y: c.desk.y } });
      if (roll < 0.58 && r.coffee) return go(c, r.coffee.ax, r.coffee.ay, { act: "coffee", dur: 2.5 + Math.random() * 2.5, face: 1 });
      if (roll < 0.74) {
        const mates = C.filter(o => o !== c && o.room === r && o.act !== "walk" && o.act !== "sleep" && !o.partner);
        if (mates.length) {
          const m = mates[Math.floor(Math.random() * mates.length)];
          const mx = Math.floor(m.x / T), my = Math.floor(m.y / T);
          for (const [dx, dy] of [[-1, 0], [1, 0], [0, 1], [0, -1]]) {
            if (walk(r, mx + dx, my + dy) && go(c, mx + dx, my + dy, { act: "chat", dur: 3 + Math.random() * 2, with: m })) return true;
          }
        }
      }
      const F = freeTiles(r); const [fx, fy] = F[Math.floor(Math.random() * F.length)] || [c.desk.ax, c.desk.ay];
      return go(c, fx, fy, { act: "idle", dur: 0.8 + Math.random() * 2.2 });
    }
    function update(dt, t) {
      const night = isNight();
      C.forEach(c => {
        c.work = c.workCache; c.night = night && !c.work.on && !(c.seat && meetOn(c.room));
        const speed = c.work.on ? 44 : 24;
        // blink
        c.blinkAt -= dt; if (c.blinkAt <= 0) { c.blinkT = 0.13; c.blinkAt = 2.2 + Math.random() * 3.5; }
        if (c.blinkT > 0) c.blinkT -= dt;
        if (c.act === "walk") {
          let left = speed * dt;
          while (left > 0 && c.path.length) {
            const p = c.path[0], dx = p.x - c.x, dy = p.y - c.y, dd = Math.hypot(dx, dy);
            if (Math.abs(dx) > 0.5) c.face = dx > 0 ? 1 : -1;
            if (dd <= left) { c.x = p.x; c.y = p.y; c.path.shift(); left -= dd; c.step += dd; }
            else { c.x += dx / dd * left; c.y += dy / dd * left; c.step += left; left = 0; }
          }
          if (!c.path.length) {
            const g = c.goal || { act: "idle", dur: 1 };
            c.act = g.act; c.t = g.dur; if (g.face) c.face = g.face;
            if (g.act === "chat" && g.with && g.with.room === c.room && g.with.act !== "walk") {
              const m = g.with; c.partner = m; m.partner = c; m.act = "chat"; m.t = g.dur + 0.3;
              c.face = m.x > c.x ? 1 : -1; m.face = -c.face;
            } else if (g.act === "chat") { c.act = "idle"; }
          }
          return;
        }
        // working state changes interrupt long idles / sleep
        if (c.seat && meetOn(c.room) && c.act !== "meet") c.t = Math.min(c.t, 0.2);
        if ((c.work.on && (c.act === "sleep" || c.act === "idle" || c.act === "sit" || c.act === "coffee")) || (!c.night && c.act === "sleep")) c.t = Math.min(c.t, 0.2);
        c.t -= dt;
        if (c.act === "type" || c.act === "board") {
          c.emitT -= dt;
          if (c.emitT <= 0 && !reduce) {
            c.emitT = c.work.on ? 0.07 : 0.22;
            const x = c.act === "type" ? c.desk.x + 6 : c.x + c.face * 6, y = c.act === "type" ? c.desk.y - 6 : c.y - 14;
            P.push({ x: x + (Math.random() * 6 - 3), y, vx: (Math.random() - 0.5) * 14, vy: -14 - Math.random() * 16, life: 0.6 + Math.random() * 0.4, c: Math.random() < 0.6 ? "#ffb43a" : "#fff4d6" });
          }
        }
        if (c.act === "coffee" && Math.random() < dt * 6 && !reduce) P.push({ x: c.room.coffee.tx * T + 5 + Math.random() * 4, y: c.room.coffee.ty * T - 2, vx: (Math.random() - 0.5) * 4, vy: -8, life: 1.2, c: "rgba(220,225,245,.55)" });
        if (c.t <= 0) { if (c.partner) { c.partner.partner = null; c.partner = null; } decide(c); }
      });
      for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 10 * dt; if (p.life <= 0) P.splice(i, 1); }
      if (P.length > 400) P.splice(0, P.length - 400);
    }

    /* ============================================================ drawing */
    const wrap = $("#bldMap"), cv = $("#bldCv"), ctx = cv.getContext("2d");
    const buf = document.createElement("canvas"), bx = buf.getContext("2d");
    const stat = document.createElement("canvas"), sx = stat.getContext("2d");
    const sky = document.createElement("canvas"), kx = sky.getContext("2d");
    let scale = 1, cssScale = 1, dpr = 1, staticAt = 0, staticKey = "";
    const R = (c, x, y, w, h, col) => { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };

    function skyColors(h) {
      if (h >= 7 && h < 17) return ["#4b6bb8", "#9cbbe8", 0];
      if (h >= 17 && h < 20) return ["#2a1f5c", "#ec8a62", 1];
      if (h >= 20 && h < 23) return ["#141a44", "#5a3a78", 2];
      return ["#070a1c", "#1d1848", 3];
    }
    function drawSky() {
      const h = madridHour(); const [top, bot, dark] = skyColors(h);
      sky.width = L.W * T; sky.height = 2 * T;
      const gr = kx.createLinearGradient(0, 0, 0, sky.height); gr.addColorStop(0, top); gr.addColorStop(1, bot);
      kx.fillStyle = gr; kx.fillRect(0, 0, sky.width, sky.height);
      const r = rng(77);
      if (dark >= 2) for (let i = 0; i < 40; i++) R(kx, r() * sky.width, r() * 12, 1, 1, "rgba(255,255,255," + (0.3 + r() * 0.6) + ")");
      if (dark >= 2) { R(kx, sky.width * 0.72, 3, 4, 4, "#fff4d6"); R(kx, sky.width * 0.72 + 1, 3, 3, 3, top); R(kx, sky.width * 0.72 + 2, 4, 2, 2, "#fff4d6"); }
      // distant ridge (generic mountain)
      kx.fillStyle = dark ? "rgba(40,36,90,.9)" : "rgba(110,130,190,.9)";
      kx.beginPath(); kx.moveTo(sky.width * 0.12, 24); kx.lineTo(sky.width * 0.2, 13); kx.lineTo(sky.width * 0.28, 24); kx.fill();
      R(kx, sky.width * 0.2 - 2, 13, 4, 2, dark ? "#c9ccd8" : "#ffffff");
      // skyline
      let x = 0; const bc = dark ? "#11143a" : "#3b4a86", lit = dark ? ["#ffb43a", "#ffd27a", "#8fb6ff"] : ["#cfe0ff"];
      while (x < sky.width) {
        const w = 6 + Math.floor(r() * 12), hh = 8 + Math.floor(r() * 20);
        R(kx, x, sky.height - hh, w, hh, bc);
        for (let yy = sky.height - hh + 2; yy < sky.height - 1; yy += 3) for (let xx = x + 1; xx < x + w - 1; xx += 2) if (r() < (dark ? 0.32 : 0.12)) R(kx, xx, yy, 1, 1, pick(r, lit));
        x += w + (r() < 0.3 ? 1 : 0);
      }
      // a lattice tower
      const tx = Math.floor(sky.width * 0.58);
      for (let y = 2; y < sky.height; y++) { const half = Math.floor((y - 2) / 5); R(kx, tx - half, y, half * 2 + 1, 1, y % 3 ? "#e8573f" : "#f4efe6"); }
      R(kx, tx - 3, 14, 7, 2, "#f4efe6");
      L.towerX = tx;
    }

    function drawStatic() {
      stat.width = L.W * T; stat.height = L.H * T + 8;
      const s = sx, W = stat.width;
      R(s, 0, 0, W, stat.height, "#070914");
      R(s, T / 2 - 2, T / 2 - 2, W - T + 4, L.H * T - T / 2 + 4, "#1c2150");
      R(s, T / 2, T / 2, W - T, L.H * T - T / 2, "#10142f");
      // floor slabs (concrete band with a gold edge); the first one of each floor carries the label
      const slabs = new Set();
      L.floors.forEach(fl => { slabs.add(fl.y0); fl.rows.slice(1).forEach(ry => slabs.add(ry - 1)); });
      slabs.forEach(sy => {
        R(s, T / 2, sy * T, W - T, T, "#1a1f47"); R(s, T / 2, sy * T, W - T, 2, "#2c336e");
        R(s, T / 2, sy * T + T - 2, W - T, 2, "#0b0e26");
        for (let x = T; x < W - T; x += 6) R(s, x, sy * T + 7, 3, 1, "#232a5c");
      });
      L.floors.forEach(fl => { R(s, L.x0 * T, fl.y0 * T + 3, 2, T - 6, "#ffb43a"); });
      // elevator shaft (left) and stairs (right, desktop)
      const sh0 = (L.floors[0] ? L.floors[0].y0 : 2) * T, sh1 = L.H * T - T / 2;
      R(s, T, sh0, 2 * T - 4, sh1 - sh0, "#0a0d22"); R(s, T, sh0, 1, sh1 - sh0, "#2c336e"); R(s, 3 * T - 5, sh0, 1, sh1 - sh0, "#2c336e");
      for (let y = sh0; y < sh1; y += 8) { R(s, T + 4, y, 1, 4, "#1e2450"); R(s, 3 * T - 9, y + 4, 1, 4, "#1e2450"); }
      L.shaft = { x: T, w: 2 * T - 4, y0: sh0, y1: sh1 };
      L.floors.forEach(fl => fl.rows.forEach(ry => { const dy = ry * T + 3 * T; R(s, T + 2, dy, 2 * T - 8, 2 * T, "#3a4170"); R(s, T + 3, dy + 1, 2 * T - 10, 2 * T - 1, "#262c58"); R(s, 2 * T - 2, dy + 1, 1, 2 * T - 1, "#10142f"); R(s, T + 6, dy - 5, 4, 3, "#0b0e1f"); }));
      if (!L.narrow) {
        const st0 = (L.W - 3) * T;
        L.floors.forEach(fl => fl.rows.forEach((ry, i) => {
          const h = (L.rooms.find(r => r.Y === ry) || { h: 10 }).h;
          R(s, st0, ry * T, 2 * T, h * T, "#141838");
          for (let k = 0; k < h * 2; k++) { const yy = ry * T + k * 8, xx = st0 + ((k % 8) < 4 ? (k % 4) * 7 : (3 - k % 4) * 7); R(s, xx + 2, yy + 2, 9, 3, "#2a3168"); R(s, xx + 2, yy + 2, 9, 1, "#3d4590"); }
        }));
      }
      L.rooms.forEach(r => drawRoom(s, r));
      // roof LED line + sign plate
      for (let x = T / 2; x < W - T / 2; x += 3) R(s, x, T / 2 - 4, 2, 2, (x / 3) % 2 ? "#ffb43a" : "#7a5320");
      const pw = 5 * T;
      L.hqX = W / 2;
      R(s, L.hqX - pw / 2, 2, pw, T + 4, "#0b0e1f"); R(s, L.hqX - pw / 2, T + 5, pw, 1, "#ffb43a"); R(s, L.hqX - pw / 2, 2, pw, 1, "#b3202a");
      staticAt = now();
    }
    function drawRoom(s, r) {
      const x = r.X * T, y = r.Y * T, w = r.w * T, h = r.h * T, K = r.K;
      // floor
      for (let ty = r.Y + 2; ty < r.Y + r.h - 1; ty++) for (let tx = r.X; tx < r.X + r.w; tx++) {
        R(s, tx * T, ty * T, T, T, ((tx + ty) % 2) ? "#1b2047" : "#1d234c");
        R(s, tx * T, ty * T, T, 1, "#171b3e");
      }
      // rug
      const rx = (r.floor.fx0 + 1) * T + 4, ry = (r.floor.fy0 + 1) * T + 4, rw = (r.floor.fx1 - r.floor.fx0 - 1) * T - 8, rh = (r.floor.fy1 - r.floor.fy0 - 1) * T - 8;
      if (rw > 0 && rh > 0) {
        s.globalAlpha = 0.7; R(s, rx, ry, rw, rh, K.rug); s.globalAlpha = 1;
        s.globalAlpha = 0.35; s.strokeStyle = K.edge; s.lineWidth = 1; s.strokeRect(rx + 2.5, ry + 2.5, rw - 5, rh - 5); s.globalAlpha = 1;
        for (let i = rx + 6; i < rx + rw - 6; i += 8) R(s, i, ry + 1, 2, 1, K.edge);
      }
      // back wall face
      R(s, x, y, w, 2 * T, "#262c63");
      R(s, x, y, w, 4, "#343b7c");
      R(s, x, y + 4, w, 1, "#4a52a0");
      R(s, x, y + 2 * T - 3, w, 3, "#161a3d");
      for (let i = x + 8; i < x + w; i += 16) R(s, i, y + 6, 1, 2 * T - 10, "#232960");
      // windows on the top row (or shelves/posters elsewhere)
      const wx0 = r.board ? r.board.x + r.board.w + 8 : x + 8;
      const wx1 = (r.id === "lobby" ? r.board.x - 8 : (r.coffee ? r.coffee.tx * T - 6 : x + w - 8));
      if (r.kind === "committee" || r.kind === "general") {   // red banner (+ bulletin board in the General Office)
        const bw0 = r.kind === "general" ? Math.min(6 * T, Math.max(3 * T, (wx1 - wx0) / 2)) : Math.min(14 * T, wx1 - wx0 - 8);
        const bxp = r.kind === "general" ? wx0 : Math.round(x + w / 2 - bw0 / 2);
        R(s, bxp, y + 7, bw0, 12, "#b3202a"); R(s, bxp, y + 7, bw0, 1, "#e8b34a"); R(s, bxp, y + 18, bw0, 1, "#e8b34a");
        for (let i = bxp + 6; i < bxp + bw0 - 6; i += 9) { R(s, i, y + 11, 5, 1, "#ffd76a"); R(s, i + 2, y + 10, 1, 4, "#ffd76a"); }
        r.banner = { x: bxp, y: y + 7, w: bw0, h: 12 };
        if (r.kind === "general") {
          const cx0 = bxp + bw0 + 10, cw = Math.max(0, Math.min(5 * T, wx1 - cx0));
          if (cw > 20) {
            R(s, cx0 - 1, y + 5, cw + 2, 23, "#6b4a30"); R(s, cx0, y + 6, cw, 21, "#b98a55");
            const rr = rng(hash(r.id) + 3);
            for (let i = 0; i < Math.floor(cw / 9); i++) { const px = cx0 + 2 + i * 9 + Math.floor(rr() * 2), py = y + 8 + Math.floor(rr() * 8); R(s, px, py, 7, 8, pick(rr, ["#f4efe6", "#ffd27a", "#f2a9b8", "#cfe0ff"])); R(s, px + 3, py, 1, 1, "#d8322a"); R(s, px + 1, py + 3, 4, 1, "#8c90a8"); }
          }
        }
      } else if (r.kind === "mailroom" || r.kind === "workshop") {
        for (let wx = wx0; wx + 26 <= wx1; wx += 34) {
          if (r.kind === "mailroom") {                // pigeonholes
            R(s, wx, y + 7, 26, 21, "#5a3e2a"); R(s, wx + 1, y + 8, 24, 19, "#3a281c");
            const rr = rng(hash(r.id) + wx);
            for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) {
              const hx = wx + 2 + i * 6, hy = y + 9 + j * 6; R(s, hx, hy, 5, 5, "#24180f");
              if (rr() < 0.6) R(s, hx + 1, hy + 2, 3, 2, pick(rr, ["#f4efe6", "#e9ecf6", "#ffd27a", "#f2a9b8"]));
            }
          } else {                                    // tools pegboard
            R(s, wx, y + 7, 26, 21, "#3a4248"); R(s, wx + 1, y + 8, 24, 19, "#2c3338");
            for (let i = wx + 3; i < wx + 25; i += 3) for (let j = y + 10; j < y + 27; j += 3) R(s, i, j, 1, 1, "#20262a");
            R(s, wx + 4, y + 10, 1, 9, "#c9ccd8"); R(s, wx + 3, y + 10, 3, 2, "#c9ccd8");          // spanner
            R(s, wx + 9, y + 11, 2, 7, "#d8574a"); R(s, wx + 9, y + 18, 2, 4, "#8c90a8");           // screwdriver
            R(s, wx + 15, y + 10, 6, 3, "#8c90a8"); R(s, wx + 17, y + 13, 2, 8, "#7a5641");          // hammer
            R(s, wx + 3, y + 23, 20, 2, "#ffb43a");                                                 // tape
          }
        }
      } else if (r.top) {
        if (r.kind === "chair") {                    // a red banner over the desk, windows either side
          const bw0 = 5 * T, bxp = Math.round(x + w / 2 - bw0 / 2);
          R(s, bxp, y + 6, bw0, 14, "#b3202a"); R(s, bxp, y + 6, bw0, 1, "#ffcf5a"); R(s, bxp, y + 19, bw0, 1, "#ffcf5a");
          R(s, bxp + bw0 / 2 - 4, y + 9, 8, 8, "#ffcf5a"); R(s, bxp + bw0 / 2 - 3, y + 10, 6, 6, "#b3202a"); R(s, bxp + bw0 / 2 - 1, y + 11, 2, 4, "#ffcf5a");
          r.banner = { x: bxp, y: y + 6, w: bw0, h: 14 };
        }
        for (let wx = wx0; wx + 22 <= wx1; wx += 30) {
          if (r.banner && wx + 24 > r.banner.x - 4 && wx < r.banner.x + r.banner.w + 4) continue;
          R(s, wx - 1, y + 6, 24, 21, "#0d1029");
          s.drawImage(sky, wx, 0, 22, 2 * T, wx, y + 7, 22, 19);
          R(s, wx + 10, y + 7, 2, 19, "#0d1029"); R(s, wx - 1, y + 26, 24, 2, "#4a52a0");
          s.globalAlpha = 0.12; R(s, wx + 2, y + 8, 3, 8, "#ffffff"); s.globalAlpha = 1;
        }
      } else {
        const rr = rng(hash(r.id) + 5);
        for (let wx = wx0; wx + 26 <= wx1; wx += 34) {
          if (rr() < 0.55) {                         // bookshelf
            R(s, wx, y + 8, 26, 20, "#3a2a26"); R(s, wx + 1, y + 9, 24, 18, "#24181a");
            for (let sh = 0; sh < 2; sh++) { let bxp = wx + 2; while (bxp < wx + 23) { const bw = 1 + Math.floor(rr() * 2), bh = 5 + Math.floor(rr() * 3); R(s, bxp, y + 9 + sh * 9 + (8 - bh), bw, bh, pick(rr, ["#ec8a62", "#8fb6ff", "#ffb43a", "#b9a3ff", "#5fd39a", "#c9ccd8"])); bxp += bw + (rr() < 0.25 ? 1 : 0); } R(s, wx + 1, y + 17 + sh * 9, 24, 1, "#3a2a26"); }
          } else {                                   // framed poster: generic mountain + sun
            R(s, wx + 3, y + 8, 20, 17, "#c9ccd8"); R(s, wx + 4, y + 9, 18, 15, "#2b3a7a");
            R(s, wx + 15, y + 11, 4, 4, "#ec8a62");
            s.fillStyle = "#e8ecff"; s.beginPath(); s.moveTo(wx + 5, y + 23); s.lineTo(wx + 12, y + 14); s.lineTo(wx + 20, y + 23); s.fill();
            R(s, wx + 4, y + 21, 18, 3, "#1b2a5a");
          }
        }
      }
      // whiteboard / departures board
      const b = r.board;
      if (b && (b.vote || b.census || b.rank)) {    // vote / census / rankings board: dark tally board with a gold frame
        R(s, b.x - 2, b.y - 2, b.w + 4, b.h + 4, "#e8b34a"); R(s, b.x - 1, b.y - 1, b.w + 2, b.h + 2, "#5a4318"); R(s, b.x, b.y, b.w, b.h, "#07090f");
        R(s, b.x + 2, b.y + b.h, b.w - 4, 2, "#5b6080");
      } else if (b && (b.finds || b.kumo)) {        // findings / kumo PR board: plain whiteboard, text in hi-res
        R(s, b.x - 1, b.y - 1, b.w + 2, b.h + 2, "#8c90a8"); R(s, b.x, b.y, b.w, b.h, "#e9ecf6"); R(s, b.x + 2, b.y + b.h, b.w - 4, 2, "#5b6080");
      } else if (b && b.departures) {
        R(s, b.x - 1, b.y - 1, b.w + 2, b.h + 2, "#4a52a0"); R(s, b.x, b.y, b.w, b.h, "#05060f");
      } else if (b && b.bugs) {
        R(s, b.x - 1, b.y - 1, b.w + 2, b.h + 2, "#7a5641"); R(s, b.x, b.y, b.w, b.h, "#2f3a2f");
        R(s, b.x + 2, b.y + b.h, b.w - 4, 2, "#5b6080");
      } else if (b) {
        R(s, b.x - 1, b.y - 1, b.w + 2, b.h + 2, "#8c90a8"); R(s, b.x, b.y, b.w, b.h, "#e9ecf6");
        const rr = rng(hash(r.id) + 9);
        for (let i = 0; i < 3; i++) R(s, b.x + 3, b.y + 3 + i * 4, 8 + Math.floor(rr() * 14), 1, pick(rr, ["#3a4fb8", "#d8574a", "#2f8f5a"]));
        let px = b.x + b.w - 15, py = b.y + b.h - 4; s.fillStyle = "#d8574a";
        for (let i = 0; i < 6; i++) { const ny = b.y + b.h - 5 - Math.floor(rr() * 9); R(s, px, Math.min(py, ny), 1, Math.abs(py - ny) + 1, "#d8574a"); R(s, px, ny, 2, 1, "#d8574a"); px += 2; py = ny; }
        R(s, b.x + 2, b.y + b.h, b.w - 4, 2, "#5b6080");
      }
      // nameplate (text added in hi-res)
      const reserve = L && L.narrow && r.top ? 4 * T + 8 : 0;
      const pw = Math.min(w - 16 - reserve, 7 * T), px0 = x + (w - reserve) / 2 - pw / 2;
      r.plate = { x: px0, y: y - 6, w: pw, h: 11 };
      R(s, px0 - 1, y - 7, pw + 2, 13, "#4a52a0"); R(s, px0, y - 6, pw, 11, "#0b0e1f");
      // side + bottom walls (thin caps), door gap at the bottom centre
      R(s, x, y, 3, h, "#343b7c"); R(s, x + w - 3, y, 3, h, "#343b7c");
      R(s, x + 3, y + 2 * T, 1, h - 2 * T - 3, "#12153a");
      const dx0 = x + Math.floor(r.w / 2) * T - T, dx1 = dx0 + 2 * T;
      R(s, x, y + h - 4, dx0 - x, 4, "#343b7c"); R(s, dx1, y + h - 4, x + w - dx1, 4, "#343b7c");
      R(s, dx0 - 2, y + h - 6, 2, 6, "#4a52a0"); R(s, dx1, y + h - 6, 2, 6, "#4a52a0");
      R(s, dx0 + 4, y + h - 3, 2 * T - 8, 3, "#2b2d55");
      r.door = { x: dx0, y: y + h - 4, w: 2 * T };
    }

    function drawItem(c, it, t) {
      const x = it.x, y = it.y;
      if (it.kind === "bigdesk") {                   // the Chairman's desk: tray left, seal right
        R(c, x, y + 3, it.w, 8, "#6b2a22"); R(c, x, y + 3, it.w, 1, "#9a4a3a"); R(c, x, y + 11, it.w, 5, "#4a1c16");
        R(c, x + 2, y + 15, 3, 1, "#2a0e0a"); R(c, x + it.w - 5, y + 15, 3, 1, "#2a0e0a"); R(c, x + 2, y + 10, it.w - 4, 1, "#ffcf5a");
        R(c, x + 3, y - 1, 11, 5, "#c9ccd8"); R(c, x + 4, y, 9, 3, "#8c90a8");                   // tray
        const n = Math.min(5, L.inbox || 0); for (let i = 0; i < n; i++) R(c, x + 4, y - i * 1 + 1, 9, 1, i % 2 ? "#f4efe6" : "#ffd27a");
        R(c, x + it.w - 12, y, 6, 4, "#d8322a"); R(c, x + it.w - 11, y - 3, 4, 3, "#7a2a24"); R(c, x + it.w - 10, y - 4, 2, 1, "#ffcf5a");   // seal
        R(c, x + it.w / 2 - 4, y + 1, 8, 2, "#f4efe6"); R(c, x + it.w / 2 - 2, y + 1, 2, 2, "#d8322a");                  // a stamped page
        return;
      }
      if (it.kind === "table" && it.lab) {          // the review table: white lab bench with ballot cards
        R(c, x, y + 4, it.w, 2 * T - 6, "#dfe4ee"); R(c, x, y + 4, it.w, 2, "#ffffff"); R(c, x, y + 2 * T - 4, it.w, 2, "#8c90a8");
        for (let i = x + 10; i < x + it.w - 10; i += 24) { R(c, i, y + 10, 5, 6, "#f4efe6"); R(c, i + 1, y + 12, 3, 1, "#5fd39a"); R(c, i + 7, y + 10, 5, 6, "#f4efe6"); R(c, i + 8, y + 12, 3, 1, "#d8574a"); }
        R(c, x + it.w / 2 - 6, y + 6, 12, 9, "#3a4fb8"); R(c, x + it.w / 2 - 5, y + 7, 10, 2, "#1d2a70"); R(c, x + it.w / 2 - 3, y + 7, 6, 1, "#05060f");   // ballot box
        R(c, x + 2, y + 2 * T - 2, 2, 2, "#5b6080"); R(c, x + it.w - 4, y + 2 * T - 2, 2, 2, "#5b6080");
        return;
      }
      if (it.kind === "table") {                    // the long committee table
        R(c, x, y + 4, it.w, 2 * T - 6, "#8a1c24"); R(c, x, y + 4, it.w, 2, "#e8b34a"); R(c, x, y + 2 * T - 4, it.w, 2, "#5a1016");
        for (let i = x + 10; i < x + it.w - 10; i += 24) { R(c, i, y + 10, 6, 4, "#f4efe6"); R(c, i + 1, y + 11, 4, 1, "#8c90a8"); R(c, i + 8, y + 9, 2, 5, "#c9ccd8"); }
        R(c, x + it.w / 2 - 5, y + 8, 10, 8, "#2f7a48"); R(c, x + it.w / 2 - 3, y + 6, 6, 3, "#5fd39a");               // flowers in the middle
        R(c, x + 2, y + 2 * T - 2, 2, 2, "#3a0a0e"); R(c, x + it.w - 4, y + 2 * T - 2, 2, 2, "#3a0a0e");
        return;
      }
      if (it.kind === "cabinet") {                  // filing cabinets
        R(c, x + 1, y - 6, 14, 22, "#5b6080"); R(c, x + 2, y - 5, 12, 20, "#3e4364");
        for (let j = 0; j < 4; j++) { R(c, x + 3, y - 4 + j * 5, 10, 4, "#4a5078"); R(c, x + 6, y - 2 + j * 5, 4, 1, "#c9ccd8"); }
        return;
      }
      if (it.kind === "desk") {
        const d = it.desk, occ = C.find(k => k.desk === d && Math.abs(k.x - d.x) < 1 && Math.abs(k.y - d.y) < 1 && (k.act === "type" || k.act === "sleep" || k.act === "sit"));
        R(c, x + 1, y + 4, 2 * T - 2, 6, "#7a5641"); R(c, x + 1, y + 4, 2 * T - 2, 1, "#9a7154");
        R(c, x + 1, y + 10, 2 * T - 2, 5, "#553a2d"); R(c, x + 2, y + 15, 2, 1, "#2a1c16"); R(c, x + 2 * T - 4, y + 15, 2, 1, "#2a1c16");
        // laptop lid (back), off to the right so the face stays visible
        const on = occ && occ.act === "type";
        R(c, x + 20, y - 1, 9, 6, "#c9ccd8"); R(c, x + 20, y + 4, 9, 1, "#8c90a8"); R(c, x + 24, y + 1, 1, 1, on ? "#ffb43a" : "#8c90a8");
        if (on) { c.globalAlpha = 0.28 + 0.1 * Math.sin(t * 9); R(c, x + 16, y + 3, 14, 4, "#8fb6ff"); c.globalAlpha = 1; }
        if (it.lab) { R(c, x + 7, y + 1, 2, 3, "#c9e8f2"); R(c, x + 6, y + 4, 4, 3, "#c9e8f2"); R(c, x + 7, y + 5, 2, 2, ["#5fd39a", "#ec8a62", "#b9a3ff"][Math.floor(x / T) % 3]); }   // flask
        else if (it.mail) { R(c, x + 3, y + 3, 9, 5, "#f3ead2"); R(c, x + 3, y + 3, 9, 1, "#d8c9a0"); R(c, x + 4, y + 1, 9, 5, "#fff6dc"); R(c, x + 4, y + 1, 9, 1, "#e0cfa2"); R(c, x + 8, y + 3, 2, 2, "#d8322a"); }   // a stack of letters with a red seal
        else { R(c, x + 6, y + 5, 4, 3, "#e9ecf6"); R(c, x + 7, y + 6, 2, 1, "#ffb43a"); }   // mug
        return;
      }
      if (it.kind === "plant") {
        R(c, x + 4, y + 9, 8, 6, "#8a5a3c"); R(c, x + 4, y + 9, 8, 1, "#a8714d");
        const g1 = ["#3f9a5a", "#4fb36a", "#2f7a48"][it.v], g2 = ["#5fd39a", "#7fe08a", "#4fb36a"][it.v];
        const sw = reduce ? 0 : Math.round(Math.sin(t * 1.3 + x) * 0.6);
        R(c, x + 3 + sw, y + 2, 10, 7, g1); R(c, x + 5 + sw, y - 1, 6, 4, g1); R(c, x + 2 + sw, y + 4, 2, 3, g2); R(c, x + 12 + sw, y + 3, 2, 3, g2); R(c, x + 7 + sw, y, 2, 2, g2);
        return;
      }
      if (it.kind === "coffee") {
        R(c, x, y + 6, T, 9, "#3b3f6e"); R(c, x, y + 6, T, 1, "#565b98");
        R(c, x + 3, y - 4, 10, 11, "#c9ccd8"); R(c, x + 4, y - 3, 8, 3, "#3a3f5c"); R(c, x + 5, y + 2, 6, 3, "#2a2d45");
        R(c, x + 11, y - 2, 1, 1, Math.sin(t * 3) > 0 ? "#ff6b5b" : "#7a2a24"); R(c, x + 7, y + 3, 2, 2, "#e9ecf6");
        return;
      }
      if (it.kind === "counter") {
        R(c, x, y + 2, it.w, 10, "#3b2d4f"); R(c, x, y + 2, it.w, 2, "#ffb43a"); R(c, x, y + 4, it.w, 1, "#7a5320");
        for (let i = x + 6; i < x + it.w - 6; i += 10) R(c, i, y + 7, 4, 3, "#2a2040");
        R(c, x + it.w - 14, y - 3, 6, 5, "#c9ccd8"); R(c, x + it.w - 13, y - 2, 4, 2, "#8fb6ff");   // little terminal
        R(c, x + 6, y - 1, 4, 3, "#ec8a62");                                                   // bell
        return;
      }
      if (it.kind === "rack") {                   // a server rack; LEDs blink while kumo's builders are working
        const on = it.room && it.room.live;
        R(c, x + 1, y - 8, 14, 24, "#2b3150"); R(c, x + 2, y - 7, 12, 22, "#11152b");
        for (let i = 0; i < 6; i++) { const yy = y - 6 + i * 3.5; R(c, x + 3, yy, 10, 2, "#262c48"); const blink = on && !reduce ? (Math.sin(t * 7 + i * 1.7 + x) > 0.2) : (i % 2 === 0); R(c, x + 4, yy + 0.5, 1, 1, blink ? "#5fd39a" : "#1f5a3d"); R(c, x + 6, yy + 0.5, 1, 1, on && blink ? "#9fc3ff" : "#2a3560"); }
        return;
      }
      if (it.kind === "flasks") {                 // shelf of flasks and test tubes; a few bubble
        R(c, x + 1, y - 6, 14, 22, "#2f4a48"); R(c, x + 2, y - 5, 12, 20, "#16201f"); R(c, x + 2, y + 1, 12, 1, "#2f4a48"); R(c, x + 2, y + 8, 12, 1, "#2f4a48");
        [[3, -4, "#5fd39a"], [7, -3, "#ec8a62"], [11, -4, "#8fb6ff"], [4, 3, "#b9a3ff"], [8, 3, "#ffd27a"], [11, 2, "#5fd39a"], [5, 10, "#ec8a62"], [9, 10, "#7fe0c8"]].forEach(([a, b, col], i) => {
          R(c, x + a, y + b, 2, 5, "#c9e8f2"); R(c, x + a, y + b + 2, 2, 3, col);
          if (!reduce && i % 3 === 0 && Math.sin(t * 3 + i) > 0.7) R(c, x + a, y + b - 2 - Math.floor((t * 4 + i) % 2), 1, 1, col);
        });
        return;
      }
      if (it.kind === "scope") {                  // bench with a microscope and a laptop
        R(c, x, y + 4, it.w, 5, "#dfe4ee"); R(c, x, y + 4, it.w, 1, "#ffffff"); R(c, x + 1, y + 9, 2, 6, "#8c90a8"); R(c, x + it.w - 3, y + 9, 2, 6, "#8c90a8");
        R(c, x + 5, y - 4, 2, 8, "#3a3f5c"); R(c, x + 4, y - 5, 4, 2, "#5b6080"); R(c, x + 7, y - 1, 3, 2, "#3a3f5c"); R(c, x + 3, y + 2, 8, 2, "#3a3f5c");
        R(c, x + 16, y + 1, 9, 4, "#c9ccd8"); R(c, x + 17, y + 2, 7, 2, "#1d3a38");
        return;
      }
      if (it.kind === "parcels") {                // parcel shelves (1×2 tiles)
        R(c, x + 1, y - 6, 14, 22, "#6b4a30"); R(c, x + 2, y - 5, 12, 20, "#3a281c");
        [[3, -4, 6, 5, "#c9935a"], [9, -3, 4, 4, "#e0b27a"], [3, 3, 5, 4, "#e0b27a"], [8, 2, 5, 5, "#c9935a"], [4, 10, 8, 4, "#b98450"]].forEach(([a, b, w, h, col]) => { R(c, x + a, y + b, w, h, col); R(c, x + a + Math.floor(w / 2), y + b, 1, h, "#f4efe6"); });
        R(c, x + 2, y + 1, 12, 1, "#6b4a30"); R(c, x + 2, y + 8, 12, 1, "#6b4a30");
        return;
      }
      if (it.kind === "cart") {                   // mail cart
        R(c, x + 2, y + 3, 12, 8, "#8c90a8"); R(c, x + 3, y + 4, 10, 6, "#5b6080");
        R(c, x + 4, y + 1, 3, 4, "#f4efe6"); R(c, x + 7, y + 2, 3, 3, "#ffd27a"); R(c, x + 10, y + 1, 2, 4, "#e9ecf6");
        R(c, x + 13, y, 1, 5, "#c9ccd8"); R(c, x + 3, y + 11, 2, 2, "#1d2240"); R(c, x + 11, y + 11, 2, 2, "#1d2240");
        return;
      }
      if (it.kind === "rack") {                   // server rack with blinking lights
        R(c, x + 2, y - 8, 12, 24, "#2a2f36"); R(c, x + 3, y - 7, 10, 22, "#15191e");
        for (let j = 0; j < 5; j++) {
          const yy = y - 6 + j * 4; R(c, x + 4, yy, 8, 3, "#232a31");
          const on = reduce ? (j % 2 === 0) : Math.sin(t * (3 + j) + j * 1.7) > 0;
          R(c, x + 5, yy + 1, 1, 1, on ? "#5fd39a" : "#1f5a3d"); R(c, x + 7, yy + 1, 1, 1, (j === 2 && !reduce && Math.sin(t * 9) > 0.6) ? "#ffb43a" : "#3a4248");
        }
        return;
      }
      if (it.kind === "bench") {                  // workbench with a laptop being fixed
        R(c, x, y + 4, it.w, 5, "#9a7154"); R(c, x, y + 4, it.w, 1, "#b88a66"); R(c, x + 1, y + 9, 2, 6, "#553a2d"); R(c, x + it.w - 3, y + 9, 2, 6, "#553a2d");
        R(c, x + 4, y + 1, 9, 4, "#c9ccd8"); R(c, x + 5, y + 2, 7, 2, "#2b3157");
        R(c, x + 17, y + 2, 7, 2, "#d8574a"); R(c, x + 23, y + 1, 3, 4, "#8c90a8");                 // screwdriver
        R(c, x + 28, y + 2, 2, 2, "#ffb43a");
        return;
      }
      if (it.kind === "sofa") {
        R(c, x + 1, y + 2, it.w - 2, 6, "#7a3d5c"); R(c, x + 1, y + 2, it.w - 2, 1, "#9a5277");
        R(c, x + 1, y + 8, it.w - 2, 6, "#5c2c45"); R(c, x - 1, y + 4, 3, 10, "#6b3550"); R(c, x + it.w - 2, y + 4, 3, 10, "#6b3550");
      }
    }

    function drawCreature(c, k, t) {
      const moving = k.act === "walk";
      const legs = moving ? (Math.floor(k.step / 4) % 2 ? 1 : 2) : 0;
      const blink = k.act === "sleep" || k.blinkT > 0;
      const spr = sprite(k.species, legs, blink, k.fit), z = k.sz || 1;
      let bob = 0;
      if (!reduce) {
        if (moving) bob = legs ? -1 : 0;
        else if (k.act === "type") bob = Math.sin(t * (k.work.on ? 22 : 12) + k.phase) > 0.3 ? -1 : 0;
        else if (k.act === "sleep") bob = Math.sin(t * 1.6 + k.phase) > 0 ? 1 : 0;
        else bob = Math.sin(t * 2.4 + k.phase) > 0.6 ? -1 : 0;
      }
      const x = Math.round(k.x), y = Math.round(k.y);
      if (k.chair) {                                 // the Chairman glows
        const g = 0.16 + (reduce ? 0 : 0.06 * Math.sin(t * 2.2));
        c.globalAlpha = g; c.fillStyle = "#ffcf5a"; c.beginPath(); c.ellipse(x, y - 15, 15, 17, 0, 0, 6.29); c.fill(); c.globalAlpha = 1;
      }
      c.globalAlpha = 0.35; c.fillStyle = "#000"; c.beginPath(); c.ellipse(x, y + 0.5, 5 * z, 1.8 * z, 0, 0, 6.29); c.fill(); c.globalAlpha = 1;
      if (k === hover || k === pinned) { c.globalAlpha = 0.5 + 0.2 * Math.sin(t * 6); c.strokeStyle = "#ffb43a"; c.beginPath(); c.ellipse(x, y + 0.5, 7 * z, 2.6 * z, 0, 0, 6.29); c.stroke(); c.globalAlpha = 1; }
      c.save();
      c.translate(x, Math.round(y - 15 * z + bob));
      if (k.face < 0) { c.translate(Math.round(8 * z), 0); c.scale(-1, 1); } else c.translate(-Math.round(8 * z), 0);
      c.imageSmoothingEnabled = false;
      c.drawImage(spr, 0, 0, Math.round(16 * z), Math.round(16 * z));
      c.restore();
      if (k.act === "coffee") { R(c, x + k.face * 6 * z - 1, y - 7 * z + bob, 3, 3, "#e9ecf6"); R(c, x + k.face * 6 * z, y - 6 * z + bob, 1, 1, "#7a5641"); }
      if (k.chair) {                                 // ...and sparkles: little four-point stars that twinkle around him
        for (let i = 0; i < 6; i++) {
          const ph = reduce ? (i % 2 ? 0.9 : 0.4) : (Math.sin(t * 2.6 + i * 1.9) + 1) / 2;
          if (ph < 0.35) continue;
          const a = i * 1.047 + (reduce ? 0 : t * 0.25), sx0 = Math.round(x + Math.cos(a) * 19), sy0 = Math.round(y - 18 + Math.sin(a) * 16);
          c.globalAlpha = ph; R(c, sx0, sy0, 1, 1, "#ffffff");
          if (ph > 0.55) { R(c, sx0 - 1, sy0, 3, 1, "#fff1b8"); R(c, sx0, sy0 - 1, 1, 3, "#fff1b8"); R(c, sx0, sy0, 1, 1, "#ffffff"); }
          if (ph > 0.8) { R(c, sx0 - 3, sy0, 2, 1, "#ffcf5a"); R(c, sx0 + 2, sy0, 2, 1, "#ffcf5a"); R(c, sx0, sy0 - 3, 1, 2, "#ffcf5a"); R(c, sx0, sy0 + 2, 1, 2, "#ffcf5a"); }
        }
        c.globalAlpha = 1;
      }
    }

    function frame(t) {
      t = t / 1000;
      const W = L.W * T, Hh = L.H * T + 8;
      if (buf.width !== W || buf.height !== Hh) { buf.width = W; buf.height = Hh; }
      const key = L.W + ":" + madridHour() + ":" + M.rooms.map(r => r.id + r.members.length).join() + ":" + (L.inbox || 0);
      if (key !== staticKey || now() - staticAt > 6e4) { drawSky(); drawStatic(); staticKey = key; }
      bx.drawImage(stat, 0, 0);
      const h = madridHour(), dark = skyColors(h)[2];
      // tower light blink on windows (top row)
      // departure board dots
      L.rooms.forEach(r => {
        if (r.board && r.board.departures) {
          const b = r.board; for (let i = 0; i < b.w - 4; i += 2) if ((Math.floor(t * 8) + i) % 9 < 6) R(bx, b.x + 2 + i, b.y + b.h - 4, 1, 1, "#7a5320");
        }
        if (r.board && r.board.bugs) {
          const b = r.board, n = Math.min(15, L.squashed || 0);
          for (let i = 0; i < n; i++) { const g = Math.floor(i / 5), k = i % 5, x0 = b.x + 3 + g * 12; if (k < 4) R(bx, x0 + k * 2, b.y + 8, 1, 6, "#e9ecf6"); else R(bx, x0 - 1, b.y + 10, 9, 1, "#e9ecf6"); }
          if (!n) R(bx, b.x + 3, b.y + 11, 6, 1, "rgba(233,236,246,.35)");
        }
        if (r.live) { const on = Math.sin(t * 5) > 0; R(bx, r.plate.x + 3, r.plate.y + 4, 3, 3, on ? "#5fd39a" : "#1f5a3d"); }
      });
      // y-sorted items + creatures
      const list = [];
      const V = viewWorld(24);
      L.rooms.forEach(r => r.items.forEach(it => { if (it.x + 40 >= V.x0 && it.x - 8 <= V.x1 && it.y + 24 >= V.y0 && it.y - 16 <= V.y1) list.push({ k: it.key, it }); }));
      C.forEach(k => { if (k.x >= V.x0 && k.x <= V.x1 && k.y >= V.y0 && k.y <= V.y1 + 8) list.push({ k: k.y + 0.1, cr: k }); });
      list.sort((a, b) => a.k - b.k);
      list.forEach(e => e.it ? drawItem(bx, e.it, t) : drawCreature(bx, e.cr, t));
      drawElevator(bx, t);
      drawFlights(bx, t);
      P.forEach(p => { bx.globalAlpha = Math.max(0, Math.min(1, p.life * 2)); R(bx, p.x, p.y, 1, 1, p.c); });
      bx.globalAlpha = 1;
      // empty offices: dim + "coming soon"
      L.rooms.forEach(r => { if (!r.members.length && r.id !== "lobby") { bx.globalAlpha = r.captain ? 0.3 : 0.55; R(bx, r.X * T + 3, r.Y * T + 6, r.w * T - 6, r.h * T - 10, "#070914"); bx.globalAlpha = 1; } });
      // night tint
      if (dark === 3) { bx.globalAlpha = 0.18; R(bx, 0, 0, W, Hh, "#0a0b30"); bx.globalAlpha = 1; }
      // blit
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, cv.width, cv.height);
      const ox = Math.round(camX * dpr), oy = Math.round(camY * dpr);
      ctx.drawImage(buf, 0, 0, W, Hh, -ox, -oy, W * scale, Hh * scale);
      ctx.save(); ctx.translate(-ox, -oy); hires(t); ctx.restore();
    }

    /* elevator: the car visits every floor, top to bottom and back */
    function drawElevator(c, t) {
      const sh = L.shaft; if (!sh) return;
      const stops = []; L.floors.forEach(fl => fl.rows.forEach(ry => stops.push(ry * T + 3 * T)));
      if (!stops.length) return;
      const seq = stops.concat(stops.slice(1, -1).reverse()), leg = 5, n = seq.length;
      const tt = reduce ? 0 : t % (leg * n), i = Math.floor(tt / leg), f = tt / leg - i;
      const a = seq[i], b = seq[(i + 1) % n], k = f < 0.6 ? 0 : (f - 0.6) / 0.4, e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      const cy = Math.round(a + (b - a) * e);
      R(c, sh.x + sh.w / 2 - 1, sh.y0, 1, cy - sh.y0, "#5b6080");
      R(c, sh.x + 2, cy, sh.w - 4, 2 * T - 2, "#8c90a8"); R(c, sh.x + 3, cy + 1, sh.w - 6, 2 * T - 4, "#c9ccd8");
      R(c, sh.x + 5, cy + 4, sh.w - 10, 8, "#ffd27a"); R(c, sh.x + sh.w / 2 - 1, cy + 1, 1, 2 * T - 4, "#8c90a8");
    }
    /* memos: small paper planes between agents (sender → recipient), along the hierarchy */
    const flights = [];
    let memoCursor = 0, memoTick = 0;
    function posOf(id) {
      if (id === "chair") { const k = C.find(c => c.chair); return k ? { x: k.x, y: k.y - 10, fi: k.room.fi } : null; }
      if (id === "all") { const r = L.rooms.find(x => x.kind === "committee"); return r && r.table ? { x: r.table.x, y: r.table.y - 4, fi: r.fi } : null; }
      const k = C.find(c => c.id === id) || C.find(c => c.agent && c.agent.id === id && c.lead); return k ? { x: k.x, y: k.y - 10, fi: k.room.fi } : null;
    }
    function launchFlights(ts) {
      if (reduce || !M || !M.memos.length) return;
      if (ts - memoTick < 1400) return; memoTick = ts;
      const fresh = M.memos.filter(m => now() - m.t < MEMO_MS); if (!fresh.length) return;
      const m = fresh[memoCursor++ % fresh.length];
      if (flights.some(f => f.from === m.from)) return;
      const a = posOf(m.from), b = posOf(m.to || "all"); if (!a || !b || (Math.abs(a.x - b.x) < 4 && Math.abs(a.y - b.y) < 4)) return;
      const pts = [a];
      if (a.fi !== b.fi && L.shaft) { const sx0 = L.shaft.x + L.shaft.w + 6; pts.push({ x: sx0, y: a.y - 8 }, { x: sx0, y: b.y - 8 }); }
      else pts.push({ x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - 26 });
      pts.push(b);
      let len = 0; for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      flights.push({ from: m.from, pts, len, t0: ts, d: Math.max(2200, Math.min(6000, len * 9)) });
    }
    function along(f, k) {
      let d = k * f.len;
      for (let i = 1; i < f.pts.length; i++) { const p = f.pts[i - 1], q = f.pts[i], l = Math.hypot(q.x - p.x, q.y - p.y); if (d <= l || i === f.pts.length - 1) { const u = l ? Math.min(1, d / l) : 1; return { x: p.x + (q.x - p.x) * u, y: p.y + (q.y - p.y) * u, dx: q.x - p.x }; } d -= l; }
      return f.pts[f.pts.length - 1];
    }
    function drawFlights(c, t) {
      const ts = t * 1000;
      launchFlights(ts);
      for (let i = flights.length - 1; i >= 0; i--) {
        const f = flights[i], k = (ts - f.t0) / f.d;
        if (k >= 1) { flights.splice(i, 1); continue; }
        const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        for (let j = 1; j <= 4; j++) { const q = along(f, Math.max(0, e - j * 0.025)); c.globalAlpha = 0.5 - j * 0.1; R(c, q.x, q.y, 1, 1, "#ffd27a"); }
        c.globalAlpha = 1;
        const p = along(f, e), dir = (p.dx || 1) >= 0 ? 1 : -1, x = Math.round(p.x), y = Math.round(p.y + Math.sin(ts / 180) * 1);
        R(c, x - 3, y, 7, 2, "#f4efe6"); R(c, x - 3 * dir, y - 1, 3, 1, "#f4efe6"); R(c, x + 3 * dir, y + 1, 1, 1, "#c9ccd8"); R(c, x, y + 1, 1, 1, "#d8322a");
      }
    }

    /* hi-res overlay: plates, labels, bubbles */
    function font(px, w) { return `${w || 400} ${Math.round(px * dpr)}px "DotGothic16", "Space Grotesk", ui-monospace, monospace`; }
    function pill(x, y, w, h, fill, stroke) {
      ctx.beginPath(); const r = h / 2; ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
      ctx.fillStyle = fill; ctx.fill(); if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = Math.max(1, dpr); ctx.stroke(); }
    }
    function hires(t) {
      const s = scale, fs = Math.max(9, Math.min(12, 4.6 * cssScale));
      ctx.textBaseline = "middle"; ctx.textAlign = "center";
      // HQ sign
      ctx.font = font(Math.min(12, 5 * cssScale)); ctx.fillStyle = "#ffb43a";
      ctx.fillText("中央本部 · HQ", L.hqX * s, (T / 2 + 3) * s);
      ctx.textAlign = "left";
      L.floors.forEach(fl => {
        const yy = (fl.y0 * T + T / 2 - 1) * s; if (yy < (camY - 40) * dpr || yy > (camY + vh + 40) * dpr) return;
        const fpx = Math.max(8, Math.min(12, 4.2 * cssScale));
        ctx.font = font(fpx, 700); ctx.fillStyle = "#ffb43a";
        const lab = fl.num + "F", lx = (L.x0 * T + 6) * s; ctx.fillText(lab, lx, yy);
        const lw = ctx.measureText(lab).width, first = L.rooms.find(r => r.Y === fl.y0 + 1);
        const room = ((first && first.plate ? first.plate.x : L.x1 * T) - 6) * s - (lx + lw + 8 * dpr);
        ctx.font = font(fpx); ctx.fillStyle = "#c9ccd8";
        const full = String(fl.name).toUpperCase() + " · " + fl.zh;
        const txt = ctx.measureText(full).width <= room ? full : ctx.measureText(fl.zh).width <= room ? fl.zh : "";
        if (txt) ctx.fillText(txt, lx + lw + 8 * dpr, yy);
      });
      ctx.textAlign = "center";
      const V = viewWorld(40);
      L.rooms.forEach(r => {
        if ((r.X + r.w) * T < V.x0 || r.X * T > V.x1 || (r.Y + r.h) * T < V.y0 || r.Y * T - 10 > V.y1) return;
        if (r.board && r.board.bugs) { const b = r.board; ctx.font = font(Math.max(7, Math.min(10, 2.9 * cssScale))); ctx.fillStyle = "#cfe8cf"; ctx.fillText("bugs squashed", (b.x + b.w / 2) * s, (b.y + 4) * s); }
        if (r.board && r.board.finds) {
          const b = r.board; ctx.font = font(Math.max(7, Math.min(10, 2.9 * cssScale))); ctx.fillStyle = "#3a4fb8"; ctx.fillText("findings today", (b.x + b.w / 2) * s, (b.y + 4) * s);
          ctx.font = font(Math.max(10, Math.min(16, 5 * cssScale)), 700); ctx.fillStyle = "#1d2a70"; ctx.fillText(String(L.findsToday || 0), (b.x + b.w / 2) * s, (b.y + 12) * s);
        }
        if (r.board && r.board.kumo) {
          const b = r.board; ctx.font = font(Math.max(7, Math.min(10, 2.9 * cssScale))); ctx.fillStyle = "#3a4fb8"; ctx.fillText("PRs for you to review", (b.x + b.w / 2) * s, (b.y + 4) * s);
          ctx.font = font(Math.max(10, Math.min(16, 5 * cssScale)), 700); ctx.fillStyle = "#1d2a70"; ctx.fillText(String(L.kumoPRs || 0), (b.x + b.w / 2) * s, (b.y + 12) * s);
        }
        if (r.board && r.board.rank) {
          const b = r.board, fpx = Math.max(7, Math.min(10, 3 * cssScale));
          const list = M.agents.filter(a => M.scores.has(a.id)).map(a => ({ n: (a.name || a.id).split(" · ")[0], s: M.scores.get(a.id).score })).sort((x, y) => y.s - x.s);
          const top = list.slice(0, L.narrow ? 3 : 5), low = list.length > 6 ? list.slice(-2).reverse() : [];
          ctx.save(); ctx.beginPath(); ctx.rect(b.x * s, b.y * s, b.w * s, b.h * s); ctx.clip();
          ctx.textAlign = "left"; ctx.font = font(fpx, 700); ctx.fillStyle = "#e8b34a"; ctx.fillText(L.narrow ? "信用榜" : "信用榜 · SOCIAL CREDIT", (b.x + 3) * s, (b.y + 4) * s);
          const pend = M.credits.filter(e => e.status === "proposed").length;
          ctx.textAlign = "right"; ctx.font = font(fpx); ctx.fillStyle = "#8c90a8"; if (pend && !L.narrow) ctx.fillText(`${pend} before the court`, (b.x + b.w - 3) * s, (b.y + 4) * s);
          const cells = top.map((e, i) => [`${i + 1}. ${e.n}`, e.s, "#5fd39a"]).concat(low.map(e => [e.n, e.s, e.s < 60 ? "#ec6a5a" : "#8c90a8"]));
          const per = L.narrow ? 3 : Math.min(4, Math.ceil(cells.length / 2)), colW = (b.w - 6) / per;
          cells.forEach(([n, v, col], i) => {
            const cx0 = (b.x + 3 + (i % per) * colW) * s, cy0 = (b.y + 10 + Math.floor(i / per) * 6.5) * s;
            ctx.textAlign = "left"; ctx.font = font(fpx, 700); ctx.fillStyle = col; const vs = String(v); ctx.fillText(vs, cx0, cy0);
            const vw = ctx.measureText(vs).width; ctx.font = font(fpx); ctx.fillStyle = "#e9ecf6";
            let label = " " + n; const room = colW * s - vw - 4 * dpr; while (label.length > 3 && ctx.measureText(label).width > room) label = label.slice(0, -2) + "…";
            ctx.fillText(label, cx0 + vw, cy0);
          });
          ctx.restore(); ctx.textAlign = "center";
        }
        if (r.board && r.board.census) {
          const b = r.board, c = L.census || {}, fpx = Math.max(7, Math.min(10, 3 * cssScale));
          let cells = [["population", c.pop], ["agents", c.agents], ["ran today", c.ranToday], ["working now", c.working], ["PRs waiting", c.prs], ["memos today", c.memosToday], ["motions passed", c.passed], ["you accepted", c.accepted], ["credits today", (c.credits > 0 ? "+" : "") + c.credits]];
          if (L.narrow) cells = [cells[0], cells[2], cells[4], cells[6]];   // phones: the four that matter most
          const perLine = L.narrow ? 2 : 5, lines = Math.ceil(cells.length / perLine);
          ctx.save(); ctx.beginPath(); ctx.rect(b.x * s, b.y * s, b.w * s, b.h * s); ctx.clip();
          ctx.textAlign = "left"; ctx.font = font(fpx, 700); ctx.fillStyle = "#e8b34a";
          ctx.fillText(L.narrow ? "CENSUS" : "人口普查 · CENSUS", (b.x + 3) * s, (b.y + 4) * s);
          const colW = (b.w - 6) / perLine, y0 = L.narrow ? 11 : 10, lh = L.narrow ? 6.5 : Math.min(7, (b.h - 10) / lines);   // phones: wider rows, or the lines run into each other
          cells.forEach(([k, v], i) => {
            const cx0 = (b.x + 3 + (i % perLine) * colW) * s, cy0 = (b.y + y0 + Math.floor(i / perLine) * lh) * s;
            ctx.font = font(fpx, 700); ctx.fillStyle = "#ffffff"; const vs = v == null ? "–" : String(v); ctx.fillText(vs, cx0, cy0);
            const vw = ctx.measureText(vs).width; ctx.font = font(fpx); ctx.fillStyle = "#8c90a8"; ctx.fillText(" " + k, cx0 + vw, cy0);
          });
          ctx.restore(); ctx.textAlign = "center";
        }
        if (r.board && r.board.vote) {
          const b = r.board, rows = (L.voteRows || []).slice(0, L.narrow ? 2 : 3), fpx = Math.max(7, Math.min(10, 3 * cssScale));
          ctx.save(); ctx.beginPath(); ctx.rect(b.x * s, b.y * s, b.w * s, b.h * s); ctx.clip();
          ctx.font = font(fpx, 700); ctx.fillStyle = "#e8b34a"; ctx.textAlign = "left";
          ctx.fillText("表决 · VOTES", (b.x + 3) * s, (b.y + 4) * s);
          ctx.font = font(fpx);
          if (!rows.length) { ctx.fillStyle = "#8c90a8"; ctx.fillText(L.reviewing ? "voting now…" : "no motions yet · the committee votes at 21:37", (b.x + 3) * s, (b.y + 12) * s); }
          rows.forEach((m, i) => {
            const yy = (b.y + 10.5 + i * (L.narrow ? 7.5 : 6.3)) * s, tl = m.tally || {}, res = String(m.result);
            const tag = res === "passed" ? "✓ PASSED" : res === "vetoed" ? "✗ VETO" : "✗ FAILED";
            ctx.textAlign = "right"; ctx.fillStyle = res === "passed" ? "#5fd39a" : res === "vetoed" ? "#ffb43a" : "#ec6a5a";
            const right = `${tl.yes || 0}–${tl.no || 0}  ${tag}`; ctx.fillText(right, (b.x + b.w - 3) * s, yy);
            const rw = ctx.measureText(right).width;
            ctx.textAlign = "left"; ctx.fillStyle = "#e9ecf6";
            let label = `#${m.no || "?"} ${m.title || ""}`; const room = (b.w - 6) * s - rw - 8 * dpr;
            while (label.length > 4 && ctx.measureText(label).width > room) label = label.slice(0, -2);
            if (label !== `#${m.no || "?"} ${m.title || ""}`) label = label.replace(/\s*$/, "…");
            ctx.fillText(label, (b.x + 3) * s, yy);
          });
          ctx.restore(); ctx.textAlign = "center";
        }
        const p = r.plate; const cx = (p.x + p.w / 2) * s, cy = (p.y + p.h / 2 + 0.5) * s;
        const label = (r.jp ? r.jp + "  " : "") + String(r.name || "").toUpperCase();
        let fpx = Math.max(9, Math.min(12, 4.4 * cssScale)); ctx.font = font(fpx);
        while (fpx > 6 && ctx.measureText(label).width > (p.w - (r.live ? 10 : 4)) * s) { fpx -= 0.5; ctx.font = font(fpx); }
        ctx.fillStyle = r.members.length || r.id === "lobby" ? "#ffb43a" : "#7a6a52";
        ctx.save(); ctx.beginPath(); ctx.rect(p.x * s, p.y * s, p.w * s, p.h * s); ctx.clip();
        ctx.fillText(label, cx + (r.live ? 4 * s : 0), cy); ctx.restore();
        if (!r.members.length && r.id !== "lobby") {
          const mx = (r.X + r.w / 2) * T * s, my = (r.Y + r.h / 2 + 1) * T * s;
          const capA = r.captain && M.agents.find(a => a.id === r.captain);
          ctx.font = font(fs + 1); const tx = capA ? "minister upstairs ↑" : "coming soon · 準備中", tw = ctx.measureText(tx).width + 18 * dpr;
          pill(mx - tw / 2, my - 11 * dpr, tw, 22 * dpr, "rgba(11,14,31,.85)", "rgba(255,180,58,.35)");
          ctx.fillStyle = "#c9ccd8"; ctx.fillText(tx, mx, my);
        }
        if (r.board && r.board.departures) {
          const b = r.board; ctx.font = font(Math.max(8, Math.min(11, 3.6 * cssScale))); ctx.fillStyle = "#ffb43a"; ctx.textAlign = "left";
          ctx.save(); ctx.beginPath(); ctx.rect(b.x * s, b.y * s, b.w * s, b.h * s); ctx.clip();
          const txt = L.nextTxt || "NEXT —"; const tw = ctx.measureText(txt).width, span = b.w * s + tw;
          const off = reduce ? 0 : (t * 26 * dpr) % span;
          ctx.fillText(txt, b.x * s + b.w * s - off + (reduce ? -b.w * s + 4 * dpr : 0), (b.y + 6) * s); ctx.restore(); ctx.textAlign = "center";
        }
      });
      // the Chairman's approval tray count
      const ch = L.rooms.find(r => r.kind === "chair");
      if (ch && ch.trayAt && L.inbox) { const tx0 = (ch.trayAt.x + 4) * s, ty0 = (ch.trayAt.y - 8) * s; ctx.font = font(fs - 1, 700); const tl = String(L.inbox), tw = ctx.measureText(tl).width + 10 * dpr; pill(tx0 - tw / 2, ty0 - 8 * dpr, tw, 16 * dpr, "#d8322a", "#ffcf5a"); ctx.fillStyle = "#fff4d6"; ctx.fillText(tl, tx0, ty0); }
      // name tags + bubbles
      ctx.font = font(fs);
      const placed = [];
      C.filter(k => k.x >= V.x0 && k.x <= V.x1 && k.y >= V.y0 && k.y <= V.y1 + 30).sort((a, b) => b.y - a.y).forEach(k => {
        const tag = (k.star ? "★ " : k.warn ? "⚠ " : "") + k.name;   // model worker (≥150) or under review (<60)
        const x = k.x * s, th = (fs + 5) * dpr, tw = ctx.measureText(tag).width + 10 * dpr;
        let y = (k.y - 17 * (k.sz || 1) - (k.chair ? 3 : 0)) * s;
        for (let n = 0; n < 4; n++) {
          const hit = placed.find(q => Math.abs(q.x - x) < (q.w + tw) / 2 + 2 * dpr && Math.abs(q.y - y) < th + 1 * dpr);
          if (!hit) break; y = hit.y - th - 2 * dpr;
        }
        placed.push({ x, y, w: tw });
        pill(x - tw / 2, y - th, tw, th, k.lead ? "rgba(11,14,31,.88)" : "rgba(11,14,31,.72)", k.work.on ? "rgba(95,211,154,.7)" : k.lead ? "rgba(255,180,58,.55)" : null);
        ctx.fillStyle = k.star ? "#ffcf5a" : k.warn ? "#ec6a5a" : k.lead ? "#ffe2ad" : "#d9dcef"; ctx.fillText(tag, x, y - th / 2 + 0.5 * dpr);
        if (k.vote && !(k.act === "meet")) {        // each reviewer's vote on the latest motion
          const yes = k.vote === "yes", no = k.vote === "no", cx0 = x + tw / 2 + 6 * dpr, cy0 = y - th / 2, rr = 5.5 * dpr;
          ctx.beginPath(); ctx.arc(cx0, cy0, rr, 0, 6.29); ctx.fillStyle = yes ? "#1f5a3d" : no ? "#5a1f1f" : "#2b2d45"; ctx.fill();
          ctx.strokeStyle = yes ? "#5fd39a" : no ? "#ec6a5a" : "#8c90a8"; ctx.lineWidth = Math.max(1, dpr); ctx.stroke();
          ctx.fillStyle = "#ffffff"; ctx.font = font(fs - 2, 700); ctx.fillText(yes ? "✓" : no ? "✗" : "–", cx0, cy0 + 0.5 * dpr); ctx.font = font(fs);
        }
        const by = y - th - 4 * dpr;
        if (k.act === "sleep") {
          ctx.fillStyle = "#b9c3ff"; ctx.font = font(fs + 1);
          for (let i = 0; i < 3; i++) { const ph = ((reduce ? 0.3 : t * 0.6) + i / 3) % 1; ctx.globalAlpha = reduce ? 0.8 : 1 - ph; ctx.fillText("z", x + (6 + ph * 10) * dpr + i * 3 * dpr, by - ph * 18 * dpr); }
          ctx.globalAlpha = 1; ctx.font = font(fs);
        } else if ((k.act === "chat" && k.partner) || (k.act === "meet" && (reduce || Math.sin(t * 0.9 + k.phase * 3) > 0.2))) {
          const bw = 26 * dpr, bh = 15 * dpr; pill(x - bw / 2, by - bh, bw, bh, "#f4efe6");
          ctx.fillStyle = "#0b0e1f"; ctx.fillText(".".repeat(1 + Math.floor((reduce ? 2 : t * 3 + k.phase) % 3)), x, by - bh / 2 - 2 * dpr);
        } else if (k.act === "board" && k.work.on) {
          ctx.fillStyle = "#ffb43a"; ctx.font = font(fs + 4, 700); ctx.fillText("!", x + 7 * dpr, by - 6 * dpr + (reduce ? 0 : Math.sin(t * 14) * 2 * dpr)); ctx.font = font(fs);
        }
        if (k.lead && k.work.on && !k.seatKey) {
          const pct = Math.max(4, Math.min(96, (now() - k.work.since) / WORK_MS * 100));
          const bw = 58 * dpr, bh = 15 * dpr, bx0 = x - bw / 2, by0 = by - bh - (k.act === "chat" ? 18 : 2) * dpr - (k.act === "board" ? 12 * dpr : 0);
          pill(bx0, by0, bw, bh, "rgba(11,14,31,.92)", "rgba(95,211,154,.8)");
          ctx.fillStyle = "#1f5a3d"; ctx.fillRect(bx0 + 6 * dpr, by0 + bh / 2 - 2 * dpr, bw - 30 * dpr, 4 * dpr);
          ctx.fillStyle = "#5fd39a"; ctx.fillRect(bx0 + 6 * dpr, by0 + bh / 2 - 2 * dpr, (bw - 30 * dpr) * pct / 100, 4 * dpr);
          ctx.font = font(fs - 1); ctx.fillStyle = "#d4f5e3"; ctx.textAlign = "right"; ctx.fillText(Math.round(pct) + "%", bx0 + bw - 5 * dpr, by0 + bh / 2 + 0.5 * dpr); ctx.textAlign = "center"; ctx.font = font(fs);
        }
      });
    }

    /* =========================================================== sizing */
    function size() {
      const full = wrap.clientWidth; if (!full) return false;
      const narrow = full < 640;
      if (!L || L.narrow !== narrow) { L = layout(narrow); syncCreatures(); staticKey = ""; camInit = false; renderFloors(); }
      dpr = Math.min(3, window.devicePixelRatio || 1);
      const W = L.W * T, Hh = L.H * T + 8;
      const natural = narrow ? 1.25 : full >= 1000 ? 2 : 1.75;
      cssScale = Math.max(narrow ? 0.95 : 1.2, Math.min(natural, full / W));   // the tower fits the width; floors scroll vertically
      worldCW = W * cssScale; worldCH = Hh * cssScale;
      const maxH = narrow ? Math.max(380, Math.round(innerHeight * 0.68)) : Math.max(460, innerHeight - 250);
      vw = full; vh = Math.round(Math.min(worldCH, maxH));
      cv.style.width = vw + "px"; cv.style.height = vh + "px";
      const bw = Math.round(vw * dpr), bh = Math.round(vh * dpr);
      if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
      scale = cssScale * dpr;
      if (!camInit) { camX = (worldCW - vw) / 2; camY = 0; camInit = true; }
      setCam(camX, camY, true);
      return true;
    }

    /* ============================================================ camera */
    let camX = 0, camY = 0, camInit = false, worldCW = 1, worldCH = 1, vw = 1, vh = 1;
    let drag = null, vel = null, glide = null, pending = 0, hintGone = false;
    try { hintGone = sessionStorage.getItem("hq.bld.dragged") === "1"; } catch (e) {}
    const hint = document.createElement("div"); hint.className = "bld__drag"; hint.setAttribute("aria-hidden", "true"); hint.textContent = "scroll or drag to go down the chain of command"; wrap.appendChild(hint);
    const fbar = document.createElement("nav"); fbar.className = "bld__floors"; fbar.setAttribute("aria-label", "Floors"); wrap.appendChild(fbar);
    let curFloor = -1, pickedFloor = null;
    function floorCam(fl) { return fl.y0 * T * cssScale - 6; }
    function renderFloors() {
      if (!L || !L.floors) return;
      setHTML(fbar, L.floors.map((fl, i) => `<button type="button" data-fl="${i}" title="${esc(fl.name + " · " + fl.zh)}" aria-label="${esc(fl.num + "F " + fl.name)}"><b>${fl.num}F</b><span>${esc(fl.zh)}</span></button>`).join(""));
      curFloor = -1; markFloor();
    }
    function markFloor() {
      if (!L || !L.floors) return;
      if (pickedFloor != null) { if (pickedFloor !== curFloor) { curFloor = pickedFloor; fbar.querySelectorAll("[data-fl]").forEach(b => b.classList.toggle("is-on", +b.dataset.fl === curFloor)); } return; }
      const mid = (camY + vh * 0.35) / cssScale / T; let idx = 0;
      L.floors.forEach((fl, i) => { if (mid >= fl.y0) idx = i; });
      if (worldCH > vh + 1 && camY >= worldCH - vh - 2) { const last = L.floors.length - 1; if (L.floors[last].y0 * T * cssScale < camY + vh) idx = last; }
      if (idx === curFloor) return; curFloor = idx;
      fbar.querySelectorAll("[data-fl]").forEach(b => b.classList.toggle("is-on", +b.dataset.fl === idx));
    }
    fbar.addEventListener("click", e => { const b = e.target.closest("[data-fl]"); if (!b || !L) return; const fl = L.floors[+b.dataset.fl]; if (fl) { dismissHint(); pickedFloor = +b.dataset.fl; panTo(camX, floorCam(fl)); markFloor(); } });
    const clampAx = (c, world, view) => world <= view + 1 ? -(view - world) / 2 : Math.max(0, Math.min(world - view, c));
    const canPan = () => worldCW > vw + 1 || worldCH > vh + 1;
    function viewWorld(m) { return { x0: camX / cssScale - m, x1: (camX + vw) / cssScale + m, y0: camY / cssScale - m, y1: (camY + vh) / cssScale + m }; }
    function setCam(x, y, quiet) {
      camX = clampAx(x, worldCW, vw); camY = clampAx(y, worldCH, vh);
      const pan = canPan();
      wrap.classList.toggle("can-pan", pan);
      cv.style.touchAction = pan ? "none" : "manipulation";
      wrap.style.setProperty("--fl", worldCW > vw + 1 && camX > 2 ? 1 : 0);
      wrap.style.setProperty("--fr", worldCW > vw + 1 && camX < worldCW - vw - 2 ? 1 : 0);
      wrap.style.setProperty("--ft", worldCH > vh + 1 && camY > 2 ? 1 : 0);
      wrap.style.setProperty("--fb", worldCH > vh + 1 && camY < worldCH - vh - 2 ? 1 : 0);
      hint.classList.toggle("on", pan && !hintGone);
      markFloor();
      if (!quiet) redraw();
    }
    function redraw() {                             // the loop redraws anyway; otherwise draw once on the next frame
      if (raf || pending || !active || !L) return;
      pending = requestAnimationFrame(() => { pending = 0; if (active && L) { frame(performance.now()); if (pinned || hover) placeCard(pinned || hover); } });
    }
    function dismissHint() { if (hintGone) return; hintGone = true; hint.classList.remove("on"); try { sessionStorage.setItem("hq.bld.dragged", "1"); } catch (e) {} }
    function panTo(x, y) {
      vel = null;
      const tx = clampAx(x, worldCW, vw), ty = clampAx(y, worldCH, vh);
      if (reduce) { setCam(tx, ty); return; }
      glide = { x0: camX, y0: camY, x1: tx, y1: ty, t0: performance.now(), d: 420 };
      if (!raf) { (function g() { if (!glide) return; stepCam(performance.now(), 16); redraw(); if (glide) requestAnimationFrame(g); })(); }
    }
    function roomCam(id) {
      const r = L && L.rooms.find(x => x.id === id); if (!r) return null;
      const side = panelRoom && !L.narrow ? 170 : 0;
      if (L.narrow) return { x: (r.X + r.w / 2) * T * cssScale - vw / 2, y: r.Y * T * cssScale - 18 };   // phone: the sheet covers the bottom, so show the room at the top
      return { x: (r.X + r.w / 2) * T * cssScale - vw / 2 + side, y: (r.Y + r.h / 2) * T * cssScale - vh / 2 };
    }
    function stepCam(ts, dtms) {
      if (glide) {
        const p = Math.min(1, (ts - glide.t0) / glide.d), e = 1 - Math.pow(1 - p, 3);
        setCam(glide.x0 + (glide.x1 - glide.x0) * e, glide.y0 + (glide.y1 - glide.y0) * e, true);
        if (p >= 1) glide = null;
      } else if (vel && !drag) {
        const bx0 = camX, by0 = camY;
        setCam(camX + vel.x * dtms, camY + vel.y * dtms, true);
        const k = Math.pow(0.9, dtms / 16); vel.x *= k; vel.y *= k;
        if ((Math.abs(vel.x) < 0.01 && Math.abs(vel.y) < 0.01) || (camX === bx0 && camY === by0)) vel = null;
      }
    }

    /* ============================================================ status */
    function refreshStatus() {
      if (!M) return;
      const work = new Map();
      M.agents.forEach(a => { const m = M.members.find(x => x.agent === a && x.lead); work.set(a.id, workInfo(a, { kind: m && m.homeKind })); });
      const sec = M.agents.find(a => a.id === "a_sec");
      if (L) {
        const pr = sec && prevRun(sec), nx = sec && safeNext(sec), ls = sec && lastOf(sec);
        L.meeting = !!(sec && ((ls && ls.status === "running") || (pr && now() - pr < WORK_MS && !(ls && Date.parse(ls.at) >= pr)) || (nx && nx - now() < WORK_MS)));
        let inbox = null; try { inbox = H.needs ? H.needs() : null; } catch (e) { inbox = null; }
        if (inbox == null) inbox = (Array.isArray(D().pipeline) ? D().pipeline : []).filter(p => p && p.stage === "draft").length + ((S.prs || []).length || 0);
        if (L.inbox !== inbox) { L.inbox = inbox; staticKey = ""; }
      }
      if (L) {
        L.reviewing = !!(work.get("a_review") || {}).on;
        const today = ymd(new Date());
        L.findsToday = M.findings.filter(f => f.t && ymd(new Date(f.t)) === today).length;
        L.findsAll = M.findings.length;
        L.kumoPRs = H.S && Array.isArray(H.S.kumo) ? H.S.kumo.length : M.agents.filter(a => a.office === "kumo" && a.last && a.last.pr).length;
        const S0 = H.S || {};
        L.census = {
          pop: M.members.length, agents: M.agents.length,
          ranToday: M.agents.filter(a => a.last && a.last.at && ymd(new Date(a.last.at)) === today).length,
          working: M.agents.filter(a => (work.get(a.id) || {}).on).length,
          prs: L.kumoPRs + (Array.isArray(S0.prs) ? S0.prs.length : 0),
          memosToday: M.memos.filter(m => ymd(new Date(m.t)) === today).length,
          passed: M.motions.filter(m => m.result === "passed").length,
          accepted: M.motions.filter(m => ["accepted", "done", "handed-off", "build-failed"].includes(m.status)).length,
          findings: M.findings.length,
          credits: M.credits.filter(e => e.status === "approved" && ymd(new Date(e.t)) === today).reduce((n, e) => n + (+e.delta || 0), 0),
        };
        L.voteRows = M.motions.filter(m => m.result).slice(0, 4);
        const last = L.voteRows[0];
        C.forEach(k => { const v = last && last.votes && k.seatKey ? last.votes[k.seatKey] : null; k.vote = v && v.v ? String(v.v).toLowerCase() : null; });
      }
      C.forEach(k => { k.workCache = k.chair ? { on: false } : (work.get(k.agent.id) || { on: false }); k.work = k.workCache; });
      if (L) L.rooms.forEach(r => { r.live = r.members.some(m => (work.get(m.agent.id) || {}).on) || (r.kind === "committee" && L.meeting) || (r.kind === "review" && L.reviewing); });
      if (L) L.squashed = (Array.isArray(D().agentLog) ? D().agentLog : []).filter(e => e && e.agent === "a_bugs" && /\bfix(ed)?\b/i.test(e.text || "") && !/^\s*(\d+ pages|nightly patrol)/i.test(e.text || "")).length;
      // legend + next departure
      let next = null, nextA = null;
      M.agents.forEach(a => { const t = safeNext(a); if (t && (!next || t < next)) { next = t; nextA = a; } });
      const working = M.agents.filter(a => (work.get(a.id) || {}).on).length;
      if (L) L.nextTxt = next ? `NEXT ${fmt(new Date(next), { hour: "2-digit", minute: "2-digit" })}  ${String(nextA.name || "").toUpperCase()}` : "NO DEPARTURES SCHEDULED";
      setHTML($("#bldLegend"), `<span class="bld__stat">主席 <b>${esc(M.chairA.name)}</b></span><span class="sep">·</span>
        <span class="bld__stat"><b>${M.members.filter(m => m.captain).length}</b> on the Standing Committee</span><span class="sep">·</span>
        <span class="bld__stat"><b>${M.agents.length}</b> agent${M.agents.length === 1 ? "" : "s"}</span><span class="sep">·</span>
        <span class="bld__stat"><b>${M.members.length}</b> creatures</span><span class="sep">·</span>
        <span class="bld__stat"><i class="dot ${working ? "live" : "idle"}"></i><b>${working}</b> working now</span><span class="sep">·</span>
        ${L && L.meeting ? `<span class="bld__stat"><i class="dot live"></i>committee in session</span><span class="sep">·</span>` : ""}
        <span class="bld__stat">next shift ${next ? `in <b data-cd="${next}">${esc(dur(next - now()))}</b> <span class="dim">· ${esc(nextA.name)}</span>` : "<span class=\"dim\">none scheduled</span>"}</span>`);
      setHTML($("#bldRooms"), M.rooms.map(r => {
        const live = M.members.some(m => m.office === r.id && (work.get(m.agent.id) || {}).on);
        return `<button type="button" class="bld__chip${r.members.length || r.id === "lobby" || r.captain ? "" : " is-empty"}" data-room="${esc(r.id)}"><i class="dot ${live ? "live" : r.members.length ? "idle" : "off"}"></i><span class="bld__jp">${esc(r.jp || "")}</span> ${esc(r.name || r.id)} <small>${r.members.length || "—"}</small></button>`;
      }).join(""));
      renderFloors();
      if (panelRoom) openRoom(panelRoom, true);
      if (pinned) showCard(pinned, true);
    }

    const lastHTML = new WeakMap();
    function setHTML(el, html) { if (lastHTML.get(el) === html) return false; lastHTML.set(el, html); el.innerHTML = html; return true; }
    /* ======================================================= interaction */
    const card = $("#bldCard"), panel = $("#bldPanel");
    let hover = null, pinned = null, panelRoom = null;
    function toWorld(e) { const b = cv.getBoundingClientRect(); return { x: (e.clientX - b.left + camX) / cssScale, y: (e.clientY - b.top + camY) / cssScale }; }
    function hitCreature(p) { let best = null; C.forEach(k => { const z = k.sz || 1; if (p.x >= k.x - 8 * z && p.x <= k.x + 8 * z && p.y >= k.y - 17 * z && p.y <= k.y + 2 && (!best || k.y > best.y)) best = k; }); return best; }
    function hitRoom(p) { return L.rooms.find(r => p.x >= r.X * T && p.x < (r.X + r.w) * T && p.y >= r.Y * T - 8 && p.y < (r.Y + r.h) * T) || null; }
    function statusOf(k) {
      const a = k.agent, l = lastOf(a);
      if (k.work.on) return ["live", "working now"];
      if (l && l.status === "error") return ["bad", "last run failed"];
      if (k.act === "sleep") return ["idle", "asleep · off shift"];
      return ["idle", l && l.status === "ok" ? "idle · last run ok" : "idle"];
    }
    function mini(sp) { return `<canvas class="bld__sp" width="16" height="16" data-sp="${esc(sp)}" aria-hidden="true"></canvas>`; }
    function paintMinis(root) { root.querySelectorAll("canvas[data-sp]").forEach(c => { const x = c.getContext("2d"); x.clearRect(0, 0, 16, 16); x.drawImage(sprite(SPECIES.includes(c.dataset.sp) ? c.dataset.sp : "shiba", 0, false), 0, 0); }); }
    function lastLine(a) {
      const l = lastOf(a); if (!l) return `<span class="dim">no runs reported yet</span>`;
      const t = Date.parse(l.at);
      return `${isNaN(t) ? "" : esc(ago(t)) + " · "}${esc(l.summary || l.status || "")}${l.found != null && l.found !== "" ? ` <span class="bld__found">found ${esc(l.found)}</span>` : ""}`;
    }
    function showCard(k, keep) {
      if (k.chair) {
        const fresh = M.memos.filter(m => now() - m.t < MEMO_MS).length;
        const ch = setHTML(card, `<div class="bld__cardtop">${mini(k.species)}<div><b>${esc(k.name)}</b><small>${esc(M.chairA.title)} · ${esc(M.chairA.titleZh)}</small></div>${pinned === k ? `<button type="button" class="bld__x" data-close="card" aria-label="Close">×</button>` : ""}</div>
          <p>${esc(M.chairA.what)}</p>
          <dl><dt>waiting</dt><dd><b>${esc(L.inbox || 0)}</b>&nbsp;for your approval</dd><dt>memos</dt><dd>${esc(fresh)} in the last 48 h</dd></dl>`);
        if (ch) paintMinis(card); card.hidden = false; placeCard(k); if (!keep) card.classList.toggle("is-pinned", pinned === k); return;
      }
      const a = k.agent, nx = safeNext(a), [dot, st] = statusOf(k);
      const changed = setHTML(card, `<div class="bld__cardtop">${mini(k.species)}<div><b>${esc(k.name)}</b><small>${esc(k.lead ? (k.role || "agent lead") : (k.role || "crew"))}</small></div>${pinned === k ? `<button type="button" class="bld__x" data-close="card" aria-label="Close">×</button>` : ""}</div>
        ${k.lead && k.title ? `<div class="bld__crewof">${esc(k.title)}${k.titleZh ? ` · <span class="bld__jp">${esc(k.titleZh)}</span>` : ""}${a.reportsTo ? ` · reports to <b>${esc(a.reportsTo === "chair" ? "the Chairman" : ((M.agents.find(x => x.id === a.reportsTo) || {}).title || a.reportsTo))}</b>` : ""}</div>` : ""}
        ${k.lead ? "" : `<div class="bld__crewof">cadre · reports to <b>${esc(a.title || a.name || a.id)}</b></div>`}
        ${a.what ? `<p>${esc(a.what)}</p>` : ""}
        <dl><dt>status</dt><dd><i class="dot ${dot}"></i>${esc(st)}</dd>
        <dt>last run</dt><dd>${lastLine(a)}</dd>
        ${k.score ? `<dt>social credit</dt><dd><b>${esc(k.score.score)}</b>${k.score.week ? ` <span class="${k.score.week > 0 ? "mo__ok" : "mo__no"}">${k.score.week > 0 ? "▲" : "▼"}${esc(Math.abs(k.score.week))} this week</span>` : ""}${k.lead ? "" : ` <span class="dim">· team score</span>`}${k.star ? ` <span class="dim">· model worker 劳动模范</span>` : k.warn ? ` <span class="mo__no">· under review${k.score.veto ? " (veto)" : ""}</span>` : ""}</dd>` : (k.room && (k.room.kind === "review" || k.room.kind === "credit")) ? `<dt>social credit</dt><dd><span class="dim">exempt: ${k.room.kind === "review" ? "the court judges, it isn't judged" : "the bureau never scores itself"}</span></dd>` : ""}
        <dt>next run</dt><dd>${nx ? `in <b data-cd="${nx}">${esc(dur(nx - now()))}</b> <span class="dim">· ${esc(fmt(new Date(nx), { weekday: "short", hour: "2-digit", minute: "2-digit" }))}</span>` : `<span class="dim">none scheduled</span>`}</dd>
        ${k.seatKey ? (() => { const m = (L.voteRows || [])[0], v = m && m.votes && m.votes[k.seatKey]; return `<dt>last vote</dt><dd>${v ? `<b>${esc(String(v.v || "").toUpperCase())}</b> on #${esc(m.no || "?")} <span class="dim">· ${esc(v.why || "")}</span>` : `<span class="dim">hasn't voted yet</span>`}</dd>`; })() : ""}</dl>`);
      if (changed) paintMinis(card);
      card.hidden = false;
      placeCard(k);
      if (!keep) card.classList.toggle("is-pinned", pinned === k);
    }
    function placeCard(k) {
      if (card.hidden) return;
      const cw = wrap.clientWidth, w = card.offsetWidth, h = card.offsetHeight;
      let x = k.x * cssScale - camX - w / 2, y = (k.y - 22 * (k.sz || 1)) * cssScale - camY - h - 8;
      if (y < 4) y = k.y * cssScale - camY + 10;
      y = Math.max(4, Math.min(vh - h - 4, y));
      x = Math.max(6, Math.min(cw - w - 6, x));
      card.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    }
    function hideCard() { card.hidden = true; pinned = null; card.classList.remove("is-pinned"); }
    /* motions and findings (the Policy Research Office) */
    const openMo = new Set();
    const AREA = { site: "website", hq: "HQ", kaze: "kaze", school: "school", careers: "careers", agents: "agents", life: "life", other: "other" };
    const STATUS = { "awaiting-chair": "waiting for your stamp", accepted: "accepted · building soon", rejected: "rejected", done: "built", "build-failed": "build failed", "handed-off": "handed to a minister", archived: "archived" };
    function seatName(key) { const k = C.find(c => c.seatKey === key); return k ? k.name : key; }
    function srcHTML(list) { return (Array.isArray(list) ? list : []).filter(x => x && /^https?:\/\//.test(x.url || "")).slice(0, 4).map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.title || x.url.replace(/^https?:\/\/(www\.)?/, "").split("/")[0])} ↗</a>`).join(" · "); }
    function motionHTML(m, buttons) {
      const tl = m.tally || {}, res = String(m.result || ""), votes = m.votes && typeof m.votes === "object" ? m.votes : {};
      const verdict = res === "passed" ? `<span class="mo__ok">passed ${esc(tl.yes || 0)}–${esc(tl.no || 0)}</span>` : res === "vetoed" ? `<span class="mo__veto">vetoed</span>` : res ? `<span class="mo__no">failed ${esc(tl.yes || 0)}–${esc(tl.no || 0)}</span>` : "";
      const vs = Object.keys(votes).map(key => { const v = votes[key] || {}, vv = String(v.v || "").toLowerCase(); return `<li><b class="mo__v mo__v--${vv === "yes" ? "y" : vv === "no" ? "n" : "a"}">${vv === "yes" ? "✓" : vv === "no" ? "✗" : "–"}</b><span><b>${esc(seatName(key))}</b> ${esc(v.why || "")}</span></li>`; }).join("");
      const deb = (Array.isArray(m.debate) ? m.debate : []).slice(0, 18).map(x => `<li><b>${esc(seatName(x.who))}</b> ${esc(x.text || "")}</li>`).join("");
      return `<details class="mo" data-mo="${esc(m.id)}" ${openMo.has(m.id) ? "open" : ""}><summary><span class="mo__no">#${esc(m.no || "?")}</span><b>${esc(m.title || "motion")}</b><small>${verdict}${m.area ? ` · ${esc(AREA[m.area] || m.area)}` : ""}${m.effort ? ` · effort ${esc(m.effort)}` : ""}${m.status && m.status !== "awaiting-chair" ? ` · ${esc(STATUS[m.status] || m.status)}` : ""}</small></summary>
        ${m.requestedBy ? `<p class="dim">Capacity request from ${esc((M.agents.find(x => x.id === m.requestedBy) || {}).name || m.requestedBy)}</p>` : ""}
        ${m.proposal ? `<p>${esc(m.proposal)}</p>` : ""}${m.why ? `<p class="dim">Why: ${esc(m.why)}</p>` : ""}
        ${m.veto ? `<p class="mo__veto">Guardian veto: ${esc(m.veto)}</p>` : ""}${m.tieBreak ? `<p class="dim">3–3 tie: the Lab Director voted ${esc(m.tieBreak.v || m.tieBreak)}.</p>` : ""}
        ${vs ? `<ul class="mo__votes">${vs}</ul>` : ""}
        ${deb ? `<details class="mo__deb"><summary>Debate</summary><ul>${deb}</ul></details>` : ""}
        ${srcHTML(m.sources) ? `<p class="mo__src">${srcHTML(m.sources)}</p>` : ""}
        ${m.chairNote ? `<p class="dim">Your note: ${esc(m.chairNote)}</p>` : ""}${m.buildNote ? `<p class="dim">Build: ${esc(m.buildNote)}</p>` : ""}
        </details>${buttons ? `<div class="mo__acts"><button type="button" class="btn-hq btn-hq--tiny" data-mo-act="accepted" data-id="${esc(m.id)}">Yes · 批准</button><button type="button" class="btn-hq btn-hq--tiny btn-hq--ghost" data-mo-act="rejected" data-id="${esc(m.id)}">No</button></div>` : ""}`;
    }
    function labHTML(kind) {
      if (kind === "chair") {
        const wait = M.motions.filter(m => m.status === "awaiting-chair"), past = M.motions.filter(m => m.status !== "awaiting-chair").slice(0, 40);
        return `<h4>Waiting for your yes or no <span class="bld__jp">批准</span>${wait.length ? ` <span class="dim">· ${esc(wait.length)}</span>` : ""}</h4>${wait.length ? `${wait.length > 1 ? `<div class="mo__acts mo__all"><button type="button" class="btn-hq btn-hq--tiny btn-hq--ghost" data-mo-all="${esc(wait.length)}">Yes to all ${esc(wait.length)}</button></div>` : ""}<div class="mo__list">${wait.map(m => `<div class="mo__wrap">${motionHTML(m, true)}</div>`).join("")}</div>` : `<p class="dim mo__empty">Nothing waiting. The Review Committee votes at 21:37.</p>`}
          ${past.length ? `<h4>All motions <span class="bld__jp">议案</span> <span class="dim">· ${esc(past.length)} decided</span></h4><div class="mo__list">${past.map(m => motionHTML(m, false)).join("")}</div>` : ""}`;
      }
      if (kind === "review") {
        const list = M.motions.slice(0, 20);
        return labHTML("court") + `<h4>Motions <span class="bld__jp">议案</span></h4>${list.length ? `<div class="mo__list">${list.map(m => motionHTML(m, false)).join("")}</div>` : `<p class="dim mo__empty">No motions yet. The first vote is at 21:37.</p>`}
          <p class="dim mo__rule">Passes with 4 of 6. A 3–3 tie goes to the Lab Director; the Guardian can veto.</p>`;
      }
      if (kind === "credit" || kind === "court") {
        const nm = id => { const a = M.agents.find(x => x.id === String(id).split("/")[0]); return a ? (a.name || a.id).split(" · ")[0] : id; };
        const row = e => `<li><time>${e.t ? esc(fmt(new Date(e.t), { day: "numeric", month: "short" })) : ""}</time><span><b class="${(+e.delta || 0) >= 0 ? "mo__ok" : "mo__no"}">${(+e.delta || 0) >= 0 ? "+" : ""}${esc(e.delta)}</b> <b>${esc(nm(e.agent))}</b> <small>${esc(e.kind || "")}${e.status === "rejected" ? " · rejected by the court" : e.proposedBy === "chair" ? " · Chairman's decree" : ""}${e.restored ? " · restored" : e.expired ? " · expired after 30 days" : ""}${e.kind === "veto" ? (e.cleared ? " · cleared" : " · veto in force") : ""}</small><em>${esc(e.reason || "")}</em>${srcHTML((e.evidence || []).filter(u => typeof u === "string").map(u => ({ url: u }))) ? `<span class="mo__src">${srcHTML((e.evidence || []).filter(u => typeof u === "string").map(u => ({ url: u })))}</span>` : ""}</span></li>`;
        const pend = M.credits.filter(e => e.status === "proposed");
        if (kind === "court") return pend.length ? `<h4>Credits before the court <span class="bld__jp">信用审理</span></h4><ol class="bld__log mo__finds">${pend.slice(0, 15).map(row).join("")}</ol>` : "";
        const rank = M.agents.filter(a => M.scores.has(a.id)).map(a => Object.assign({ a }, M.scores.get(a.id))).sort((x, y) => y.score - x.score);
        const done = M.credits.filter(e => e.status !== "proposed").slice(0, 20);
        return `<h4>Rankings <span class="bld__jp">信用榜</span></h4><ol class="bld__log bld__rank mo__finds">${rank.map((r, i) => `<li><time>${i + 1}</time><span><b class="${r.score >= 150 ? "mo__veto" : r.score < 60 ? "mo__no" : ""}">${esc(r.score)}</b> ${esc(r.a.name || r.a.id)}${r.week ? ` <small class="${r.week > 0 ? "mo__ok" : "mo__no"}">${r.week > 0 ? "▲" : "▼"}${esc(Math.abs(r.week))} this week</small>` : ""}${r.pending ? ` <small>· ${esc(r.pending)} before the court</small>` : ""}${r.veto ? ` <small class="mo__no">· ⚠ veto: ${esc(r.veto.reason || "")}</small>` : ""}</span></li>`).join("")}</ol>
          <p class="dim mo__rule">Everyone starts at 100. ★ model worker at 150+, ⚠ under review below 60 or after a veto (cleared by two clean nights); below 40 the bureau asks the lab for a replacement motion, and only you can stamp it. Penalties expire after 30 days, or sooner once the cause is fixed. Dissent is never penalised; a warning that proved right earns +5. The court and the bureau are exempt.</p>
          <h4>Inspection tours <span class="bld__jp">巡视</span></h4>${M.inspections.length ? `<ol class="bld__log mo__finds">${M.inspections.slice(0, 6).map(x => `<li><time>${x.t ? esc(fmt(new Date(x.t), { day: "numeric", month: "short" })) : ""}</time><span><b class="${x.verdict === "clean" ? "mo__ok" : "mo__no"}">${x.verdict === "clean" ? "clean" : "issues found"}</b> <b>${esc(x.officeName || x.office || "")}</b>${x.report ? `<em>${esc(x.report)}</em>` : ""}</span></li>`).join("")}</ol>` : `<p class="dim mo__empty">No inspection yet. Once a week, on a random night, the bureau audits one random office.</p>`}
          <h4>Before the court <span class="bld__jp">待审</span></h4>${pend.length ? `<ol class="bld__log mo__finds">${pend.slice(0, 20).map(row).join("")}</ol>` : `<p class="dim mo__empty">Nothing waiting. The bureau files at 04:07; the court sits at 21:37.</p>`}
          <h4>Decisions <span class="bld__jp">裁定</span></h4>${done.length ? `<ol class="bld__log mo__finds">${done.map(row).join("")}</ol>` : `<p class="dim mo__empty">No decisions yet.</p>`}`;
      }
      if (kind === "research") {
        const by = id => { const k = C.find(c => c.id === id || (c.crew && c.crew.id === id) || c.id.endsWith("/" + id)); return k ? k.name : id; };
        const list = M.findings.slice(0, 15);
        return `<h4>Findings <span class="bld__jp">研究成果</span></h4>${list.length ? `<ol class="bld__log mo__finds">${list.map(f => `<li><time>${f.t ? esc(fmt(new Date(f.t), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })) : ""}</time><span><b>${esc(f.title || "finding")}</b><small>${esc(by(f.by))}${f.topic ? " · " + esc(f.topic) : ""}</small>${f.summary ? `<em>${esc(f.summary)}</em>` : ""}${f.why ? `<em class="dim">${esc(f.why)}</em>` : ""}${srcHTML(f.sources) ? `<span class="mo__src">${srcHTML(f.sources)}</span>` : ""}</span></li>`).join("")}</ol>` : `<p class="dim mo__empty">Nothing found yet. The lab runs at 21:37.</p>`}`;
      }
      return "";
    }
    function openRoom(id, keep) {
      const r = M.rooms.find(x => x.id === id); if (!r) return closeRoom();
      panelRoom = id;
      const on = a => { const k = C.find(c => c.id === a.id); return k && k.work && k.work.on ? 1 : 0; };
      const agents = M.agents.filter(a => M.members.some(m => m.agent === a && m.office === id)).sort((a, b) => on(b) - on(a));
      const showMemos = r.kind === "chair" || r.kind === "general" || r.kind === "committee";
      const nm = id2 => id2 === "chair" ? M.chairA.name + " (Chairman)" : id2 === "all" ? "everyone" : ((M.agents.find(a => a.id === id2) || {}).name || id2);
      const memoHTML = showMemos ? `<h4>Memos <span class="bld__jp">公文</span></h4><ol class="bld__log bld__memos">${M.memos.slice(0, 10).map(m => `<li><time>${esc(fmt(new Date(m.t), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))}</time><span><b>${esc(m.subject || "memo")}</b><small>${esc(nm(m.from))} → ${esc(nm(m.to || "all"))}</small>${m.text ? `<em>${esc(m.text)}</em>` : ""}</span></li>`).join("") || `<li class="dim">No memos yet.</li>`}</ol>` : "";
      const aids = new Set(agents.map(a => a.id));
      const log = (Array.isArray(D().agentLog) ? D().agentLog : []).filter(e => e && (id === "lobby" || e.office === id || aids.has(e.agent)))
        .map(e => Object.assign({ t: Date.parse(e.at) }, e)).sort((a, b) => (b.t || 0) - (a.t || 0)).slice(0, 30);
      const byId = new Map(M.agents.map(a => [a.id, a]));
      const changed = setHTML(panel, `<button type="button" class="bld__x" data-close="panel" aria-label="Close">×</button>
        <div class="bld__ph"><small>${esc(r.jp || "")}</small><h3>${esc(r.name || r.id)}</h3>
        <span class="dim">${r.kind === "chair" ? `${esc(M.chairA.what)} · ${esc(L.inbox || 0)} waiting` : r.members.length ? `${r.members.length} creature${r.members.length === 1 ? "" : "s"} · ${agents.length} agent${agents.length === 1 ? "" : "s"}${r.kind === "committee" && L.meeting ? " · in session" : ""}` : r.captain ? `led by ${esc(((M.agents.find(a => a.id === r.captain) || {}).title) || r.captain)}, who sits on the Standing Committee` : "empty for now: coming soon"}</span></div>
        ${r.kind === "chair" ? labHTML("chair") + memoHTML : ""}
        ${agents.map(a => {
          const lead = C.find(k => k.id === a.id) || { agent: a, work: { on: false }, act: "" }, [dot, st] = statusOf(lead), nx = safeNext(a);
          const crew = M.members.filter(m => m.agent === a && m.office === id);
          return `<section class="bld__agent"><div class="bld__ah"><i class="dot ${dot}"></i><b>${esc(a.name || a.id)}</b><span class="dim">${esc(st)}</span></div>
            ${a.title ? `<div class="bld__title">${esc(a.title)}${a.titleZh ? ` · <span class="bld__jp">${esc(a.titleZh)}</span>` : ""}</div>` : ""}
            ${a.what ? `<p>${esc(a.what)}</p>` : ""}
            <div class="bld__meta"><span>last: ${lastLine(a)}</span><span>next: ${nx ? `<b data-cd="${nx}">${esc(dur(nx - now()))}</b>` : "<span class=\"dim\">—</span>"}</span></div>
            <ul class="bld__crew">${crew.map(m => `<li data-cr="${esc(m.id)}" tabindex="0">${mini(m.species)}<span><b>${esc(m.name)}</b><small>${esc(m.role || (m.lead ? "lead" : "crew"))}</small></span></li>`).join("")}</ul></section>`;
        }).join("") || (r.kind === "chair" ? "" : `<div class="empty">No agents work here yet.</div>`)}
        ${labHTML(r.kind === "chair" ? "" : r.kind)}
        ${r.kind !== "chair" ? memoHTML : ""}
        <h4>Activity <span class="bld__jp">業務日誌</span></h4>
        <ol class="bld__log">${log.map(e => `<li><time>${isNaN(e.t) ? "" : esc(fmt(new Date(e.t), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))}</time><span>${byId.get(e.agent) ? `<b>${esc(byId.get(e.agent).name)}</b> · ` : ""}${esc(e.text || "")}</span></li>`).join("") || `<li class="dim">Nothing logged yet.</li>`}</ol>`);
      if (changed) paintMinis(panel);
      panel.hidden = false;
      requestAnimationFrame(() => panel.classList.add("on"));
      wrap.classList.add("has-panel");
      if (!keep) panel.scrollTop = 0;
      document.querySelectorAll("#bldRooms [data-room]").forEach(b => b.setAttribute("aria-pressed", b.dataset.room === id ? "true" : "false"));
    }
    function closeRoom() {
      panelRoom = null; panel.classList.remove("on"); wrap.classList.remove("has-panel");
      setTimeout(() => { if (!panelRoom) panel.hidden = true; }, 220);
      document.querySelectorAll("#bldRooms [data-room]").forEach(b => b.setAttribute("aria-pressed", "false"));
    }
    function hoverAt(e) {
      if (e.pointerType !== "mouse" || !L) return;
      const p = toWorld(e), k = hitCreature(p);
      cv.style.cursor = k || hitRoom(p) ? "pointer" : canPan() ? "grab" : "default";
      if (k !== hover) { hover = k; if (!pinned) { if (k) showCard(k); else card.hidden = true; } }
      if (reduce && active) redraw();
    }
    function tap(e) {
      if (!L) return;
      const p = toWorld(e), k = hitCreature(p);
      if (k && k.chair) { hideCard(); location.hash = "#/motions"; return; }
      if (k && k.secretary) { hideCard(); location.hash = "#/mail"; return; }   // the secretary opens your mail  // tapping yourself opens the Motions page (yes / no on every motion)
      if (k) { pinned = k; showCard(k); card.classList.add("is-pinned"); return; }
      hideCard();
      const r = hitRoom(p); if (r) openRoom(r.id); else closeRoom();
    }
    cv.addEventListener("pointerdown", e => {
      if (e.button !== 0 || !L) return;
      glide = null; vel = null;
      drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, cx: camX, cy: camY, t: performance.now(), moved: false };
    });
    cv.addEventListener("pointermove", e => {
      if (drag && e.pointerId === drag.id) {
        const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
        if (!drag.moved && canPan() && Math.hypot(dx, dy) > 6) {
          drag.moved = true; try { cv.setPointerCapture(e.pointerId); } catch (_) {}
          wrap.classList.add("is-dragging"); hover = null; pickedFloor = null; if (!pinned) card.hidden = true; dismissHint();
        }
        if (drag.moved) {
          const t = performance.now(), dt = Math.max(8, t - drag.t);
          vel = { x: -(e.clientX - drag.x) / dt, y: -(e.clientY - drag.y) / dt };
          drag.x = e.clientX; drag.y = e.clientY; drag.t = t;
          setCam(drag.cx - dx, drag.cy - dy);
          return;
        }
      }
      hoverAt(e);
    });
    function endDrag(e, cancel) {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag; drag = null; wrap.classList.remove("is-dragging");
      if (d.moved) { if (reduce || cancel || performance.now() - d.t > 90) vel = null; else if (vel && !raf) panInertia(); return; }
      vel = null;
      if (!cancel) tap(e);
    }
    function panInertia() { let last = performance.now(); (function g(ts) { if (!vel || raf) return; stepCam(ts, Math.min(40, ts - last)); last = ts; redraw(); requestAnimationFrame(g); })(last); }
    cv.addEventListener("pointerup", e => endDrag(e, false));
    cv.addEventListener("pointercancel", e => endDrag(e, true));
    cv.addEventListener("pointerleave", () => { hover = null; if (!pinned) card.hidden = true; });
    cv.addEventListener("wheel", e => {
      if (!L || !canPan()) return;
      let dx = e.deltaX, dy = e.deltaY;
      if (e.deltaMode === 1) { dx *= 16; dy *= 16; } else if (e.deltaMode === 2) { dx *= vw; dy *= vh; }
      if (e.shiftKey && !dx) { dx = dy; dy = 0; }
      const nx = clampAx(camX + dx, worldCW, vw), ny = clampAx(camY + dy, worldCH, vh);
      if (Math.abs(nx - camX) < 0.5 && Math.abs(ny - camY) < 0.5) return;   // at the edge: let the page scroll
      e.preventDefault(); glide = null; vel = null; dismissHint(); pickedFloor = null;
      setCam(nx, ny);
      if (pinned || hover) placeCard(pinned || hover);
    }, { passive: false });
    cv.tabIndex = 0;
    cv.addEventListener("keydown", e => {
      const step = e.shiftKey ? 240 : 90, m = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (!m || !canPan()) return;
      e.preventDefault(); e.stopPropagation(); dismissHint(); pickedFloor = null;
      panTo(camX + m[0], camY + m[1]);
    });
    panel.addEventListener("toggle", e => { const d = e.target; if (d && d.dataset && d.dataset.mo) { if (d.open) openMo.add(d.dataset.mo); else openMo.delete(d.dataset.mo); } }, true);
    wrap.addEventListener("click", e => {
      const ma = e.target.closest("[data-mo-all]");
      if (ma) { const ids = M.motions.filter(m => m.status === "awaiting-chair").map(m => m.id); if (ids.length && H.decideMotion && confirm(`Say yes to all ${ids.length} waiting motions?`)) { ma.disabled = true; ids.forEach(id => H.decideMotion(id, "accepted")); } return; }
      const mb = e.target.closest("[data-mo-act]");
      if (mb) { if (H.decideMotion) { mb.disabled = true; H.decideMotion(mb.dataset.id, mb.dataset.moAct); } return; }
      const x = e.target.closest("[data-close]"); if (x) { if (x.dataset.close === "card") hideCard(); else closeRoom(); return; }
      const li = e.target.closest("[data-cr]"); if (li) { const k = C.find(c => c.id === li.dataset.cr); if (k) { pinned = k; showCard(k); card.classList.add("is-pinned"); } }
    });
    panel.addEventListener("keydown", e => { if (e.key === "Enter") { const li = e.target.closest("[data-cr]"); if (li) li.click(); } });
    $("#bldRooms").addEventListener("click", e => {
      const b = e.target.closest("[data-room]"); if (!b) return;
      hideCard();
      if (panelRoom === b.dataset.room) { closeRoom(); return; }
      openRoom(b.dataset.room);
      const c = roomCam(b.dataset.room); if (c) panTo(c.x, c.y);
      if (L && L.narrow) wrap.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "nearest" });
    });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && active) { hideCard(); closeRoom(); } });

    /* ============================================================== loop */
    let active = false, raf = 0, lastT = 0, statusT = 0, slow = 0;
    function loop(ts) {
      raf = 0;
      if (!active || document.hidden || !wrap.clientWidth) return;
      if (!lastT) lastT = ts;
      const dt = Math.min(0.05, (ts - lastT) / 1000); lastT = ts;
      if (ts - statusT > 1000) { statusT = ts; refreshStatus(); }
      stepCam(ts, dt * 1000);
      update(dt, ts / 1000);
      frame(ts);
      if (pinned || hover) placeCard(pinned || hover);
      raf = requestAnimationFrame(loop);
    }
    function start() {
      if (!active || document.hidden || !M) return;
      if (!size()) return;
      refreshStatus();
      if (reduce) {                                  // still life: redraw once, then every few seconds
        C.forEach(k => { const m = k.seat && meetOn(k.room), at = m ? k.seat : k.desk; k.x = at.x; k.y = at.y; k.act = m ? "meet" : (isNight() && !k.work.on ? "sleep" : "type"); k.face = 1; });
        frame(performance.now());
        clearInterval(slow); slow = setInterval(() => { if (active && !document.hidden) { refreshStatus(); frame(performance.now()); } }, 5000);
        return;
      }
      if (!raf) { lastT = 0; raf = requestAnimationFrame(loop); }
    }
    function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; clearInterval(slow); }
    document.addEventListener("visibilitychange", () => document.hidden ? stop() : start());
    if ("ResizeObserver" in window) new ResizeObserver(() => { if (active && size()) redraw(); }).observe(wrap);

    return {
      setActive(on) { active = on; if (on) start(); else { stop(); hideCard(); } },
      refresh() {
        if (!D() || !Object.keys(D()).length) return;
        const prevShape = M ? M.rooms.map(r => r.id + ":" + r.members.map(m => m.id).join("|")).join() : "";
        M = model();
        const shape = M.rooms.map(r => r.id + ":" + r.members.map(m => m.id).join("|")).join();
        if (shape !== prevShape || !L) { const narrow = L ? L.narrow : wrap.clientWidth < 640; L = layout(narrow); syncCreatures(); staticKey = ""; renderFloors(); }
        else C.forEach(k => { const m = M.members.find(x => x.id === k.id); if (m) Object.assign(k, { name: m.name, role: m.role, agent: m.agent, species: m.species }); });
        if (active) start();
      },
    };
  };
})();
