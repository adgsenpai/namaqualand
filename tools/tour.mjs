// node tools/tour.mjs BASE_URL OUTDIR 'name|x,z,yaw,pitch,eye|sky|js' ... : several views, one browser.
import { chromium } from 'playwright-core';
const [url, dir, ...views] = process.argv.slice(2), size = (process.env.SIZE || '1600x900').split('x').map(Number);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, env: { ...process.env, __NV_PRIME_RENDER_OFFLOAD: '1', __GLX_VENDOR_LIBRARY_NAME: 'nvidia', __EGL_VENDOR_LIBRARY_FILENAMES: '/usr/share/glvnd/egl_vendor.d/10_nvidia.json' }, args: ['--use-angle=gl-egl', '--enable-gpu', '--ignore-gpu-blocklist', '--no-sandbox'] });
const p = await b.newPage({ viewport: { width: size[0], height: size[1] } }); let bad; const fail = new Promise((_, n) => { bad = n; }); fail.catch(() => {}); let errors = 0;
p.on('console', m => { if (m.type() === 'error' && errors++ < 4) console.log(m.text().split('\n').filter(l => /ERROR|^>|Type|Error/.test(l)).join('\n').slice(0, 900)); }); p.on('pageerror', e => { console.log('PAGE', e.stack.slice(0, 700)); bad(e); });
await p.goto(url + (url.includes('?') ? '&' : '?') + 'auto&debug'); try { await Promise.race([fail, p.waitForFunction(() => window.NQ || document.getElementById('enter').textContent === 'Could not start', null, { timeout: 40000 })]); } catch (e) { console.log(e.message.slice(0, 200)); await b.close(); process.exit(1); }
await p.waitForTimeout(900); if (errors) { await b.close(); process.exit(1); }
await p.addStyleTag({ content: process.env.CLEAN ? '#hud{display:none}' : '#keys,#gear{display:none}' });
for (const v of views) {
  const [name, at, sky, js] = v.split('|'); await p.evaluate(async ([at, sky, js]) => { const [x, z, yaw, pitch, eye] = at.split(',').map(Number); if (sky) await NQ.sky(sky); NQ.player.place(x, z, yaw, pitch || 0); NQ.player.low = eye < 1; NQ.player.eye = eye || 1.66; if (js) await eval(js); NQ.pipeline.cut(); NQ.frames.length = 0; }, [at, sky, js]);
  await p.waitForTimeout(+(process.env.WAIT || 1700)); console.log(name, await p.evaluate(() => { const s = [...NQ.frames].sort((a, b) => a - b); return document.getElementById('stats').textContent.split('\n').slice(0, 3).join(' | ') + ` | p95 ${s[s.length * .95 | 0]?.toFixed(1)} gpu ${NQ.pipeline.gpu?.toFixed(1)}`; })); await p.screenshot({ path: `${dir}/${name}.jpg`, quality: 92, type: 'jpeg' });
}
await b.close();
