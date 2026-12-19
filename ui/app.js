"use strict";

const LAYOUTS = [
  { n: 1, cols: 1, rows: 1 },
  { n: 2, cols: 1, rows: 2 }, // two cameras stacked vertically
  { n: 4, cols: 2, rows: 2 },
  { n: 9, cols: 3, rows: 3 },
  { n: 16, cols: 4, rows: 4 },
];

const ICON = {
  light: '<svg viewBox="0 0 24 24"><path d="M9 17h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.5.4.5 1 .5 1.6V17h6v-1.5c0-.6 0-1.2.5-1.6A6 6 0 0 0 12 3z"/></svg>',
  speaker: '<svg viewBox="0 0 24 24"><path d="M4 9.5v5h4l5 4.5V5L8 9.5zM16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/></svg>',
  listen: '<svg viewBox="0 0 24 24"><path d="M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H4zM17 14h3v6h-3z"/></svg>',
  siren: '<svg viewBox="0 0 24 24"><path d="M7 17v-5a5 5 0 0 1 10 0v5M5 17h14v3H5zM12 3v2M4.5 6l1.4 1.4M19.5 6l-1.4 1.4"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  rec: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  film: '<svg viewBox="0 0 24 24"><path d="M3 5h18v14H3zM7 5v14M17 5v14M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4"/></svg>',
  wifi: '<svg viewBox="0 0 24 24"><path class="a3" d="M2.5 9.5a14 14 0 0 1 19 0"/><path class="a2" d="M5.5 13a9.5 9.5 0 0 1 13 0"/><path class="a1" d="M8.6 16.4a4.8 4.8 0 0 1 6.8 0"/><circle cx="12" cy="19.6" r="1.4" fill="currentColor" stroke="none"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M12 9v6M9 12h6"/></svg>',
  grip: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><circle cx="9" cy="6" r="1.8"/><circle cx="15" cy="6" r="1.8"/><circle cx="9" cy="12" r="1.8"/><circle cx="15" cy="12" r="1.8"/><circle cx="9" cy="18" r="1.8"/><circle cx="15" cy="18" r="1.8"/></svg>',
};

const invoke = window.__TAURI__ ? window.__TAURI__.core.invoke : demoInvoke;
const $ = (sel) => document.querySelector(sel);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };

let state = { devices: [], layout: 4, tiles: [], stream_base: "", token: "" };
let selected = null; // tile index, or null when no tile is highlighted
let solo = null;
let ptzActive = null;
const ptzEl = $("#ptz"); // held: it moves between tiles and is detached whenever its tile rebuilds
const tiles = [];

const device = (id) => state.devices.find((d) => d.id === id);

async function call(cmd, args) {
  try {
    return await invoke(cmd, args);
  } catch (e) {
    toast(String(e));
    throw e;
  }
}

// ---------- toast ----------
let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 4500);
}

// ---------- layout picker ----------
function buildLayouts() {
  const box = $("#layouts");
  for (const l of LAYOUTS) {
    const b = el("button", "layout-btn");
    b.setAttribute("role", "radio");
    b.title = l.n === 2 ? "2 cameras, stacked" : `${l.n} cameras`;
    const g = el("span", "glyph");
    g.style.gridTemplateColumns = `repeat(${l.cols}, 1fr)`;
    g.style.gridTemplateRows = `repeat(${l.rows}, 1fr)`;
    for (let i = 0; i < l.n; i++) g.append(el("span"));
    b.append(g);
    b.onclick = () => { solo = null; call("set_layout", { layout: l.n }).then(refresh); };
    b.dataset.n = l.n;
    box.append(b);
  }
}

// ---------- device list ----------
let devicesKey = null;
function renderDevices() {
  const list = $("#device-list");
  $("#empty-hint").hidden = state.devices.length > 0;
  const visible = state.tiles.slice(0, state.layout);
  // Rebuild only on change: re-inserting rows every poll restarts their fade-in and flickers.
  const key = JSON.stringify([visible, PB.on, PB.cam, state.devices.map((d) => [d.id, d.name, d.online, d.status, d.battery, d.charging, d.wifi_dbm])]);
  if (key === devicesKey) return;
  const firstRender = devicesKey === null;
  devicesKey = key;
  list.classList.toggle("settled", !firstRender);
  list.replaceChildren(...state.devices.map((d, i) => {
    const shown = PB.on ? PB.cam === safeName(d.name) : visible.includes(d.id);
    const li = el("li", "device" + (shown ? " shown" : ""));
    li.style.animationDelay = `${i * 40}ms`;
    li.tabIndex = 0;
    li.title = d.status;
    const heading = el("div", "device-heading");
    heading.append(el("span", "dot" + (d.online ? " on" : "")));
    heading.append(Object.assign(el("span", "device-name"), { textContent: d.name }));
    li.append(heading);
    li.append(Object.assign(el("span", "device-connection"), { textContent: d.online ? "Online" : "Offline" }));
    li.append(Object.assign(el("span", "device-view"), { textContent: PB.on ? (shown ? "Showing recordings" : "Show recordings") : (shown ? "In view" : "Show camera") }));
    const meta = el("span", "device-meta");
    if (d.online && d.wifi_level != null) {
      const w = el("span", `wifi lvl-${d.wifi_level}`, ICON.wifi);
      w.title = `Wi-Fi ${d.wifi_dbm} dBm`;
      w.setAttribute("aria-label", `Wi-Fi signal ${d.wifi_level} of 3 (${d.wifi_dbm} dBm)`);
      meta.append(w);
    }
    if (d.battery != null) {
      const b = el("span", "battery" + (d.battery <= 20 && !d.charging ? " low" : ""));
      const i = el("i");
      i.style.setProperty("--pct", d.battery);
      b.append(i, `${d.battery}%${d.charging ? " ⚡" : ""}`);
      meta.append(b);
    }
    li.append(meta);
    if (!d.online) li.append(Object.assign(el("span", "device-status"), { textContent: d.status }));
    const menu = el("span", "device-menu");
    const gear = Object.assign(el("button"), { textContent: "Settings" });
    gear.onclick = (e) => { e.stopPropagation(); openCameraSettings(d.id); };
    const edit = Object.assign(el("button"), { textContent: "Edit" });
    edit.onclick = (e) => { e.stopPropagation(); openDialog(d.id); };
    const del = Object.assign(el("button", "danger"), { textContent: "Remove" });
    del.onclick = (e) => {
      e.stopPropagation();
      // Rescan once the camera has dropped our session, so it shows up again under "Found nearby".
      if (confirm(`Remove ${d.name}?`)) call("remove_device", { id: d.id }).then(() => { refresh(); setTimeout(() => scanLan(), 1500); });
    };
    menu.append(gear, edit, del);
    li.append(menu);
    const show = () => {
      if (PB.on) { if (PB.source === "sd") { $("#pb-sd-camera").value = String(d.id); PB.sdId = d.id; resetPlaybackSource(); loadRecordings(); } else { PB.cam = safeName(d.name); renderPlayback(); } return; } // in playback, a device row picks its timeline
      const free = state.tiles.slice(0, state.layout).findIndex((t) => t == null);
      const tile = free >= 0 ? free : (selected ?? 0);
      call("assign_tile", { tile, id: d.id }).then(refresh);
    };
    li.onclick = show;
    li.onkeydown = (e) => { if (e.target === li && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); show(); } };
    return li;
  }));
}

// ---------- tiles ----------
// Single view: the backend stops streams for the hidden tiles and may switch the shown one to Clear.
function setSolo(idx) {
  solo = idx;
  renderTiles();
  call("set_solo", { tile: idx });
}

// Report each streaming tile's size in device pixels so JPEGs are made no bigger than shown.
let sizeTimer;
function reportSizes() {
  clearTimeout(sizeTimer);
  sizeTimer = setTimeout(() => {
    const dpr = window.devicePixelRatio || 1;
    const sizes = [];
    tiles.forEach((t, idx) => {
      const id = state.tiles[idx];
      if (id == null || !t.root.isConnected || t.root.offsetParent === null) return;
      const r = t.root.getBoundingClientRect();
      sizes.push([id, Math.round(r.width * dpr), Math.round(r.height * dpr)]);
    });
    if (sizes.length) invoke("set_view_sizes", { sizes }).catch(() => {});
  }, 250);
}
// Per tile, so layout and single-view changes count too, not just window resizes.
const sizeObserver = new ResizeObserver(reportSizes);

// ---------- live video: WebCodecs ----------
// Tiles decode the camera's own H.264/H.265 here (on the GPU where it can) instead of ffmpeg turning every frame
// into a JPEG. A camera whose codec the WebView can't decode falls back to the MJPEG <img> for the session.
const mjpegOnly = new Set();

// Annex-B NAL units (start codes stripped).
function nalUnits(b) {
  const out = [];
  let start = -1;
  for (let i = 0; i + 2 < b.length; i++) {
    if (b[i] === 0 && b[i + 1] === 0 && b[i + 2] === 1) {
      if (start >= 0) out.push(b.subarray(start, i - (i > 0 && b[i - 1] === 0 ? 1 : 0)));
      start = i + 3;
      i += 2;
    }
  }
  if (start >= 0) out.push(b.subarray(start));
  return out;
}

const hex = (v, n = 2) => v.toString(16).toUpperCase().padStart(n, "0");

// A NAL unit's payload without emulation-prevention bytes (00 00 03 -> 00 00).
function rbsp(n, from) {
  const r = [];
  for (let i = from; i < n.length; i++) {
    if (n[i] === 3 && r.length >= 2 && r[r.length - 1] === 0 && r[r.length - 2] === 0) continue;
    r.push(n[i]);
  }
  return r;
}

// Fixed-width and Exp-Golomb reads over an RBSP.
function bitReader(r) {
  let p = 0;
  const u = (n) => { let v = 0; for (let i = 0; i < n; i++, p++) v = v * 2 + ((r[p >> 3] >> (7 - (p & 7))) & 1); return v; };
  const ue = () => { let z = 0; while (u(1) === 0 && z < 32) z++; return 2 ** z - 1 + u(z); };
  return { u, ue };
}

// HEVC picture size from the SPS, after the conformance-window crop.
function hevcSize(r) {
  const b = bitReader(r);
  b.u(4);
  const subLayers = b.u(3);
  b.u(1);
  b.u(88 + 8); // general profile_tier_level and level
  const present = [];
  for (let i = 0; i < subLayers; i++) present.push([b.u(1), b.u(1)]);
  if (subLayers > 0) for (let i = subLayers; i < 8; i++) b.u(2);
  for (const [profile, level] of present) b.u((profile ? 88 : 0) + (level ? 8 : 0));
  b.ue(); // sps id
  const chroma = b.ue();
  if (chroma === 3) b.u(1);
  let width = b.ue(), height = b.ue();
  if (b.u(1)) {
    const [sx, sy] = [chroma === 1 || chroma === 2 ? 2 : 1, chroma === 1 ? 2 : 1];
    const [l, rt, t, bt] = [b.ue(), b.ue(), b.ue(), b.ue()];
    width -= sx * (l + rt);
    height -= sy * (t + bt);
  }
  return { width, height };
}

// The WebCodecs codec string for a keyframe, read from its SPS (ISO/IEC 14496-15 Annex E for HEVC), plus the HEVC
// picture size; null if it has no SPS.
function streamInfo(frame, hevc) {
  for (const n of nalUnits(frame)) {
    if (!hevc && (n[0] & 0x1f) === 7 && n.length > 3) return { codec: `avc1.${hex(n[1])}${hex(n[2])}${hex(n[3])}` };
    if (hevc && ((n[0] >> 1) & 0x3f) === 33) {
      const r = rbsp(n, 2);
      if (r.length < 14) return null;
      // r[0]: VPS id, sub-layers; then profile_tier_level: space/tier/profile, 32 compat bits, 48 constraint bits, level.
      const space = ["", "A", "B", "C"][r[1] >> 6], tier = r[1] & 0x20 ? "H" : "L", profile = r[1] & 0x1f;
      let compat = ((r[2] << 24) | (r[3] << 16) | (r[4] << 8) | r[5]) >>> 0, rev = 0;
      for (let i = 0; i < 32; i++) { rev = ((rev << 1) | (compat & 1)) >>> 0; compat >>>= 1; }
      const cons = r.slice(6, 12);
      while (cons.length && cons[cons.length - 1] === 0) cons.pop();
      const codec = [`hvc1.${space}${profile}`, rev.toString(16).toUpperCase(), `${tier}${r[12]}`, ...cons.map((c) => hex(c))].join(".");
      return { codec, ...hevcSize(r) };
    }
  }
  return null;
}

// Play GET /raw/<id> (see stream.rs) into `canvas`, each frame at its time on the camera's clock (see playout.js).
function rawPlayer(canvas, url, onFirst, onFail, onEnd) {
  const ctx = canvas.getContext("2d");
  const abort = new AbortController();
  const playout = new Playout();
  let dec = null, applied = null, stream = null, waitKey = true, ts = 0, shown = false, size = null;
  let held = [], timer = null, catchingUp = false;
  const stop = () => { abort.abort(); clearTimeout(timer); held = []; try { dec?.close(); } catch { /* already closed */ } dec = null; };
  const fail = (why) => { if (abort.signal.aborted) return; console.warn("WebCodecs, using MJPEG:", why); stop(); onFail(); };
  const draw = (frame) => {
    // WebView2's hardware HEVC decoder can report Chromium's default 1280x720 as the visible area of a larger
    // picture; crop to the size the SPS gives instead, so the tile isn't just the top-left corner.
    if (size && frame.displayWidth !== size.width && size.width <= frame.codedWidth && size.height <= frame.codedHeight) {
      const fixed = new VideoFrame(frame, { visibleRect: { x: 0, y: 0, ...size } });
      frame.close();
      frame = fixed;
    }
    if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
      canvas.width = frame.displayWidth;
      canvas.height = frame.displayHeight;
    }
    ctx.drawImage(frame, 0, 0);
    frame.close();
    if (!shown) { shown = true; onFirst(); }
  };
  const decode = ({ key, data, stream: s }) => {
    // Applied here, in frame order, as a new stream's frames wait their turn behind the old stream's.
    if (key && s !== applied) {
      size = s.size;
      dec ||= new VideoDecoder({ output: draw, error: fail });
      dec.configure(s.config);
      applied = s;
      waitKey = true;
    }
    if (!dec || dec.state !== "configured" || (waitKey && !key)) return;
    catchingUp &&= dec.decodeQueueSize > 1;
    if (!catchingUp && dec.decodeQueueSize > 8) { waitKey = true; return; } // the decoder can't keep up: drop to the next keyframe
    waitKey = false;
    dec.decode(new EncodedVideoChunk({ type: key ? "key" : "delta", timestamp: (ts += 1000), data }));
  };
  const pump = () => {
    timer = null;
    const now = performance.now();
    while (held.length && held[0].due <= now) decode(held.shift());
    if (held.length) timer = setTimeout(pump, held[0].due - now);
  };
  async function onFrame(flags, us, data) {
    const key = (flags & 1) !== 0;
    if (key) {
      const hevc = (flags & 2) !== 0;
      const info = streamInfo(data, hevc);
      const codec = info?.codec;
      // Reconfigure when the stream changes (main/sub switch, new resolution): its parameter sets (VPS/SPS/PPS) do.
      const params = nalUnits(data).filter((n) => (hevc ? [32, 33, 34].includes((n[0] >> 1) & 0x3f) : [7, 8].includes(n[0] & 0x1f)));
      const s = codec && codec + params.map((n) => n.join()).join("|");
      if (codec && s !== stream?.sig) {
        const box = info.width ? { width: info.width, height: info.height } : null;
        let config = null;
        for (const c of decoderConfigs(codec, box)) {
          const { supported } = await VideoDecoder.isConfigSupported(c).catch(() => ({ supported: false }));
          if (supported) { config = c; break; }
        }
        if (abort.signal.aborted) return;
        if (!config) return fail(`${codec} not supported`);
        stream = { sig: s, config, size: box };
      }
    }
    if (!stream) return;
    // What the server had cached for a new viewer is already old: get through it at once, so the decoder has the
    // pictures the next live frame depends on, and keep it out of the timing.
    if (flags & 4) {
      catchingUp = true;
      return decode({ key, data, stream });
    }
    // Show the first uncached keyframe while the jitter buffer fills. Seed the usual
    // clock for audio and later frames, and never send this key to the decoder twice.
    const preview = key && !dec && playout.last === null;
    const { due, overflow } = playout.add(us, performance.now());
    if (preview) return decode({ key, data, stream });
    if (overflow) {
      console.warn("live stream can't keep up, skipping ahead");
      held = [];
      waitKey = true;
    }
    held.push({ key, data, stream, due });
    if (timer === null) pump();
  }
  (async () => {
    const reader = (await fetch(url, { signal: abort.signal, cache: "no-store" })).body.getReader();
    const parse = framer(onFrame);
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return onEnd(); // the server closed it (camera reconnecting, removed or edited)
      await parse(value);
    }
  })().catch((e) => { if (!abort.signal.aborted) { console.warn("live stream:", e); onEnd(); } });
  return { stop, playout };
}

// Point a tile at a camera's video, keeping its connection while it shows the same camera.
function showVideo(t, d) {
  const raw = state.webcodecs && "VideoDecoder" in window && !mjpegOnly.has(d.id);
  const src = `${state.stream_base}/${raw ? "raw" : "live"}/${d.id}?t=${state.token}`;
  if (t.src === src) return raw ? t.canvas : t.img;
  stopVideo(t);
  t.src = src;
  // A connection that ends is opened again by the next refresh, so a tile never sits on a dead stream.
  const ended = () => { if (t.src === src) { t.src = ""; t.key = null; } };
  if (raw) {
    const ready = () => { t.canvas.classList.add("ok"); t.loading?.remove(); };
    const fallback = () => { mjpegOnly.add(d.id); t.key = null; renderTiles(); };
    t.player = rawPlayer(t.canvas, src, ready, fallback, ended);
    return t.canvas;
  }
  t.img.onload = () => { t.img.classList.add("ok"); t.loading?.remove(); };
  t.img.onerror = () => { t.img.classList.remove("ok"); setTimeout(ended, 2000); };
  t.img.src = src;
  return t.img;
}

function stopVideo(t) {
  t.player?.stop();
  t.player = null;
  t.src = "";
  t.img.removeAttribute("src");
  t.img.classList.remove("ok");
  t.canvas.classList.remove("ok");
}

function makeTile(idx) {
  // Records move between slots with their camera (followCameras), so handlers read t.idx, never a captured index.
  const t = { idx, dev: null, root: el("div", "tile"), img: el("img"), canvas: el("canvas"), key: null, src: "", player: null, loading: null };
  t.root.style.animationDelay = `${idx * 35}ms`;
  sizeObserver.observe(t.root);
  t.img.alt = "";
  t.img.draggable = false;
  t.root.tabIndex = 0;
  t.zoom = clampZoom(1, 0.5, 0.5);
  t.zoomChip = el("button", "pb-zoom tile-zoom");
  t.zoomChip.hidden = true;
  t.zoomChip.onclick = (e) => { e.stopPropagation(); setTileZoom(t, 1, 0.5, 0.5); };
  for (const view of [t.img, t.canvas]) panTileZoom(t, view);
  t.root.addEventListener("wheel", (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault(); // or the whole window zooms
    const view = [t.img, t.canvas].find((v) => v.classList.contains("ok"));
    if (!view) return;
    const r = view.getBoundingClientRect(); // the zoomed box, so these are already fractions of the picture
    const z = zoomAround(t.zoom, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, Math.exp(-e.deltaY * 0.0015), ZOOM_MAX);
    setTileZoom(t, z.s, z.x, z.y);
  }, { passive: false });
  t.root.onclick = () => { selected = t.idx; renderTiles(); };
  t.root.onfocus = () => { if (selected !== t.idx) { selected = t.idx; renderTiles(); } };
  t.root.ondblclick = (e) => {
    if (e.target.closest(".tile-bar, .tile-stall, .tile-msg button, .ptz, .tile-zoom")) return;
    setSolo(solo === t.idx ? null : t.idx);
  };
  // Keyboard: Enter toggles single view (Esc leaves it), arrows move between tiles, Shift+arrows move the camera.
  t.root.onkeydown = (e) => {
    if (e.target !== t.root) return;
    if (e.key === "Enter") { e.preventDefault(); setSolo(solo === t.idx ? null : t.idx); return; }
    if (e.key === "m" && device(t.dev)?.audio) { e.preventDefault(); listen(audible?.id === t.dev ? null : t.dev); return; }
    const l = LAYOUTS.find((x) => x.n === state.layout) || LAYOUTS[2];
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -l.cols, ArrowDown: l.cols }[e.key];
    const next = t.idx + (step ?? 0);
    if (!step || solo != null || next < 0 || next >= l.n) return;
    e.preventDefault();
    if (e.shiftKey) { if (t.dev != null) swapFeeds(t, next); return; }
    tiles[next].root.focus();
  };
  return t;
}

