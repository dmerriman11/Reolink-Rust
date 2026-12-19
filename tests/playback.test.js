const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync(require.resolve("../ui/app.js"), "utf8");

async function playback(code = source) {
  const nodes = new Map();
  const el = (tag, className) => ({ tag, className, children: [], options: [], dataset: {}, hidden: false, paused: true, currentTime: 0,
    classList: { toggle() {} }, style: { setProperty() {} }, setAttribute() {}, addEventListener() {},
    append(...items) { this.children.push(...items); }, replaceChildren(...items) { this.children = items; },
    querySelector(sel) { return this.children.find(c => "." + c.className === sel) ?? null; },
    removeAttribute(k) { delete this[k]; }, load() {}, pause() {}, scrollIntoView() {} });
  const $ = (s) => { if (!nodes.has(s)) nodes.set(s, el()); return nodes.get(s); };
  $("#pb-grid").hidden = true;
  const calls = [], messages = [], prompts = [];
  const h = vm.createContext({ $, el, tiles: [], state: { devices: [] }, document: { querySelector: $, querySelectorAll: () => [], addEventListener() {} },
    IntersectionObserver: class { disconnect() {} observe() {} }, window: {}, markerLayout: () => [], filterEvents: () => [],
    toast: (msg) => messages.push(msg), confirm: (msg) => { prompts.push(msg); return h.ok; }, ok: true,
    invoke: async (cmd, args) => {
      if (cmd === "motion_events") return [];
      if (cmd === "list_recordings") return { dir: h.dir, files: h.files };
      assert.equal(cmd, "delete_recordings");
      calls.push(args);
      const failed = await h.remove();
      h.files = h.files.filter(f => failed[f.name] || !args.files.some(x => x.name === f.name));
      return failed;
    }, remove: () => ({}), dir: "C:\\Recordings" });
  const run = (s) => vm.runInContext(s, h);
  run(code.slice(code.indexOf("// ---------- playback (NVR)"), code.indexOf("// ---------- refresh loop")));
  const pb = run("setupZoom = setupTimeline = () => {}; setupPlayback(); PB.on = true; PB");
  const day = run("isoDay(Date.now())");
  h.files = ["Side_08", "Gate_09", "Gate_10", "Gate_11"].map(prefix => ({
    name: prefix.replace("_", "_" + day + "_") + "-00-00.mp4", size: 2e6, modified: 0,
  }));
  await run("loadRecordings()");
  const rows = () => $("#pb-file-list").children.filter(n => n._file);
  const checks = () => rows().map(n => n.children.find(c => c.type === "checkbox"));
  const check = (i) => { const box = checks()[i]; box.checked = !box.checked; box.onchange(); };
  const all = (on) => { $("#pb-all").checked = on; $("#pb-all").onchange(); };
  const del = () => $("#pb-delete").onclick();
  return { $, h, pb, calls, messages, prompts, rows, checks, check, all, del, run };
}

test("switching local clips keeps rows, selection and timeline, and updates both highlights", async () => {
  const { $, rows, check, checks, run, pb } = await playback();
  check(0);
  const before = rows(), tracks = $("#tl-rows").children;
  const segments = tracks.flatMap(row => row.children[1].children).filter(s => s.className.startsWith("tl-seg"));
  for (const i of [1, 2, 0]) {
    await before[i].onclick();
    assert.equal(pb.cur, before[i]._file);
    assert.equal(rows()[0], before[0]);
    assert.equal(checks()[0].checked, true);
    assert.equal($("#tl-rows").children, tracks);
    assert.deepEqual(rows().filter(r => r.className.includes("current")), [before[i]]);
    assert.deepEqual(segments.filter(s => s.className.includes("current")), [segments[i]]);
  }
  run("video.duration = 30; video.play = async () => {}; video.onloadedmetadata()");
  assert.equal(pb.cur.end, pb.cur.start + 30000);
  assert.match(rows()[0].children[1].textContent, /30 s/);
  assert.equal(rows()[0], before[0]);
  assert.equal($("#tl-rows").children, tracks);
  assert.equal(segments[0].style.width, `max(2px, ${30000 / (pb.v1 - pb.v0) * 100}%)`);
  run("PB.mark = [1, 2]; renderPlayback()");
  await rows()[1].onclick();
  assert.equal($("#pb-export").disabled, true);
  assert.ok(!$("#tl-rows").children.some(row => row.children[1].children.some(s => s.className === "tl-mark")));
});

