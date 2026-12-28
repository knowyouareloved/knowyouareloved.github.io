/* hall.js: the data hall on the home page.
   A small 3D scene on a 2D canvas, no libraries. Units are metres.

   World:  x runs across the aisles (row A at x = 0, row E on the right),
           z runs along a row, y is up. Rack fronts face +x, the letter
           panels at the head of each row face -z.
   Camera: orbits a target point: {tx,ty,tz, yaw, pitch, dist} plus the place
           on screen where the target sits (cx,cy, 0..1), so the hall can stand
           beside the text instead of behind it.

   The zoom is one path from any camera state to "nose against the blank label
   panel of a rack". That panel is the page background colour, so when it fills
   the screen the next page simply continues from it. */
(function () {
  "use strict";
  var stage = document.querySelector("[data-hall]");
  var canvas = stage && stage.querySelector("canvas");
  var g = canvas && canvas.getContext && canvas.getContext("2d");
  if (!g) return;

  var root = document.documentElement;
  var spot = stage.querySelector(".hall__spot");
  var links = [].slice.call(stage.querySelectorAll(".hall__aisles a"));
  var motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  var still = motion.matches;
  var MONO = "'IBM Plex Mono', ui-monospace, monospace";

  /* ------------------------------------------------------------ racks */
  var AISLES = [
    { k: "a", name: "about", href: "/about/" },
    { k: "b", name: "experience", href: "/experience/" },
    { k: "c", name: "projects", href: "/projects/" },
    { k: "d", name: "photography", href: "/photography/" },
    { k: "e", name: "contact", href: "/contact/" }
  ];
  var W = 0.7, H = 2.1, D = 1.05, GAP = 1.9, PITCH = D + GAP, PER_ROW = 14;
  var PLATE0 = 1.24, PLATE1 = 1.44;           // the blank label panel, same height on every rack
  var racks = [], rows = [[], [], [], [], []], legacy = null;

  function rng(seed) {
    var s = seed | 0;
    return function () {
      s = (s + 0x6d2b79f5) | 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash(a, b) {
    var n = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  /* What is bolted into a rack: line segments on its front (u, v in metres),
     in four levels so that detail only appears when there is room for it. */
  function pen(L) {
    function seg(l, a, b, c, d) { L[l].push(a, b, c, d); }
    return { seg: seg, box: function (l, a, b, c, d) { seg(l, a, b, c, b); seg(l, c, b, c, d); seg(l, c, d, a, d); seg(l, a, d, a, b); } };
  }
  function furnish(r, seed, used) {
    var rand = rng(seed), L = [[], [], [], []], leds = [], p = pen(L), seg = p.seg, box = p.box;
    var m = 0.045, u0 = m, u1 = r.w - m, wide = u1 - u0;
    function led(u, v, lod, amber) {
      leds.push({ u: u, v: v, lod: lod, amber: !!amber, seed: (rand() * 1e6) | 0, per: 700 + rand() * 5200, ph: rand() * 9, duty: 0.35 + rand() * 0.6 });
    }
    function device(v0, v1, type) {
      var h = v1 - v0, i, j, n, u, v;
      seg(0, u0, v0, u1, v0); seg(0, u0, v1, u1, v1);
      if (type === "disk") {                       // 3.5" carriers, four across
        n = Math.max(1, Math.round(h / 0.03));
        for (i = 1; i < 4; i++) { u = u0 + wide * i / 4; seg(1, u, v0, u, v1); }
        for (j = 1; j < n; j++) { v = v0 + h * j / n; seg(2, u0, v, u1, v); }
        for (i = 0; i < 4; i++) for (j = 0; j < n; j++) {
          u = u0 + wide * i / 4; v = v0 + h * (j + 0.5) / n;
          box(3, u + 0.016, v - 0.0055, u + 0.09, v + 0.0055);
          seg(3, u + 0.1, v - 0.006, u + 0.1, v + 0.006);
          if (used && rand() < 0.8) led(u + wide / 4 - 0.014, v, rand() < 0.1 ? 0 : 2);
        }
      } else if (type === "flash") {               // 24 slim drives standing up
        for (i = 1; i < 24; i++) { u = u0 + wide * i / 24; seg(i % 6 ? 2 : 1, u, v0, u, v1); }
        for (i = 0; i < 24; i++) {
          u = u0 + wide * (i + 0.5) / 24;
          box(3, u - 0.0062, v0 + 0.018, u + 0.0062, v1 - 0.012);
          seg(3, u - 0.004, v1 - 0.02, u + 0.004, v1 - 0.02);
          if (used && rand() < 0.85) led(u, v0 + 0.009, rand() < 0.07 ? 0 : 2);
        }
      } else if (type === "switch") {              // two rows of ports
        for (i = 0; i < 12; i++) for (j = 0; j < 2; j++) {
          u = u0 + 0.05 + i * (wide - 0.2) / 12; v = v0 + h * (0.12 + j * 0.44);
          box(2, u, v, u + 0.024, v + h * 0.32);
        }
        if (used) for (i = 0; i < 4; i++) led(u1 - 0.09 + i * 0.022, v0 + h / 2, i ? 2 : 0);
      } else if (type === "server") {              // a long vent and two drives
        for (i = 0; i < 22; i++) { u = u0 + 0.03 + i * 0.013; seg(3, u, v0 + h * 0.25, u, v1 - h * 0.25); }
        box(2, u1 - 0.27, v0 + h * 0.2, u1 - 0.16, v1 - h * 0.2);
        box(2, u1 - 0.15, v0 + h * 0.2, u1 - 0.04, v1 - h * 0.2);
        if (used) led(u1 - 0.02, v0 + h / 2, rand() < 0.4 ? 0 : 2);
      } else {                                     // blanking panel: two screws
        box(3, u0 + 0.008, v0 + h / 2 - 0.003, u0 + 0.014, v0 + h / 2 + 0.003);
        box(3, u1 - 0.014, v0 + h / 2 - 0.003, u1 - 0.008, v0 + h / 2 + 0.003);
      }
    }
    function fill(a, b) {
      var v = a, last = "";
      while (v < b - 0.04) {
        var q = rand(), t, h;
        if (!used) { t = "blank"; h = 0.178; }
        else if (q < 0.42) { t = "disk"; h = 0.178; }
        else if (q < 0.72) { t = "flash"; h = 0.089; }
        else if (q < 0.84) { t = "server"; h = 0.089; }
        else if (q < 0.93 && last !== "switch") { t = "switch"; h = 0.0445; }
        else { t = "blank"; h = 0.0445; }
        if (v + h > b) { h = b - v; if (h < 0.08) t = "blank"; }
        device(v, v + h, t); last = t; v += h;
      }
    }
    fill(0.12, PLATE0);
    fill(PLATE1, r.h - 0.06);
    seg(0, u0, 0.06, u0, r.h - 0.03); seg(0, u1, 0.06, u1, r.h - 0.03);   // rails
    if (used) led(u0 + 0.03, (PLATE0 + PLATE1) / 2, 0, true);             // the one amber lamp
    r.seg = L; r.leds = leds;
  }
  function furnishLegacy(r) {                       // a nine-track tape drive: two reels behind glass
    var L = [[], [], [], []], p = pen(L), i, k;
    function ring(l, cx, cy, rad, n) {
      for (var q = 0; q < n; q++) {
        var a = q / n * 6.28318, b = (q + 1) / n * 6.28318;
        p.seg(l, cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, cx + Math.cos(b) * rad, cy + Math.sin(b) * rad);
      }
    }
    p.box(0, 0.06, 0.98, r.w - 0.06, r.h - 0.08);
    [0.25, r.w - 0.25].forEach(function (cx) {
      ring(0, cx, 1.42, 0.165, 28); ring(1, cx, 1.42, 0.05, 14); ring(2, cx, 1.42, 0.12, 24);
      for (k = 0; k < 3; k++) p.seg(2, cx + Math.cos(k * 2.094) * 0.05, 1.42 + Math.sin(k * 2.094) * 0.05, cx + Math.cos(k * 2.094) * 0.12, 1.42 + Math.sin(k * 2.094) * 0.12);
    });
    p.box(1, 0.3, 1.04, r.w - 0.3, 1.16);
    p.box(0, 0.06, 0.12, r.w - 0.06, 0.62);
    for (i = 1; i < 6; i++) p.seg(2, 0.06, 0.12 + i * 0.083, r.w - 0.06, 0.12 + i * 0.083);
    r.seg = L;
    r.leds = [{ u: 0.12, v: 0.89, lod: 0, amber: true, seed: 5, per: 2600, ph: 0, duty: 0.55 }];
  }

  function build() {                                // DC.racks (dc.js) is the source of truth for what stands where
    var by = [[], [], [], [], []], old = null;
    ((window.DC && window.DC.racks) || []).forEach(function (r) {
      var i = "abcde".indexOf(r.aisle || "?");
      if (i >= 0) by[i].push(r); else old = r;
    });
    while (by[3].length && by[3].length < 7) by[3].push(by[3][0]);   // photography: one page, seven racks
    by.forEach(function (items, i) {
      for (var j = 0; j < PER_ROW; j++) {
        var it = items[j];
        var r = {
          row: i, j: j, x0: i * PITCH - D / 2, x1: i * PITCH + D / 2, z0: j * W, z1: (j + 1) * W, w: W, h: H,
          item: !!it, src: it, code: it ? it.code : AISLES[i].k.toUpperCase(),
          name: it ? it.label : AISLES[i].name, href: it ? it.href : AISLES[i].href, lit: 0, want: 0
        };
        furnish(r, 101 + i * 97 + j * 13, !!it);
        rows[i].push(r); racks.push(r);
      }
    });
    var lx = 0, lz = PER_ROW * W + 3.8;           // alone at the far end
    legacy = { row: 5, j: 0, x0: lx - 0.42, x1: lx + 0.42, z0: lz, z1: lz + 0.95, w: 0.95, h: 1.78, item: true, old: true, src: old,
      code: old ? old.code : "00", name: old ? old.label : "legacy", href: old ? old.href : "/arcade/", lit: 0, want: 0 };
    furnishLegacy(legacy); racks.push(legacy);
  }

  /* ------------------------------------------------------------ colour */
  function rgb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
  function pal(o) { for (var k in o) o[k] = rgb(o[k]); return o; }
  // bg, ink, ink2 and amber are dc.css tokens; the rest are the hall's own materials
  var DARK = pal({ bg: "#0a0c0f", front: "#0c0f13", hot: "#141920", top: "#1b212a", side: "#11151b", edge: "#4c5866", line: "#303945", fine: "#3a4552",
    ink: "#e8ebef", ink2: "#98a1ad", floor: "#191e25", led: "#b4bfcc", off: "#2a323c", amber: "#ffb43a" });
  var LIGHT = pal({ bg: "#eef0f2", front: "#f6f7f8", hot: "#ffffff", top: "#ffffff", side: "#d9dee3", edge: "#7d8893", line: "#c2c9d0", fine: "#aeb6be",
    ink: "#14181d", ink2: "#4d5762", floor: "#dfe3e7", led: "#6f7b87", off: "#ccd3d9", amber: "#a35300" });
  // each row has its own light level, so the lights can come on aisle by aisle
  // (ROOM: the floor and the tag, which change with the page itself)
  var ROOM = -1, level = [0, 0, 0, 0, 0, 0], levelTo = 0, levelAt = 0;
  function mixv(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function css(c) { return "rgb(" + (c[0] + 0.5 | 0) + "," + (c[1] + 0.5 | 0) + "," + (c[2] + 0.5 | 0) + ")"; }
  function tone(key, row, fade, lift, liftKey) {
    var L = row === ROOM ? levelTo : level[row], c = L <= 0 ? DARK[key] : L >= 1 ? LIGHT[key] : mixv(DARK[key], LIGHT[key], L);
    if (lift) c = mixv(c, L < 0.5 ? DARK[liftKey] : LIGHT[liftKey], lift);
    if (fade) c = mixv(c, L < 0.5 ? DARK.bg : LIGHT.bg, fade);
    return css(c);
  }

  /* ------------------------------------------------------------ camera */
  var vw = 0, vh = 0, dpr = 1, phone = false, F = 1, hair = 1;
  var scrolled = 0;                                 // phones: how far the page was scrolled when the zoom began
  var NEAR = 0.03;
  var cam = null, rest = null, far = null, sway = { x: 0, y: 0, tx: 0, ty: 0 };
  var C = {};                                       // the current camera, unpacked for speed

  function aim(s) {
    var yaw = s.yaw + sway.x * 0.045, pitch = s.pitch + sway.y * 0.03;
    var sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
    C.fx = -sy * cp; C.fy = -sp; C.fz = cy * cp;    // forward
    C.rx = cy; C.rz = sy;                           // right (always level)
    C.ux = -sy * sp; C.uy = cp; C.uz = cy * sp;     // up
    C.x = s.tx - C.fx * s.dist; C.y = s.ty - C.fy * s.dist; C.z = s.tz - C.fz * s.dist;
    C.px = s.cx * vw; C.py = s.cy * vh - scrolled;
  }
  function depth(x, y, z) { return (x - C.x) * C.fx + (y - C.y) * C.fy + (z - C.z) * C.fz; }
  function project(x, y, z) {
    x -= C.x; y -= C.y; z -= C.z;
    var d = x * C.fx + y * C.fy + z * C.fz;
    if (d < NEAR) return null;
    var k = F / d;
    return [C.px + (x * C.rx + z * C.rz) * k, C.py - (x * C.ux + y * C.uy + z * C.uz) * k, d];
  }
  // a polygon in the world -> a polygon on screen, clipped at the near plane
  function poly(pts) {
    var cs = [], out = [], i, n = pts.length, any = false;
    for (i = 0; i < n; i++) {
      var x = pts[i][0] - C.x, y = pts[i][1] - C.y, z = pts[i][2] - C.z;
      cs.push([x * C.rx + z * C.rz, x * C.ux + y * C.uy + z * C.uz, x * C.fx + y * C.fy + z * C.fz]);
    }
    for (i = 0; i < n; i++) {
      var a = cs[i], b = cs[(i + 1) % n], ina = a[2] >= NEAR, inb = b[2] >= NEAR;
      if (ina) { out.push(a); any = true; }
      if (ina !== inb) {
        var t = (NEAR - a[2]) / (b[2] - a[2]);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, NEAR]);
      }
    }
    if (!any) return null;
    var minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
    for (i = 0; i < out.length; i++) {
      var k = F / out[i][2], sx = C.px + out[i][0] * k, sy = C.py - out[i][1] * k;
      out[i] = [sx, sy];
      if (sx < minx) minx = sx; if (sx > maxx) maxx = sx; if (sy < miny) miny = sy; if (sy > maxy) maxy = sy;
    }
    if (maxx < 0 || minx > vw || maxy < 0 || miny > vh) return null;
    return out;
  }
  function trace(p) {
    g.moveTo(p[0][0], p[0][1]);
    for (var i = 1; i < p.length; i++) g.lineTo(p[i][0], p[i][1]);
    g.closePath();
  }
  function line3(ax, ay, az, bx, by, bz) {          // world segment, near-clipped, into the open path
    var da = depth(ax, ay, az), db = depth(bx, by, bz), t;
    if (da < NEAR && db < NEAR) return;
    if (da < NEAR) { t = (NEAR * 1.01 - da) / (db - da); ax += (bx - ax) * t; ay += (by - ay) * t; az += (bz - az) * t; }
    else if (db < NEAR) { t = (NEAR * 1.01 - db) / (da - db); bx += (ax - bx) * t; by += (ay - by) * t; bz += (az - bz) * t; }
    var p = project(ax, ay, az), q = project(bx, by, bz);
    if (!p || !q) return;
    if ((p[0] < 0 && q[0] < 0) || (p[0] > vw && q[0] > vw) || (p[1] < 0 && q[1] < 0) || (p[1] > vh && q[1] > vh)) return;
    g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]);
  }

  /* resting view: solve distance and offset so that the heads of rows A and E
     land on chosen points of the screen, whatever the window size. Then make
     sure the hall clears the text above it and the footer below it. */
  function solveRest() {
    var tall = vh > vw; F = (phone ? 1.9 : 2.4) * vh;
    var s = { tx: 2 * PITCH, ty: 0, tz: 2.6, cx: 0, cy: 0, yaw: phone ? 0.70 : 0.78, pitch: phone ? 0.50 : tall ? 0.48 : 0.34 };
    var box = stage.querySelector(phone ? ".hall__view" : ".hall__who").getBoundingClientRect();
    var save = sway; sway = { x: 0, y: 0 };
    var x0 = phone ? vw * 0.07 : Math.max(170, vw * 0.12), y0 = phone ? box.top + window.scrollY + box.height * 0.5 : vh * (tall ? 0.5 : 0.6);
    var span, i, j, a, e, p, lo, hi, over, low = !phone && vh < 540;
    var words = document.createRange(), lines = [];
    if (phone) { words.selectNodeContents(stage.querySelector(".hall__who")); lines = [].slice.call(words.getClientRects()); }
    if (low && solveLow(s)) { rest = s; setFar(s); sway = save; return; }
    if (low) { x0 = box.right + 40; y0 = vh * 0.52; }   // no room for all of it: stand to the right of the text and run off the edge
    for (span = phone ? 0.62 : low ? 0.32 : 0.50; span > 0.25; span -= 0.01) {
      if (!phone && s.pitch > 0.25) s.pitch -= 0.006;   // a low window gets a lower camera
      lo = 3; hi = 90; s.cx = s.cy = 0;
      for (i = 0; i < 40; i++) {
        s.dist = (lo + hi) / 2; aim(s);
        a = project(-D / 2, 0, 0); e = project(4 * PITCH - D / 2, 0, 0);
        if (!a || !e || e[0] - a[0] > vw * span) lo = s.dist; else hi = s.dist;
      }
      s.cx = (x0 - a[0]) / vw; s.cy = (y0 - a[1]) / vh;
      if (low) break;
      if (phone) {                                  // wider than a phone (a small tablet): shrink until no rack stands in the words
        aim(s);
        if (lines.some(function (l) {
          for (i = 0; i <= 5; i++) for (j = 0; j <= PER_ROW; j++) {
            p = i < 5 ? project(i * PITCH - D / 2, H, j * W) : project(legacy.x0, legacy.h, legacy.z1);
            if (p && p[0] < l.right + 6 && p[1] < l.bottom + window.scrollY + 2) return true;
          }
          return false;
        })) continue;
        break;
      }
      aim(s); over = 0;                             // how far row A reaches into the text
      for (j = 0; j <= PER_ROW; j++) {
        p = project(-D / 2, H, j * W);
        if (p && p[0] < box.right + 24) over = Math.max(over, box.bottom + 26 - p[1]);
      }
      s.cy += over / vh; aim(s);
      if (project(4 * PITCH + D / 2, 0, 0)[1] < vh - 18) break;
    }
    rest = s; setFar(s);
    sway = save;
  }
  /* a phone on its side: the largest hall whose working racks all fit, E4 included, without touching a word.
     Moving the hall on screen does not change its shape, so each size is projected once and then slid about. */
  function solveLow(s) {
    var words = document.createRange(), rects = [], pad = 10, span, i, j, k, y, a, e, dx, lo, hi, pts, p;
    [".hall__who", ".hall__aisles", ".hall__motto", ".foot__links", ".foot__time", ".top__tools"].forEach(function (q) {
      var n = document.querySelector(q); if (!n) return;
      words.selectNodeContents(n); rects = rects.concat([].slice.call(words.getClientRects()));
    });
    function hit(dx, dy) {
      return pts.some(function (p) {
        var x = p[0] + dx, y = p[1] + dy;
        return rects.some(function (r) { return x > r.left - pad && x < r.right + pad && y > r.top - pad && y < r.bottom + pad; });
      });
    }
    for (span = 0.5; span > 0.2; span -= 0.01) {
      lo = 3; hi = 90; s.cx = s.cy = 0;
      for (i = 0; i < 40; i++) {
        s.dist = (lo + hi) / 2; aim(s);
        a = project(-D / 2, 0, 0); e = project(4 * PITCH - D / 2, 0, 0);
        if (!a || !e || e[0] - a[0] > vw * span) lo = s.dist; else hi = s.dist;
      }
      pts = [];
      for (i = 0; i < 5; i++) for (j = 0; j <= PER_ROW; j++) for (k = 0; k < 10; k++) {   // five heights: in a wide window a line of text fits between top and bottom
        p = project(i * PITCH + (k & 1 ? D / 2 : -D / 2), (k >> 1) * H / 4, j * W); if (p) pts.push(p);
      }
      for (k = 0; k < 4; k++) { p = project(k & 1 ? legacy.x1 : legacy.x0, legacy.h, k & 2 ? legacy.z1 : legacy.z0); if (p) pts.push(p); }
      lo = hi = 0;
      e = project(4 * PITCH + D / 2, H, 4 * W); dx = vw - 12 - e[0];
      p = Math.min(vh * 0.8, vh - pad - Math.max.apply(null, pts.map(function (q) { return q[1]; })) + a[1]);      // no lower than this, or the hall runs off the bottom
      pts = pts.filter(function (q) { var x = q[0] + dx; return rects.some(function (r) { return x > r.left - pad && x < r.right + pad; }); });
      for (y = Math.round(vh * 0.3); y < p; y += 3) if (!hit(dx, y - a[1])) { lo = lo || y; hi = y; } else if (lo) break;
      if (lo) { s.cx = dx / vw; s.cy = ((lo + hi) / 2 - a[1]) / vh; return true; }     // midway between the words above and below
    }
    return false;
  }
  function setFar(s) {                              // the opening: the same hall from high above, like a floor plan
    far = { tx: 2 * PITCH, ty: 0, tz: PER_ROW * W / 2, yaw: 0.35, pitch: 1.36, dist: s.dist * 1.75, cx: phone ? 0.5 : 0.62, cy: phone ? rest.cy : 0.52 };
  }
  /* the opening must not sweep row A across the text: start further out and
     swing wider, step by step, until every moment of the path is clear of it */
  var swing = 0.17;
  function solveSwing() {
    if (phone) return;
    var box = stage.querySelector(".hall__who").getBoundingClientRect(), i, n;
    function clear(i) {
      var s = blend(far, rest, i / 25), j, p;
      s.cx += swing * Math.sin(Math.PI * i * i / 625); aim(s);
      for (j = 0; j <= PER_ROW; j++) {
        p = project(-D / 2, H, j * W);
        if (p && p[0] < box.right + 12 && p[1] < box.bottom + 12) return false;
      }
      return true;
    }
    for (n = 0; n < 12 && !clear(0); n++) { far.cx += 0.02; far.cy += 0.02; }
    for (swing = 0.17; swing < 0.45; swing += 0.02) {
      for (i = 0; i < 25 && clear(i); i++);
      if (i === 25) return;
    }
  }
  function endState(r) {
    return {
      tx: r.x1, ty: r.old ? 0.8 : (PLATE0 + PLATE1) / 2, tz: r.z0 + (phone && !r.old ? 0.27 : r.w / 2), yaw: Math.PI / 2, pitch: 0, cx: 0.5, cy: 0.5 + scrolled / vh,
      dist: Math.min(0.176 * F / vh, 0.52 * F / vw)
    };
  }
  function smooth(a, b, t) { t = Math.max(0, Math.min(1, (t - a) / (b - a))); return t * t * (3 - 2 * t); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  /* from any camera to the front of a rack. Distance shrinks at a constant
     rate (exponential), the rack slides to the middle as it grows, and the
     camera stays high until it is over the row in front, then drops into the aisle. */
  function approach(a, e, s) {
    var d = a.dist * Math.pow(e.dist / a.dist, s), k = d / a.dist, m = 1 - smooth(0, 0.85, s);
    var hold = Math.max(a.pitch, 0.58), drop = smooth(0, 1, Math.log(2.7 / d) / Math.log(2.7 / (e.dist * 1.12)));
    return {
      dist: d, tx: e.tx + (a.tx - e.tx) * k * m, ty: e.ty + (a.ty - e.ty) * k * m, tz: e.tz + (a.tz - e.tz) * k * m,
      yaw: lerp(a.yaw, e.yaw, smooth(0, 0.8, s)),
      pitch: lerp(lerp(a.pitch, hold, smooth(0, 0.3, s)), 0, drop),
      cx: lerp(a.cx, 0.5, smooth(0, 0.9, s)), cy: lerp(a.cy, e.cy, smooth(0, 0.9, s))
    };
  }
  function blend(a, b, t) {
    var o = {};
    ["tx", "ty", "tz", "yaw", "pitch", "cx", "cy"].forEach(function (k) { o[k] = lerp(a[k], b[k], t); });
    o.dist = a.dist * Math.pow(b.dist / a.dist, t);
    return o;
  }

  /* ------------------------------------------------------------ drawing */
  var close = 0;                                    // 0 at rest, 1 with the rack front filling the screen
  var target = null;
  var hits = [];                                    // screen polygons in painted order, for picking
  var fadeFrom = 10, fadeSpan = 30, rowLit = [0, 0, 0, 0, 0, 0];
  var stats = { n: 0, ms: new Float32Array(240) };

  function strokeSegs(r, list) {
    // front plane: origin (x1, 0, z0), u along +z, v up. Work in camera space.
    var ox = r.x1 - C.x, oy = -C.y, oz = r.z0 - C.z;
    var a0 = ox * C.rx + oz * C.rz, b0 = ox * C.ux + oy * C.uy + oz * C.uz, c0 = ox * C.fx + oy * C.fy + oz * C.fz;
    var au = C.rz, bu = C.uz, cu = C.fz, bv = C.uy, cv = C.fy;
    for (var i = 0; i < list.length; i += 4) {
      var u = list[i], v = list[i + 1], p = list[i + 2], q = list[i + 3];
      var c1 = c0 + u * cu + v * cv, c2 = c0 + p * cu + q * cv;
      if (c1 < NEAR || c2 < NEAR) { line3(r.x1, v, r.z0 + u, r.x1, q, r.z0 + p); continue; }
      var k1 = F / c1, k2 = F / c2;
      var x1 = C.px + (a0 + u * au) * k1, y1 = C.py - (b0 + u * bu + v * bv) * k1;
      var x2 = C.px + (a0 + p * au) * k2, y2 = C.py - (b0 + p * bu + q * bv) * k2;
      if ((x1 < 0 && x2 < 0) || (x1 > vw && x2 > vw) || (y1 < 0 && y2 < 0) || (y1 > vh && y2 > vh)) continue;
      g.moveTo(x1, y1); g.lineTo(x2, y2);
    }
  }
  function ledOn(l, now) {
    if (still) return hash(l.seed, 3) < l.duty;
    return hash(l.seed, Math.floor(now / l.per + l.ph)) < l.duty;
  }

  function drawRack(r, now) {
    var row = r.row, A = r.x0, B = r.x1, z0 = r.z0, z1 = r.z1, h = r.h, lit = r.lit, q, shapes = [];
    var mid = depth((A + B) / 2, h / 2, (z0 + z1) / 2);
    var fade = Math.max(0, Math.min(0.72, (mid - fadeFrom) / fadeSpan)) * (1 - lit * 0.8) * (r.old ? 0.5 : 1);
    g.lineWidth = hair;
    function plain(pts, key) {
      var p = poly(pts); if (!p) return null;
      g.beginPath(); trace(p); g.fillStyle = tone(key, row, fade); g.fill();
      g.strokeStyle = tone("edge", row, fade, lit * 0.6, "ink2"); g.stroke();
      return p;
    }
    if ((r.j === 0 || r.old) && C.z < z0) {          // head of the row
      q = plain([[A, 0, z0], [B, 0, z0], [B, h, z0], [A, h, z0]], "side");
      if (q) { shapes.push(q); if (!r.old) letter(r, fade); }
    } else if ((r.j === PER_ROW - 1 || r.old) && C.z > z1) plain([[B, 0, z1], [A, 0, z1], [A, h, z1], [B, h, z1]], "side");
    if (C.x < A) plain([[A, 0, z1], [A, 0, z0], [A, h, z0], [A, h, z1]], "side");   // back
    if (C.x > B && (q = poly([[B, 0, z0], [B, 0, z1], [B, h, z1], [B, h, z0]]))) {   // front
      shapes.push(q); r.face = q;
      var facing = (C.x - B) / Math.max(0.01, Math.hypot(C.x - B, C.z - (z0 + z1) / 2));
      var pw = r.w * F * facing / Math.max(NEAR, depth(B, 1.3, (z0 + z1) / 2));      // rough width in px
      g.beginPath(); trace(q);
      g.fillStyle = r === target && close > 0 ? tone("front", row, close * close, lit * (1 - close), "hot") : tone("front", row, fade, lit, "hot");
      g.fill();
      // detail, coarse to fine
      g.strokeStyle = tone("line", row, fade, lit * 0.45, "ink2");
      g.beginPath(); strokeSegs(r, r.seg[0]); if (pw > 34) strokeSegs(r, r.seg[1]); g.stroke();
      if (pw > 95) {
        g.globalAlpha = Math.min(1, (pw - 95) / 90);
        g.beginPath(); strokeSegs(r, r.seg[2]); g.stroke();
        if (pw > 280) {
          g.globalAlpha = Math.min(1, (pw - 280) / 260);
          g.strokeStyle = tone("fine", row, fade, 0.25, "ink2");
          g.beginPath(); strokeSegs(r, r.seg[3]); g.stroke();
        }
        g.globalAlpha = 1;
      }
      g.strokeStyle = tone("edge", row, fade, lit, "ink"); g.lineWidth = hair + lit * 0.25;
      g.beginPath(); trace(q); g.stroke(); g.lineWidth = hair;
      if (r.item && !r.old && pw > 120) plate(r, pw);
      lamps(r, pw, now, fade);
    }
    if (C.y > h && (q = poly([[A, h, z0], [B, h, z0], [B, h, z1], [A, h, z1]]))) {   // top
      shapes.push(q);
      g.beginPath(); trace(q); g.fillStyle = tone("top", row, fade, lit * (levelTo ? 0.06 : 0.22), "ink2"); g.fill();
      g.strokeStyle = tone("edge", row, fade, lit, "ink"); g.stroke();
      if (!r.old && mid < 26) {                      // exhaust panel
        var a = A + D * 0.16, b = A + D * 0.46, c = z0 + r.w * 0.2, d = z1 - r.w * 0.2;
        g.strokeStyle = tone("line", row, fade); g.beginPath();
        line3(a, h, c, b, h, c); line3(b, h, c, b, h, d); line3(b, h, d, a, h, d); line3(a, h, d, a, h, c); g.stroke();
      }
    }
    if (shapes.length) hits.push({ r: r, s: shapes });
  }

  function lamps(r, pw, now, fade) {
    var px = pw / r.w, tiny = pw < 34, base = tiny ? 1 : Math.max(1.5, 0.008 * px), i, l, p, s, on;
    for (i = 0; i < r.leds.length; i++) {
      l = r.leds[i];
      if ((l.lod === 2 && pw < 200) || (tiny && !l.amber && l.seed % 3)) continue;
      p = project(r.x1, l.v, r.z0 + l.u);
      if (!p || p[0] < -9 || p[0] > vw + 9 || p[1] < -9 || p[1] > vh + 9) continue;
      on = ledOn(l, now);
      s = l.lod === 0 ? base : Math.max(1, base * 0.7);
      if (l.amber) { g.fillStyle = tone("amber", r.row, on ? fade * 0.6 : 0.6); s = tiny ? s * 1.25 : Math.max(2.4, s * 1.25); }
      else g.fillStyle = on ? tone("led", r.row, fade * 0.8, r.lit * 0.9 * (1 - smooth(0.1, 0.6, close)), "amber") : tone("off", r.row, fade);
      g.fillRect(p[0] - s / 2, p[1] - s / 2, s, s);
    }
  }
  /* text lying on a plane: o is the corner, ux and uy the ends of its two
     sides, mapped to 100 x 100 units (affine: good enough for a small sign) */
  function onPlane(o, ux, uy, fn) {
    var p = project(o[0], o[1], o[2]), a = project(ux[0], ux[1], ux[2]), b = project(uy[0], uy[1], uy[2]);
    if (!p || !a || !b) return;
    g.save();
    g.transform((a[0] - p[0]) / 100, (a[1] - p[1]) / 100, (b[0] - p[0]) / 100, (b[1] - p[1]) / 100, p[0], p[1]);
    fn(); g.restore();
  }
  function letter(r, fade) {                        // the aisle letter on the head of its row
    var L = 0.56, x = r.x0 + (D - L) / 2, y = H - 0.24;
    onPlane([x, y, r.z0], [x + L, y, r.z0], [x, y - L, r.z0], function () {
      g.fillStyle = tone("ink2", r.row, fade * 0.7, rowLit[r.row], "amber");
      g.font = "500 104px " + MONO; g.textAlign = "center"; g.textBaseline = "alphabetic";
      g.fillText(AISLES[r.row].k.toUpperCase(), 50, 82);
    });
  }
  function plate(r, pw) {                           // "C1 kaze" on the blank panel, legible once you are near
    var a = Math.min(1, (pw - 120) / 120) * (1 - smooth(0.80, 0.97, close));
    if (a <= 0) return;
    var u = 0.105, v = (PLATE0 + PLATE1) / 2 + 0.012, S = 0.1;
    onPlane([r.x1, v, r.z0 + u], [r.x1, v, r.z0 + u + S], [r.x1, v - S, r.z0 + u], function () {
      g.globalAlpha = a; g.textBaseline = "middle"; g.textAlign = "left";
      g.font = "400 30px " + MONO;
      g.fillStyle = tone("ink2", r.row, 0); g.fillText(r.code, 0, 12);
      g.fillStyle = tone("ink", r.row, 0); g.fillText(r.name, 54, 12);
    });
  }

  function floor() {
    var T = 0.6, X0 = -1.5, X1 = 4 * PITCH + 3.0, Z1 = PER_ROW * W + 1.2, Z0 = -1.8, i;
    // the same grid three times, each a little larger and quieter, so it has no hard end
    var rings = [[0, 1], [2.4, 0.5], [5.4, 0.28]];
    g.lineWidth = hair; g.strokeStyle = tone("floor", ROOM, 0);
    for (var k = rings.length - 1; k >= 0; k--) {
      var m = rings[k][0], al = rings[k][1] * (1 - smooth(0.5, 0.9, close));
      if (al <= 0.01) continue;
      var a = Math.floor((X0 - m) / T) * T, b = Math.ceil((X1 + m) / T) * T, c = Math.floor((Z0 - m * 0.5) / T) * T, d = Math.ceil((Z1 + m) / T) * T;
      g.globalAlpha = al; g.beginPath();
      for (i = a; i <= b + 0.01; i += T) line3(i, 0, c, i, 0, d);
      for (i = c; i <= d + 0.01; i += T) line3(a, 0, i, b, 0, i);
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  function draw(now) {
    var t0 = performance.now();
    aim(cam);
    fadeFrom = cam.dist * 0.95; fadeSpan = cam.dist * 1.6;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, vw, vh);
    g.lineJoin = "round";
    hits.length = 0;
    floor();
    // painter's order: far rows first on either side of the camera, racks likewise
    drawRack(legacy, now);
    [0, 1, 2, 3, 4].sort(function (a, b) { return Math.abs(b * PITCH - C.x) - Math.abs(a * PITCH - C.x); }).forEach(function (i) {
      rows[i].slice().sort(function (a, b) { return Math.abs(b.z0 + W / 2 - C.z) - Math.abs(a.z0 + W / 2 - C.z); })
        .forEach(function (r) { drawRack(r, now); });
    });
    if (target === legacy && close > 0.3) drawRack(legacy, now);
    tag();
    placeLinks();
    placeSpot();
    stats.ms[stats.n++ % 240] = performance.now() - t0;
  }

  /* ------------------------------------------------------------ the tag beside the lit rack */
  var tagAlpha = 0;
  function tag() {
    var r = hover && hover.r, a = tagAlpha * (1 - smooth(0.08, 0.3, close));
    if (!r || a <= 0.01) return;
    var p = project(r.x1, r.h, r.z0 + r.w / 2);
    if (!p) return;
    var code = r.code, name = r.name;
    if (!hover.item) { code = AISLES[r.row].k.toUpperCase(); name = AISLES[r.row].name; }
    g.globalAlpha = a;
    g.font = "400 13px " + MONO; g.textAlign = "left"; g.textBaseline = "middle";
    var cw = g.measureText(code).width, nw = g.measureText(name).width;
    var w = Math.ceil(29 + cw + nw), h = 26, up = 30, px = Math.round(p[0]) + 0.5;
    var x = Math.round(Math.max(8, Math.min(vw - w - 8, p[0] - 14))), y = Math.round(Math.max(64, p[1] - up - h));
    g.strokeStyle = tone("ink2", ROOM, 0); g.lineWidth = 1;
    g.beginPath(); g.moveTo(px, y + h); g.lineTo(px, p[1]); g.stroke();
    g.fillStyle = tone("bg", ROOM, 0); g.fillRect(x, y, w, h);
    g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    g.fillStyle = tone("amber", ROOM, 0); g.fillText(code, x + 10, y + h / 2 + 1);
    g.fillStyle = tone("ink", ROOM, 0); g.fillText(name, x + 19 + cw, y + h / 2 + 1);
    g.globalAlpha = 1;
  }

  /* the five aisle links stand on the floor at the head of their rows */
  var linkW = [], linksIn = 1, settled = false;
  function placeLinks() {
    if (phone) return;
    var o = linksIn * (1 - smooth(0, 0.18, close));
    for (var i = 0; i < links.length; i++) {
      var p = project(i * PITCH - D / 2, 0, 0);
      if (!p) { links[i].style.opacity = 0; continue; }
      // whole pixels once the camera is still, so the words stay sharp
      var x = p[0] - linkW[i] - 6, y = p[1] - 8;
      if (settled) { x = Math.round(x); y = Math.round(y); } else { x = x.toFixed(1); y = y.toFixed(1); }
      links[i].style.transform = "translate(" + x + "px," + y + "px)";
      links[i].style.opacity = o.toFixed(3);
    }
  }
  /* one real link laid over the front of the rack under the pointer, so
     right-click, middle click and the status bar work. The viewfinder cursor
     is told the box of the whole rack (dc:aim) and locks round that. */
  var spotFor = null, aimed = "null";
  function bounds(shapes) {
    var b = [1e9, 1e9, -1e9, -1e9];
    shapes.forEach(function (q) { q.forEach(function (p) {
      b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]);
    }); });
    return { x: Math.round(b[0]), y: Math.round(b[1]), w: Math.round(b[2] - b[0]), h: Math.round(b[3] - b[1]) };
  }
  function placeSpot() {
    var r = !phone && hover && hover.item && !hover.loose && mode === "rest" && !wheelTo && !wheelNow ? hover.r : null;
    var hit = r && r.face && hits.filter(function (h) { return h.r === r; })[0], box = hit ? bounds(hit.s) : null, key = JSON.stringify(box);
    if (key !== aimed) { aimed = key; document.dispatchEvent(new CustomEvent("dc:aim", { detail: box })); }
    if (!hit) { if (spotFor) { spot.style.display = "none"; spotFor = null; } return; }
    var f = bounds([r.face]);
    spot.style.transform = "translate(" + f.x + "px," + f.y + "px)"; spot.style.width = f.w + "px"; spot.style.height = f.h + "px";
    if (spotFor !== r) { spot.href = r.href; spotFor = r; spot.style.display = "block"; }
  }

  /* ------------------------------------------------------------ picking */
  function inside(p, x, y) {
    var c = false;
    for (var i = 0, j = p.length - 1; i < p.length; j = i++)
      if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
    return c;
  }
  function pick(x, y) {                              // always answers with something: there is no dead area
    var i, k, h;
    if (phone) y += window.scrollY - scrolled;       // there the canvas scrolls with the page
    for (i = hits.length - 1; i >= 0; i--) {
      h = hits[i];
      for (k = 0; k < h.s.length; k++) if (inside(h.s[k], x, y)) return { r: h.r, item: h.r.item };
    }
    // the floor in front of a row belongs to that aisle
    var a = (x - C.px) / F, b = (C.py - y) / F;
    var dx = C.fx + a * C.rx + b * C.ux, dy = C.fy + b * C.uy, dz = C.fz + a * C.rz + b * C.uz;
    if (dy < -1e-4) {
      var t = -C.y / dy, wx = C.x + dx * t, wz = C.z + dz * t, row = Math.floor((wx + D / 2) / PITCH);
      if (row >= 0 && row < 5 && wz > -1.2 && wz < PER_ROW * W) return { r: rows[row][0], item: false };
    }
    var best = null, bd = 1e12;                      // empty space: the nearest rack that holds something
    racks.forEach(function (r) {
      var p = r.item && project(r.x1, 1.4, r.z0 + r.w / 2);
      if (!p) return;
      var d = (p[0] - x) * (p[0] - x) + (p[1] - y) * (p[1] - y);
      if (d < bd) { bd = d; best = r; }
    });
    return best && { r: best, item: true, loose: true };
  }

  /* ------------------------------------------------------------ going somewhere */
  // mode: open (first view) · rest · fly (zooming in) · gone (page is changing) · back
  var hover = null, pointer = null, mode = "rest", anim = null, wheelTo = 0, wheelNow = 0, wheelEnd = null, warmed = {};

  function external(href) { return /^https?:/.test(href) && href.indexOf(location.origin) !== 0; }
  function warm(href) {                              // fetch the next page while the visitor is still deciding
    var u = href.split("#")[0];
    if (!u || warmed[u] || external(href)) return;
    warmed[u] = 1;
    var l = document.createElement("link"); l.rel = "prefetch"; l.href = u; document.head.appendChild(l);
  }
  function hrefOf(h) { return h.item ? h.r.href : AISLES[h.r.row].href; }
  function setHover(h) {
    if (h && hover && h.r === hover.r && h.item === hover.item && h.from === hover.from) { hover.loose = h.loose; return; }
    hover = h;
    racks.forEach(function (r) { r.want = 0; });
    if (h) {
      if (h.item) h.r.want = 1;
      else rows[h.r.row].forEach(function (r) { r.want = r.item ? 0.75 : 0.35; });
      warm(hrefOf(h));
    }
    links.forEach(function (a, i) { a.classList.toggle("is-lit", !!h && h.r.row === i); });
    wake();
  }

  function enter(h, ms) {                            // the zoom
    if (mode === "fly" || mode === "gone") return;
    var href = hrefOf(h), out = external(href);
    if (still) { leave(href); return; }
    warm(href);
    if (phone) { scrolled = window.scrollY; canvas.style.position = "fixed"; }
    target = h.r;
    racks.forEach(function (r) { r.want = 0; }); h.r.want = 0.6;
    anim = { from: cam, to: endState(h.r), t0: 0, ms: ms || (out ? 760 : 920), href: href, s0: close };
    mode = "fly"; root.classList.add("hall-flying");
    wake();
  }
  function leave(href) {
    if (external(href)) {
      // still inside the click's activation window; if a blocker says no, go there directly
      var w = window.open(href, "_blank");
      if (w) { try { w.opener = null; } catch (e) {} } else { location.href = href; }
      if (!still) goBack(700);
    } else {
      location.href = href;
      if (!still) setTimeout(function () { if (mode === "gone") goBack(500); }, 4000);   // the page never came
    }
  }
  function goBack(ms) {
    anim = { from: cam, t0: 0, ms: ms, s0: close }; mode = "back"; wheelTo = wheelNow = 0;
    root.classList.remove("hall-flying"); wake();
  }
  function reset() {
    mode = "rest"; anim = target = hover = null; close = wheelTo = wheelNow = tagAlpha = 0; cam = rest; linksIn = 1;
    racks.forEach(function (r) { r.want = r.lit = 0; }); rowLit = [0, 0, 0, 0, 0, 0];
    scrolled = 0; canvas.style.position = "";
    links.forEach(function (a) { a.classList.remove("is-lit"); });
    root.classList.remove("hall-flying"); wake();
  }

  /* ------------------------------------------------------------ clock */
  var raf = 0, timer = 0, last = 0, visible = true, pace = 16, wasBusy = false;
  function wake() { if (cam && !raf && visible && !document.hidden) { clearTimeout(timer); raf = requestAnimationFrame(frame); } }
  function pause() { cancelAnimationFrame(raf); raf = 0; clearTimeout(timer); }
  function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

  function frame(now) {
    raf = 0;
    var dt = Math.min(50, now - last || 16), busy = false, t = 0, s, i; last = now;
    function follow(v, to, rate) { var n = v + (to - v) * (1 - Math.exp(-dt / rate)); return Math.abs(to - n) < 0.004 ? to : n; }
    // a slow machine gets fewer pixels rather than fewer frames
    if (wasBusy && dt < 50) pace += (dt - pace) * 0.08;
    if (pace > 27 && dpr > 1 && mode !== "fly") { dpr = Math.max(1, dpr - 0.5); pace = 16; fit(); }
    if (anim) { anim.t0 = anim.t0 || now; t = Math.min(1, (now - anim.t0) / anim.ms); busy = true; }

    if (mode === "open") {
      s = 0.4 * smooth(0, 1, t) + 0.6 * (1 - Math.pow(1 - t, 3));
      cam = blend(anim.from, rest, s); linksIn = smooth(0.72, 1, t);
      if (!phone) cam.cx += swing * Math.sin(Math.PI * s * s) * (anim.first ? 1 : 0);   // swing wide of the text
      if (t >= 1) { mode = "rest"; anim = null; cam = rest; if (pointer) setHover(pick(pointer.x, pointer.y)); }
    } else if (mode === "fly") {
      s = ease(t); cam = approach(anim.from, anim.to, s); close = lerp(anim.s0, 1, s);
      if (t >= 1) {
        s = anim.href; anim = null; mode = "gone"; draw(now); leave(s);
        if (mode === "gone") return;
      }
    } else if (mode === "back") {
      s = 1 - Math.pow(1 - t, 3); close = anim.s0 * (1 - s);
      cam = target ? approach(rest, endState(target), close) : blend(anim.from, rest, s);
      if (t >= 1) { anim = null; reset(); }
    } else if (mode === "rest" && (wheelTo || wheelNow)) {
      wheelNow = follow(wheelNow, wheelTo, 90); if (wheelNow !== wheelTo) busy = true;
      close = wheelNow; cam = wheelNow ? approach(rest, wheelEnd, wheelNow) : rest;
      if (!wheelNow) target = null;
      if (wheelNow > 0.42) { wheelTo = wheelNow = 0; enter({ r: target, item: target.item }, 640); }
    }

    if (!still) {
      var ox = sway.x, oy = sway.y, hold = 1 - smooth(0, 0.5, close);
      sway.x = follow(sway.x, sway.tx * hold, 220); sway.y = follow(sway.y, sway.ty * hold, 220);
      if (sway.x !== ox || sway.y !== oy) busy = true;
    }
    racks.forEach(function (r) { if (r.lit !== r.want) { r.lit = still ? r.want : follow(r.lit, r.want, 60); busy = true; } });
    for (i = 0; i < 5; i++) { s = hover && hover.r.row === i ? 1 : 0; if (rowLit[i] !== s) { rowLit[i] = still ? s : follow(rowLit[i], s, 60); busy = true; } }
    s = hover && (mode === "rest" || mode === "fly") ? 1 : 0;
    if (tagAlpha !== s) { tagAlpha = still ? s : follow(tagAlpha, s, 50); busy = true; }
    for (i = 0; i < 6; i++) if (level[i] !== levelTo) {   // lights: aisle after aisle
      s = still ? 1 : Math.max(0, Math.min(1, (now - levelAt - i * 70) / 160));
      level[i] = levelTo ? Math.max(level[i], s) : Math.min(level[i], 1 - s); busy = true;
    }

    settled = !busy; wasBusy = busy;
    draw(now);
    if (busy) wake();
    else if (!still && visible && !document.hidden) timer = setTimeout(wake, 220);   // idle: only the lamps change
  }

  /* ------------------------------------------------------------ input */
  var CONTROL = "a:not(.hall__spot),button,input,select,textarea,dialog";
  function menuOpen() { return !!document.querySelector("dialog[open]"); }
  function onHall(e) {
    var t = e.target;
    return !(t && t.closest && (t.closest(CONTROL) || t.closest(".hall__who"))) && !menuOpen();
  }
  function skip() { if (mode === "open" && anim && anim.ms > 400) anim = { from: cam, t0: 0, ms: 320 }; }

  document.addEventListener("pointermove", function (e) {
    if (e.pointerType === "touch" || !cam) return;
    sway.tx = (e.clientX / vw - 0.5) * 2; sway.ty = (e.clientY / vh - 0.5) * 2;
    var over = onHall(e);
    pointer = over ? { x: e.clientX, y: e.clientY } : null;
    if (mode === "rest" && !wheelTo && !wheelNow) {
      if (over) setHover(pick(e.clientX, e.clientY));
      else if (hover && !hover.from) setHover(null);
    }
    wake();
  }, { passive: true });
  root.addEventListener("pointerleave", function () {
    pointer = null; sway.tx = sway.ty = 0;
    if (mode === "rest" && !wheelTo && hover && !hover.from) setHover(null);
    wake();
  });

  var pressed = null;
  document.addEventListener("pointerdown", function (e) { pressed = { x: e.clientX, y: e.clientY }; skip(); }, { passive: true });
  function clicked(e) {
    if (!cam) return;
    if (e.defaultPrevented || !onHall(e) || (e.button !== 0 && e.button !== 1)) return;
    if (pressed && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > 12) return;   // that was a drag
    var fresh = e.button === 1 || e.metaKey || e.ctrlKey || e.shiftKey;
    if (fresh && e.target === spot) return;          // a real link: the browser knows what to do
    if (phone && !e.target.closest(".hall__view")) return;
    e.preventDefault();
    if (mode === "fly" || mode === "gone") return;
    var h = pick(e.clientX, e.clientY);
    if (!h) return;
    if (fresh) { window.open(hrefOf(h), "_blank", "noopener"); return; }
    if (mode === "open") linksIn = 0;
    if (wheelNow) { wheelTo = wheelNow = 0; }
    setHover(h); enter(h);
  }
  document.addEventListener("click", clicked);
  // iOS Safari makes no click at all from a tap on something that has no listener of its own (document does not count)
  [canvas, stage.querySelector(".hall__view")].forEach(function (n) { if (n) n.addEventListener("click", function () {}); });
  document.addEventListener("auxclick", function (e) { if (e.button === 1) clicked(e); });

  // links that point at an aisle: light it on hover and focus, zoom on a plain click
  function wire(a) {
    var i = -1;
    AISLES.forEach(function (s, k) { if (s.href === a.getAttribute("href")) i = k; });
    if (i < 0 || a === spot) return;
    function on() { if (mode === "rest" && !wheelNow) setHover({ r: rows[i][0], item: false, from: a }); }
    function off() { if (mode === "rest" && hover && hover.from === a) setHover(null); }
    a.addEventListener("pointerenter", on); a.addEventListener("pointerleave", off);
    a.addEventListener("focus", on); a.addEventListener("blur", off);
    a.addEventListener("click", function (e) {
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || still) return;
      e.preventDefault(); enter({ r: rows[i][0], item: false });
    });
  }

  // the ⌘K menu and keys 1-5 ask before they navigate: zoom first, then go
  document.addEventListener("dc:go", function (e) {
    var d = e.detail && e.detail.rack, h = null;
    if (!d || !cam || still || mode === "fly" || mode === "gone" || (phone && window.scrollY > vh * 0.5)) return;
    racks.forEach(function (r) { if (!h && r.src === d) h = { r: r, item: true }; });
    AISLES.forEach(function (s, i) { if (!h && s.href === d.href) h = { r: rows[i][0], item: false }; });
    if (h) { e.preventDefault(); setHover(null); enter(h); }
  });

  addEventListener("keydown", function (e) {
    skip();
    if (e.key === "Escape" && (mode === "fly" || (mode === "rest" && wheelTo))) goBack(420);
  });

  // wheel and trackpad pinch lean in towards the pointer; far enough in, you are in the rack
  function lean(d, x, y) {
    if (!cam || mode !== "rest" || still) return;
    if (!wheelNow && !wheelTo) {
      var h = d > 0 && pick(x, y);
      if (!h) return;
      setHover(h); target = h.r; wheelEnd = endState(h.r);
    }
    wheelTo = Math.max(0, Math.min(0.5, wheelTo + d)); if (wheelTo < 0.01) wheelTo = 0;
    root.classList.toggle("hall-flying", wheelTo > 0);
    wake();
  }
  document.addEventListener("wheel", function (e) {
    if (still || menuOpen() || (root.scrollHeight > innerHeight + 2 && !e.ctrlKey)) return;    // the page can scroll: leave it alone
    e.preventDefault(); skip();
    var d = -e.deltaY * (e.deltaMode ? 20 : 1);
    lean(Math.max(-0.09, Math.min(0.09, d * (e.ctrlKey ? 0.006 : 0.00075))), e.clientX, e.clientY);
  }, { passive: false });
  var pinch = 0;
  function spread(e) { return Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); }
  stage.addEventListener("touchstart", function (e) { pinch = e.touches.length === 2 ? spread(e) : 0; }, { passive: true });
  stage.addEventListener("touchmove", function (e) {
    if (e.touches.length !== 2 || !pinch || !e.target.closest(".hall__view, canvas")) return;
    if (e.cancelable) e.preventDefault();
    var a = e.touches[0], b = e.touches[1], d = spread(e);
    lean((d - pinch) / Math.min(vw, 480) * 1.1, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2); pinch = d;
  }, { passive: false });
  stage.addEventListener("touchend", function (e) {
    if (pinch && !e.touches.length && mode === "rest") { wheelTo = 0; root.classList.remove("hall-flying"); setHover(null); wake(); }
    if (!e.touches.length) pinch = 0;
  }, { passive: true });

  /* ------------------------------------------------------------ size, theme, life cycle */
  function fit() { canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr); }
  function size(e) {
    if (e && e.type === "resize" && phone && root.clientWidth === vw) return;   // only the address bar moved
    vw = root.clientWidth; vh = window.innerHeight; phone = vw < 760;
    // a phone turned upright still has the wide canvas in it: the browser zooms out to fit that, and innerHeight grows with it
    if (window.innerWidth > vw + 40) vh = Math.round(vh * vw / window.innerWidth);
    dpr = Math.min(2, window.devicePixelRatio || 1); hair = phone && dpr > 1 ? 0.65 : 1;
    fit();
    canvas.style.width = vw + "px"; canvas.style.height = vh + "px";
    links.forEach(function (a, i) { if (phone) { a.style.transform = ""; a.style.opacity = ""; } linkW[i] = a.offsetWidth; });
    solveRest();
    if (mode === "rest" && !wheelNow) cam = rest;
    if (mode === "open" && anim && anim.first) { solveSwing(); anim.from = far; }   // the fonts arrived halfway: same path, new measures
    wake();
  }
  function start() {
    build();
    root.classList.add("hall-on");
    levelTo = root.dataset.lights === "on" ? 1 : 0; level = level.map(function () { return levelTo; });
    size(); cam = rest;
    var seen = false;
    try { seen = !!sessionStorage.getItem("hs.hall"); sessionStorage.setItem("hs.hall", "1"); } catch (e) {}
    if (!still && !seen && !document.hidden) { mode = "open"; cam = far; linksIn = 0; solveSwing(); anim = { from: far, first: true, t0: 0, ms: 2100 }; }
    [].slice.call(document.querySelectorAll("a[href]")).forEach(wire);
    new MutationObserver(function () {
      levelTo = root.dataset.lights === "on" ? 1 : 0; levelAt = performance.now(); wake();
    }).observe(root, { attributes: true, attributeFilter: ["data-lights"] });
    addEventListener("resize", size);
    if (document.fonts) {                            // the layout is measured from the words: measure again whenever a font arrives, however late
      if (document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", function () { size(); });
      document.fonts.ready.then(function () { size(); });
      document.fonts.load("500 20px " + MONO).catch(function () {});       // the letters on the rows; no element on the page asks for this one
    }
    document.addEventListener("visibilitychange", function () { if (document.hidden) pause(); else { last = 0; wake(); } });
    if (window.IntersectionObserver) new IntersectionObserver(function (es) {
      visible = es[es.length - 1].isIntersecting; if (visible) wake(); else pause();
    }).observe(canvas);
    addEventListener("pageshow", function (e) { if (e.persisted) reset(); });
    if (motion.addEventListener) motion.addEventListener("change", function () { still = motion.matches; reset(); });
    wake();

    window.HALL = {                                  // for tests and screenshots
      stats: function () {                           // draw time of the last frames, in ms
        var a = [].slice.call(stats.ms, 0, Math.min(240, stats.n)).sort(function (x, y) { return x - y; });
        return { frames: stats.n, median: a[a.length >> 1], p95: a[Math.floor(a.length * 0.95)], max: a[a.length - 1], mode: mode };
      },
      at: function (code) {                          // where a rack's front is on screen
        var r = racks.filter(function (r) { return r.item && r.code === code; })[0], p = r && project(r.x1, r.h * 0.8, r.z0 + r.w / 2);
        return p && { x: p[0], y: p[1], href: r.href };
      },
      pose: function (code, s) {                     // hold the camera part-way in
        var r = racks.filter(function (r) { return r.code === code; })[0];
        mode = "held"; target = r; r.lit = r.want = 0.6; close = s; cam = approach(rest, endState(r), s); draw(performance.now());
      }
    };
  }
  // deferred scripts run in order, so dc.js has already set DC.racks. Safari runs them before the stylesheets
  // apply, and everything here is measured from the page: wait for dc.css (body is a flex column), or for load
  function begin() {
    if (cam) return;
    if (document.readyState === "complete" || getComputedStyle(document.body).display === "flex") start();
    else requestAnimationFrame(begin);
  }
  addEventListener("load", begin);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", begin); else begin();
})();