function setTileZoom(t, s, x, y) {
  t.zoom = clampZoom(s, x, y);
  const on = t.zoom.s > 1.001;
  const shift = (v) => (0.5 - v * t.zoom.s) * 100;
  for (const view of [t.img, t.canvas]) view.style.transform = on ? `translate(${shift(t.zoom.x)}%, ${shift(t.zoom.y)}%) scale(${t.zoom.s})` : "";
  t.root.classList.toggle("zoomed", on);
  t.zoomChip.hidden = !on;
  t.zoomChip.textContent = `${t.zoom.s.toFixed(1)}× · Reset`;
}

// Dragging a zoomed picture moves around it.
function panTileZoom(t, view) {
  let from = null;
  view.addEventListener("pointerdown", (e) => {
    if (t.zoom.s <= 1 || e.button !== 0) return;
    view.setPointerCapture(e.pointerId);
    from = { px: e.clientX, py: e.clientY, x: t.zoom.x, y: t.zoom.y };
  });
  view.addEventListener("pointermove", (e) => {
    if (!from) return;
    const r = view.getBoundingClientRect();
    setTileZoom(t, t.zoom.s, from.x - (e.clientX - from.px) / r.width, from.y - (e.clientY - from.py) / r.height);
  });
  const end = () => { from = null; };
  view.addEventListener("pointerup", end);
  view.addEventListener("pointercancel", end);
}

// A live tile whose camera stopped sending frames keeps its last picture, so say it's frozen and offer a way out.
// Based on frame arrival (the backend's clock), not on whether the scene changes.
const STALL_MS = 3000;
function renderHealth(t, d) {
  const age = d?.online && d.live ? d.frame_age_ms : null;
  const stalled = age != null && age > STALL_MS;
  const chip = t.root.querySelector(".chip.live");
  if (chip) {
    chip.classList.toggle("stale", stalled);
    chip.title = age == null ? "" : stalled ? "Live stream stalled" : "Live";
  }
  if (!stalled) { if (t.stall) t.stall.hidden = true; return; }
  if (!t.stall || !t.root.contains(t.stall)) {
    t.stall = el("div", "tile-stall");
    t.stall.setAttribute("role", "status");
    const text = el("span");
    const retry = Object.assign(el("button"), { textContent: "Reconnect", title: "Connect to the camera again (it also does this by itself after 20 s)" });
    retry.onclick = (e) => { e.stopPropagation(); call("reconnect", { id: +t.stall.dataset.id }); };
    t.stall.append(text, retry);
    t.root.append(t.stall);
  }
  t.stall.dataset.id = d.id;
  t.stall.hidden = false;
  t.stall.firstChild.textContent = `No new video for ${Math.round(age / 1000)} s`;
}

function renderTiles() {
  const grid = $("#grid");
  const l = LAYOUTS.find((x) => x.n === state.layout) || LAYOUTS[2];
  grid.style.setProperty("--cols", l.cols);
  grid.style.setProperty("--rows", l.rows);
  grid.classList.toggle("solo", solo != null);
  if (selected >= l.n) selected = 0;
  if (talk && !state.tiles.slice(0, l.n).includes(talk.id)) stopTalk(); // never leave a microphone open for a camera no longer shown
  while (tiles.length < l.n) tiles.push(makeTile(tiles.length));
  const moved = followCameras(tiles, state.tiles, l.n);
  // Only touch the grid when the tile count changes; re-inserting tiles restarts their entry
  // animation and detaches the MJPEG <img>, which showed as a black flash on every poll.
  if (grid.children.length !== l.n) grid.replaceChildren(...tiles.slice(0, l.n).map((t) => t.root));
  // shortcut: without moveBefore (WebKit on macOS and Linux) Tab order stays as it was until the layout changes; arrows still follow the screen.
  else if (moved && grid.moveBefore) for (const t of tiles.slice(0, l.n)) grid.moveBefore(t.root, null);

  tiles.slice(0, l.n).forEach((t, idx) => {
    t.idx = idx;
    t.root.style.order = idx; // places the tile without re-inserting it
    t.root.classList.toggle("selected", idx === selected);
    t.root.classList.toggle("solo", idx === solo);
    const d = device(state.tiles[idx]);
    t.root.classList.toggle("motion", !!d?.motion);
    t.root.setAttribute("aria-label", d ? `${d.name}: Enter for single view` : `Tile ${idx + 1}, empty`);
    // Rebuild a tile only when what it shows changes; the <img> keeps its stream connection otherwise.
    const key = d ? [d.id, d.online, d.live, d.clear, d.recording, d.light, talk?.id === d.id, d.audio, audible?.id === d.id, d.online && d.live ? "" : d.status].join("|") : "empty";
    if (key !== t.key) buildTile(t, d, key);
    renderHealth(t, d);
  });
  // Drop streams for tiles hidden by a smaller layout.
  tiles.slice(l.n).forEach((t) => { stopVideo(t); t.key = null; t.dev = null; });
  syncAudio(l.n); // after the tiles, so an audio failure can never freeze the controls
  renderPtz();
  renderSplitters(l);
}

function buildTile(t, d, key) {
  t.key = key;
  if ((d?.id ?? null) !== t.dev) setTileZoom(t, 1, 0.5, 0.5); // a zoom belongs to the camera it was made on
  t.dev = d?.id ?? null;
  reportSizes(); // the tile may now show another camera
  t.root.replaceChildren();

  if (!d) {
    stopVideo(t);
    t.root.append(el("div", "tile-empty", `${ICON.plus}<span>Pick a device</span>`));
    return;
  }
  const loading = el("div", "tile-msg", d.online ? '<div><div class="spinner"></div>Starting stream…</div>' : "");
  if (!d.online) {
    // Offline: it reconnects by itself; say why it's down and let the user try now.
    const retry = Object.assign(el("button"), { textContent: "Retry now" });
    retry.onclick = (e) => { e.stopPropagation(); call("reconnect", { id: d.id }).then(refresh); };
    const box = el("div");
    box.append(Object.assign(el("strong"), { textContent: "Not connected" }), Object.assign(el("span", "why"), { textContent: d.status }), retry);
    loading.append(box);
  }
  t.loading = loading;
  const view = showVideo(t, d);
  // A picture already showing needs no spinner; an offline status always shows.
  t.root.append(...(d.online && view.classList.contains("ok") ? [] : [loading]), view);

  const head = el("div", "tile-head");
  const grip = el("span", "tile-grip", ICON.grip);
  grip.append(d.name);
  grip.title = "Drag onto another tile to swap (Shift+arrow keys on a focused tile)";
  grip.onpointerdown = (e) => dragFeed(e, t, d.name);
  head.append(grip);
  if (d.live && d.online) head.append(Object.assign(el("span", "chip live"), { textContent: d.live === "main" ? "HD" : "SD" }));
  if (d.recording) head.append(Object.assign(el("span", "chip rec"), { textContent: "REC" }));
  if (talk?.id === d.id) head.append(Object.assign(el("span", "chip rec"), { textContent: "MIC ON" }));
  t.root.append(head);

  const bar = el("div", "tile-bar");
  const seg = el("div", "seg");
  for (const [label, clear] of [["Fluent", false], ["Clear", true]]) {
    const b = Object.assign(el("button"), { textContent: label });
    b.setAttribute("aria-pressed", String(d.clear === clear));
    if (clear) b.title = "HD in single view and 1–2 camera layouts; smaller tiles use Fluent to save bandwidth";
    b.onclick = (e) => { e.stopPropagation(); call("set_clear", { id: d.id, clear }).then(refresh); };
    seg.append(b);
  }
  const snap = el("button", "bar-btn", `${ICON.camera}`);
  snap.title = "Snapshot";
  snap.onclick = (e) => { e.stopPropagation(); call("snapshot", { id: d.id }); };
  const rec = el("button", "bar-btn" + (d.recording ? " recording" : ""), `${ICON.rec}<span>${d.recording ? "Stop" : "Record"}</span>`);
  rec.onclick = (e) => { e.stopPropagation(); call("record", { id: d.id, on: !d.recording }).then(refresh); };
  const close = el("button", "bar-btn", ICON.close);
  close.title = "Close live view";
  close.onclick = (e) => {
    e.stopPropagation();
    if (solo === t.idx) setSolo(null);
    call("assign_tile", { tile: t.idx, id: null }).then(refresh);
  };
  const toggle = (icon, label, on, click) => {
    const b = el("button", "bar-btn", icon);
    b.title = label;
    b.setAttribute("aria-label", label);
    b.setAttribute("aria-pressed", String(on));
    b.onclick = (e) => { e.stopPropagation(); click(); };
    return b;
  };
  const light = toggle(ICON.light, "Light (turns itself off after 3 minutes)", !!d.light, () => call("light", { id: d.id, on: !d.light }).then(refresh));
  const speaker = toggle(ICON.speaker, "Talk through the camera's speaker using this PC's microphone", talk?.id === d.id, () => (talk?.id === d.id ? stopTalk() : startTalk(d.id)));
  const hearing = audible?.id === d.id;
  const hear = d.audio ? [toggle(ICON.listen, hearing ? "Mute (M)" : "Listen to the camera's microphone (M)", hearing, () => listen(hearing ? null : d.id))] : [];
  // Today's recordings as a film strip in the bar; kept on the tile so a rebuild doesn't close it.
  const film = toggle(ICON.film, "Today's recordings", t.reel?.id === d.id, () => {
    if (t.reel?.id !== d.id) return openReel(t, d, reelSource);
    t.reel = null;
    buildTile(t, d, t.key);
  });
  if (t.reel?.id === d.id) bar.append(reelStrip(t, d, t.reel));
  bar.append(seg, snap, rec, film, light, ...hear, speaker, sirenButton(d), el("span", "spacer"), close);
  t.root.append(bar, t.zoomChip);
}

// The siren is loud and can't be called back, so it takes a second click within a few seconds.
function sirenButton(d) {
  const b = el("button", "bar-btn", `${ICON.siren}<span hidden>Sound siren?</span>`);
  b.title = "Siren";
  b.setAttribute("aria-label", "Siren");
  let timer = null;
  const disarm = () => { clearTimeout(timer); timer = null; b.classList.remove("armed"); b.lastChild.hidden = true; b.setAttribute("aria-label", "Siren"); };
  b.onclick = (e) => {
    e.stopPropagation();
    if (timer) { disarm(); call("siren", { id: d.id }).catch(() => {}); return; }
    b.classList.add("armed");
    b.lastChild.hidden = false;
    b.setAttribute("aria-label", "Confirm: sound the siren");
    timer = setTimeout(disarm, 4000);
  };
  return b;
}

// ---------- hearing a camera ----------
// One camera at a time. { id, conn } while unmuted; /audio is only open while its tile is shown, live view is up and
// the camera isn't being talked to (echo), and refresh reopens it if the server drops it.
let audible = null;
let audioCtx = null; // made on the click that unmutes, so autoplay rules allow it
function listen(id) {
  audible?.conn?.stop();
  audible = id == null ? null : { id, conn: null };
  // At the cameras' rate, so the sound card conversion runs over the whole output, not each 64 ms chunk (clicks at the seams).
  // shortcut: 8 kHz ADPCM chunks are still upsampled one by one; give the context the stream's rate if those click too.
  if (audible) { audioCtx ||= new AudioContext({ sampleRate: 16000 }); audioCtx.resume(); }
  renderTiles();
}
function syncAudio(shown) {
  if (!audible) return;
  if (!state.tiles.slice(0, shown).includes(audible.id)) { audible.conn?.stop(); audible = null; return; } // the tiles are about to be rebuilt anyway
  if (PB.on || talk?.id === audible.id) { audible.conn?.stop(); audible.conn = null; return; }
  const me = audible;
  const tile = () => tiles.find((t) => t.dev === me.id);
  me.conn ||= audioPlayer(`${state.stream_base}/audio/${me.id}?t=${state.token}`, () => tile()?.player?.playout, () => { if (me.conn) me.conn = null; });
}

// Play GET /audio/<id>: [kind u8][len u32][camera µs u64][payload]; kind 255 a JSON format packet, 0 PCM s16le mono,
// 1 an ADTS AAC frame. Each chunk is scheduled at its camera time plus the tile's video delay (see audioplayout.js).
function audioPlayer(url, videoPlayout, onEnd) {
  const abort = new AbortController();
  const playout = new AudioPlayout();
  const playing = new Set(), due = []; // { at, joined } of chunks in the decoder (null: skip): it outputs in order but renumbers timestamps
  let fmt = null, dec = null, next = null; // next: audioCtx time the last scheduled chunk ends
  const stop = () => { abort.abort(); flush(); try { dec?.close(); } catch { /* already closed */ } dec = null; };
  const flush = () => { for (const s of playing) s.stop(); playing.clear(); next = null; };
  const play = (samples, rate, { at, joined }) => {
    const buf = audioCtx.createBuffer(1, samples.length, rate); // the context resamples to the sound card
    buf.copyToChannel(samples, 0);
    const src = new AudioBufferSourceNode(audioCtx, { buffer: buf });
    src.connect(audioCtx.destination);
    src.onended = () => playing.delete(src);
    playing.add(src);
    // A chunk that continues the last starts on its exact end sample: converting each start from the screen clock
    // (currentTime only moves once per render block) would leave a gap or overlap, a click, at every seam.
    const when = joined && next !== null && next > audioCtx.currentTime ? next : audioCtx.currentTime + Math.max(0, at - performance.now()) / 1000;
    src.start(when);
    next = when + samples.length / rate;
  };
  const schedule = (us, samples) => {
    const { at, drop, reset, joined } = playout.add(us, (samples / fmt.rate) * 1000, performance.now(), videoPlayout());
    if (reset) flush();
    return drop ? null : { at, joined };
  };
  const decoded = (a) => {
    const when = due.shift();
    const f = new Float32Array(a.numberOfFrames);
    a.copyTo(f, { planeIndex: 0, format: "f32-planar" });
    const rate = a.sampleRate; // reads 0 once closed
    a.close();
    if (when) play(f, rate, when);
  };
  async function onPacket(kind, us, data) {
    if (kind === 255) {
      fmt = JSON.parse(new TextDecoder().decode(data));
      try { dec?.close(); } catch { /* already closed */ }
      dec = null;
      due.length = 0;
      flush();
      return;
    }
    if (!fmt) return;
    if (kind === 0) {
      const n = data.length >> 1, when = schedule(us, n);
      if (!when) return;
      const v = new DataView(data.buffer, data.byteOffset, n * 2), f = new Float32Array(n);
      for (let i = 0; i < n; i++) f[i] = v.getInt16(i * 2, true) / 32768;
      play(f, fmt.rate, when);
    } else if (kind === 1) {
      if (!dec) {
        dec = new AudioDecoder({ output: decoded, error: (e) => { console.warn("audio decoder:", e); stop(); onEnd(); } });
        dec.configure({ codec: "mp4a.40.2", sampleRate: fmt.rate, numberOfChannels: fmt.channels || 1 }); // no description: ADTS framing
      }
      due.push(schedule(us, 1024)); // an AAC-LC frame; a skipped one is still decoded, as each frame's sound overlaps the next
      dec.decode(new EncodedAudioChunk({ type: "key", timestamp: 0, data }));
    }
  }
  (async () => {
    const reader = (await fetch(url, { signal: abort.signal, cache: "no-store" })).body.getReader();
    const parse = framer(onPacket, true);
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      await parse(value);
    }
  })().catch((e) => { if (!abort.signal.aborted) console.warn("live audio:", e); }).then(() => { if (!abort.signal.aborted) { stop(); onEnd(); } });
  return { stop };
}

// ---------- talking through a camera ----------
// One at a time, as there is one microphone. { id, end } while it's open.
let talk = null;

async function startTalk(id) {
  stopTalk();
  let mic = null, ctx = null, open = false;
  const me = talk = { id, end() {
    mic?.getTracks().forEach((track) => track.stop());
    ctx?.close();
    if (open) invoke("talk_stop", { id }).catch(() => {});
  } };
  const lost = (e) => { if (talk === me) { stopTalk(); toast(String(e)); } };
  renderTiles();
  try {
    // shortcut: on macOS and Linux the webview may refuse the microphone; only WebView2 is targeted so far, retest there before relying on it.
    if (!navigator.mediaDevices) throw "This window can't use the microphone";
    mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    if (talk !== me) return me.end();
    const rate = await invoke("talk_start", { id });
    open = true;
    if (talk !== me) return me.end();
    ctx = new AudioContext({ sampleRate: rate }); // the browser resamples the microphone to the camera's rate
    // shortcut: ScriptProcessor is deprecated and runs on the page's thread, but its 256 ms buffer rides out busy frames; move to an AudioWorklet if it's ever removed.
    const tap = ctx.createScriptProcessor(4096, 1, 1);
    tap.onaudioprocess = (e) => {
      const samples = Array.from(e.inputBuffer.getChannelData(0), (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767));
      invoke("talk_audio", { id, samples }).catch(lost);
    };
    ctx.createMediaStreamSource(mic).connect(tap);
    tap.connect(ctx.destination); // it only runs when connected; its output is silent
  } catch (e) {
    lost(e?.name === "NotAllowedError" ? "Microphone access was refused" : e?.name === "NotFoundError" ? "No microphone found" : e);
  }
}

function stopTalk() {
  if (!talk) return;
  const me = talk;
  talk = null;
  me.end();
  renderTiles();
}
document.addEventListener("visibilitychange", () => { if (document.hidden) stopTalk(); }); // minimized or in the tray: nobody can see the microphone is on

// ---------- rearranging and resizing the grid ----------
function swapFeeds(t, to) {
  call("swap_tiles", { a: t.idx, b: to }).then(() => { selected = to; return refresh(); });
}

// Pointer events, as Tauri's window-level file drop swallows HTML5 drag and drop. Listens on the window because a
// status change can rebuild the tile, and its handle, mid-drag.
function dragFeed(e, t, name) {
  if (e.button !== 0) return;
  e.preventDefault(); // no text selection
  const [x0, y0] = [e.clientX, e.clientY];
  let ghost = null, over = null;
  const setOver = (target) => {
    over?.root.classList.remove("drop-target");
    over = target;
    over?.root.classList.add("drop-target");
  };
  const move = (ev) => {
    if (!ghost) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return; // a click or double-click, not a drag
      ghost = Object.assign(el("div", "tile-ghost"), { textContent: name });
      document.body.append(ghost);
      document.body.classList.add("dragging-feed");
      t.root.classList.add("dragging");
    }
    ghost.style.translate = `${ev.clientX + 14}px ${ev.clientY + 14}px`;
    const hit = document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".tile");
    const target = tiles.find((x) => x.root === hit);
    setOver(target && target !== t ? target : null);
  };
  const end = (drop) => {
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", cancel);
    document.removeEventListener("keydown", esc, true);
    ghost?.remove();
    document.body.classList.remove("dragging-feed");
    t.root.classList.remove("dragging");
    if (drop && over && t.dev != null) swapFeeds(t, over.idx);
    setOver(null);
  };
  const up = () => end(true);
  const cancel = () => end(false);
  // Captured, so Esc cancels the drag without also leaving full screen.
  const esc = (ev) => { if (ev.key === "Escape") { ev.stopPropagation(); end(false); } };
  addEventListener("pointermove", move);
  addEventListener("pointerup", up);
  addEventListener("pointercancel", cancel);
  document.addEventListener("keydown", esc, true);
}