test("SD drains capped reads of a complete track without sleeping or polling again", async () => {
  const { h, run } = await playback();
  const ranges = [], waits = [];
  Object.assign(h, require("../ui/sdfeed.js"), {
    URL: { createObjectURL() { return "blob:mock"; }, revokeObjectURL() {} },
    MediaSource: class {
      readyState = "open";
      addEventListener(_, fn) { fn(); }
      addSourceBuffer() {
        return { addEventListener(k, fn) { this[k] = fn; }, removeEventListener() {}, appendBuffer() { this.updateend(); } };
      }
      endOfStream() { h.ended = true; }
    },
    fetch: async (_, opts) => {
      ranges.push(opts.headers.Range);
      return { ok: true, arrayBuffer: () => new ArrayBuffer(2) };
    },
    setTimeout: (fn, ms) => { waits.push(ms); fn(); },
    invoke: async () => { throw Error("unnecessary poll"); },
  });
  await run('feedSd(PB.cur, {done:true, tracks:[{path:"stream", bytes:6}]})');
  assert.deepEqual(waits, []);
  assert.deepEqual(ranges, ["bytes=0-5", "bytes=2-5", "bytes=4-5"]);
  assert.equal(h.ended, true);
});

test("duration corrections remove a segment ending before the zoom window", async () => {
  const { $, pb, run } = await playback();
  run("setViewWindow(PB.cur.start + 500, MIN); renderTimeline()");
  const segments = () => $("#tl-rows").children.flatMap(row => row.children[1].children).filter(s => s.className.startsWith("tl-seg"));
  assert.equal(segments().length, 1);
  run("video.duration = 0.25; video.onloadedmetadata()");
  assert.equal(segments().length, 0);
  assert.equal(pb.cur.end, pb.cur.start + 250);
});

test("replacing an SD clip during startup cancels its next progress request", async () => {
  const { h, pb, run } = await playback();
  const waits = [], calls = [];
  pb.source = "sd";
  Object.assign(h, require("../ui/sdfeed.js"), {
    setTimeout(fn, ms) { waits.push(ms); pb.generation++; fn(); },
    async invoke(cmd) { calls.push(cmd); return { key: "clip", tracks: [], done: false }; },
  });
  await run('openFile({ ...PB.cur, sd:true, sdId:1 }, 0, true)');
  assert.deepEqual(waits, [50]);
  assert.deepEqual(calls, ["sd_recording_start"]);
});

test("Clips select all is scoped to the camera and day, cancellable and independent of playback", async () => {
  const { $, h, pb, check, checks, all, del, calls, prompts, run } = await playback();
  assert.equal($("#pb-delete").disabled, true);
  await del();
  assert.equal(prompts.length, 0);
  check(0);
  assert.equal($("#pb-all").indeterminate, true);
  assert.equal(pb.cur.name, h.files[3].name);
  run("renderPlayback()");
  assert.equal(checks()[0].checked, true);
  all(true);
  h.ok = false;
  await del();
  assert.match(prompts[0], /3 recordings.*Gate/);
  assert.equal(calls.length, 0);
  assert.ok(pb.cur);
  h.ok = true;
  all(false);
  assert.equal($("#pb-delete").disabled, true);
  all(true);
  const strip = { source: "local", dir: h.dir, files: [...h.files] };
  h.tiles.push({ reel: strip }, { reel: { source: "sd", files: [...h.files] } });
  await del();
  assert.equal(calls.length, 1);
  assert.equal(strip.files.length, 1);
  assert.equal(h.tiles[1].reel.files.length, 4);
  assert.equal(calls[0].dir, h.dir);
  assert.equal(calls[0].files.length, 3);
  assert.equal(h.files.length, 1);
  assert.match(h.files[0].name, /^Side/);
  assert.equal(pb.cur, null);
  assert.equal($("#pb-video").src, undefined);
  assert.equal($("#pb-delete").disabled, true);
});

test("a partial failure leaves failed clips selected for retry and preserves an unrelated player", async () => {
  const { h, check, checks, del, pb, calls, messages } = await playback();
  const current = pb.cur;
  check(0); check(1);
  let finish;
  h.remove = () => new Promise(resolve => { finish = resolve; });
  const pending = del();
  await del();
  assert.equal(calls.length, 1);
  finish({ [h.files[2].name]: "file busy" });
  await pending;
  assert.equal(pb.cur, current);
  assert.equal(checks().length, 2);
  assert.equal(checks()[0].checked, true);
  assert.match(messages.at(-1), /file busy/);
  h.remove = () => ({});
  await del();
  assert.equal(calls[1].files.length, 1);
});

