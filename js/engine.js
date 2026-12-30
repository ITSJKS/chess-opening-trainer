/* Stockfish 19 (GPLv3) in a Web Worker, behind a small job queue.
   A "live" job is replaced by the next one; other jobs run in order. */
const Engine = {
  worker: null, ready: null, cur: null, queue: [], tier: null, threads: 1, cores: 1, spare: 0, onLoad: null,

  /* live: positions searched while you look at a move. review: positions per move when a whole game is graded. */
  TIERS: {
    standard: {name: 'Standard', note: 'One core and a small network. Works everywhere.', live: 2e6, review: 2e5},
    strong: {name: 'Strong', note: 'The same network on all your processor cores, so it looks deeper in the same time.', live: 3e7, review: 1.2e6, cores: true},
    max: {name: 'Maximum', note: 'The full network top engines use. A 94 MB download from unpkg.com, once per browser.', live: 2e7, review: 1.2e6, cores: true}
  },
  FULL: {url: 'https://unpkg.com/stockfish@19.0.1/bin/stockfish-19.wasm', size: 99076105, sha: 'a599d78d72e0722d8895be84aca8b492d12e8bba3cdfcbcbc4a64017888c6667'},

  can(t) { return !this.TIERS[t].cores || !!self.crossOriginIsolated; },
  wanted() { const t = Store.s.tier || 'strong'; return this.can(t) ? t : 'standard'; },
  get spec() { return this.TIERS[this.tier || this.wanted()]; },

  start() {
    return this.ready ??= (async () => {
      const t = this.wanted();
      try { await this.load(t); }
      catch (e) { if (t === 'standard') throw e; console.warn('Stockfish ' + t + ' did not start, using Standard', e); this.worker?.terminate(); await this.load('standard'); }
      this.onLoad?.(null);
    })();
  },

  /* another engine beside this one, with its own queue and a fixed number of cores */
  twin(tier, cores) { return Object.assign(Object.create(this), {worker: null, ready: null, cur: null, queue: [], tier: null, threads: 1, cores: 1, spare: 0, onLoad: null, limit: cores, wanted: () => tier}); },
  stop() { this.worker?.terminate(); for (const j of [this.cur, ...this.queue]) j?.res(null); Object.assign(this, {worker: null, ready: null, cur: null, queue: [], tier: null}); },

  /* switch strength: drop everything that is running and start the other engine */
  async use(t) {
    Store.s.tier = t; Store.save();
    this.stop(); return this.start();
  },

  async load(t) {
    const dir = new URL('engine/', document.baseURI).href, blob = (d, type) => URL.createObjectURL(new Blob([d], {type}));
    if (t === 'strong') this.worker = new Worker(dir + 'stockfish-19-lite.js');
    else if (t === 'max') this.worker = new Worker(dir + 'stockfish-19.js#' + encodeURIComponent(blob(await this.full(), 'application/wasm')));
    else {
      const [js, wasm] = await Promise.all(['js', 'wasm'].map(async x => {
        const r = await fetch(`${dir}stockfish-19-lite-single.${x}`); if (!r.ok) throw new Error(x + ': ' + r.status);
        return x === 'js' ? r.text() : r.arrayBuffer();
      }));
      this.worker = new Worker(blob(js, 'text/javascript') + '#' + encodeURIComponent(blob(wasm, 'application/wasm')));
    }
    const w = this.worker, until = (cmd, word) => new Promise((ok, no) => {
      const timer = setTimeout(() => no(new Error('engine did not start')), 40000);
      w.onerror = e => { clearTimeout(timer); no(new Error(e.message || 'engine failed')); };
      w.onmessage = e => { if (String(e.data).startsWith(word)) { clearTimeout(timer); ok(); } };
      w.postMessage(cmd);
    });
    await until('uci', 'uciok');
    this.cores = this.threads = this.TIERS[t].cores ? this.limit || Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 2)) : 1;
    if (this.threads > 1) w.postMessage('setoption name Threads value ' + this.threads);
    w.postMessage('setoption name Hash value ' + (this.TIERS[t].cores ? 128 : 32));
    await until('isready', 'readyok');
    w.onerror = () => this.stop(); w.onmessage = e => this.line(String(e.data)); this.tier = t;
  },

  /* the full network: kept in this browser after the first download, and checked against its known fingerprint */
  async full() {
    const F = this.FULL, store = await caches.open('stockfish-19-full').catch(() => null), hit = await store?.match(F.url);
    if (hit) return hit.arrayBuffer();
    const r = await fetch(F.url); if (!r.ok) throw new Error('download: ' + r.status);
    const buf = new Uint8Array(F.size), rd = r.body.getReader(); let n = 0;
    for (;;) { const {done, value} = await rd.read(); if (done) break; if (n + value.length > F.size) throw new Error('download: wrong size'); buf.set(value, n); n += value.length; this.onLoad?.(n / F.size); }
    const sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map(b => b.toString(16).padStart(2, '0')).join('');
    if (n !== F.size || sum !== F.sha) throw new Error('download: the file is not the expected one');
    await store?.put(F.url, new Response(buf, {headers: {'content-type': 'application/wasm'}})).catch(() => {});
    return buf;
  },

  /* job: {fen, nodes | time, multipv, level, live, fresh (forget earlier positions), onInfo}. Resolves {lines:[{e, cp, depth, pv}], best} or null if replaced. */
  async ask(job) {
    await this.start();
    return new Promise(res => {
      job.res = res;
      if (job.live) {
        this.queue = this.queue.filter(j => !j.live || (j.res(null), false));
        if (this.cur?.live) { this.cur.dead = true; this.worker.postMessage('stop'); }
      }
      this.queue.push(job); this.pump();
    });
  },

  cancelLive() {
    this.queue = this.queue.filter(j => !j.live || (j.res(null), false));
    if (this.cur?.live) { this.cur.dead = true; this.worker.postMessage('stop'); }
  },

  pump() {
    if (this.cur || !this.queue.length) return;
    const j = this.cur = this.queue.shift(), w = this.worker;
    const th = Math.max(1, this.cores - this.spare); if (th !== this.threads) { this.threads = th; w.postMessage('setoption name Threads value ' + th); } // leave cores to the background review
    if (j.fresh) w.postMessage('ucinewgame');
    j.lines = []; j.side = j.fen.split(' ')[1] === 'w' ? 1 : -1;
    w.postMessage('setoption name MultiPV value ' + (j.multipv || 1));
    w.postMessage('setoption name Skill Level value ' + (j.level ?? 20));
    w.postMessage('position fen ' + j.fen);
    w.postMessage('go ' + (j.time ? 'movetime ' + j.time : 'nodes ' + (j.nodes || 100000) + (j.max ? ' movetime ' + j.max : '')));
  },

  line(t) {
    const j = this.cur; if (!j) return;
    if (t.startsWith('bestmove')) {
      this.cur = null;
      const b = t.split(' ')[1];
      j.res(j.dead ? null : {lines: j.lines.filter(Boolean), best: b === '(none)' ? null : b});
      return this.pump();
    }
    const m = /^info depth (\d+) .*?multipv (\d+) score (cp|mate) (-?\d+)\b(?! (?:lower|upper)bound).*? pv (.+)$/.exec(t);
    if (!m) return;
    const v = +m[4] * j.side;
    j.lines[m[2] - 1] = {depth: +m[1], e: m[3] === 'mate' ? '#' + v : v, pv: m[5].trim().split(' ')};
    if (j.onInfo && !j.dead) j.onInfo(j.lines.filter(Boolean));
  }
};

/* turn a list of UCI moves into SAN from a position */
function sanLine(fen, pv, n = 8) {
  const g = new Chess(fen), out = [];
  for (const u of pv.slice(0, n)) {
    const num = g.fen().split(' ')[5], w = g.turn() === 'w', m = g.move(uciMove(u));
    if (!m) break;
    out.push((w ? num + '. ' : out.length ? '' : num + '… ') + m.san);
  }
  return out.join(' ');
}