const MIN_TRACK = 120;
let splitterLayout = null;
// Proportions per layout: { "4": { cols: [..], rows: [..] } }. A view preference nothing in the backend reads.
let gridSizes = {};
try { gridSizes = JSON.parse(localStorage.getItem("gridSizes")) || {}; } catch { /* storage unavailable or corrupt: equal sizes */ }
const saveGridSizes = () => { try { localStorage.setItem("gridSizes", JSON.stringify(gridSizes)); } catch { /* ignore */ } };

const tracksPx = (axis) => getComputedStyle($("#grid"))[axis === "cols" ? "gridTemplateColumns" : "gridTemplateRows"].split(" ").map(parseFloat);

function applyTracks(l) {
  const grid = $("#grid");
  for (const [axis, len, prop] of [["cols", l.cols, "--col-tracks"], ["rows", l.rows, "--row-tracks"]]) {
    const v = gridSizes[l.n]?.[axis];
    if (validTracks(v, len)) grid.style.setProperty(prop, v.map((x) => `minmax(0, ${x}fr)`).join(" "));
    else grid.style.removeProperty(prop);
  }
}

function makeSplitter(axis, i, l) {
  const vertical = axis === "cols";
  const s = el("div", `splitter ${axis}`);
  s.tabIndex = 0;
  s.title = "Drag to resize. Double-click to make all equal.";
  s.setAttribute("role", "separator");
  s.setAttribute("aria-orientation", vertical ? "vertical" : "horizontal");
  s.setAttribute("aria-label", `Resize ${vertical ? "columns" : "rows"} ${i + 1} and ${i + 2}. Arrow keys resize, Home makes all equal.`);
  s.setAttribute("aria-valuemin", "0");
  s.setAttribute("aria-valuemax", "100");
  const set = (px) => {
    // Stored as fr, summing to the track count, so the proportions survive any window size.
    const sum = px.reduce((a, b) => a + b, 0);
    (gridSizes[l.n] ||= {})[axis] = px.map((x) => +((x / sum) * px.length).toFixed(4));
    applyTracks(l);
    placeSplitters();
  };
  const reset = () => {
    delete gridSizes[l.n];
    saveGridSizes();
    applyTracks(l);
    placeSplitters();
  };
  let start = null, from = 0;
  const at = (e) => (vertical ? e.clientX : e.clientY);
  s.onpointerdown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    s.setPointerCapture(e.pointerId);
    start = tracksPx(axis);
    from = at(e);
    s.classList.add("active");
  };
  s.onpointermove = (e) => { if (start) set(resizeTracks(start, i, at(e) - from, MIN_TRACK)); };
  s.onlostpointercapture = () => { start = null; s.classList.remove("active"); saveGridSizes(); };
  s.ondblclick = reset;
  s.onkeydown = (e) => {
    if (e.key === "Home") { e.preventDefault(); reset(); return; }
    const step = (vertical ? { ArrowLeft: -24, ArrowRight: 24 } : { ArrowUp: -24, ArrowDown: 24 })[e.key];
    if (!step) return;
    e.preventDefault();
    set(resizeTracks(tracksPx(axis), i, step, MIN_TRACK));
    saveGridSizes();
  };
  return s;
}

function renderSplitters(l) {
  const box = $("#splitters");
  box.hidden = solo != null;
  if (splitterLayout !== l.n) {
    splitterLayout = l.n;
    applyTracks(l);
    box.replaceChildren(
      ...Array.from({ length: l.cols - 1 }, (_, i) => makeSplitter("cols", i, l)),
      ...Array.from({ length: l.rows - 1 }, (_, i) => makeSplitter("rows", i, l)),
    );
  }
  placeSplitters();
}

// Over the gaps between tracks. They live outside #grid, whose children are exactly the tiles.
function placeSplitters() {
  const grid = $("#grid"), box = $("#splitters");
  if (box.hidden || grid.offsetParent === null) return; // single view, or playback: the tracks aren't the layout's
  const cs = getComputedStyle(grid), g = grid.getBoundingClientRect(), b = box.getBoundingClientRect();
  const gap = parseFloat(cs.columnGap), rowGap = parseFloat(cs.rowGap);
  const [left, top] = [g.left - b.left + parseFloat(cs.paddingLeft), g.top - b.top + parseFloat(cs.paddingTop)];
  const cols = tracksPx("cols"), rows = tracksPx("rows");
  const span = (px, w) => px.reduce((a, c) => a + c, 0) + w * (px.length - 1);
  const edge = (px, i, w) => px.slice(0, i + 1).reduce((a, c) => a + c, 0) + w * i + w / 2;
  const percent = (px, i) => String(Math.round((px[i] / (px[i] + px[i + 1])) * 100));
  box.querySelectorAll(".splitter.cols").forEach((s, i) => {
    Object.assign(s.style, { left: `${left + edge(cols, i, gap)}px`, top: `${top}px`, height: `${span(rows, rowGap)}px` });
    s.setAttribute("aria-valuenow", percent(cols, i));
  });
  box.querySelectorAll(".splitter.rows").forEach((s, i) => {
    Object.assign(s.style, { left: `${left}px`, top: `${top + edge(rows, i, rowGap)}px`, width: `${span(cols, gap)}px` });
    s.setAttribute("aria-valuenow", percent(rows, i));
  });
}
new ResizeObserver(placeSplitters).observe($("#grid"));

// ---------- PTZ ----------
// The controls ride on the selected live feed; buildTile empties a tile, so re-attach after every render.
function renderPtz() {
  const d = selected == null ? null : device(state.tiles[selected]);
  ptzEl.hidden = !d?.online;
  ptzEl.querySelector("#lens-zoom").hidden = !d?.online || !d.lens_zoom;
  ptzEl.querySelector("#lens-focus").hidden = !d?.online || !d.lens_focus;
  if (d?.online && ptzEl.parentNode !== tiles[selected].root) tiles[selected].root.append(ptzEl);
  const id = d?.online ? d.id : null;
  if (presetCamera !== id) {
    presetCamera = id;
    ++presetRequest;
    ptzEl.querySelector("#preset-form").hidden = true;
    ptzEl.querySelector("#preset-list").replaceChildren();
    ptzEl.querySelector("#preset-name").value = "";
    ptzEl.querySelector("#preset-status").textContent = "";
    ptzEl.querySelector("#preset-controls").disabled = false;
    ptzEl.querySelector("#preset-refresh").disabled = false;
  }
}

let presetCamera = null;
let presetRequest = 0;
async function runPreset(cmd, args = {}) {
  const id = presetCamera;
  if (id == null || $("#preset-refresh").disabled) return;
  const request = ++presetRequest;
  $("#preset-refresh").disabled = true;
  $("#preset-controls").disabled = true;
  $("#preset-status").textContent = "Working…";
  try {
    const presets = await call(cmd, { ...args, id });
    if (request !== presetRequest) return;
    const list = $("#preset-list");
    list.replaceChildren();
    for (const preset of presets) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = preset.name;
      button.setAttribute("aria-label", `Go to ${preset.name} (preset ${preset.id})`);
      button.onclick = () => runPreset("ptz_preset_go", { presetId: preset.id });
      list.append(button);
      const rename = document.createElement("button");
      rename.type = "button";
      rename.textContent = "Rename";
      rename.setAttribute("aria-label", `Rename ${preset.name}`);
      rename.onclick = () => {
        const name = prompt("Rename preset (keeps its saved position):", preset.name);
        if (name !== null) runPreset("ptz_preset_rename", { presetId: preset.id, name });
      };
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Delete";
      remove.setAttribute("aria-label", `Delete ${preset.name}`);
      remove.onclick = () => {
        if (confirm(`Delete preset “${preset.name}”? This cannot be undone.`)) runPreset("ptz_preset_delete", { presetId: preset.id });
      };
      list.append(rename);
      list.append(remove);
    }
    $("#preset-form").hidden = false;
    $("#preset-status").textContent = presets.length ? `${presets.length} saved positions` : "No saved positions";
    if (cmd === "ptz_preset_save") $("#preset-name").value = "";
  } catch (e) {
    if (request === presetRequest) $("#preset-status").textContent = String(e);
  } finally {
    if (request === presetRequest) {
      $("#preset-refresh").disabled = false;
      $("#preset-controls").disabled = false;
    }
  }
}

// ---------- device panel and full screen ----------
function setupView() {
  const toggle = $("#sidebar-toggle");
  const apply = (collapsed) => {
    document.body.classList.toggle("sidebar-collapsed", collapsed);
    toggle.setAttribute("aria-expanded", String(!collapsed));
    toggle.title = collapsed ? "Show device panel" : "Hide device panel";
  };
  try { apply(localStorage.getItem("sidebarCollapsed") === "1"); } catch { /* storage unavailable */ }
  // Clicking anywhere in the device panel (device rows included) drops the tile highlight.
  $(".sidebar").addEventListener("click", () => { selected = null; renderTiles(); });
  toggle.onclick = () => {
    const collapsed = !document.body.classList.contains("sidebar-collapsed");
    apply(collapsed);
    try { localStorage.setItem("sidebarCollapsed", collapsed ? "1" : "0"); } catch { /* ignore */ }
  };

  // The window goes full screen too (outside Tauri, the browser's own full screen).
  const win = window.__TAURI__?.window?.getCurrentWindow?.();
  const setFull = async (on) => {
    document.body.classList.toggle("fullscreen", on);
    try {
      if (win) await win.setFullscreen(on);
      else if (on) await document.documentElement.requestFullscreen?.();
      else if (document.fullscreenElement) await document.exitFullscreen();
    } catch (e) { console.warn("full screen", e); }
  };
  $("#fullscreen").onclick = () => setFull(true);
  $("#fs-exit").onclick = () => setFull(false);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.body.classList.contains("fullscreen") && !document.querySelector("dialog[open]")) setFull(false);
  });
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && !win) document.body.classList.remove("fullscreen"); });
}

function setupPtz() {
  $("#preset-refresh").onclick = () => runPreset("ptz_presets");
  $("#preset-form").onsubmit = (e) => {
    e.preventDefault();
    runPreset("ptz_preset_save", { name: $("#preset-name").value });
  };
  const panel = ptzEl;
  const toggle = $("#ptz-toggle");
  const apply = (collapsed) => {
    panel.classList.toggle("collapsed", collapsed);
    toggle.setAttribute("aria-expanded", String(!collapsed));
    toggle.title = collapsed ? "Show PTZ controls" : "Hide PTZ controls";
  };
  try { apply(localStorage.getItem("ptzCollapsed") === "1"); } catch { /* storage unavailable */ }
  toggle.onclick = () => {
    const collapsed = !panel.classList.contains("collapsed");
    apply(collapsed);
    try { localStorage.setItem("ptzCollapsed", collapsed ? "1" : "0"); } catch { /* ignore */ }
  };

  const stop = () => {
    if (!ptzActive) return;
    ptzActive.btn.classList.remove("active");
    invoke("ptz", { id: ptzActive.id, dir: "stop" }).catch(() => {});
    ptzActive = null;
  };
  window.addEventListener("blur", stop);
  document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });
  // Moves while held: pointer down/up, or Enter/Space down/up; losing focus always stops it.
  const start = (btn) => {
    const d = device(state.tiles[selected]);
    if (!d?.online || ptzActive) return false;
    btn.classList.add("active");
    ptzActive = { id: d.id, btn };
    call("ptz", { id: d.id, dir: btn.dataset.dir }).catch(stop);
    return true;
  };
  const held = (e) => e.key === "Enter" || e.key === " ";
  for (const btn of document.querySelectorAll("#dpad button, #lens-zoom button, #lens-focus button")) {
    btn.onpointerdown = (e) => { if (start(btn)) btn.setPointerCapture(e.pointerId); };
    btn.onpointerup = btn.onpointercancel = btn.onlostpointercapture = stop;
    btn.onkeydown = (e) => { if (held(e)) { e.preventDefault(); if (!e.repeat) start(btn); } };
    btn.onkeyup = (e) => { if (held(e)) stop(); };
    btn.onblur = stop;
  }
}


// ---------- settings (camera + app) ----------
// One dialog renders pages of fields: {key,label,kind,value,display,min,max,max_len,options}.
// kind: info | range | toggle | choice | text | folder | number
const S = { mode: null, deviceId: null, pages: [], page: null, view: null, original: {}, values: {}, errors: {}, busy: false };

function openSettingsDialog() {
  const d = $("#settings-dialog");
  if (!d.open) d.showModal();
}

async function openCameraSettings(id) {
  const d = device(id);
  Object.assign(S, { mode: "camera", deviceId: id, view: null, pages: await call("camera_pages") });
  $("#settings-kicker").textContent = d ? d.name : "Camera";
  openSettingsDialog();
  showSettingsPage(S.pages[0].id);
}

async function openAppSettings() {
  Object.assign(S, { mode: "app", deviceId: null, view: null, pages: [{ id: "app", title: "App" }] });
  $("#settings-kicker").textContent = "Reolink-rs";
  openSettingsDialog();
  showSettingsPage("app");
}

const LOCAL_RECORD = [["off", "Off (record only when I press Record)"], ["motion", "When a camera detects motion"], ["continuous", "Continuously"]];
const SEGMENTS = [[0, "One file per recording"], [5, "5 minutes"], [10, "10 minutes"], [15, "15 minutes"], [30, "30 minutes"], [60, "60 minutes"]];

function prefsToView(p) {
  const opt = (pairs) => pairs.map(([v, l]) => ({ value: String(v), label: l }));
  return {
    id: "app", title: "App settings",
    fields: [
      { key: "playback_source", label: "Default playback source", kind: "choice", value: p.playback_source || "local", options: opt([["local", "Local storage"], ["sd", "Camera SD card"]]) },
      { key: "snapshot_dir", label: "Save snapshots to", kind: "folder", value: p.snapshot_dir },
      { key: "record_dir", label: "Save recordings to", kind: "folder", value: p.record_dir },
      { key: "segment_minutes", label: "Video file duration", kind: "choice", value: String(p.segment_minutes), options: opt(SEGMENTS) },
      { key: "space_warning_gb", label: "Warn when free space is below (GB, 0 = off)", kind: "number", value: String(p.space_warning_gb), min: 0, max: 10000 },
      { key: "hardware_decode", label: "Hardware video decoding", kind: "toggle", value: p.hardware_decode ? "1" : "0" },
      { key: "scan_network", label: "Find new cameras on the network", kind: "toggle", value: p.scan_network ? "1" : "0" },
      { key: "run_at_startup", label: "Run at Windows startup", kind: "toggle", value: p.run_at_startup ? "1" : "0" },
      { key: "alarm_beep", label: "Beep when a camera detects motion", kind: "toggle", value: p.alarm_beep ? "1" : "0" },
      { key: "alarm_volume", label: "Beep volume", kind: "range", value: String(p.alarm_volume), min: 0, max: 100 },
      { key: "notify_motion", label: "Notify on motion (desktop notification)", kind: "toggle", value: p.notify_motion ? "1" : "0" },
      { key: "local_record", label: "Record to this PC automatically", kind: "choice", value: p.local_record, options: opt(LOCAL_RECORD) },
      { key: "record_schedule", label: "Automatic recording hours", kind: "schedule", value: JSON.stringify({ record: p.record_schedule }) },
    ],
  };
}

function viewToPrefs(values) {
  return {
    playback_source: values.playback_source || "local", snapshot_dir: values.snapshot_dir, record_dir: values.record_dir,
    segment_minutes: +values.segment_minutes, space_warning_gb: Math.max(0, Math.round(+values.space_warning_gb || 0)),
    hardware_decode: values.hardware_decode === "1", scan_network: values.scan_network === "1",
    run_at_startup: values.run_at_startup === "1",
    alarm_beep: values.alarm_beep === "1", alarm_volume: Math.round(+values.alarm_volume || 0),
    notify_motion: values.notify_motion === "1",
    local_record: values.local_record, record_schedule: JSON.parse(values.record_schedule).record,
  };
}

async function showSettingsPage(pageId) {
  if (dirty() && !confirm("Discard unsaved changes?")) return;
  S.page = pageId;
  S.view = null;
  S.errors = {};
  $("#settings-nav").replaceChildren(...S.pages.map((p) => {
    const b = Object.assign(el("button"), { textContent: p.title, type: "button" });
    if (p.id === pageId) b.setAttribute("aria-current", "page");
    b.onclick = () => showSettingsPage(p.id);
    return b;
  }));
  $("#settings-title").textContent = S.pages.find((p) => p.id === pageId).title;
  $("#settings-body").replaceChildren(el("div", "settings-loading", '<div><div class="spinner"></div>Reading settings…</div>'));
  setStatus("");
  renderSettingsActions();
  updateFooter();
  if (pageId === "users") return renderUsersPage();
  let view;
  try {
    view = S.mode === "camera"
      ? await invoke("camera_settings", { id: S.deviceId, page: pageId })
      : prefsToView(await invoke("get_prefs"));
  } catch (e) {
    $("#settings-body").replaceChildren(Object.assign(el("p", "settings-empty"), { textContent: String(e) }));
    return;
  }
  if (S.page !== pageId) return; // user moved on while this loaded
  S.view = view;
  S.original = Object.fromEntries(view.fields.map((f) => [f.key, f.value]));
  S.values = { ...S.original };
  renderSettingsBody();
}

// Camera user accounts (official "User management"): list, add, change a password, delete. The account this app
// signs in with and administrators are protected on the Rust side; the page only hides what can't be done.
async function renderUsersPage(users) {
  const body = $("#settings-body"), id = S.deviceId;
  const refresh = (p) => p.then((u) => { if (S.page === "users") renderUsersPage(u); }).catch((e) => { if (S.page === "users") setStatus(String(e), true); });
  if (!users) {
    try { users = await invoke("camera_users", { id }); } catch (e) {
      if (S.page === "users") body.replaceChildren(Object.assign(el("p", "settings-empty"), { textContent: String(e) }));
      return;
    }
    if (S.page !== "users") return;
  }
  setStatus("");
  const rows = users.map((u) => {
    const row = el("div", "set-row");
    row.append(Object.assign(el("span", "set-label"), { textContent: `${u.name}${u.admin ? " · administrator" : ""}${u.own ? " · this app's login" : ""}` }));
    const c = el("div", "set-control user-actions");
    if (!u.own) {
      const pw = Object.assign(el("button", "ghost-btn"), { type: "button", textContent: "Change password" });
      pw.onclick = () => { const p = prompt(`New password for ${u.name} (6–31 characters, no spaces):`); if (p != null) refresh(invoke("camera_user_password", { id, name: u.name, password: p })); };
      c.append(pw);
      if (!u.admin) {
        const del = Object.assign(el("button", "ghost-btn danger"), { type: "button", textContent: "Delete" });
        del.onclick = () => { if (confirm(`Delete the user ${u.name} from the camera?`)) refresh(invoke("camera_user_delete", { id, name: u.name })); };
        c.append(del);
      }
    }
    row.append(c);
    return row;
  });
  const add = el("form", "set-row wide user-add");
  add.innerHTML = '<label class="set-label" for="user-name">New user</label><div class="set-control"><input id="user-name" placeholder="Name" maxlength="31" required autocomplete="off"> <input id="user-pass" type="password" placeholder="Password (6–31)" minlength="6" maxlength="31" required autocomplete="new-password"> <label class="set-check"><input id="user-admin" type="checkbox"> Administrator</label> <button class="ghost-btn" type="submit">Add user</button></div>';
  add.onsubmit = (e) => {
    e.preventDefault();
    const name = add.querySelector("#user-name").value.trim(), password = add.querySelector("#user-pass").value, admin = add.querySelector("#user-admin").checked;
    if (admin && !confirm(`Make ${name} an administrator? Administrators can change every camera setting, including other users.`)) return;
    setStatus("Adding user…");
    refresh(invoke("camera_user_add", { id, name, password, admin }));
  };
  body.replaceChildren(...rows, add);
}

function dirty() {
  return !!S.view && Object.keys(S.values).some((k) => S.values[k] !== S.original[k]);
}