test("selection never carries into another day, camera, folder, Events or SD", async () => {
  const { $, h, pb, all, del, calls, run } = await playback();
  for (const change of ['PB.cam = "Side"; renderPlayback()', 'setDay(addDays(PB.day, -1)); renderPlayback()', 'setTab("events")']) {
    all(true);
    run(change);
    run('PB.cam = "Gate"; setDay(dayOf(Date.now())); setTab("files")');
    assert.equal($("#pb-delete").disabled, true);
  }
  all(true);
  h.dir = "/other/folder";
  await run("loadRecordings()");
  assert.equal($("#pb-delete").disabled, true);
  all(true);
  pb.source = "sd";
  run("resetPlaybackSource()");
  assert.equal($("#pb-batch").hidden, true);
  await del();
  assert.equal(calls.length, 0);
});

test("a rejected single deletion restores the player and reports the error", async () => {
  const { $, h, pb, rows, messages } = await playback();
  const current = pb.cur;
  pb.mark = [1, 5];
  h.remove = () => { throw new Error("folder changed"); };
  const button = rows().at(-1).children.find(c => c.className === "device-menu").children.at(-1);
  await button.onclick({ stopPropagation() {} });
  assert.equal(pb.cur, current);
  assert.deepEqual(pb.mark, [1, 5]);
  assert.ok($("#pb-video").src);
  assert.match(messages.at(-1), /folder changed/);
});

test("refresh drops changed selections and select all skips the recording camera's latest clip", async () => {
  const { h, check, run, $, all, del, calls } = await playback();
  check(0);
  h.files[1].modified++;
  h.state.devices.push({ name: "Gate", recording: true });
  await run("loadRecordings()");
  assert.equal($("#pb-delete").disabled, true);
  all(true);
  await del();
  assert.equal(calls[0].files.length, 2);
  assert.match(h.files.at(-1).name, /11-00-00/);
});

test("demo deletion persists across listing refreshes without touching disk", async () => {
  const demo = vm.runInNewContext(source.slice(source.indexOf("function demoInvoke(")) + "\ndemoInvoke");
  const { files } = await demo("list_recordings");
  await demo("delete_recordings", { files: files.slice(0, 2) });
  assert.equal((await demo("list_recordings")).files.length, files.length - 2);
});

test("list and grid share a thumbnail request, including cards queued before it completes", async () => {
  const { h, pb, run } = await playback();
  const previews = [{}, {}, {}];
  let requests = 0;
  h.invoke = async () => { requests++; return null; };
  h.cards = previews.map(box => ({ _file: pb.cur, isConnected: true, querySelector: () => box }));
  run("thumbQueue.push(...cards); pumpThumbs()");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests, 1);
  assert.ok(previews.every(box => box.textContent === "No preview"));
});

test("a recording that stops without growing becomes selectable on refresh", async () => {
  const { h, run, checks } = await playback();
  h.state.devices.push({ name: "Gate", recording: true });
  run("renderPlayback()");
  assert.equal(checks().at(-1).disabled, true);
  h.state.devices[0].recording = false;
  await run("loadRecordings()");
  assert.equal(checks().at(-1).disabled, false);
});

test("after deleting the last clip of a camera the other camera's clips are reachable", async () => {
  const { pb, all, del, rows } = await playback();
  all(true);
  await del();
  assert.equal(pb.cam, "Side");
  assert.equal(rows().length, 1);
});

test("select all excludes adjacent days and warns for recordings that cross midnight", async () => {
  const { h, pb, run, rows, all, del, prompts } = await playback();
  const yesterday = run("isoDay(addDays(PB.day, -1))");
  h.files.push({ name: "Gate_" + yesterday + "_23-58-00.mp4", size: 5e6, modified: pb.day + 1000 });
  h.files.push({ name: "Gate_" + yesterday + "_23-57-00.mp4", size: 5e6, modified: pb.day });
  await run("loadRecordings()");
  assert.equal(rows().length, 4);
  all(true);
  await del();
  assert.match(prompts[0], /midnight/);
  assert.ok(h.files.some(f => f.modified === pb.day));
});
