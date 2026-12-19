"""Optional UI benchmark. Run python tests/playback_bench.py [baseline-ref] from the repo root.
Requires Python Playwright, Edge and ffmpeg. All requests use in-memory fixtures.
"""
import statistics
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


def sample(fmt, frames):
    args = ["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=15",
            "-frames:v", str(frames), "-c:v", "libx264", "-preset", "ultrafast", "-tune", "zerolatency"]
    if fmt == "mp4":
        args += ["-movflags", "frag_keyframe+empty_moov+default_base_moof"]
    return subprocess.check_output(args + ["-f", fmt, "pipe:1"])


mp4 = sample("mp4", 30)
key = sample("h264", 1)
raw = b"\x01" + len(key).to_bytes(4, "big") + bytes(4) + key
assets = {"/" + f.name: f.read_bytes() for f in Path("ui").iterdir() if f.suffix in {".js", ".html", ".css"}}


def measure(browser, ref, count):
    js = assets["/app.js"] if not ref else subprocess.check_output(["git", "show", ref + ":ui/app.js"])
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    def route(r):
        path = urlsplit(r.request.url).path
        if path == "/frame":
            r.fulfill(body=raw, content_type="application/octet-stream")
        elif path.endswith(".mp4"):
            r.fulfill(body=mp4, content_type="video/mp4")
        elif path in assets:
            mime = {".html": "text/html", ".css": "text/css", ".js": "text/javascript"}[Path(path).suffix]
            r.fulfill(body=js if path == "/app.js" else assets[path], content_type=mime)
        else:
            r.fulfill(status=404)

    page.route("**/*", route)
    page.goto("https://reolink.test/index.html")
    live = page.evaluate("""async () => {
      const canvas = document.createElement('canvas'), start = performance.now();
      let player;
      const time = await new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(Error('no keyframe')), 4000);
        player = rawPlayer(canvas, '/frame', () => {
          clearTimeout(t);
          if (canvas.width !== 640 || canvas.height !== 360) reject(Error('bad video size'));
          resolve(performance.now() - start);
        }, () => reject(Error('decoder failed')), () => {});
      });
      player.stop();
      return time;
    }""")
    page.evaluate("""async count => {
      setView(true);
      clearInterval(PB.timer);
      await new Promise(r => setTimeout(r, 0));
      const day = dayOf(Date.now());
      const files = Array.from({length:count}, (_,i) => {
        const start = day + i * 60000;
        return {name:'Test_'+isoDay(start)+'_'+hms(start).replaceAll(':','-')+'.mp4',
                start, cam:'Test', end:start+2500, size:99999, modified:start+2500};
      });
      Object.assign(PB, { files, cam:'Test', cams:['Test'], byCam:new Map([['Test',files]]),
                 days:new Map([[day,count]]), cur:null, events:[], day, opened:true });
      video.muted = true;
      video.removeAttribute('src'); video.load();
      renderPlayback();
      await new Promise(requestAnimationFrame);
    }""", count)
    samples = page.evaluate("""async () => {
      const results = [];
      for (let i=0; i<14; i++) {
        const f=PB.files[i];
        // Give each file a distinct URL, just like the native asset protocol.
        f.src = '/'+f.name;
        const row = document.querySelectorAll('.pb-file')[i];
        if (row._file !== f) throw Error('wrong row');
        const start=performance.now();
        row.click();
        const cpu=performance.now()-start;
        await new Promise((resolve, reject) => {
          const t=setTimeout(()=>reject(Error('no playback frame: '+video.error?.message)),4000);
          video.requestVideoFrameCallback(()=>{ clearTimeout(t); resolve(); });
        });
        const total=performance.now()-start;
        if (PB.cur!==f || document.querySelector('.pb-file.current')?._file!==f ||
            document.querySelectorAll('.tl-seg.current').length!==1 || video.videoWidth!==640 ||
            Math.abs(video.duration-2)>0.01) throw Error('playback state mismatch');
        if(i>=3) results.push([cpu,total]);
      }
      return results;
    }""")
    assert not errors, errors
    print(ref or "working", count, "keyframe ms", round(live, 2),
          "click handler / first frame median ms", [round(statistics.median(col), 2) for col in zip(*samples)], flush=True)
    page.close()


with sync_playwright() as runtime:
    browser = runtime.chromium.launch(channel="msedge", headless=True)
    print("Edge", browser.version)
    for count in (288, 1440):
        for ref in [*sys.argv[1:], None]:
            measure(browser, ref, count)
    browser.close()