function setStatus(text, err = false) {
  const s = $("#settings-status");
  s.textContent = text;
  s.classList.toggle("err", err);
}

function updateFooter() {
  $("#settings-save").disabled = !dirty() || S.busy;
  $("#settings-revert").disabled = !dirty() || S.busy;
  for (const row of document.querySelectorAll("#settings-body .set-row")) {
    row.classList.toggle("changed", S.values[row.dataset.key] !== S.original[row.dataset.key]);
  }
}

function control(f) {
  const c = el("div", "set-control");
  const set = (v) => { S.values[f.key] = String(v); delete S.errors[f.key]; updateFooter(); };
  const id = `set-${f.key}`;
  switch (f.kind) {
    case "range": {
      const r = Object.assign(el("input"), { type: "range", id, min: f.min, max: f.max, step: 1, value: S.values[f.key] });
      const out = Object.assign(el("span", "range-val"), { textContent: S.values[f.key] });
      r.oninput = () => { out.textContent = r.value; set(r.value); };
      c.append(r, out);
      break;
    }
    case "toggle": {
      const w = el("label", "switch");
      const i = Object.assign(el("input"), { type: "checkbox", id, checked: S.values[f.key] === "1" });
      i.onchange = () => set(i.checked ? "1" : "0");
      w.append(i, el("span"));
      c.append(w);
      break;
    }
    case "choice": {
      const s = Object.assign(el("select"), { id });
      for (const o of f.options) s.append(Object.assign(el("option"), { value: o.value, textContent: o.label, selected: o.value === S.values[f.key] }));
      s.onchange = () => set(s.value);
      c.append(s);
      break;
    }
    case "set": { // a comma-separated subset of the options; the last one on can't be turned off
      const boxes = f.options.map((o) => {
        const box = Object.assign(el("input"), { type: "checkbox", value: o.value, checked: S.values[f.key].split(",").includes(o.value) });
        const label = el("label", "set-check");
        label.append(box, document.createTextNode(o.label));
        return [box, label];
      });
      const sync = () => {
        const on = boxes.filter(([b]) => b.checked);
        for (const [b] of boxes) b.disabled = on.length === 1 && b.checked;
        set(on.map(([b]) => b.value).join(","));
      };
      for (const [b, label] of boxes) { b.onchange = sync; c.append(label); }
      for (const [b] of boxes) b.disabled = boxes.filter(([x]) => x.checked).length === 1 && b.checked;
      break;
    }
    case "text":
    case "number": {
      const i = Object.assign(el("input"), { type: f.kind === "number" ? "number" : "text", id, value: S.values[f.key] });
      if (f.max_len) i.maxLength = f.max_len;
      if (f.kind === "number") Object.assign(i, { min: f.min, max: f.max, step: 1 });
      i.oninput = () => set(i.value);
      c.append(i);
      break;
    }
    case "password": {
      const i = Object.assign(el("input"), { type: "password", id, value: S.values[f.key], placeholder: "Unchanged", autocomplete: "new-password" });
      if (f.max_len) i.maxLength = f.max_len;
      i.oninput = () => set(i.value);
      c.append(i);
      break;
    }
    case "ipv4": {
      const i = Object.assign(el("input"), { type: "text", id, value: S.values[f.key], maxLength: 15, inputMode: "decimal", placeholder: "0.0.0.0", spellcheck: false });
      i.oninput = () => set(i.value.trim());
      c.append(i);
      break;
    }
    case "schedule": c.append(scheduleEditor(f, set)); break;
    case "zone": c.append(zoneEditor(f, set)); break;
    case "masks": c.append(masksEditor(f, set)); break;
    case "folder": {
      const p = Object.assign(el("span", "path-val"), { textContent: S.values[f.key], title: S.values[f.key] });
      const b = Object.assign(el("button", "ghost-btn"), { type: "button", textContent: "Change…", id });
      b.onclick = async () => {
        const picked = await invoke("pick_folder", { current: S.values[f.key] });
        if (picked) { p.textContent = picked; p.title = picked; set(picked); }
      };
      c.append(p, b);
      break;
    }
    default:
      c.append(Object.assign(el("span", "set-info"), { textContent: f.display || f.value || "—", id }));
  }
  return c;
}

function renderSettingsBody() {
  const body = $("#settings-body");
  if (!S.view.fields.length) {
    body.replaceChildren(Object.assign(el("p", "settings-empty"), { textContent: "This camera doesn't offer these settings, or is offline." }));
    updateFooter();
    return;
  }
  body.replaceChildren(...S.view.fields.map((f) => {
    const row = el("div", "set-row");
    row.dataset.key = f.key;
    const label = Object.assign(el("label", "set-label"), { textContent: f.label, htmlFor: `set-${f.key}` });
    if (["schedule", "zone", "masks"].includes(f.kind)) row.classList.add("wide");
    row.append(label, control(f));
    if (S.errors[f.key]) row.append(Object.assign(el("div", "set-error"), { textContent: S.errors[f.key] }));
    return row;
  }));
  updateFooter();
}

function renderSettingsActions() {
  const box = $("#settings-actions");
  box.replaceChildren();
  const action = (label, fn) => {
    const b = Object.assign(el("button", "ghost-btn"), { type: "button", textContent: label });
    b.onclick = async () => {
      b.disabled = true;
      try { await fn(); } catch (e) { setStatus(String(e), true); } finally { b.disabled = false; }
    };
    box.append(b);
  };
  if (S.mode !== "camera") return;
  if (S.page === "system") {
    action("Sync time with this PC", async () => {
      await invoke("sync_camera_time", { id: S.deviceId });
      setStatus("Camera clock set to this PC's time.");
    });
  }
  if (S.page === "email") {
    action("Send test email", async () => {
      if (dirty()) throw new Error("Save your changes first; the test uses the camera's saved settings.");
      setStatus("Sending test email…");
      await invoke("camera_test", { id: S.deviceId, which: "email" });
      setStatus("Test email sent. Check the recipient inbox.");
    });
  }
  if (S.page === "ftp") {
    action("Test FTP", async () => {
      if (dirty()) throw new Error("Save your changes first; the test uses the camera's saved settings.");
      setStatus("Testing FTP…");
      await invoke("camera_test", { id: S.deviceId, which: "ftp" });
      setStatus("FTP test succeeded.");
    });
  }
  if (S.page === "maintenance") {
    action("Reboot camera", async () => {
      if (!confirm("Reboot the camera now? It will be offline for about a minute, then reconnect automatically.")) return;
      await invoke("reboot_camera", { id: S.deviceId });
      setStatus("Camera is rebooting; it will reconnect automatically.");
    });
  }
}

async function saveSettings() {
  const changes = Object.fromEntries(Object.keys(S.values).filter((k) => S.values[k] !== S.original[k]).map((k) => [k, S.values[k]]));
  S.busy = true;
  updateFooter();
  // Argus cameras apply motion changes and then drop the connection; the save waits for the reconnect to verify.
  setStatus(S.page === "motion" ? "Saving… motion changes take 1–3 minutes while the camera reconnects." : "Saving…");
  try {
    if (S.mode === "app") {
      const p = await invoke("save_prefs", { prefs: viewToPrefs(S.values) });
      appPrefs = p;
      S.view = prefsToView(p);
      S.original = Object.fromEntries(S.view.fields.map((f) => [f.key, f.value]));
      S.values = { ...S.original };
      renderSettingsBody();
      setStatus("Saved.");
      return;
    }
    const results = await invoke("save_camera_settings", { id: S.deviceId, page: S.page, changes });
    const errors = Object.fromEntries(results.filter((r) => !r.ok).map((r) => [r.key, r.error]));
    const failed = Object.keys(errors).length;
    // Re-read so the form shows what the camera actually has now.
    S.view = await invoke("camera_settings", { id: S.deviceId, page: S.page });
    S.original = Object.fromEntries(S.view.fields.map((f) => [f.key, f.value]));
    S.values = { ...S.original };
    S.errors = errors;
    renderSettingsBody();
    setStatus(failed ? `${failed} setting${failed > 1 ? "s" : ""} not saved; see below.` : "Saved and verified on the camera.", failed > 0);
  } catch (e) {
    setStatus(String(e), true);
  } finally {
    S.busy = false;
    updateFooter();
  }
}

function setupSettings() {
  $("#app-settings").onclick = openAppSettings;
  $("#settings-save").onclick = saveSettings;
  $("#settings-revert").onclick = () => { S.values = { ...S.original }; S.errors = {}; renderSettingsBody(); setStatus(""); };
  const close = () => {
    if (dirty() && !confirm("Discard unsaved changes?")) return;
    S.view = null;
    $("#settings-dialog").close();
  };
  $("#settings-close").onclick = close;
  $("#settings-dialog").addEventListener("cancel", (e) => { e.preventDefault(); close(); });
}


// ---------- rich editors: schedules, motion area, privacy masks ----------
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// Paint by dragging: the first cell decides whether the drag turns cells on or off.
function paintable(grid, onPaint) {
  let painting = null;
  grid.addEventListener("pointerdown", (e) => {
    const cell = e.target.closest("[data-i]");
    if (!cell) return;
    grid.setPointerCapture(e.pointerId);
    painting = cell.classList.contains("on") ? "0" : "1";
    onPaint(+cell.dataset.i, painting);
  });
  grid.addEventListener("pointermove", (e) => {
    if (painting === null) return;
    const cell = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-i]");
    if (cell && grid.contains(cell)) onPaint(+cell.dataset.i, painting);
  });
  const stop = () => { painting = null; };
  grid.addEventListener("pointerup", stop);
  grid.addEventListener("pointercancel", stop);
}

function scheduleEditor(f, set) {
  const wrap = el("div", "sched");
  const value = JSON.parse(S.values[f.key]);
  const types = Object.keys(value);
  let current = types[0];
  const tabs = el("div", "seg sched-tabs");
  const grid = el("div", "sched-grid");
  const commit = () => set(JSON.stringify(value));
  let focused = 0; // the one cell in the tab order (roving focus)
  grid.setAttribute("role", "group");
  grid.setAttribute("aria-label", "Hours: arrow keys move, Space turns an hour on or off, Shift+arrows paint");
  const draw = () => {
    for (const b of tabs.children) b.setAttribute("aria-pressed", String(b.dataset.t === current));
    const table = value[current];
    grid.replaceChildren(el("span", "sched-corner"));
    for (let h = 0; h < 24; h++) grid.append(Object.assign(el("span", "sched-hour"), { textContent: h % 3 === 0 ? String(h) : "" }));
    DAYS.forEach((d, day) => {
      grid.append(Object.assign(el("span", "sched-day"), { textContent: d }));
      for (let h = 0; h < 24; h++) {
        const i = day * 24 + h;
        const c = el("span", "sched-cell" + (table[i] === "1" ? " on" : ""));
        c.dataset.i = i;
        c.title = `${d} ${String(h).padStart(2, "0")}:00`;
        c.tabIndex = i === focused ? 0 : -1;
        c.setAttribute("role", "checkbox");
        c.setAttribute("aria-checked", String(table[i] === "1"));
        c.setAttribute("aria-label", c.title);
        grid.append(c);
      }
    });
  };
  const cell = (i) => grid.querySelector(`[data-i="${i}"]`);
  grid.addEventListener("keydown", (e) => {
    const c = e.target.closest?.("[data-i]");
    if (!c) return;
    const i = +c.dataset.i, on = c.classList.contains("on") ? "1" : "0";
    if (e.key === " " || e.key === "Enter") { e.preventDefault(); paint(i, on === "1" ? "0" : "1"); return; }
    const move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -24, ArrowDown: 24, Home: -(i % 24), End: 23 - (i % 24) }[e.key];
    const n = i + (move ?? 0);
    if (!move || n < 0 || n >= 168 || (Math.abs(move) < 24 && Math.floor(n / 24) !== Math.floor(i / 24))) return;
    e.preventDefault();
    if (e.shiftKey) paint(n, on); // carry this hour's state along
    c.tabIndex = -1;
    focused = n;
    cell(n).tabIndex = 0;
    cell(n).focus();
  });
  for (const t of types) {
    const b = Object.assign(el("button"), { type: "button", textContent: t.replace("_", " / ") });
    b.dataset.t = t;
    b.onclick = () => { current = t; draw(); };
    tabs.append(b);
  }
  function paint(i, v) {
    const t = value[current];
    if (t[i] === v) return;
    value[current] = t.slice(0, i) + v + t.slice(i + 1);
    cell(i).classList.toggle("on", v === "1");
    cell(i).setAttribute("aria-checked", String(v === "1"));
    commit();
  }
  paintable(grid, paint);
  const fill = (v) => { value[current] = v.repeat(168); draw(); commit(); };
  const tools = el("div", "editor-tools");
  tools.append(
    Object.assign(el("button", "ghost-btn"), { type: "button", textContent: "All day, every day", onclick: () => fill("1") }),
    Object.assign(el("button", "ghost-btn"), { type: "button", textContent: "Clear", onclick: () => fill("0") }),
  );
  wrap.append(tabs, grid, tools);
  draw();
  return wrap;
}

// Snapshot behind the zone/mask editors, fetched once per dialog page.
async function snapshotInto(img, note) {
  try {
    img.src = await invoke("camera_snapshot", { id: S.deviceId });
  } catch (e) {
    note.textContent = "No snapshot available; drawing on a blank frame.";
  }
}

function zoneEditor(f, set) {
  const z = JSON.parse(S.values[f.key]);
  const wrap = el("div", "frame-editor");
  const stage = el("div", "frame-stage");
  const img = el("img", "frame-img");
  const note = el("p", "editor-note", "");
  const grid = el("div", "zone-grid");
  grid.style.gridTemplateColumns = `repeat(${z.w}, 1fr)`;
  grid.style.gridTemplateRows = `repeat(${z.h}, 1fr)`;
  for (let i = 0; i < z.w * z.h; i++) {
    const c = el("span", "zone-cell" + (z.cells[i] === "1" ? " on" : ""));
    c.dataset.i = i;
    grid.append(c);
  }
  const commit = () => set(JSON.stringify(z));
  paintable(grid, (i, v) => {
    if (z.cells[i] === v) return;
    z.cells = z.cells.slice(0, i) + v + z.cells.slice(i + 1);
    grid.children[i].classList.toggle("on", v === "1");
    commit();
  });
  const fill = (v) => {
    z.cells = v.repeat(z.w * z.h);
    for (const c of grid.children) c.classList.toggle("on", v === "1");
    commit();
  };
  const tools = el("div", "editor-tools");
  tools.append(
    Object.assign(el("button", "ghost-btn"), { type: "button", textContent: "Whole picture", onclick: () => fill("1") }),
    Object.assign(el("button", "ghost-btn"), { type: "button", textContent: "Clear", onclick: () => fill("0") }),
    Object.assign(el("span", "editor-hint"), { textContent: "Drag to paint where motion is detected." }),
  );
  stage.append(img, grid);
  wrap.append(stage, tools, note);
  snapshotInto(img, note);
  return wrap;
}

function masksEditor(f, set) {
  const v = JSON.parse(S.values[f.key]);
  const REF = 1000;
  const wrap = el("div", "frame-editor");
  const stage = el("div", "frame-stage masks");
  const img = el("img", "frame-img");
  const note = el("p", "editor-note", "");
  const layer = el("div", "mask-layer");
  const commit = () => set(JSON.stringify(v));
  const enable = el("label", "switch");
  const box = Object.assign(el("input"), { type: "checkbox", checked: v.enable === "1" });
  box.onchange = () => { v.enable = box.checked ? "1" : "0"; commit(); };
  enable.append(box, el("span"));
  const count = el("span", "editor-hint");
  const draw = () => {
    layer.replaceChildren();
    v.rects.forEach(([x, y, w, h], i) => {
      const r = el("div", "mask-rect");
      Object.assign(r.style, { left: `${x / 10}%`, top: `${y / 10}%`, width: `${w / 10}%`, height: `${h / 10}%` });
      const x_ = Object.assign(el("button", "mask-del"), { type: "button", textContent: "×", title: "Remove" });
      x_.onpointerdown = (e) => e.stopPropagation();
      x_.onclick = () => { v.rects.splice(i, 1); draw(); commit(); };
      r.append(x_);
      layer.append(r);
    });
    count.textContent = `${v.rects.length} of ${v.max} areas. Drag on the picture to add one.`;
  };
  let start = null;
  const pos = (e) => {
    const b = layer.getBoundingClientRect();
    return [Math.min(REF, Math.max(0, Math.round(((e.clientX - b.left) / b.width) * REF))),
            Math.min(REF, Math.max(0, Math.round(((e.clientY - b.top) / b.height) * REF)))];
  };
  let ghost = null;
  layer.addEventListener("pointerdown", (e) => {
    if (v.rects.length >= v.max || e.target.closest(".mask-del")) return;
    layer.setPointerCapture(e.pointerId);
    start = pos(e);
    ghost = el("div", "mask-rect ghost");
    layer.append(ghost);
  });
  layer.addEventListener("pointermove", (e) => {
    if (!start) return;
    const [x2, y2] = pos(e);
    Object.assign(ghost.style, {
      left: `${Math.min(start[0], x2) / 10}%`, top: `${Math.min(start[1], y2) / 10}%`,
      width: `${Math.abs(x2 - start[0]) / 10}%`, height: `${Math.abs(y2 - start[1]) / 10}%`,
    });
  });
  layer.addEventListener("pointerup", (e) => {
    if (!start) return;
    const [x2, y2] = pos(e);
    const r = [Math.min(start[0], x2), Math.min(start[1], y2), Math.abs(x2 - start[0]), Math.abs(y2 - start[1])];
    start = null;
    if (r[2] >= 10 && r[3] >= 10) { v.rects.push(r); if (v.enable !== "1") { v.enable = "1"; box.checked = true; } commit(); }
    draw();
  });
  const tools = el("div", "editor-tools");
  const lbl = Object.assign(el("span", "editor-hint"), { textContent: "Masks on" });
  tools.append(enable, lbl, count);
  stage.append(img, layer);
  wrap.append(stage, tools, note);
  draw();
  snapshotInto(img, note);
  return wrap;
}

// ---------- LAN discovery ----------
let scanning = false;
async function scanLan(auto = false) {
  if (scanning) return;
  if (auto) {
    try { if (!(await invoke("get_prefs")).scan_network) return; } catch { /* default: scan */ }
  }
  scanning = true;
  $("#rescan").classList.add("spinning");
  try {
    const found = (await invoke("scan_lan")).filter((f) => !f.added);
    $("#nearby").hidden = found.length === 0;
    $("#nearby-list").replaceChildren(...found.map((f) => {
      const li = el("li", "nearby-item");
      li.tabIndex = 0;
      li.title = "Add this camera";
      li.append(
        Object.assign(el("span", "nearby-ip"), { textContent: f.ip + (f.battery != null ? `  ·  ${f.battery}%` : "") }),
        Object.assign(el("span", "nearby-add"), { textContent: "Add" }),
        Object.assign(el("span", "nearby-uid"), { textContent: f.uid }),
      );
      // One click adds a camera still on the factory login. A saved login is only tried with the user's OK: anything
      // on the network can answer the scan, and trying a login lets it crack that password offline.
      const add = async () => {
        li.classList.add("busy");
        const fail = { added: false, reusable: [] };
        const tryAdd = (reuse) => invoke("add_found", { uid: f.uid, ip: f.ip, reuse }).then((r) => r || fail, () => fail);
        let r = await tryAdd(false);
        if (!r.added && r.reusable.length) {
          const names = r.reusable.join(", ");
          const ok = confirm(`Try the login saved for ${names} on ${f.ip}?\n\nOnly do this if ${f.ip} is really your camera: any device on the network can show up here, and trying a login lets it work out that password.`);
          if (ok) r = await tryAdd(true);
        }
        li.classList.remove("busy");
        if (r.added) { toast(`Added ${f.ip}`); refresh(); scanLan(); }
        else openDialog(null, { name: `Camera ${f.ip.split(".").pop()}`, host: f.ip, uid: f.uid });
      };
      li.onclick = add;
      li.onkeydown = (e) => { if (e.key === "Enter") add(); };
      return li;
    }));
  } catch (e) {
    console.warn("LAN scan failed", e);
  } finally {
    scanning = false;
    $("#rescan").classList.remove("spinning");
  }
}

