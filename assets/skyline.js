/* ==========================================================================
   skyline.js — parallax Tokyo skyline seen from a moving train (canvas 2D)
   --------------------------------------------------------------------------
   PUBLIC API
     const ride = Skyline.mount(canvas, {
       mode:  "full" | "band",   // full = home window, band = inner-page strip
       hour:  0–23 (optional),   // defaults to the current hour in Tokyo
                                 // (honours ?t=HH via LINE.tokyoHour if present)
       speed: 1,                 // 0 = stopped, 1 = cruising
       seed:  7                  // layout seed (same seed = same city)
     });
     ride.setSpeed(target, ms)   // ease to a new speed (e.g. 0 when arriving)
     ride.getSpeed()             // current speed multiplier
     ride.phase                  // "night" | "dawn" | "day" | "dusk"
     ride.destroy()              // stop + remove listeners
   Respects prefers-reduced-motion (draws one still frame), pauses when the
   tab is hidden, caps devicePixelRatio at 2. No dependencies.
   All drawings (Skytree, Tokyo Tower, Fuji) are original, simplified shapes.
   ========================================================================== */
(function () {
  "use strict";

  // the passing train wears the line's dusk pixels (LINE.pixels, line.js);
  // rebuilt only when the shared tile has painted a new frame
  const pat = new WeakMap();
  function linePattern(ctx) {
    const px = window.LINE && window.LINE.pixels, cv = px && px.canvas();
    if (!cv) return null;
    const f = px.frame(), c = pat.get(ctx);
    if (c && c.f === f) return c.p;
    const p = ctx.createPattern(cv, "repeat");
    if (p && p.setTransform && window.DOMMatrix) p.setTransform(new DOMMatrix().scale(3));
    pat.set(ctx, { f, p });
    return p;
  }

  function rng(seed) { // mulberry32
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function tokyoHour() {
    if (window.LINE && typeof window.LINE.tokyoHour === "function") return window.LINE.tokyoHour();
    try {
      const q = new URLSearchParams(location.search).get("t");
      if (q !== null && !isNaN(+q)) return ((+q % 24) + 24) % 24;
      return +new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Tokyo" }).format(new Date()) % 24;
    } catch (e) { return (new Date().getUTCHours() + 9) % 24; }
  }

  function phaseOf(h) {
    if (h >= 5 && h < 7) return "dawn";
    if (h >= 7 && h < 16) return "day";
    if (h >= 16 && h < 19) return "dusk";
    return "night";
  }

  const PALETTES = {
    night: {
      sky: ["#050817", "#0d1233", "#2a2452", "#4a3460"], stars: true, orb: "moon",
      fuji: "#1c2142", fujiSnow: "#5d6488",
      far: "#1d2347", tree: "#2a3160", mid: "#10142e", near: "#080a19", ground: "#06070f",
      win: ["#ffcf7a", "#ffe6b0", "#cfe3ff", "#ffb36b"], winOn: 0.38, winOff: "rgba(255,255,255,0.035)",
      wall: "#1a1d2e", wallLine: "#262a3e", pole: "#0b0d18", wire: "rgba(160,170,200,.35)",
      neon: ["#ff4f7b", "#36e0ff", "#ffb43a", "#9b7bff", "#ec8a62"], tower: "#ff6a3d", treeLight: "#a9d8ff",
      train: "#20263d", trainWin: "#ffe2a0", haze: "rgba(120,90,160,.20)"
    },
    dawn: {
      sky: ["#1f2a5c", "#55507d", "#d98a7a", "#f6b47a"], stars: false, orb: "sun-low",
      fuji: "#5b5476", fujiSnow: "#f4e3e0",
      far: "#5a5677", mid: "#3d3a5a", near: "#1f1d33", ground: "#16152a",
      win: ["#ffd394", "#ffe9c4"], winOn: 0.16, winOff: "rgba(255,255,255,0.06)",
      wall: "#55566a", wallLine: "#47485a", pole: "#22212f", wire: "rgba(40,40,60,.45)",
      neon: ["#ff7a8f", "#ffb43a"], tower: "#e8502a", treeLight: "#e9e6f2",
      train: "#5d6278", trainWin: "#f4d9b0", haze: "rgba(255,190,150,.22)"
    },
    day: {
      sky: ["#4f94d6", "#78b2e4", "#b6d8f0", "#e3eff5"], stars: false, orb: "sun",
      fuji: "#7f95b5", fujiSnow: "#f7f9fc",
      far: "#a9b9cc", mid: "#7d8fa8", near: "#45526a", ground: "#38424f",
      win: ["#dbe9f6"], winOn: 0.10, winOff: "rgba(255,255,255,0.16)",
      wall: "#b8bcc4", wallLine: "#a3a8b2", pole: "#3b414d", wire: "rgba(30,35,45,.5)",
      neon: ["#e0452b", "#2f7fd6", "#ffb43a"], tower: "#e0452b", treeLight: "#f1f5fa",
      train: "#d9dde4", trainWin: "#3a4a62", haze: "rgba(255,255,255,.25)"
    },
    dusk: {
      sky: ["#1d1f55", "#563a7d", "#c25b6e", "#ffa25a"], stars: false, orb: "sun-set",
      fuji: "#3e3561", fujiSnow: "#d9b6c7",
      far: "#3d2f5d", tree: "#4a3a6e", mid: "#2a2147", near: "#140f26", ground: "#0f0b1d",
      win: ["#ffc46b", "#ffe1a8", "#ffd08a"], winOn: 0.27, winOff: "rgba(255,255,255,0.05)",
      wall: "#3c3550", wallLine: "#4a4262", pole: "#130f20", wire: "rgba(30,20,40,.55)",
      neon: ["#ff4f7b", "#36e0ff", "#ffb43a", "#9b7bff"], tower: "#ff6a3d", treeLight: "#e6dcff",
      train: "#3c3a55", trainWin: "#ffd9a0", haze: "rgba(255,140,120,.18)"
    }
  };

  function mount(canvas, opts) {
    opts = Object.assign({ mode: "full", speed: 1, seed: 7 }, opts || {});
    const ctx = canvas.getContext("2d");
    const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const hour = typeof opts.hour === "number" ? opts.hour : tokyoHour();
    const phase = phaseOf(hour);
    const P = PALETTES[phase];
    let W = 0, H = 0, dpr = 1, horizon = 0;
    let layers = {}, bg = null;
    let speed = reduce ? 0 : opts.speed, target = speed, easeFrom = speed, easeT0 = 0, easeMs = 0;
    let off = 0, last = 0, raf = 0, alive = true;
    let nextTrainAt = performance.now() + 5000, trainX = null, trainDir = -1;
    const SPEED = { far: 14, mid: 46, near: 130, rail: 620 };

    function resize() {
      const r = canvas.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      const portrait = H > W * 1.1;
      horizon = Math.round(H * (opts.mode === "band" ? 0.74 : portrait ? 0.5 : 0.70));
      build();
      if (reduce || !raf) draw(0);
    }

    function off2d(w, h) {
      const c = document.createElement("canvas");
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      const g = c.getContext("2d"); g.scale(dpr, dpr);
      return { c, g, w, h };
    }

    // ------------------------------------------------------------ background
    function buildBackground() {
      bg = off2d(W, H);
      const g = bg.g;
      const grad = g.createLinearGradient(0, 0, 0, horizon);
      P.sky.forEach((c, i) => grad.addColorStop(i / (P.sky.length - 1), c));
      g.fillStyle = grad; g.fillRect(0, 0, W, H);
      const R = rng(opts.seed * 3 + 1);
      if (P.stars) {
        for (let i = 0; i < W * H / 2600; i++) {
          const x = R() * W, y = R() * horizon * 0.8, s = R() < 0.08 ? 1.6 : 0.9;
          g.fillStyle = `rgba(255,255,255,${0.35 + R() * 0.6})`;
          g.fillRect(x, y, s, s);
        }
      }
      // sun / moon
      const ox = W * (phase === "dusk" ? 0.22 : phase === "dawn" ? 0.82 : 0.16);
      const oy = phase === "day" ? horizon * 0.22 : phase === "night" ? horizon * 0.2 : horizon * 0.62;
      const orbR = Math.max(16, Math.min(W, H) * (P.orb === "moon" ? 0.035 : 0.05));
      const glow = g.createRadialGradient(ox, oy, 0, ox, oy, orbR * 6);
      const glowC = P.orb === "moon" ? "rgba(200,210,255,.18)" : P.orb === "sun" ? "rgba(255,255,230,.45)" : "rgba(255,170,110,.45)";
      glow.addColorStop(0, glowC); glow.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = glow; g.fillRect(0, 0, W, horizon);
      g.beginPath(); g.arc(ox, oy, orbR, 0, Math.PI * 2);
      g.fillStyle = P.orb === "moon" ? "#eef0ff" : P.orb === "sun" ? "#fffbe9" : "#ffd29a"; g.fill();
      if (P.orb === "moon") { g.beginPath(); g.arc(ox + orbR * 0.45, oy - orbR * 0.2, orbR * 0.92, 0, Math.PI * 2); g.fillStyle = P.sky[1]; g.fill(); }
      // Fuji, far away on the right
      const fx = W * 0.72, fw = Math.max(280, W * 0.42), fh = Math.min(horizon * 0.34, fw * 0.26);
      const base = horizon + 2;
      g.beginPath();
      g.moveTo(fx - fw / 2, base);
      g.bezierCurveTo(fx - fw * 0.28, base - fh * 0.18, fx - fw * 0.1, base - fh * 0.82, fx - fw * 0.06, base - fh);
      g.lineTo(fx + fw * 0.06, base - fh);
      g.bezierCurveTo(fx + fw * 0.1, base - fh * 0.82, fx + fw * 0.28, base - fh * 0.18, fx + fw / 2, base);
      g.closePath(); g.fillStyle = P.fuji; g.fill();
      // snowcap with ragged edge
      g.save(); g.clip();
      g.beginPath(); g.moveTo(fx - fw * 0.2, base - fh * 0.62);
      const n = 14;
      for (let i = 0; i <= n; i++) {
        const t = i / n, x = fx - fw * 0.2 + t * fw * 0.4;
        const y = base - fh * (0.62 - (i % 2 ? 0.1 + R() * 0.1 : 0) - Math.abs(t - 0.5) * 0.25);
        g.lineTo(x, y);
      }
      g.lineTo(fx + fw * 0.2, base - fh * 1.1); g.lineTo(fx - fw * 0.2, base - fh * 1.1); g.closePath();
      g.fillStyle = P.fujiSnow; g.fill(); g.restore();
      // atmospheric haze above the horizon
      const hz = g.createLinearGradient(0, horizon - H * 0.18, 0, horizon);
      hz.addColorStop(0, "rgba(0,0,0,0)"); hz.addColorStop(1, P.haze);
      g.fillStyle = hz; g.fillRect(0, horizon - H * 0.18, W, H * 0.18);
      g.fillStyle = P.ground; g.fillRect(0, horizon, W, H - horizon);
    }

    // ------------------------------------------------------------ city tiles
    function windows(g, x, y, w, h, R, density) {
      const cw = 5, ch = 6, gx = 4, gy = 5;
      for (let yy = y + 6; yy < y + h - 4; yy += ch + gy) {
        for (let xx = x + 4; xx < x + w - cw - 2; xx += cw + gx) {
          if (R() < (density ?? P.winOn)) {
            g.fillStyle = P.win[(R() * P.win.length) | 0];
            g.globalAlpha = 0.55 + R() * 0.45;
          } else { g.fillStyle = P.winOff; g.globalAlpha = 1; }
          g.fillRect(xx, yy, cw, ch);
        }
      }
      g.globalAlpha = 1;
    }

    function skytree(g, x, base, h) {
      const w0 = h * 0.075;
      g.beginPath();
      g.moveTo(x - w0, base); g.lineTo(x - w0 * 0.22, base - h * 0.62);
      g.lineTo(x - w0 * 0.16, base - h * 0.86); g.lineTo(x - 1.4, base - h);
      g.lineTo(x + 1.4, base - h); g.lineTo(x + w0 * 0.16, base - h * 0.86);
      g.lineTo(x + w0 * 0.22, base - h * 0.62); g.lineTo(x + w0, base); g.closePath(); g.fill();
      // observation decks
      g.fillRect(x - w0 * 0.42, base - h * 0.64, w0 * 0.84, h * 0.035);
      g.fillRect(x - w0 * 0.3, base - h * 0.87, w0 * 0.6, h * 0.022);
      if (phase !== "day") {
        g.save(); g.fillStyle = P.treeLight; g.globalAlpha = 0.85;
        g.fillRect(x - w0 * 0.42, base - h * 0.625, w0 * 0.84, 1.6);
        g.fillRect(x - w0 * 0.3, base - h * 0.858, w0 * 0.6, 1.4);
        g.beginPath(); g.arc(x, base - h, 2, 0, 7); g.fillStyle = "#ff4f4f"; g.fill();
        g.restore();
      }
    }

    function tokyoTower(g, x, base, h, colour) {
      g.save(); g.fillStyle = colour;
      const w0 = h * 0.34;
      g.beginPath();
      g.moveTo(x - w0 / 2, base);
      g.quadraticCurveTo(x - w0 * 0.12, base - h * 0.45, x - 2, base - h * 0.9);
      g.lineTo(x, base - h); g.lineTo(x + 2, base - h * 0.9);
      g.quadraticCurveTo(x + w0 * 0.12, base - h * 0.45, x + w0 / 2, base);
      g.lineTo(x + w0 * 0.3, base); g.quadraticCurveTo(x, base - h * 0.2, x - w0 * 0.3, base);
      g.closePath(); g.fill();
      g.fillRect(x - w0 * 0.2, base - h * 0.37, w0 * 0.4, h * 0.03);
      g.fillRect(x - w0 * 0.1, base - h * 0.62, w0 * 0.2, h * 0.025);
      // lattice hint
      g.strokeStyle = "rgba(255,255,255,.22)"; g.lineWidth = 1;
      for (let k = 1; k < 7; k++) {
        const yy = base - h * k * 0.12, half = (w0 / 2) * (1 - k * 0.13) * (1 - k * 0.04);
        g.beginPath(); g.moveTo(x - half, yy); g.lineTo(x + half, yy); g.stroke();
      }
      g.restore();
    }

    function buildLayer(kind) {
      const TW = Math.max(1700, Math.round(W * 1.7));
      const L = off2d(TW, H);
      const g = L.g, R = rng(opts.seed * 97 + kind.length * 13);
      const scale = H / 600;
      if (kind === "far") {
        g.fillStyle = P.far;
        let x = 0;
        while (x < TW) {
          const w = (18 + R() * 46) * scale, h = (14 + R() * 70) * scale * (R() < 0.12 ? 1.8 : 1);
          g.fillRect(x, horizon - h, w, h + 4);
          x += w + R() * 6 * scale;
        }
        g.fillStyle = P.far;
        g.save(); if (phase !== "day") { g.fillStyle = P.tree || P.far; } skytree(g, TW * 0.31, horizon + 2, Math.min(horizon * 0.9, 380 * scale)); g.restore();
        tokyoTower(g, TW * 0.78, horizon + 2, Math.min(horizon * 0.62, 250 * scale), P.tower);
        if (phase === "night" || phase === "dusk") { // tower lights
          g.save(); g.shadowColor = "#ff7a2d"; g.shadowBlur = 14; g.globalAlpha = 0.55; tokyoTower(g, TW * 0.78, horizon + 2, Math.min(horizon * 0.62, 250 * scale), "#ff8a3d"); g.restore();
        }
      } else if (kind === "mid") {
        let x = 0;
        while (x < TW) {
          // river gap with a truss bridge, once per tile
          if (x > TW * 0.55 && x < TW * 0.55 + 10) {
            const rw = 260 * scale;
            const wg = g.createLinearGradient(0, horizon, 0, H);
            wg.addColorStop(0, P.sky[2]); wg.addColorStop(1, P.ground);
            g.fillStyle = wg; g.fillRect(x, horizon - 2, rw, H - horizon + 2);
            g.strokeStyle = P.mid; g.lineWidth = 3 * scale;
            g.beginPath(); g.moveTo(x, horizon - 18 * scale); g.lineTo(x + rw, horizon - 18 * scale); g.stroke();
            for (let i = 0; i < 9; i++) {
              const bx = x + i * rw / 8;
              g.beginPath(); g.moveTo(bx, horizon - 18 * scale); g.lineTo(bx + rw / 16, horizon - 34 * scale); g.lineTo(bx + rw / 8, horizon - 18 * scale); g.stroke();
            }
            g.beginPath(); g.moveTo(x + rw / 16, horizon - 34 * scale); g.lineTo(x + rw - rw / 16, horizon - 34 * scale); g.stroke();
            // reflections of lights on water
            for (let i = 0; i < 40; i++) {
              g.fillStyle = P.win[(R() * P.win.length) | 0]; g.globalAlpha = phase === "day" ? 0.15 : 0.35 * R();
              g.fillRect(x + R() * rw, horizon + 4 + R() * (H - horizon) * 0.5, 6 + R() * 18, 1.5);
            }
            g.globalAlpha = 1;
            x += rw;
            continue;
          }
          const w = (34 + R() * 70) * scale, h = (30 + R() * 105) * scale;
          const top = horizon - h + 10 * scale;
          g.fillStyle = P.mid; g.fillRect(x, top, w, H - top);
          if (R() < 0.3) { g.fillRect(x + w * 0.3, top - 10 * scale, w * 0.18, 10 * scale); } // roof box
          windows(g, x, top, w, horizon - top, R);
          x += w + (R() < 0.2 ? 14 * scale : 2 * scale);
        }
      } else if (kind === "near") {
        let x = 30 * scale;
        while (x < TW) {
          const gap = R() < 0.45;
          if (gap) { x += (60 + R() * 160) * scale; continue; }
          const w = (60 + R() * 120) * scale, h = (90 + R() * 200) * scale;
          const top = Math.max(H * 0.12, horizon - h + 60 * scale);
          g.fillStyle = P.near; g.fillRect(x, top, w, H - top);
          // rooftop tank / antenna
          if (R() < 0.5) { g.fillRect(x + w * 0.62, top - 16 * scale, 16 * scale, 16 * scale); g.fillRect(x + w * 0.62 + 7 * scale, top - 34 * scale, 2, 18 * scale); }
          windows(g, x, top, w, H - top, R, P.winOn * 0.7);
          // vertical neon sign (abstract blocks, no text)
          if (R() < 0.55) {
            const c = P.neon[(R() * P.neon.length) | 0], sx = x + (R() < 0.5 ? 6 * scale : w - 22 * scale);
            const sh = (60 + R() * 90) * scale, sy = top + 12 * scale;
            g.fillStyle = c; g.globalAlpha = phase === "day" ? 0.75 : 0.95;
            g.fillRect(sx, sy, 16 * scale, sh);
            g.fillStyle = "rgba(0,0,0,.35)";
            for (let k = 0; k < 4; k++) g.fillRect(sx + 3 * scale, sy + 8 * scale + k * sh / 4.4, 10 * scale, sh / 7);
            g.globalAlpha = 1;
            if (phase !== "day") { g.save(); g.shadowColor = c; g.shadowBlur = 18; g.fillStyle = c; g.globalAlpha = .25; g.fillRect(sx - 4, sy - 4, 16 * scale + 8, sh + 8); g.restore(); }
          }
          x += w + (4 + R() * 30) * scale;
        }
      }
      return { tile: L, TW };
    }

    function build() {
      buildBackground();
      layers.far = buildLayer("far");
      layers.mid = buildLayer("mid");
      layers.near = buildLayer("near");
    }

    // ------------------------------------------------------------- per frame
    function strip(layer, x) {
      const TW = layer.TW, s = ((x % TW) + TW) % TW;
      ctx.drawImage(layer.tile.c, -s * dpr, 0);
      if (TW - s < W) ctx.drawImage(layer.tile.c, (TW - s) * dpr, 0);
    }

    function draw(dt) {
      off += dt * speed;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(bg.c, 0, 0);
      strip(layers.far, off * SPEED.far);
      strip(layers.mid, off * SPEED.mid);
      strip(layers.near, off * SPEED.near);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // passing train on the next track
      const now = performance.now();
      if (!reduce && speed > 0.4 && trainX === null && now > nextTrainAt) {
        trainX = W + 40; trainDir = -1;
      }
      const railTop = H * (opts.mode === "band" ? 0.80 : 0.82);
      if (trainX !== null) {
        const len = W * 2.4, th = H * 0.13;
        trainX += trainDir * dt * (1500 + 600 * speed);
        const y = railTop - th + 6;
        ctx.fillStyle = P.train; ctx.fillRect(trainX, y, len, th);
        ctx.fillStyle = linePattern(ctx) || "#ec8a62"; ctx.fillRect(trainX, y + th * 0.72, len, th * 0.08);
        for (let k = 0; k < len; k += 46) {
          ctx.fillStyle = P.trainWin; ctx.globalAlpha = phase === "day" ? 0.8 : 0.9;
          ctx.fillRect(trainX + k + 8, y + th * 0.18, 30, th * 0.36);
        }
        ctx.globalAlpha = 1;
        if (trainX + len < -20) { trainX = null; nextTrainAt = now + 14000 + Math.random() * 16000; }
      }

      // noise barrier wall
      const wallY = railTop;
      ctx.fillStyle = P.wall; ctx.fillRect(0, wallY, W, H - wallY);
      ctx.fillStyle = P.wallLine;
      const seg = 90, ws = (off * SPEED.rail) % seg;
      for (let x = -ws; x < W; x += seg) ctx.fillRect(x, wallY, 3, H - wallY);
      ctx.fillStyle = "rgba(0,0,0,.18)"; ctx.fillRect(0, wallY, W, 4);

      // catenary poles + wires
      const gap = Math.max(260, W * 0.42), ps = (off * SPEED.rail) % gap;
      const topY = opts.mode === "band" ? H * 0.06 : H * 0.05;
      ctx.strokeStyle = P.wire; ctx.lineWidth = 1.2;
      const xs = [];
      for (let x = -ps - gap; x < W + gap; x += gap) xs.push(x);
      for (let i = 0; i < xs.length - 1; i++) {
        const a = xs[i], b = xs[i + 1];
        for (const dy of [0, 10]) {
          ctx.beginPath(); ctx.moveTo(a + 12, topY + 10 + dy);
          ctx.quadraticCurveTo((a + b) / 2, topY + 26 + dy, b + 12, topY + 10 + dy); ctx.stroke();
        }
      }
      ctx.fillStyle = P.pole;
      for (const x of xs) {
        ctx.fillRect(x, topY - 20, 9, wallY - topY + 22);
        ctx.fillRect(x - 4, topY + 6, 34, 5);
      }
    }

    function loop(t) {
      if (!alive) return;
      const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
      last = t;
      if (easeMs) {
        const k = Math.min(1, (t - easeT0) / easeMs);
        const e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        speed = easeFrom + (target - easeFrom) * e;
        if (k >= 1) easeMs = 0;
      }
      draw(dt);
      raf = requestAnimationFrame(loop);
    }

    function onVis() {
      if (document.hidden) { cancelAnimationFrame(raf); raf = 0; }
      else if (!reduce && alive && !raf) { last = 0; raf = requestAnimationFrame(loop); }
    }

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    document.addEventListener("visibilitychange", onVis);
    resize();
    if (!reduce) raf = requestAnimationFrame(loop);

    return {
      phase,
      setSpeed(v, ms) {
        if (reduce) return;
        easeFrom = speed; target = v; easeMs = Math.max(1, ms || 600); easeT0 = performance.now();
      },
      getSpeed() { return speed; },
      destroy() { alive = false; cancelAnimationFrame(raf); ro.disconnect(); document.removeEventListener("visibilitychange", onVis); }
    };
  }

  window.Skyline = { mount, phaseOf, tokyoHour };
})();
