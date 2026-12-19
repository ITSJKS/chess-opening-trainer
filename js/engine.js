/* Stockfish 19 (lite, GPLv3) in a Web Worker, behind a small job queue.
   A "live" job is replaced by the next one; other jobs run in order. */
const Engine = {
  worker: null, ready: null, failed: null, cur: null, queue: [],

  start() {
    return this.ready ??= this.load().catch(e => { this.failed = e; throw e; });
  },

  async load() {
    const dir = new URL('engine/', document.baseURI).href, name = 'stockfish-19-lite-single';
    const [js, wasm] = await Promise.all([name + '.js', name + '.wasm'].map(async f => {
      const r = await fetch(dir + f);
      if (!r.ok) throw new Error(f + ': ' + r.status);
      return f.endsWith('.js') ? r.text() : r.arrayBuffer();
    }));
    const url = (d, type) => URL.createObjectURL(new Blob([d], {type}));
    this.worker = new Worker(url(js, 'text/javascript') + '#' + encodeURIComponent(url(wasm, 'application/wasm')));
    await new Promise((ok, no) => {
      const t = setTimeout(() => no(new Error('engine did not start')), 30000);
      this.worker.onerror = e => { clearTimeout(t); no(new Error(e.message || 'engine failed')); };
      this.worker.onmessage = e => { if (String(e.data).startsWith('uciok')) { clearTimeout(t); ok(); } };
      this.worker.postMessage('uci');
    });
    this.worker.onerror = null;
    this.worker.onmessage = e => this.line(String(e.data));
    this.worker.postMessage('setoption name Hash value 32');
  },

  /* job: {fen, nodes | time, multipv, level, live, onInfo}. Resolves {lines:[{e, cp, depth, pv}], best} or null if replaced. */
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
    j.lines = []; j.side = j.fen.split(' ')[1] === 'w' ? 1 : -1;
    w.postMessage('setoption name MultiPV value ' + (j.multipv || 1));
    w.postMessage('setoption name Skill Level value ' + (j.level ?? 20));
    w.postMessage('position fen ' + j.fen);
    w.postMessage('go ' + (j.time ? 'movetime ' + j.time : 'nodes ' + (j.nodes || 100000)));
  },

  line(t) {
    const j = this.cur; if (!j) return;
    if (t.startsWith('bestmove')) {
      this.cur = null;
      const b = t.split(' ')[1];
      j.res(j.dead ? null : {lines: j.lines.filter(Boolean), best: b === '(none)' ? null : b});
      return this.pump();
    }
    const m = /^info depth (\d+) .*?multipv (\d+) score (cp|mate) (-?\d+)(?! (?:lower|upper)bound).*? pv (.+)$/.exec(t);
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