// ---------- add / edit dialog ----------
let editing = null;
async function openDialog(id = null, prefill = null) {
  editing = id;
  const form = $("#device-form");
  form.reset();
  $("#form-error").textContent = "";
  $("#dialog-title").textContent = id == null ? "Add device" : "Edit device";
  form.password.placeholder = id == null ? "" : "Leave blank to keep current";
  if (id != null) {
    const cfg = await call("device_config", { id });
    for (const k of ["name", "host", "uid", "username", "channel"]) form[k].value = cfg[k] ?? "";
    form.port.value = cfg.port ?? "";
  }
  if (prefill) for (const [k, v] of Object.entries(prefill)) form[k].value = v;
  $("#device-dialog").showModal();
  (prefill ? form.password : form.name).focus();
}

function setupDialog() {
  const form = $("#device-form");
  $("#add-device").onclick = () => openDialog();
  $("#dialog-cancel").onclick = () => $("#device-dialog").close();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const port = form.port.value.trim();
    if (port && !(/^\d+$/.test(port) && +port > 0 && +port < 65536)) {
      $("#form-error").textContent = "Port must be 1–65535";
      return;
    }
    const config = {
      name: form.name.value, host: form.host.value, uid: form.uid.value,
      port: port ? +port : null, username: form.username.value, password: form.password.value,
      channel: Math.max(0, Math.min(63, +form.channel.value || 0)),
    };
    try {
      await invoke("save_device", { id: editing, config });
      $("#device-dialog").close();
      refresh();
      scanLan(); // drop the newly added camera from "Found nearby"
    } catch (err) {
      $("#form-error").textContent = String(err);
    }
  };
}

// ---------- motion alarm ----------
let appPrefs = null;
const motionSeen = new Map();
let audio = null;

// A short two-tone beep (official "alarm beep"), at the user's volume.
function beep(volume) {
  audio ||= new AudioContext();
  const t = audio.currentTime;
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, volume / 100 * 0.4), t + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
  gain.connect(audio.destination);
  [[880, 0], [660, 0.25]].forEach(([f, at]) => {
    const o = audio.createOscillator();
    o.frequency.value = f;
    o.connect(gain);
    o.start(t + at);
    o.stop(t + at + 0.22);
  });
}

async function checkMotion() {
  let fresh = false;
  for (const d of state.devices) {
    const seen = motionSeen.get(d.id);
    if (seen !== undefined && d.motion_events > seen) fresh = true;
    motionSeen.set(d.id, d.motion_events);
  }
  if (!fresh) return;
  try { appPrefs ||= await invoke("get_prefs"); } catch { return; }
  if (appPrefs.alarm_beep && appPrefs.alarm_volume > 0) beep(appPrefs.alarm_volume);
}

// ---------- playback (NVR) ----------
// Recordings are the MP4 segments in the recording folder, named <camera>_<YYYY-MM-DD_HH-MM-SS>.mp4 (local time).
const SPEEDS = [0.25, 0.5, 1, 2, 4, 8, 16];
const FRAME = 1 / 15; // shortcut: assumes Reolink's usual 15 fps; read the stream's real rate if steps feel off
const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN;
const TICKS = [10 * SEC, 30 * SEC, MIN, 5 * MIN, 10 * MIN, 15 * MIN, 30 * MIN, HOUR, 2 * HOUR, 3 * HOUR];
const NAME_RE = /^(.*)_(\d{4})-(\d\d)-(\d\d)_(\d\d)-(\d\d)-(\d\d)\.mp4$/i;
const PB = { source: "local", defaultSource: "local", sdId: null, sdKey: null, generation: 0, on: false, opened: false, dir: "", files: [], byCam: new Map(), listing: "", days: new Map(), cams: [], cam: null, cur: null, day: 0, v0: 0, v1: 0, mark: [null, null], seek: 0, autoplay: false, speed: 1, timer: null, heads: [], listThumbs: false, events: [], eventsKey: null, eventCam: "", tab: "files" };
const video = $("#pb-video");

const safeName = (n) => n.replace(/[^\p{L}\p{N}-]/gu, "_"); // as device.rs names the files
// The camera's recordType values (official client: BC_DETECT_TYPE_*) and their labels, in marker-row order.
const SD_TYPES = [["people", "People"], ["vehicle", "Vehicle"], ["dog_cat", "Animal"], ["other", "Other motion"]];
const sdTypeLabel = (types) => types.split(",").filter(Boolean).map((t) => SD_TYPES.find(([k]) => k === t)?.[1] ?? t).join(", ");
const camLabel = (cam) => state.devices.find((d) => safeName(d.name) === cam)?.name ?? cam.replace(/_/g, " ");
const dayOf = (t) => new Date(t).setHours(0, 0, 0, 0);
const addDays = (t, n) => { const d = new Date(t); d.setDate(d.getDate() + n); return d.getTime(); };
const clockFormat = (second) => new Intl.DateTimeFormat([], { hour: "2-digit", minute: "2-digit", second, hourCycle: "h23" });
const shortTime = clockFormat(), fullTime = clockFormat("2-digit");
const dayFormat = new Intl.DateTimeFormat([], { weekday: "short", month: "short", day: "numeric" });
const fmtTime = (t, secs = true) => (secs ? fullTime : shortTime).format(t);
const fmtDay = (t) => dayFormat.format(t);
const fmtBytes = (b) => b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(0.1, b / 1e6).toFixed(1)} MB`;
const fmtDur = (ms) => { const s = Math.round(ms / SEC); return s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor(s % 3600 / 60)} min` : s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`; };
const isoDay = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const playTime = () => PB.cur ? PB.cur.start + video.currentTime * SEC : null;
const camFiles = (cam) => PB.byCam.get(cam) ?? [];
function dayFiles(cam = null) {
  const end = addDays(PB.day, 1);
  return (cam == null ? PB.files : camFiles(cam)).filter((f) => f.end > PB.day && f.start < end);
}

function fileSrc(name, dir = PB.dir) {
  const sep = dir.includes("\\") ? "\\" : "/";
  const path = dir ? dir.replace(/[\\/]$/, "") + sep + name : name;
  return window.__TAURI__ ? window.__TAURI__.core.convertFileSrc(path) : "demo.mp4"; // design preview: one sample clip
}

function parseFile(f) {
  const m = NAME_RE.exec(f.name);
  if (!m) return null;
  const [, cam, y, mo, d, h, mi, s] = m;
  const start = new Date(+y, mo - 1, +d, +h, +mi, +s).getTime();
  // A finished segment was last written when it closed; the player corrects this once the file loads.
  return { name: f.name, cam, start, end: Math.max(start + SEC, f.modified), size: f.size, modified: f.modified };
}

async function loadRecordings() {
  if (!PB.on) return;
  loadEvents();
  if (PB.source === "sd") return loadSdRecordings();
  if (deleting) return;
  const generation = PB.generation;
  let res;
  try { res = await invoke("list_recordings"); } catch { return; }
  if (PB.source !== "local" || generation !== PB.generation || !PB.on) return;
  // The 10 s refresh usually finds nothing new: then there's nothing to reparse or redraw.
  const listing = res.dir + "\n" + res.files.map((f) => `${f.name}/${f.size}/${f.modified}`).join("\n");
  if (PB.opened && listing === PB.listing) {
    if (activeClip() !== listedActive) renderFiles();
    return;
  }
  PB.listing = listing;
  const old = new Map(PB.dir === res.dir ? PB.files.map((f) => [f.name, f]) : []);
  PB.dir = res.dir;
  PB.files = res.files.map(parseFile).filter(Boolean).map((f) => {
    const o = old.get(f.name);
    return o && o.size === f.size && o.modified === f.modified ? o : f; // keep the object (and its measured length) while the file is unchanged
  }).sort((a, b) => a.start - b.start);
  const hadCamera = PB.byCam.has(PB.cam);
  PB.byCam = new Map(); // each camera's list stays in start order
  for (const f of PB.files) PB.byCam.get(f.cam)?.push(f) ?? PB.byCam.set(f.cam, [f]);
  PB.days = new Map(); // day -> recordings starting that day, in day order
  for (const f of PB.files) {
    const day = dayOf(f.start);
    PB.days.set(day, (PB.days.get(day) ?? 0) + 1);
  }
  PB.cams = [...PB.byCam.keys()].sort((a, b) => camLabel(a).localeCompare(camLabel(b)));
  if (hadCamera && !PB.byCam.has(PB.cam)) PB.cam = dayFiles().at(-1)?.cam ?? PB.files.at(-1)?.cam ?? null;
  if (PB.cur) PB.cur = PB.files.find((f) => f.name === PB.cur.name) || PB.cur;
  if (!PB.opened) {
    PB.opened = true;
    // Always open on today; the latest recording is cued only if it reaches into today.
    const last = PB.files.at(-1), today = dayOf(Date.now());
    PB.cam = last?.cam ?? null;
    setDay(today);
    if (last && last.end > today) return openFile(last, Math.max(0, today - last.start) / SEC, false);
    else showMsg(last ? "No recordings today. Pick an earlier day with the arrows or the day list."
      : "No recordings yet. Press Record on a live tile, or turn on Local recording in Settings.");
  }
  renderPlayback();
}

// The motion log for the shown day: markers on the timeline and the Events list.
async function loadEvents() {
  const day = PB.day;
  let events;
  try { events = await invoke("motion_events", { from: day, to: addDays(day, 1) }); } catch { return; }
  if (!PB.on || day !== PB.day) return;
  const key = JSON.stringify(events);
  if (key === PB.eventsKey) return;
  PB.eventsKey = key;
  PB.events = events;
  renderPlayback();
}

function setDay(day, center = null) {
  const changed = PB.day !== day;
  PB.day = day;
  if (changed && PB.source === "sd" && PB.on) { PB.sdKey = null; loadRecordings(); }
  else if (changed && PB.on) loadEvents();
  const span = PB.v1 - PB.v0 || Infinity;
  setViewWindow(center == null ? day : center - Math.min(span, addDays(day, 1) - day) / 2, span);
}

function setViewWindow(v0, span) {
  const end = addDays(PB.day, 1);
  span = Math.max(MIN, Math.min(span, end - PB.day));
  PB.v0 = Math.max(PB.day, Math.min(v0, end - span));
  PB.v1 = PB.v0 + span;
  for (const b of document.querySelectorAll(".tl-zoom button")) b.setAttribute("aria-pressed", String(Math.abs(+b.dataset.span * SEC - span) < SEC));
}

function showMsg(text) { $("#pb-msg").textContent = text; $("#pb-msg").hidden = !text; }

// ---------- playback: rendering ----------
function renderPlayback() {
  if (!PB.on) return;
  $("#pb-day").value = isoDay(PB.day);
  const today = dayFiles();
  $("#pb-summary").textContent = today.length ? `${today.length} recording${today.length > 1 ? "s" : ""}${PB.source === "sd" ? " · Camera SD" : ` · ${fmtBytes(today.reduce((n, f) => n + f.size, 0))}`}` : "No recordings this day";
  $("#pb-cam").textContent = PB.cur ? camLabel(PB.cur.cam) : "";
  $("#pb-export").disabled = PB.source === "sd" || exporting || !(PB.cur && PB.mark[0] != null && PB.mark[1] > PB.mark[0]);
  for (const action of ["in", "out", "still"]) document.querySelector(`[data-act="${action}"]`).disabled = PB.source === "sd" || !PB.cur;
  $("#pb-latest").disabled = !PB.files.length;
  renderDays();
  renderClip();
  renderFiles();
  renderGrid(today);
  renderTimeline();
  tick();
}

// Which days have recordings: the day list, and the arrows that step between those days.
const recordedDays = () => [...PB.days.keys()];
let daysKey = null;
function renderDays() {
  const days = recordedDays(), sel = $("#pb-days");
  const key = JSON.stringify([...PB.days]);
  if (key !== daysKey) {
    daysKey = key;
    sel.replaceChildren(
      Object.assign(el("option"), { value: "", textContent: days.length ? `${days.length} day${days.length > 1 ? "s" : ""} recorded` : "No recordings", disabled: true }),
      ...[...days].reverse().map((d) => Object.assign(el("option"), { value: String(d), textContent: `${fmtDay(d)} · ${PB.days.get(d)}` })),
    );
  }
  sel.value = PB.days.has(PB.day) ? String(PB.day) : "";
  $("#pb-prev-day").disabled = !days.some((d) => d < PB.day);
  $("#pb-next-day").disabled = !days.some((d) => d > PB.day);
  if (PB.source === "sd") { $("#pb-prev-day").disabled = false; $("#pb-next-day").disabled = PB.day >= dayOf(Date.now()); }
  $("#pb-day").min = PB.source === "sd" ? "" : days.length ? isoDay(days[0]) : "";
  $("#pb-day").max = isoDay(Date.now()); // today stays pickable even before anything is recorded
}

// "14:05:09", the value a time input takes.
const hms = (t) => { const d = new Date(t), p = (n) => String(n).padStart(2, "0"); return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
// A time-of-day typed for the open recording, as seconds into it (the next such time after its start).
function secondsInto(f, value) {
  const [h, m, s = 0] = value.split(":").map(Number);
  const d = new Date(f.start);
  d.setHours(h, m, s, 0);
  let at = (d.getTime() - f.start) / SEC;
  if (at < 0) at += 24 * 3600; // a recording that runs past midnight
  return at;
}

// The clip being marked: editable In/Out times, its length, and the recording it must stay within.
let exporting = false;
function renderClip() {
  const f = PB.cur, row = $("#pb-clip");
  row.hidden = !f || PB.source === "sd";
  if (row.hidden) return;
  const [a, b] = PB.mark;
  for (const [id, v] of [["#pb-in", a], ["#pb-out", b]]) {
    const input = $(id);
    if (document.activeElement !== input) input.value = v == null ? "" : hms(f.start + v * SEC);
  }
  $("#pb-clip-len").textContent = a != null && b > a ? fmtDur((b - a) * SEC) : "Mark In and Out (I, O) or type the times";
  $("#pb-clip-bounds").textContent = `within this recording, ${fmtTime(f.start)}–${fmtTime(f.end)}`;
  $("#pb-clip-bounds").title = "A clip comes from one recording file; marks reset when another recording opens";
}

async function exportClip(f) {
  const status = $("#pb-clip-status");
  exporting = true;
  status.className = "pb-clip-status";
  status.textContent = "Exporting clip…";
  renderPlayback();
  try {
    const path = await invoke("export_clip", { name: f.name, from: PB.mark[0], to: PB.mark[1] });
    const name = path.split(/[\\/]/).pop();
    const show = Object.assign(el("button"), { textContent: "Show in folder" });
    show.onclick = () => call("reveal_clip", { name });
    status.replaceChildren(`Saved ${name}`, show);
  } catch (e) {
    status.classList.add("error");
    status.textContent = `Export failed: ${e}`;
  } finally {
    exporting = false;
    renderPlayback();
  }
}

// ---------- playback: thumbnail grid ----------
// Thumbnails are made by ffmpeg on demand (cached on disk by the backend), a few at a time as cards scroll into view.
const thumbs = new Map(); // "<name>|<size>" -> image src, or null when the file has no frame yet
const thumbQueue = [];
const pendingThumbs = new Map(); // one ffmpeg job per file, shared by the list, grid and live strip
const thumbKey = (f) => `${f.name}|${f.size}|${f.modified}`; // a growing file gets another try once it changes
// One per view (grid, sidebar list), so rebuilding one doesn't drop the other's pending thumbnails.
const thumbWatcher = () => {
  const o = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      o.unobserve(e.target);
      thumbQueue.push(e.target);
    }
    pumpThumbs();
  }, { rootMargin: "200px" });
  return o;
};
const thumbObserver = thumbWatcher();
const listThumbObserver = thumbWatcher();

// Show a card's thumbnail now if it's known, else load it once the card scrolls into view.
function watchThumb(card, observer) {
  const f = card._file;
  if (thumbs.has(thumbKey(f))) showThumb(card, thumbs.get(thumbKey(f)));
  else if (PB.source === "local") observer.observe(card);
  else card.querySelector(".pb-thumb").textContent = "Camera SD";
}

function pumpThumbs() {
  while (pendingThumbs.size < 3 && thumbQueue.length) {
    const card = thumbQueue.shift();
    if (!card.isConnected) continue; // its view was rebuilt meanwhile; the new card asks again
    const f = card._file, key = thumbKey(f);
    if (thumbs.has(key)) { showThumb(card, thumbs.get(key)); continue; }
    if (pendingThumbs.has(key)) { pendingThumbs.get(key).push(card); continue; }
    pendingThumbs.set(key, [card]);
    invoke("recording_thumb", { name: f.name })
      .then((path) => path && window.__TAURI__ ? window.__TAURI__.core.convertFileSrc(path) : null, () => null)
      .then((src) => {
        thumbs.set(key, src);
        for (const target of pendingThumbs.get(key)) if (target.isConnected) showThumb(target, src);
      })
      .finally(() => { pendingThumbs.delete(key); pumpThumbs(); });
  }
}

function showThumb(card, src) {
  const box = card.querySelector(".pb-thumb");
  if (src) {
    const img = Object.assign(el("img"), { src, alt: "", draggable: false });
    img.onload = () => box.classList.add("ok");
    box.replaceChildren(img);
  } else {
    box.textContent = "No preview";
  }
}

// ---------- live tile: today's recordings as a film strip ----------
// Concept: asks the recording folder or the camera directly, so it works without opening the NVR view.
const reelObserver = thumbWatcher();
let reelSource = "local"; // the storage last picked on a strip; the next strip opens on it
async function reelFiles(d, source) {
  const cam = safeName(d.name), day = dayOf(Date.now()), newest = (a, b) => b.start - a.start;
  if (source === "sd") {
    const clips = await invoke("sd_recordings", { id: d.id, day: isoDay(day) });
    return { files: clips.map((c) => ({ name: c.name, cam, start: new Date(c.start).getTime(), end: new Date(c.end).getTime(), size: 0, sd: true, sdId: d.id, sdStart: c.start, sdEnd: c.end, types: c.types || "" })).sort(newest) };
  }
  const res = await invoke("list_recordings");
  return { dir: res.dir, files: res.files.map(parseFile).filter((f) => f && f.cam === cam && f.end > day).sort(newest) };
}

// Show the tile's strip for `source`: at once with a note (an SD search can take a while), then with what was found.
async function openReel(t, d, source) {
  const reel = (t.reel = { id: d.id, source, dir: "", files: [], note: source === "sd" ? "Searching the camera's SD card…" : "" });
  const draw = () => { if (t.reel === reel && t.dev === d.id) buildTile(t, d, t.key); };
  draw();
  try {
    Object.assign(reel, await reelFiles(d, source));
    reel.note = reel.files.length ? "" : source === "sd" ? "Nothing on the SD card today" : "Nothing recorded today";
  } catch (e) { reel.note = source === "sd" ? `Camera SD unavailable: ${e}` : `${e}`; }
  draw();
}

// SD thumbnails fetch each clip's first seconds from the camera, so one at a time, newest first, only once on screen.
const sdThumbKey = (f) => `sd|${f.sdId}|${f.sdStart}`;
const sdThumbQueue = [];
let sdThumbBusy = false;
const sdThumbObserver = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { sdThumbObserver.unobserve(e.target); sdThumbQueue.push(e.target); }
  pumpSdThumbs();
}, { rootMargin: "100px" });
async function pumpSdThumbs() {
  if (sdThumbBusy) return;
  sdThumbBusy = true;
  while (sdThumbQueue.length) {
    const b = sdThumbQueue.shift(), f = b._file;
    if (!b.isConnected) continue; // the strip was rebuilt or closed; a new frame asks again
    try {
      const src = fileUrl(await invoke("sd_thumb", { id: f.sdId, start: f.sdStart, end: f.sdEnd }));
      thumbs.set(sdThumbKey(f), src);
      if (b.isConnected) showThumb(b, src);
    } catch { /* not cached: keeps its type label, and reopening the strip tries again */ }
  }
  sdThumbBusy = false;
}

function reelStrip(t, d, reel) {
  const strip = el("div", "reel");
  strip.setAttribute("role", "group");
  strip.setAttribute("aria-label", "Today's recordings");
  strip.onwheel = (e) => { if (!e.ctrlKey) { e.preventDefault(); strip.scrollLeft += e.deltaY; } }; // a plain wheel scrolls the strip sideways
  const seg = el("div", "seg");
  for (const [label, source] of [["Local", "local"], ["SD card", "sd"]]) {
    const b = Object.assign(el("button"), { textContent: label });
    b.setAttribute("aria-pressed", String(reel.source === source));
    b.onclick = (e) => { e.stopPropagation(); reelSource = source; openReel(t, d, source); };
    seg.append(b);
  }
  strip.append(seg);
  if (reel.note) strip.append(Object.assign(el("span", "reel-note"), { textContent: reel.note }));
  for (const f of reel.files) {
    const b = el("button", "reel-frame", `<div class="pb-thumb"></div><span>${fmtTime(f.start, false)}</span>`);
    b._file = f;
    b.title = `${fmtTime(f.start)} · ${fmtDur(f.end - f.start)}`;
    b.onclick = (e) => { e.stopPropagation(); playReel(d, reel, f); };
    if (f.sd) {
      b.title += ` · ${sdTypeLabel(f.types) || "SD"}`;
      if (thumbs.has(sdThumbKey(f))) showThumb(b, thumbs.get(sdThumbKey(f)));
      else { b.firstChild.textContent = sdTypeLabel(f.types) || "SD"; sdThumbObserver.observe(b); }
    } else if (thumbs.has(thumbKey(f))) showThumb(b, thumbs.get(thumbKey(f)));
    else reelObserver.observe(b);
    strip.append(b);
  }
  return strip;
}

function playReel(d, reel, f) {
  const dlg = $("#reel-dialog"), v = $("#reel-video"), title = $("#reel-title"), bar = $("#reel-progress");
  const show = async (f) => {
    const label = `${d.name} · ${fmtTime(f.start)}`, current = () => v._file === f;
    v._file = f;
    v.removeAttribute("src"); v.load();
    title.textContent = label;
    bar.hidden = true;
    if (f.sd && !f.src) {
      // shortcut: waits for the whole clip; the NVR view plays while it downloads (feedSd), reuse that if this ships
      title.textContent = `${label} · downloading from the SD card…`;
      bar.removeAttribute("value"); // moving stripe until the first video arrives
      bar.hidden = false;
      try {
        let p = await invoke("sd_recording_start", { id: f.sdId, start: f.sdStart, end: f.sdEnd });
        while (!p.done) {
          await sleep(500);
          if (!current()) return;
          p = await invoke("sd_recording_progress", { key: p.key });
          // An estimate: video seconds received over the clip's length.
          if (p.seconds > 0) {
            bar.value = Math.min(1, p.seconds * SEC / (f.end - f.start));
            title.textContent = `${label} · downloading from the SD card… ${Math.round(bar.value * 100)}%`;
          }
        }
        if (p.error || !p.file) throw p.error || "no video came back";
        f.src = fileUrl(p.file);
      } catch (e) { if (current()) { bar.hidden = true; title.textContent = `${label} · camera SD: ${e}`; } return; }
      if (!current()) return;
      bar.hidden = true;
      title.textContent = label;
    }
    v.src = f.src || fileSrc(f.name, reel.dir);
  };
  show(f);
  v.onended = () => { const next = reel.files[reel.files.indexOf(v._file) - 1]; if (next) show(next); }; // the following recording sits before it (newest first)
  dlg.onclick = (e) => { if (e.target === dlg) dlg.close(); }; // the backdrop
  dlg.onclose = () => { v._file = null; v.removeAttribute("src"); v.load(); }; // stop playing (and waiting) and let go of the file
  $("#reel-close").onclick = () => dlg.close();
  if (!dlg.open) dlg.showModal();
}

let gridKey = null;
function renderGrid(today) {
  const grid = $("#pb-grid");
  if (grid.hidden) return;
  const files = today ?? dayFiles();
  // Rebuild only when the day's files change; the 10 s refresh would otherwise reload every image.
  const key = JSON.stringify([PB.day, files.map(thumbKey), PB.cur?.name]);
  if (key === gridKey) return;
  gridKey = key;
  thumbObserver.disconnect();
  if (!files.length) { grid.replaceChildren(el("p", "pb-grid-empty", "No recordings this day.")); return; }
  grid.replaceChildren(...files.map((f) => {
    const card = el("button", "pb-card" + (f === PB.cur ? " current" : ""));
    card._file = f;
    card.title = `Play ${camLabel(f.cam)} from ${fmtTime(f.start)}`;
    card.append(el("span", "pb-thumb"));
    const meta = el("span", "pb-card-meta");
    meta.append(Object.assign(el("strong"), { textContent: camLabel(f.cam) }), Object.assign(el("span"), { textContent: `${fmtTime(f.start)} · ${fmtDur(f.end - f.start)}` }));
    card.append(meta);
    card.onclick = () => { setGridMode(false); openFile(f, 0, true); };
    watchThumb(card, thumbObserver);
    return card;
  }));
}

function setGridMode(on) {
  $("#pb-grid").hidden = !on;
  $("#pb-player").hidden = on;
  $("#pb-mode-player").setAttribute("aria-pressed", String(!on));
  $("#pb-mode-grid").setAttribute("aria-pressed", String(on));
  if (on) { video.pause(); gridKey = null; renderGrid(); }
}

let eventsKey = null;
function renderEvents() {
  const on = PB.tab === "events";
  $("#pb-event-list").hidden = $("#pb-event-cam").hidden = !on;
  $("#pb-file-list").hidden = $("#pb-list-thumbs").hidden = on;
  $("#pb-tab-files").setAttribute("aria-pressed", String(!on));
  $("#pb-tab-events").setAttribute("aria-pressed", String(on));
  if (!on) return;
  $("#pb-files-title").title = $("#pb-files-title").textContent = `Events · ${fmtDay(PB.day)}`;
  const names = [...new Set(state.devices.map((d) => d.name).concat(PB.events.map((e) => e.name)))].sort();
  const sel = $("#pb-event-cam");
  if (sel.options.length !== names.length + 1 || names.some((n, i) => sel.options[i + 1].value !== n)) {
    sel.replaceChildren(Object.assign(el("option"), { value: "", textContent: "All cameras" }), ...names.map((n) => Object.assign(el("option"), { value: n, textContent: n })));
    sel.value = names.includes(PB.eventCam) ? PB.eventCam : "";
  }
  const events = filterEvents(PB.events, PB.eventCam);
  const key = JSON.stringify([PB.day, PB.eventCam, events]);
  if (key === eventsKey) return;
  eventsKey = key;
  const list = $("#pb-event-list");
  if (!events.length) { list.replaceChildren(el("li", "pb-empty", "No motion this day.")); return; }
  list.replaceChildren(...events.map((ev) => {
    const li = el("li", "pb-file");
    li.tabIndex = 0;
    const time = Object.assign(el("span", "pb-file-time"), { textContent: fmtTime(ev.start) });
    if (ev.ai) time.append(Object.assign(el("span", "pb-event-ai"), { textContent: ev.ai }));
    li.append(time, Object.assign(el("span", "pb-file-meta"), { textContent: `${ev.name} · ${ev.end ? `until ${fmtTime(ev.end)} · ${fmtDur(ev.end - ev.start)}` : "ongoing"}` }));
    const open = () => playAt(safeName(ev.name), ev.start, true);
    li.onclick = open;
    li.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } };
    return li;
  }));
}

// File objects survive polling only while their folder, name, size and last write are unchanged.
const clipChecks = new Map();
let selectionDay = null, deleting = false;
const selectedClips = () => [...clipChecks.keys()].filter(f => clipChecks.get(f).checked);

function renderSelection() {
  const files = selectedClips(), n = files.length;
  const all = $("#pb-all"), del = $("#pb-delete");
  $("#pb-batch").hidden = !clipChecks.size;
  $("#pb-file-list").inert = deleting && PB.source === "local";
  all.disabled = deleting || !clipChecks.size;
  all.checked = n > 0 && n === clipChecks.size;
  all.indeterminate = n > 0 && n < clipChecks.size;
  del.disabled = deleting || !n;
  del.textContent = deleting ? "Deleting…" : "Delete selected";
  $("#pb-selection").textContent = n ? `${n} selected · ${fmtBytes(files.reduce((sum, f) => sum + f.size, 0))}` : "";
}

async function deleteClips(files) {
  if (deleting || !files.length || PB.source !== "local" || PB.tab !== "files") return;
  if (files.includes(activeClip())) { renderFiles(); toast("The newest clip is still recording. Review your selection."); return; }
  const first = files[0], dir = PB.dir, count = files.length;
  const label = count === 1 ? `1 recording from ${camLabel(first.cam)} at ${fmtDay(first.start)} ${fmtTime(first.start)}`
    : `${count} recordings from ${camLabel(first.cam)} on ${fmtDay(PB.day)}`;
  const size = fmtBytes(files.reduce((sum, f) => sum + f.size, 0));
  const tomorrow = addDays(PB.day, 1);
  const overnight = files.some(f => f.start < PB.day || f.end > tomorrow) ? "\nThis removes entire files, including footage across midnight." : "";
  if (!confirm(`Permanently delete ${label} (${size}) from local storage?${overnight}\n\nThis can't be undone.`)) return;
  deleting = true;
  renderSelection();
  const generation = ++PB.generation, current = PB.cur, offset = video.currentTime, playing = !video.paused;
  // Release the file before asking Windows to remove it. Restore playback if that file fails.
  const release = files.includes(current);
  if (release) {
    video.pause(); video.removeAttribute("src"); video.load();
    PB.cur = null;
    showMsg("Deleting recording…");
  }
  let failed = null;
  try {
    failed = await invoke("delete_recordings", { dir, files: files.map(({ name, size, modified }) => ({ name, size, modified })) });
    const removed = new Set();
    for (const f of files) {
      if (failed[f.name]) continue;
      removed.add(f.name);
      thumbs.delete(thumbKey(f));
      const box = clipChecks.get(f);
      if (box) box.checked = false;
    }
    for (const tile of tiles) {
      const reel = tile.reel;
      if (reel?.source !== "local" || reel.dir !== dir) continue;
      reel.files = reel.files.filter(f => !removed.has(f.name));
      if (!reel.files.length) reel.note = "Nothing recorded today";
      tile.key = null; // redraw the strip on the next live refresh
    }
    const errors = Object.entries(failed);
    toast(errors.length ? `Deleted ${removed.size} of ${count}. ${errors[0][0]}: ${errors[0][1]}`
      : `Deleted ${count} recording${count === 1 ? "" : "s"} · ${size}`);
  } catch (e) {
    toast(`Couldn't delete recordings: ${e}`);
  } finally {
    deleting = false;
    if (release && generation === PB.generation) {
      if (!failed || failed[current.name]) {
        PB.cur = current; PB.seek = offset; PB.autoplay = playing;
        video.src = fileSrc(current.name, dir);
        showMsg("");
      } else {
        PB.mark = [null, null];
        showMsg("Recording deleted. Choose another clip to play.");
      }
    }
    renderSelection();
    if (PB.source === "local") await loadRecordings();
  }
}

