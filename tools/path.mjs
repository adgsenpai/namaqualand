// Is the path clear? Measures every large object against its centre line. node tools/path.mjs URL
import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, env: { ...process.env, __NV_PRIME_RENDER_OFFLOAD: '1', __GLX_VENDOR_LIBRARY_NAME: 'nvidia', __EGL_VENDOR_LIBRARY_FILENAMES: '/usr/share/glvnd/egl_vendor.d/10_nvidia.json' }, args: ['--use-angle=gl-egl', '--enable-gpu', '--ignore-gpu-blocklist', '--no-sandbox'] }), p = await b.newPage();
await p.goto(process.argv[2] + '?auto'); await p.waitForFunction(() => window.NQ?.list, null, { timeout: 40000 });
const r = await p.evaluate(async () => {
  const { track } = await import('/src/world.js'), line = []; for (let z = -150; z <= 150; z += .25) line.push([track(z), z]);
  const wide = k => /boulder_0/.test(k) ? 1 : /boulders_01|trunk/.test(k) ? 1.2 : /quiver_tree|searsia|didelta|othonna|rooibos/.test(k) ? .4 : 0, bad = []; let n = 0;
  for (const k in NQ.list) if (wide(k)) for (const [x, , z, s] of NQ.list[k]) { if (Math.abs(z) > 150) continue; n++; let d = 1e9; for (const [a, c] of line) d = Math.min(d, Math.hypot(a - x, c - z)); if (d < 1.2 + wide(k) * s) bad.push(`${k} at ${x.toFixed(1)},${z.toFixed(1)} size ${s.toFixed(2)} is ${d.toFixed(1)} m from the centre`); }
  return { n, bad };
});
console.log(`${r.bad.length ? 'FAIL' : 'ok  '} path is clear of ${r.n} large objects`); r.bad.forEach(x => console.log('  ' + x)); await b.close(); process.exit(r.bad.length ? 1 : 0);
