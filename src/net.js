// Downloads that hang or fail are tried again, so one lost file cannot stop the scene from starting.
const plain = window.fetch.bind(window), IDLE = 9000, TRIES = 4;
async function once(input, init) {
  const stop = new AbortController(); let timer; const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(new Error('download stalled')), IDLE); };
  try {
    alive(); const r = await plain(input instanceof Request ? input.clone() : input, { ...init, signal: stop.signal }); if (r.status >= 500 || r.status === 429) throw new Error('HTTP ' + r.status); if (!r.ok || !r.body) return r;
    const parts = [], reader = r.body.getReader(); for (;;) { alive(); const { done, value } = await reader.read(); if (done) break; parts.push(value); }
    return new Response(new Blob(parts, { type: r.headers.get('content-type') || '' }), { status: r.status, headers: { 'content-type': r.headers.get('content-type') || '' } });
  } finally { clearTimeout(timer); }
}
window.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input, location.href); if (url.origin !== location.origin || (init?.method || input.method || 'GET') !== 'GET') return plain(input, init);
  for (let i = 1; ; i++) try { return await once(input, init); } catch (e) { if (i === TRIES) throw e; console.info(`Trying ${url.pathname.split('/').pop()} again: ${e.message}`); await new Promise(r => setTimeout(r, 400 * i)); }
};