// The recorder rotates segments itself, so reserve the newest one while the camera is recording.
function activeClip() {
  return PB.source === "local" && state.devices.some(d => d.recording && safeName(d.name) === PB.cam) ? camFiles(PB.cam).at(-1) : null;
}

let filesKey = null, listedActive = null, listedCurrent = null;
const fileRows = new Map(), timelineSegments = new Map();

function fileDetails(f) {
  const info = f.sd ? "SD" + (f.types ? ` · ${sdTypeLabel(f.types)}` : "") : fmtBytes(f.size);
  return `Until ${fmtTime(f.end)} · ${fmtDur(f.end - f.start)} · ${info}`;
}

function highlightFile() {
  if (listedCurrent === PB.cur) return;
  const old = fileRows.get(listedCurrent), row = fileRows.get(PB.cur);
  if (old) old.className = "pb-file";
  if (row) {
    row.className = "pb-file current";
    const all = $("#pb-all");
    if (!all.checked && !all.indeterminate) row.scrollIntoView({ block: "nearest" });
  }
  listedCurrent = PB.cur;
}

function renderFiles() {
  renderEvents();
  if (PB.tab === "events") {
    fileRows.clear();
    clipChecks.clear();
    renderSelection();
    return;
  }
  const title = $("#pb-files-title");
  title.title = title.textContent = PB.cam ? `${camLabel(PB.cam)} · ${fmtDay(PB.day)}` : "Recordings";
  const files = PB.cam ? dayFiles(PB.cam) : [];
  const list = $("#pb-file-list");
  const active = activeClip();
  listedActive = active;
  // Rebuild only on change: the 10 s refresh would otherwise reload every thumbnail.
  const key = JSON.stringify([PB.source, PB.dir, PB.cam, PB.day, files.map((f) => [thumbKey(f), f.end]), PB.listThumbs, active?.name]);
  if (key === filesKey) return highlightFile();
  filesKey = key;
  fileRows.clear();
  listedCurrent = PB.cur;
  const checked = new Set(selectionDay === PB.day ? selectedClips() : []);
  selectionDay = PB.day;
  clipChecks.clear();
  list.classList.toggle("thumbs", PB.listThumbs && PB.source === "local");
  listThumbObserver.disconnect();
  if (!files.length) { list.replaceChildren(el("li", "pb-empty", "Nothing recorded this day.")); renderSelection(); return; }
  const counts = new Map();
  for (const f of files) { const h = new Date(f.start).getHours(); counts.set(h, (counts.get(h) || 0) + 1); }
  let previousHour = null;
  list.replaceChildren(...files.flatMap((f) => {
    const li = el("li", "pb-file" + (f === PB.cur ? " current" : ""));
    li.tabIndex = 0;
    li._file = f;
    fileRows.set(f, li);
    if (PB.listThumbs && PB.source === "local") {
      li.append(el("span", "pb-thumb"));
      watchThumb(li, listThumbObserver);
    }
    li.append(Object.assign(el("span", "pb-file-time"), { textContent: fmtTime(f.start) }));
    li.append(Object.assign(el("span", "pb-file-meta"), { textContent: fileDetails(f) }));
    if (PB.source === "local") {
      const box = Object.assign(el("input"), { type: "checkbox", checked: checked.has(f), disabled: f === active });
      box.title = f === active ? "Still recording" : `Select ${camLabel(f.cam)} at ${fmtTime(f.start)}`;
      box.setAttribute("aria-label", box.title);
      box.onclick = (e) => e.stopPropagation();
      box.onchange = renderSelection;
      if (!box.disabled) clipChecks.set(f, box);
      const menu = el("span", "device-menu");
      const reveal = Object.assign(el("button"), { textContent: "Show in folder" });
      reveal.onclick = (e) => { e.stopPropagation(); call("reveal_recording", { name: f.name }); };
      const del = Object.assign(el("button", "danger"), { textContent: f === active ? "Recording…" : "Delete", disabled: f === active });
      del.onclick = (e) => { e.stopPropagation(); return deleteClips([f]); };
      menu.append(reveal, del);
      li.append(box, menu);
    }
    li.onclick = () => openFile(f, 0, true);
    li.onkeydown = (e) => { if (e.target === li && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openFile(f, 0, true); } };
    const hour = new Date(f.start).getHours();
    if (hour === previousHour) return [li];
    previousHour = hour;
    const header = el("li", "pb-hour");
    header.append(Object.assign(el("strong"), { textContent: `${String(hour).padStart(2, "0")}:00` }), Object.assign(el("span"), { textContent: `${counts.get(hour)} recording${counts.get(hour) === 1 ? "" : "s"}` }));
    return [header, li];
  }));
  renderSelection();
  if (!checked.size) list.querySelector(".current")?.scrollIntoView({ block: "nearest" });
}

const timelineWidth = (a, b) => `max(2px, ${((b - a) / (PB.v1 - PB.v0)) * 100}%)`;

function renderTimeline() {
  timelineSegments.clear();
  const { v0, v1 } = PB, span = v1 - v0;
  const x = (t) => `${((t - v0) / span) * 100}%`;
  const step = TICKS.find((s) => span / s <= 12) ?? TICKS.at(-1);
  const scale = el("div", "tl-scale");
  for (let t = PB.day + Math.ceil((v0 - PB.day) / step) * step; t <= v1; t += step) {
    if ((t - v0) / span < 0.03 || (v1 - t) / span < 0.03) continue; // edge labels would be cut off
    const tick = Object.assign(el("span", "tl-tick"), { textContent: fmtTime(t, step < MIN) });
    tick.style.left = x(t);
    scale.append(tick);
  }
  const cursor = el("span", "tl-cursor");
  cursor.hidden = true;
  scale.append(cursor);
  $("#tl-ruler").replaceChildren(scale);
  PB.heads = [];

  const now = Date.now();
  const rows = PB.cams.length ? PB.cams : [null];
  $("#tl-rows").replaceChildren(...rows.map((cam) => {
    const row = el("div", "tl-row" + (cam && cam === PB.cam ? " selected" : ""));
    const label = Object.assign(el("button", "tl-label"), { textContent: cam ? camLabel(cam) : "No recordings" });
    label.disabled = !cam;
    label.onclick = () => { PB.cam = cam; renderPlayback(); };
    const track = el("div", "tl-track");
    track.dataset.cam = cam ?? "";
    for (const f of cam ? camFiles(cam) : []) {
      if (f.end <= v0 || f.start >= v1) continue;
      const seg = el("span", "tl-seg" + (f === PB.cur ? " current" : ""));
      timelineSegments.set(f, seg);
      seg.style.left = x(Math.max(f.start, v0));
      seg.style.width = timelineWidth(Math.max(f.start, v0), Math.min(f.end, v1));
      track.append(seg);
    }
    if (cam && PB.cur?.cam === cam && PB.mark[0] != null) {
      const a = PB.cur.start + PB.mark[0] * SEC, b = PB.mark[1] != null ? PB.cur.start + PB.mark[1] * SEC : a;
      const m = el("span", "tl-mark");
      m.style.left = x(a);
      m.style.width = timelineWidth(a, b);
      track.append(m);
    }
    for (const m of cam ? markerLayout(PB.events.filter((ev) => safeName(ev.name) === cam), v0, v1) : []) {
      const e = el("span", "tl-ev");
      e.style.left = `${m.left}%`;
      e.style.width = `max(2px, ${m.width}%)`;
      track.append(e);
    }
    // Camera SD clips carry the camera's own detection types (recordType): one marker row per type.
    for (const [type] of cam && PB.source === "sd" ? SD_TYPES : []) {
      const clips = camFiles(cam).filter((f) => f.sd && f.types?.split(",").includes(type));
      for (const m of markerLayout(clips, v0, v1)) {
        const e = el("span", `tl-ev sd-${type}`);
        e.title = sdTypeLabel(type);
        e.style.left = `${m.left}%`;
        e.style.width = `max(2px, ${m.width}%)`;
        track.append(e);
      }
    }
    if (now > v0 && now < v1) { const n = el("span", "tl-now"); n.style.left = x(now); track.append(n); }
    const head = el("span", "tl-head");
    track.append(head);
    PB.heads.push(head);
    row.append(label, track);
    return row;
  }));
}

// "4:05", or "1:02:09" past an hour.
const fmtClock = (s) => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
};

// The scrubber under the player: position in the open recording, its length, and the In/Out range.
let scrubbing = false;
function renderSeek() {
  const seek = $("#pb-seek"), dur = video.duration, ok = !!PB.cur && Number.isFinite(dur) && dur > 0;
  seek.disabled = !ok;
  const at = ok ? video.currentTime / dur : 0;
  if (!scrubbing) seek.value = String(at);
  const pct = (s) => `${Math.min(100, Math.max(0, (s / dur) * 100))}%`;
  seek.style.setProperty("--played", ok ? pct(video.currentTime) : "0%");
  const [a, b] = PB.mark;
  seek.style.setProperty("--in", ok && a != null ? pct(a) : "0%");
  seek.style.setProperty("--out", ok && a != null ? pct(b ?? a) : "0%");
  $("#pb-pos").textContent = fmtClock(ok ? video.currentTime : 0);
  $("#pb-dur").textContent = fmtClock(ok ? dur : 0);
}

// Cheap updates that rebuild nothing: clock, play button, scrubber, playhead.
function tick() {
  const t = playTime();
  $("#pb-clock").textContent = t == null ? "" : `${fmtDay(t)}  ${fmtTime(t)}`;
  const play = $("#pb-play"), paused = video.paused;
  if (play.dataset.paused !== String(paused)) {
    play.dataset.paused = String(paused);
    play.innerHTML = paused ? '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>';
    play.title = paused ? "Play (Space)" : "Pause (Space)";
    play.setAttribute("aria-label", paused ? "Play" : "Pause");
  }
  renderSeek();
  if (t == null) { for (const h of PB.heads) h.hidden = true; return; }
  // Keep the playhead on screen while playing: page the view forward (into the next day if need be).
  if (!paused && (t > PB.v1 || t < PB.v0)) {
    PB.day = dayOf(t);
    setViewWindow(t - (PB.v1 - PB.v0) * 0.1, PB.v1 - PB.v0);
    renderPlayback();
    return;
  }
  const left = `${((t - PB.v0) / (PB.v1 - PB.v0)) * 100}%`;
  for (const h of PB.heads) { h.hidden = t < PB.v0 || t > PB.v1; h.style.left = left; }
}

// ---------- playback: control ----------
const fileAt = (cam, t) => camFiles(cam).find((f) => f.start <= t && t < f.end);
const nextFile = (f) => camFiles(f.cam).find((g) => g.start > f.start);
const prevFile = (f) => camFiles(f.cam).findLast((g) => g.start < f.start);

// Play `cam` at wall time `t`, skipping ahead to its next recording when `t` falls in a gap.
function playAt(cam, t, play = true) {
  PB.cam = cam;
  const f = fileAt(cam, t) || camFiles(cam).find((g) => g.start >= t);
  if (!f) { toast(`No ${camLabel(cam)} recording after ${fmtTime(t)}`); renderPlayback(); return; }
  if (f.start - t >= SEC) toast(`Nothing recorded at ${fmtTime(t)}; playing the next recording, from ${dayOf(f.start) === dayOf(t) ? "" : fmtDay(f.start) + " "}${fmtTime(f.start)}`);
  openFile(f, Math.max(0, (t - f.start) / SEC), play);
}

// A camera SD clip plays while it downloads: sd.rs pipes the frames into fragmented MP4 files that grow, and
// this feeds them to a MediaSource (ui/sdfeed.js decides what to read). Seeking past the downloaded part just
// waits for it. Opening another clip stops the feed; the Rust side aborts the old download when the next starts.
const fileUrl = (path) => window.__TAURI__ ? window.__TAURI__.core.convertFileSrc(path) : path;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function readRange(path, from, to) {
  const r = await fetch(fileUrl(path), { headers: { Range: `bytes=${from}-${to - 1}` } });
  if (!r.ok) throw new Error(`reading the download: HTTP ${r.status}`);
  return r.arrayBuffer();
}
const appendBuffer = (sb, data) => new Promise((resolve, reject) => {
  const fail = () => reject(new Error("the browser rejected the video data"));
  sb.addEventListener("updateend", () => { sb.removeEventListener("error", fail); resolve(); }, { once: true });
  sb.addEventListener("error", fail, { once: true });
  sb.appendBuffer(data);
});
async function feedSd(f, progress) {
  const ms = new MediaSource();
  const feed = (PB.feed = { f, ms });
  const live = () => PB.feed === feed && PB.cur === f;
  video.src = URL.createObjectURL(ms);
  await new Promise((r) => ms.addEventListener("sourceopen", r, { once: true }));
  URL.revokeObjectURL(video.src);
  if (!live()) return;
  ms.duration = (f.end - f.start) / SEC;
  const buffers = new Map(), have = {};
  try {
    let p = progress;
    while (live()) {
      if (p.error) { showMsg(`Camera SD: ${p.error}`); return; }
      // The asset protocol may cap a response at 1 MB. Drain known bytes, alternating
      // tracks, before waiting for the camera to produce any more.
      const ranges = pendingRanges(p, have);
      for (const r of ranges) {
        if (!live()) return;
        let sb = buffers.get(r.path);
        if (!sb) buffers.set(r.path, (sb = ms.addSourceBuffer(r.mime)));
        const data = await readRange(r.path, r.from, r.to);
        if (!live()) return;
        if (!data.byteLength) throw new Error("empty video range");
        await appendBuffer(sb, data);
        have[r.path] = r.from + data.byteLength;
      }
      if (!live()) return;
      if (feedComplete(p, have)) { if (ms.readyState === "open") ms.endOfStream(); return; }
      if (ranges.length) continue;
      await sleep(video.readyState < 2 ? 100 : 500);
      if (!live()) return;
      p = await invoke("sd_recording_progress", { key: p.key });
    }
  } catch (e) {
    if (live()) showMsg(`Camera SD: ${e.message || e}`);
  }
}

async function openFile(f, offset, play) {
  if (deleting && !f.sd) return;
  const generation = ++PB.generation;
  if (f.sd && !f.src && !(PB.cur === f && PB.feed?.f === f)) {
    PB.cur = f; PB.feed = null; video.pause(); video.removeAttribute("src"); video.load();
    showMsg("Downloading from camera SD card…");
    renderPlayback();
    try {
      let p = await invoke("sd_recording_start", { id: f.sdId, start: f.sdStart, end: f.sdEnd });
      const supported = (m) => typeof MediaSource !== "undefined" && MediaSource.isTypeSupported(m);
      // No fragments to feed (no ffmpeg, a codec this browser won't stream): wait for the whole file as before.
      let delay = 50;
      while (!p.error && (fallback(p) === "wait" || (p.tracks.length && !canFeed(p, supported) && !p.done))) {
        if (generation !== PB.generation || PB.source !== "sd" || !PB.on) return;
        await sleep(delay);
        delay = Math.min(500, delay * 2);
        if (generation !== PB.generation || PB.source !== "sd" || !PB.on) return;
        p = await invoke("sd_recording_progress", { key: p.key });
      }
      if (generation !== PB.generation || PB.source !== "sd" || !PB.on) return;
      if (p.error) { showMsg(`Camera SD: ${p.error}`); return; }
      if (p.file && (!p.tracks.length || !canFeed(p, supported))) f.src = fileUrl(p.file);
      else {
        PB.mark = [null, null]; PB.seek = offset; PB.autoplay = play; showMsg("");
        feedSd(f, p);
        renderPlayback();
        return;
      }
    } catch(e) { if (generation === PB.generation) showMsg(`Camera SD: ${e}`); return; }
  }
  const previous = PB.cur, at = f.start + offset * SEC;
  // Within the same local list only the highlights and player controls move. A day,
  // camera, recording status or mark change still needs the full view.
  const reuse = !f.sd && previous?.cam === f.cam && PB.cam === f.cam && dayOf(at) === PB.day
    && fileRows.has(f) && $("#pb-grid").hidden && PB.mark[0] == null && listedActive === activeClip();
  PB.cam = f.cam;
  if (dayOf(at) !== PB.day && !f.sd) setDay(dayOf(at), at);
  if (PB.cur === f && video.readyState > 0) {
    video.currentTime = offset;
    if (play) video.play().catch(() => {});
  } else {
    PB.cur = f;
    PB.feed = null;
    PB.mark = [null, null];
    PB.seek = offset;
    PB.autoplay = play;
    showMsg("");
    video.src = f.src || fileSrc(f.name);
  }
  if (reuse) {
    highlightFile();
    const old = timelineSegments.get(previous), current = timelineSegments.get(f);
    if (old) old.className = "tl-seg";
    if (current) current.className = "tl-seg current";
    renderClip();
    tick();
    return;
  }
  renderPlayback();
}

video.onloadedmetadata = () => {
  const f = PB.cur;
  const end = f?.end;
  if (f && Number.isFinite(video.duration) && video.duration > 0) f.end = f.start + video.duration * SEC;
  video.currentTime = Math.min(PB.seek, video.duration || 0);
  if (PB.autoplay) video.play().catch(() => {});
  if (!PB.on) return;
  if (f && f.end !== end) {
    // Disk timestamps only approximate duration. A correction usually changes just
    // this row and one bar. Rebuild if it changes which clips intersect the view.
    const row = fileRows.get(f), seg = timelineSegments.get(f);
    if (f.sd || !row || !$("#pb-grid").hidden || f.end <= PB.day ||
        !!seg !== (f.end > PB.v0 && f.start < PB.v1)) return renderPlayback();
    row.querySelector(".pb-file-meta").textContent = fileDetails(f);
    if (seg) seg.style.width = timelineWidth(Math.max(f.start, PB.v0), Math.min(f.end, PB.v1));
    renderClip();
  }
  tick();
};
video.onerror = () => {
  if (!video.getAttribute("src")) return;
  showMsg(video.error?.code === 4
    ? "Can't play this file. It may still be recording, have been cut off, or use a codec this PC can't decode. Use Show in folder to open it in another player."
    : "Couldn't load this recording.");
};
// Segments play back to back, so a long recording plays through.
video.onended = () => { const n = PB.cur && nextFile(PB.cur); if (n) openFile(n, 0, true); else tick(); };
video.ontimeupdate = tick;
video.onplay = video.onpause = tick;
video.onclick = () => { if (zoom.dragged) zoom.dragged = false; else act("play"); };
video.ondblclick = () => act("full");

// ---------- playback: digital zoom ----------
// Wheel zooms around the pointer, drag pans, 0 or the chip resets: for a closer look at part of a wide picture.
const zoom = { s: 1, x: 0, y: 0, drag: null, dragged: false };
const ZOOM_MAX = 8;

function applyZoom() {
  const p = $("#pb-player"), w = p.clientWidth, h = p.clientHeight;
  zoom.s = Math.min(ZOOM_MAX, Math.max(1, zoom.s));
  // The picture inside the player (object-fit: contain letterboxes it): keep it filling the player along each axis
  // where it's big enough, else centred, so panning never shows just the black bars.
  const fit = Math.min(w / (video.videoWidth || w), h / (video.videoHeight || h));
  const pw = (video.videoWidth || w) * fit, ph = (video.videoHeight || h) * fit;
  const clamp = (pos, view, size, offset) => {
    const lo = view - zoom.s * (offset + size), hi = -zoom.s * offset;
    return zoom.s * size >= view ? Math.min(hi, Math.max(lo, pos)) : (view - zoom.s * size) / 2 - zoom.s * offset;
  };
  zoom.x = clamp(zoom.x, w, pw, (w - pw) / 2);
  zoom.y = clamp(zoom.y, h, ph, (h - ph) / 2);
  const on = zoom.s > 1.001;
  video.style.transform = on ? `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.s})` : "";
  p.classList.toggle("zoomed", on);
  const chip = $("#pb-zoom");
  chip.hidden = !on;
  chip.textContent = `${zoom.s.toFixed(1)}× · Reset`;
}

// Zoom by `factor`, keeping the point (px, py) of the player where it is.
function zoomBy(factor, px, py) {
  const p = $("#pb-player");
  px ??= p.clientWidth / 2;
  py ??= p.clientHeight / 2;
  const s = Math.min(ZOOM_MAX, Math.max(1, zoom.s * factor));
  zoom.x = px - ((px - zoom.x) * s) / zoom.s;
  zoom.y = py - ((py - zoom.y) * s) / zoom.s;
  zoom.s = s;
  applyZoom();
}

function setupZoom() {
  const p = $("#pb-player");
  p.addEventListener("wheel", (e) => {
    if (!PB.cur) return;
    e.preventDefault();
    const r = p.getBoundingClientRect();
    zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  video.addEventListener("pointerdown", (e) => {
    if (zoom.s <= 1 || e.button !== 0) return;
    video.setPointerCapture(e.pointerId);
    zoom.drag = { x: e.clientX, y: e.clientY, zx: zoom.x, zy: zoom.y };
  });
  video.addEventListener("pointermove", (e) => {
    const d = zoom.drag;
    if (!d) return;
    if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 4) { zoom.dragged = true; p.classList.add("panning"); }
    zoom.x = d.zx + e.clientX - d.x;
    zoom.y = d.zy + e.clientY - d.y;
    applyZoom();
  });
  const endDrag = () => { zoom.drag = null; p.classList.remove("panning"); };
  video.addEventListener("pointerup", endDrag);
  video.addEventListener("pointercancel", endDrag);
  $("#pb-zoom").onclick = () => { zoom.s = 1; applyZoom(); };
  new ResizeObserver(applyZoom).observe(p); // full screen, window resize: keep the picture in bounds
}

function seekBy(secs) {
  const t = playTime();
  if (t == null) return;
  const to = video.currentTime + secs;
  if (to >= 0 && to < (video.duration || 0)) video.currentTime = to;
  else playAt(PB.cur.cam, t + secs * SEC, !video.paused);
}

function setSpeed(s) {
  PB.speed = s;
  video.defaultPlaybackRate = video.playbackRate = s; // the default survives loading the next segment
  $("#pb-speed").value = String(s);
}

function act(a) {
  if (PB.source === "sd" && (a === "in" || a === "out")) return;
  if (!$("#pb-grid").hidden) setGridMode(false); // transport controls act on the player, so show it
  const f = PB.cur;
  if (!f) {
    const last = PB.cam && camFiles(PB.cam).at(-1);
    if (a === "play" && last) openFile(last, 0, true);
    return;
  }
  switch (a) {
    case "play": if (video.paused) video.play().catch(() => {}); else video.pause(); break;
    case "back": seekBy(-10); break;
    case "fwd": seekBy(10); break;
    case "frame-back": video.pause(); video.currentTime = Math.max(0, video.currentTime - FRAME); break;
    case "frame-fwd": video.pause(); video.currentTime += FRAME; break;
    case "prev": { const p = prevFile(f); if (p) openFile(p, 0, !video.paused); else video.currentTime = 0; break; }
    case "next": { const n = nextFile(f); if (n) openFile(n, 0, !video.paused); break; }
    case "in": PB.mark = [video.currentTime, PB.mark[1] > video.currentTime ? PB.mark[1] : null]; renderPlayback(); break;
    case "out": PB.mark = [PB.mark[0] != null && PB.mark[0] < video.currentTime ? PB.mark[0] : 0, video.currentTime]; renderPlayback(); break;
    case "export": if (PB.source === "sd") break; if (!exporting) exportClip(f); break;
    case "still": if (PB.source === "sd") break; call("recording_still", { name: f.name, at: video.currentTime }).then((p) => toast(`Snapshot saved: ${p}`)); break;
    case "full":
      if (document.fullscreenElement) document.exitFullscreen();
      else $("#pb-player").requestFullscreen?.().catch(() => {});
      break;
  }
}

function setupTimeline() {
  const rows = $("#tl-rows");
  let drag = null;
  const timeAt = (track, clientX) => { const r = track.getBoundingClientRect(); return PB.v0 + ((clientX - r.left) / r.width) * (PB.v1 - PB.v0); };
  const redraw = () => { renderTimeline(); tick(); };
  rows.addEventListener("pointerdown", (e) => {
    const track = e.target.closest(".tl-track");
    if (!track || e.button !== 0) return;
    track.setPointerCapture(e.pointerId);
    drag = { track, x: e.clientX, v0: PB.v0, moved: false };
  });
  rows.addEventListener("pointermove", (e) => {
    const track = drag?.track || e.target.closest(".tl-track");
    const cursor = $(".tl-cursor");
    if (track && cursor) {
      const t = timeAt(track, e.clientX);
      cursor.textContent = fmtTime(t);
      cursor.style.left = `${((t - PB.v0) / (PB.v1 - PB.v0)) * 100}%`;
      cursor.hidden = t < PB.v0 || t > PB.v1;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (Math.abs(dx) > 4) drag.moved = true;
    if (drag.moved) {
      const span = PB.v1 - PB.v0;
      setViewWindow(drag.v0 - (dx / drag.track.getBoundingClientRect().width) * span, span);
      redraw();
    }
  });
  rows.addEventListener("pointerleave", () => { const c = $(".tl-cursor"); if (c) c.hidden = true; });
  rows.addEventListener("pointerup", (e) => {
    if (!drag) return;
    const { track, moved } = drag;
    drag = null;
    if (!moved && track.dataset.cam) playAt(track.dataset.cam, timeAt(track, e.clientX), true);
  });
  rows.addEventListener("wheel", (e) => {
    const track = e.target.closest(".tl-track") || rows.querySelector(".tl-track");
    if (!track) return;
    e.preventDefault();
    const t = timeAt(track, e.clientX), span = PB.v1 - PB.v0;
    const next = Math.max(MIN, Math.min(span * (e.deltaY > 0 ? 1.25 : 0.8), addDays(PB.day, 1) - PB.day));
    setViewWindow(t - (t - PB.v0) * (next / span), next);
    redraw();
  }, { passive: false });
  for (const b of document.querySelectorAll(".tl-zoom button")) {
    b.onclick = () => {
      const span = +b.dataset.span * SEC, t = playTime();
      const center = t != null && dayOf(t) === PB.day ? t : (PB.v0 + PB.v1) / 2;
      setViewWindow(center - span / 2, span);
      redraw();
    };
  }
}

function setTab(tab) {
  PB.tab = tab;
  filesKey = eventsKey = null; // both lists redraw when shown again
  renderPlayback();
}

function setView(playback) {
  PB.on = playback;
  document.body.classList.toggle("playback", playback);
  $("#nvr").hidden = !playback;
  $("#view-live").setAttribute("aria-pressed", String(!playback));
  $("#view-playback").setAttribute("aria-pressed", String(playback));
  if (playback) stopTalk();
  syncAudio(state.layout);
  // The live grid is off screen during playback, so stop its streams (scheduled recording carries on).
  invoke("set_live_paused", { paused: playback }).catch(() => {});
  clearInterval(PB.timer);
  if (playback) {
    const entryGeneration = ++PB.generation;
    invoke("get_prefs").then(p => {
      if (!PB.on || entryGeneration !== PB.generation) return;
      PB.defaultSource = p.playback_source || "local";
      PB.source = PB.defaultSource;
      $("#pb-source").value = PB.source;
      PB.day = dayOf(Date.now());
      resetPlaybackSource(); loadRecordings();
    }).catch(e => showMsg(String(e)));
    PB.timer = setInterval(loadRecordings, 10_000); // new segments show up while cameras record
  } else {
    PB.generation++;
    video.pause();
    if (document.fullscreenElement) document.exitFullscreen();
  }
}

function resetPlaybackSource() {
  PB.generation++; PB.sdKey = null; PB.opened = false; PB.listing = null;
  PB.files = []; PB.byCam = new Map(); PB.cams = []; PB.days = new Map(); PB.cur = null; PB.cam = null;
  video.pause(); video.removeAttribute("src"); video.load();
  if (!PB.day) PB.day = dayOf(Date.now());
  const sd = PB.source === "sd";
  $("#pb-sd-camera-label").hidden = !sd; $("#pb-sd-refresh").hidden = !sd;
  $("#pb-list-thumbs").disabled = sd;
  $("#pb-source-default").disabled = PB.source === PB.defaultSource;
  $("#pb-source-default").textContent = PB.source === PB.defaultSource ? "Default source" : "Make default";
  const select = $("#pb-sd-camera");
  select.replaceChildren(...state.devices.map(d => Object.assign(el("option"), { value: d.id, textContent: d.name })));
  if (!state.devices.some(d => d.id === PB.sdId)) PB.sdId = state.devices[0]?.id ?? null;
  select.value = String(PB.sdId);
  $("#pb-source-status").textContent = sd ? "Browse a camera and date. Clips download to a playback cache." : "Recordings saved on this computer.";
  showMsg(sd ? "Select a camera and date to browse its SD recordings." : "Loading local recordings…");
  renderPlayback();
}
async function loadSdRecordings() {
  if (!PB.sdId) { showMsg("Add a camera to browse its SD card."); return; }
  const key = `${PB.sdId}/${isoDay(PB.day)}`;
  if (key === PB.sdKey) return;
  PB.sdKey = key;
  const generation = ++PB.generation, id = PB.sdId;
  PB.cur = null; PB.files = []; PB.byCam = new Map(); PB.days = new Map(); PB.cams = [];
  video.pause(); video.removeAttribute("src"); video.load();
  renderPlayback(); showMsg("Searching camera SD recordings…");
  try {
    const clips = await invoke("sd_recordings", { id, day: isoDay(PB.day) });
    if (!PB.on || generation !== PB.generation || PB.source !== "sd") return;
    const cam = safeName(device(id)?.name || "Camera");
    PB.files = clips.map(c => ({ name: c.name, cam, start: new Date(c.start).getTime(), end: new Date(c.end).getTime(), size: 0, sd: true, sdId: id, sdStart: c.start, sdEnd: c.end, types: c.types || "" })).sort((a,b) => a.start-b.start);
    PB.cam = cam; PB.cams = [cam]; PB.byCam.set(cam, PB.files); PB.days.set(PB.day, clips.length);
    showMsg(clips.length ? "Pick a recording to download and play." : "No SD recordings found for this camera and date.");
    renderPlayback();
  } catch(e) { if (generation === PB.generation) { showMsg(`Camera SD unavailable: ${e}. Try Refresh, another date, or Local storage.`); } }
}
function setupPlayback() {
  $("#pb-all").onchange = () => {
    for (const box of clipChecks.values()) box.checked = $("#pb-all").checked;
    renderSelection();
  };
  $("#pb-delete").onclick = () => deleteClips(selectedClips());
  $("#pb-source").onchange = e => { PB.source = e.target.value; resetPlaybackSource(); loadRecordings(); };
  $("#pb-sd-camera").onchange = e => { PB.sdId = +e.target.value; resetPlaybackSource(); loadRecordings(); };
  $("#pb-sd-refresh").onclick = () => { PB.sdKey = null; loadRecordings(); };
  $("#pb-source-default").onclick = async () => {
    const source = PB.source;
    try { await call("set_playback_default", { source }); PB.defaultSource = source; $("#pb-source-default").disabled = PB.source === source; $("#pb-source-default").textContent = PB.source === source ? "Default source" : "Make default"; toast("Default playback source saved"); } catch {}
  };
  $("#view-live").onclick = (e) => { e.stopPropagation(); setView(false); };
  $("#view-playback").onclick = (e) => { e.stopPropagation(); setView(true); }; // Clips/Events tabs inside switch between the two
  $("#pb-tab-files").onclick = () => setTab("files");
  $("#pb-tab-events").onclick = () => setTab("events");
  $("#pb-event-cam").onchange = (e) => { PB.eventCam = e.target.value; renderPlayback(); };
  $("#pb-media").onclick = () => call("open_media_folder");
  $("#pb-mode-player").onclick = () => setGridMode(false);
  $("#pb-mode-grid").onclick = () => setGridMode(true);
  $("#pb-speed").append(...SPEEDS.map((s) => Object.assign(el("option"), { value: String(s), textContent: `${s}×` })));
  $("#pb-speed").value = "1";
  $("#pb-speed").onchange = (e) => setSpeed(+e.target.value);
  for (const b of document.querySelectorAll("#pb-transport [data-act]")) b.onclick = () => act(b.dataset.act);
  const seek = $("#pb-seek");
  seek.addEventListener("pointerdown", () => { scrubbing = true; });
  seek.addEventListener("pointerup", () => { scrubbing = false; });
  seek.oninput = () => { if (PB.cur && video.duration) { video.currentTime = +seek.value * video.duration; renderSeek(); } };
  setupZoom();
  const listThumbs = $("#pb-list-thumbs");
  const setListThumbs = (on) => {
    PB.listThumbs = on;
    listThumbs.setAttribute("aria-pressed", String(on));
    listThumbs.title = on ? "Hide thumbnails" : "Show thumbnails";
    try { localStorage.setItem("pbListThumbs", on ? "1" : ""); } catch { /* storage unavailable */ }
    renderFiles();
  };
  listThumbs.onclick = () => setListThumbs(!PB.listThumbs);
  try { if (localStorage.getItem("pbListThumbs")) setListThumbs(true); } catch { /* storage unavailable */ }
  $("#pb-day").onchange = (e) => {
    if (!e.target.value) return;
    const [y, m, d] = e.target.value.split("-");
    setDay(new Date(+y, m - 1, +d).getTime());
    renderPlayback();
  };
  // The arrows skip days with nothing recorded.
  $("#pb-prev-day").onclick = () => { const d = PB.source === "sd" ? addDays(PB.day, -1) : recordedDays().findLast((d) => d < PB.day); if (d != null) { setDay(d); renderPlayback(); } };
  $("#pb-next-day").onclick = () => { const d = PB.source === "sd" ? addDays(PB.day, 1) : recordedDays().find((d) => d > PB.day); if (d != null) { setDay(d); renderPlayback(); } };
  $("#pb-days").onchange = (e) => { if (e.target.value) { setDay(+e.target.value); renderPlayback(); } };
  // Go to a time on the shown day, on the selected camera's timeline (a gap plays the next recording, and says so).
  let timeTimer;
  const goToTime = () => {
    clearTimeout(timeTimer);
    const v = $("#pb-time").value, cam = PB.cam ?? PB.cams[0];
    if (!v || !cam) return;
    const [h, m, s = 0] = v.split(":").map(Number);
    playAt(cam, new Date(PB.day).setHours(h, m, s, 0), true);
  };
  $("#pb-time").onkeydown = (e) => { if (e.key === "Enter") goToTime(); };
  $("#pb-time").onchange = () => { clearTimeout(timeTimer); timeTimer = setTimeout(goToTime, 900); }; // after typing settles
  // Typed clip times: clamped to the open recording, and the player moves there to show the frame.
  const setMark = (which, input) => {
    const f = PB.cur, dur = video.duration;
    if (!f || !input.value || !Number.isFinite(dur)) return renderClip();
    const at = Math.min(dur, Math.max(0, secondsInto(f, input.value)));
    const [a, b] = PB.mark;
    PB.mark = which === "in" ? [at, b != null && b > at ? b : null] : [a != null && a < at ? a : 0, at];
    video.currentTime = at;
    renderPlayback();
  };
  $("#pb-in").onchange = (e) => setMark("in", e.target);
  $("#pb-out").onchange = (e) => setMark("out", e.target);
  for (const id of ["#pb-in", "#pb-out"]) $(id).onblur = renderClip; // show the clamped value once editing ends
  $("#pb-latest").onclick = () => {
    const last = (PB.cam && camFiles(PB.cam).at(-1)) || PB.files.at(-1);
    if (last) openFile(last, 0, true);
  };
  setupTimeline();
  document.addEventListener("keydown", (e) => {
    if (!PB.on || e.defaultPrevented || document.querySelector("dialog[open]") || e.target.closest?.("input, select, textarea") || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === " " && e.target.closest?.("button, summary")) return;
    const keys = { " ": "play", ArrowLeft: "back", ArrowRight: "fwd", ",": "frame-back", ".": "frame-fwd", i: "in", o: "out", f: "full" };
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    // Extras on the open recording: a minute at a time, its start/end, and zoom.
    const more = {
      ArrowLeft: () => e.shiftKey && seekBy(-60), ArrowRight: () => e.shiftKey && seekBy(60),
      Home: () => PB.cur && (video.currentTime = 0), End: () => PB.cur && video.duration && (video.currentTime = Math.max(0, video.duration - 1)),
      "+": () => zoomBy(1.25), "=": () => zoomBy(1.25), "-": () => zoomBy(0.8), "0": () => { zoom.s = 1; applyZoom(); },
    };
    if (more[k] && more[k]() !== false) { e.preventDefault(); return; }
    if (keys[k]) { e.preventDefault(); act(keys[k]); }
    else if (k === "[" || k === "]") setSpeed(SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, SPEEDS.indexOf(PB.speed) + (k === "]" ? 1 : -1)))]);
  });
}

// ---------- refresh loop ----------
let refreshFails = 0;
async function refresh() {
  try {
    state = await invoke("get_state");
    refreshFails = 0;
  } catch (e) {
    // A few misses in a row and everything on screen may be stale: say so instead of looking normal.
    if (++refreshFails === 3) console.warn("get_state:", e);
    for (const p of document.querySelectorAll(".app-stale")) p.hidden = refreshFails < 3;
    return;
  }
  for (const p of document.querySelectorAll(".app-stale")) p.hidden = true;
  checkMotion();
  for (const p of document.querySelectorAll(".rec-paused")) p.hidden = !state.recording_paused;
  for (const d of state.devices) if (d.message) toast(d.message);
  for (const b of document.querySelectorAll(".layout-btn")) {
    b.setAttribute("aria-checked", String(+b.dataset.n === state.layout));
  }
  renderDevices();
  renderTiles();
}

document.addEventListener("keydown", (e) => {
  // In full screen, Esc leaves full screen first (setupView).
  if (e.key === "Escape" && solo != null && !$("#device-dialog").open && !document.body.classList.contains("fullscreen")) setSolo(null);
});
$("#media-folder").onclick = () => call("open_media_folder");
for (const p of document.querySelectorAll(".rec-paused")) p.onclick = () => call("pause_recording", { paused: false }).then(refresh);

buildLayouts();
setupView();
window.__TAURI__?.app?.getVersion().then((v) => { $("#app-version").textContent = `v${v}`; }).catch(() => {});
setupPtz();
setupDialog();
refresh();
setInterval(refresh, 800);
// Coalesce cameras coming online together. The periodic refresh covers missed events.
let connectionRefresh = null;
window.__TAURI__?.event?.listen("connection-changed", () => {
  connectionRefresh ??= requestAnimationFrame(() => { connectionRefresh = null; refresh(); });
});
$("#rescan").onclick = () => scanLan();
setupSettings();
setupPlayback();
// A clicked motion notification (events.rs) brings the window up; show that camera alone in the live view.
window.__TAURI__?.event?.listen("open-camera", (e) => {
  const d = state.devices.find((x) => x.name === e.payload);
  const tile = d ? state.tiles.slice(0, state.layout).indexOf(d.id) : -1;
  if (PB.on) setView(false);
  if (tile >= 0) setSolo(tile);
});
scanLan(true);
setInterval(() => scanLan(true), 30_000);

// ---------- demo data when opened outside Tauri (design preview only) ----------
function demoInvoke(cmd, args) {
  const demo = demoInvoke.state ||= {
    devices: [
      { id: 1, name: "Front Yard", online: true, status: "Online", battery: 100, charging: false, wifi_dbm: -70, wifi_level: 1, live: "sub", clear: false, recording: true, motion: true, motion_events: 3, audio: true, lens_zoom: true, lens_focus: true },
      { id: 2, name: "Driveway", online: true, status: "Online", battery: 64, charging: true, wifi_dbm: -45, wifi_level: 2, live: "main", clear: true, recording: false },
      { id: 3, name: "Back Gate", online: false, status: "Reconnecting in 4s: connect: Timed out", battery: 12, charging: false, live: null, clear: false, recording: false },
      { id: 4, name: "Garage NVR ch1", online: true, status: "Online", battery: null, charging: false, live: null, clear: false, recording: false },
    ],
    layout: 2, tiles: [1, 2, null, null, ...Array(12).fill(null)], stream_base: "", token: "",
  };
  if (cmd === "get_prefs") return Promise.resolve({ snapshot_dir: "C:\\Users\\you\\Videos\\Reolink-rs", record_dir: "C:\\Users\\you\\Videos\\Reolink-rs", segment_minutes: 30, space_warning_gb: 5, hardware_decode: true, scan_network: true, run_at_startup: false, alarm_beep: true, alarm_volume: 60, notify_motion: false, local_record: "motion", record_schedule: "1".repeat(168) });
  if (cmd === "ptz") {
    const d = demo.devices.find(d => d.id === args.id);
    if (!d?.online) return Promise.reject("camera is offline");
    if (args.dir.startsWith("zoom_") && !d.lens_zoom || args.dir.startsWith("focus_") && !d.lens_focus) return Promise.reject("Lens control unavailable");
    return Promise.resolve();
  }
  if (["ptz_presets", "ptz_preset_go", "ptz_preset_save", "ptz_preset_rename", "ptz_preset_delete"].includes(cmd)) {
    if (!demo.devices.find((d) => d.id === args.id)?.online) return Promise.reject("camera is offline");
    const all = demoInvoke.presets ||= new Map();
    if (!all.has(args.id)) all.set(args.id, [{ id: 1, name: "Home" }]);
    const presets = all.get(args.id);
    if (cmd === "ptz_preset_save") {
      const name = args.name.trim();
      if (!name || new TextEncoder().encode(name).length > 31 || /[\u0000-\u001f\u007f-\u009f]/u.test(name)) return Promise.reject("Enter a preset name of 1-31 UTF-8 bytes without control characters");
      const id = Array.from({ length: 64 }, (_, i) => i).find((id) => !presets.some((p) => p.id === id));
      if (id === undefined) return Promise.reject("All 64 preset slots are occupied");
      presets.push({ id, name });
    }
    if (cmd === "ptz_preset_rename" || cmd === "ptz_preset_delete") {
      const index = presets.findIndex((p) => p.id === args.presetId);
      if (index < 0) return Promise.reject("Preset no longer exists");
      if (cmd === "ptz_preset_delete") presets.splice(index, 1);
      else {
        const name = args.name.trim();
        if (!name || new TextEncoder().encode(name).length > 31 || /[\u0000-\u001f\u007f-\u009f]/u.test(name)) return Promise.reject("Invalid preset name (1-31 UTF-8 bytes)");
        presets[index].name = name;
      }
    }
    if (cmd === "ptz_preset_go" && !presets.some((p) => p.id === args.presetId)) return Promise.reject("Preset no longer exists");
    return Promise.resolve(presets.map((p) => ({ ...p })));
  }
  if (cmd === "camera_pages") return Promise.resolve([{ id: "display", title: "Display" }, { id: "motion", title: "Motion" }, { id: "privacy", title: "Privacy masks" }, { id: "schedules", title: "Schedules" }, { id: "email", title: "Email" }, { id: "smart", title: "Smart detection" }, { id: "users", title: "Users" }]);
  if (["camera_users", "camera_user_add", "camera_user_password", "camera_user_delete"].includes(cmd)) {
    const users = demoInvoke.users ||= [{ name: "admin", admin: true, own: true }, { name: "family", admin: false, own: false }];
    if (cmd === "camera_user_add") { if (users.some((u) => u.name === args.name)) return Promise.reject("User already exists"); users.push({ name: args.name, admin: args.admin, own: false }); }
    if (cmd === "camera_user_delete") { const i = users.findIndex((u) => u.name === args.name); if (i < 0 || users[i].own || users[i].admin) return Promise.reject("Administrator accounts can't be deleted from here"); users.splice(i, 1); }
    if (cmd === "camera_user_password" && users.find((u) => u.name === args.name)?.own) return Promise.reject("This is the account Reolink-rs signs in with");
    return Promise.resolve(users.map((u) => ({ ...u })));
  }
  if (cmd === "sd_recording_start") return Promise.resolve({ key: `${args.start}_${args.end}`, tracks: [], done: true, file: "demo.mp4", error: null });
  if (cmd === "sd_recording_progress") return Promise.resolve({ key: args.key, tracks: [], done: true, file: "demo.mp4", error: null });
  const day = "0".repeat(8) + "1".repeat(12) + "0".repeat(4);
  const rich = {
    motion: [{ key: "md_sens", label: "Sensitivity", kind: "range", value: "40", display: "40", min: 1, max: 50, options: [] },
      { key: "md_zone", label: "Detection area", kind: "zone", value: JSON.stringify({ w: 80, h: 22, cells: "0".repeat(80 * 6) + "1".repeat(80 * 16) }), display: "", options: [] }],
    privacy: [{ key: "masks", label: "Privacy masks", kind: "masks", value: JSON.stringify({ enable: "1", max: 8, rects: [[600, 80, 250, 200]] }), display: "", options: [] }],
    schedules: [{ key: "push_sched", label: "Push notifications", kind: "schedule", value: JSON.stringify({ motion: day.repeat(7), timing: "0".repeat(168) }), display: "", options: [] }],
    email: [{ key: "smtp_host", label: "SMTP server", kind: "text", value: "smtp.example.com", display: "", max_len: 127, options: [] },
      { key: "smtp_pass", label: "Password", kind: "password", value: "", display: "", max_len: 31, options: [] },
      { key: "ip", label: "Static IP", kind: "ipv4", value: "192.168.1.50", display: "", options: [] }],
  };
  if (cmd === "camera_settings" && rich[args.page]) return Promise.resolve({ id: args.page, title: "", fields: rich[args.page] });
  if (cmd === "camera_snapshot") return Promise.reject("demo");
  if (cmd === "camera_settings") return Promise.resolve({ id: args.page, title: "", fields: [
    { key: "osd_name", label: "Camera name on video", kind: "text", value: "Front door", display: "Front door", max_len: 31, options: [] },
    { key: "osd_time_on", label: "Show date and time", kind: "toggle", value: "1", display: "1", options: [] },
    { key: "bright", label: "Brightness", kind: "range", value: "128", display: "128", min: 0, max: 255, options: [] },
    { key: "daynight", label: "Day / night", kind: "choice", value: "color", display: "Always color", options: [{ value: "auto", label: "Auto" }, { value: "color", label: "Always color" }] },
    { key: "model", label: "Model", kind: "info", value: "Argus 4 Pro", display: "Argus 4 Pro", options: [] }] });
  if (cmd === "delete_recordings") {
    demoInvoke.deleted ||= new Set();
    for (const f of args.files) demoInvoke.deleted.add(f.name);
    return Promise.resolve({});
  }
  if (cmd === "list_recordings") {
    // A day of motion clips plus one continuous camera, all named after demo.mp4 next to the page.
    const day = new Date().setHours(0, 0, 0, 0), files = [];
    const name = (cam, t) => { const d = new Date(t), p = (n) => String(n).padStart(2, "0"); return `${cam}_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}.mp4`; };
    for (let h = 6; h < 22; h += 1.7) files.push({ name: name("Front_Yard", day + h * 3600e3), size: 38e6, modified: day + h * 3600e3 + 9 * 60e3 });
    for (let h = 0; h < 12; h += 0.5) files.push({ name: name("Driveway", day + h * 3600e3), size: 410e6, modified: day + (h + 0.5) * 3600e3 });
    return Promise.resolve({ dir: "", files: files.filter(f => !demoInvoke.deleted?.has(f.name)) });
  }
  if (cmd === "motion_events") {
    const day = new Date().setHours(0, 0, 0, 0), ai = [null, "people", null, "vehicle"];
    return Promise.resolve([6.2, 8.9, 11.1, 14.5, 17.3, 19.8].map((h, i) => ({ name: "Front Yard", start: day + h * 3600e3, end: day + h * 3600e3 + 95e3, ai: ai[i % 4] }))
      .concat([{ name: "Driveway", start: day + 7.5 * 3600e3, end: day + 7.5 * 3600e3 + 40e3, ai: "vehicle" }]).filter((e) => e.start >= args.from && e.start < args.to));
  }
  if (cmd === "export_clip") return new Promise((r) => setTimeout(() => r(`C:\\Users\\you\\Videos\\Reolink-rs\\Clips\\${args.name.replace(".mp4", "")}_clip.mp4`), 600));
  if (cmd === "scan_lan") return Promise.resolve([{ uid: "95270000EXAMPLEA", ip: "192.168.1.254", battery: 99, added: false }]);
  if (cmd === "set_layout") demo.layout = args.layout;
  if (cmd === "assign_tile") demo.tiles[args.tile] = args.id;
  if (cmd === "light") demo.devices.find((d) => d.id === args.id).light = args.on;
  if (cmd === "talk_start") return Promise.resolve(16000);
  if (cmd === "swap_tiles") [demo.tiles[args.a], demo.tiles[args.b]] = [demo.tiles[args.b], demo.tiles[args.a]];
  return Promise.resolve(cmd === "get_state" ? structuredClone(demo) : null);
}
