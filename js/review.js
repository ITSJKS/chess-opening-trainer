/* Analysis view: your games with graded moves, a free board, live engine lines, and play against the engine. */
const Review = {
  index: null, months: {}, done: {}, G: null, opening: null, i: 0, side: [], flip: false, live: null, retry: null, vs: null, token: 0,

  async init() {
    [this.index, Perf.M] = await Promise.all(['games', 'levels'].map(async f => (await fetch(`data/${f}.json`)).json())); this.rows = new Map(this.index.games.map(g => [g.id, g]));
    this.loadAdded();
    try { for (const k of Object.keys(localStorage)) if (k.startsWith('review-')) { const id = k.slice(7), row = this.rows.get(id), d = this.saved(id); if (!d) { this.stale.add(id); localStorage.removeItem(k); } else if (row) this.credits(row, d); } } catch (e) { /* storage blocked */ }
    this.board = new Board($('r-board'), m => this.played(m));
    const on = (id, f) => { $(id).onclick = f; };
    on('r-first', () => this.go(0)); on('r-prev', () => this.back()); on('r-nextm', () => this.forward()); on('r-last', () => this.go(this.G.moves.length));
    on('r-flip', () => { this.flip = !this.flip; this.draw(); });
    on('r-err', () => this.nextError()); on('r-retry', () => this.startRetry()); on('r-full', () => this.analyseAll()); on('r-newer', () => this.beside(-1)); on('r-older', () => this.beside(1));
    const close = () => { $('import').close(); App.go('board'); };
    on('r-new', () => { this.empty(); close(); }); on('r-load', () => { if (this.loadText($('r-text').value)) close(); }); on('r-check', () => this.checkNew());
    on('r-vs', () => this.toggleVs());
    $('r-engine').checked = Store.s.engine !== false;
    $('r-engine').onchange = e => { Store.s.engine = e.target.checked; Store.save(); this.analyse(); };
    $('r-moves').onclick = e => { const b = e.target.closest('[data-i]'); if (b) this.go(+b.dataset.i); };
    $('r-lines').onclick = e => { const b = e.target.closest('[data-u]'); if (b) this.played(uciMove(b.dataset.u)); };
    $('r-graph').onclick = e => { const r = $('r-graph').getBoundingClientRect(); this.go(Math.round((e.clientX - r.left) / r.width * (this.G.evals.length - 1))); };
  },
  row(id) { return this.rows.get(id); },
  empty() { this.opening = 'board'; this.setUp({moves: [], evals: [], best: [], clocks: []}, 0); },
  beside(d) { const g = this.G?.row?.id && Games.beside(this.G.row.id, d); if (g) App.go('game/' + g.id); },
  leave() { this.token++; this.vs = null; Engine.cancelLive(); },

  /* ---- loading ---- */
  async openGame(id, ply) {
    const row = this.index.games.find(g => g.id === id); if (!row) return;
    const want = this.opening = id;
    if (this.G?.row?.id === id) { this.go(ply ?? this.i); return; }
    if (row.raw) {
      const d = this.saved(id), g = {...row.raw, moves: [...row.raw.moves], ...(d ? {evals: d.e, best: d.b, depth: d.d} : {}), ...(row.x ? {bril: this.shine(row)} : {}), lv: row.lv};
      this.setUp(g, ply ?? (d ? this.firstKey(g, row) : 0), row); return;
    }
    let m;
    try { m = this.months[row.month] ??= await (await fetch(`data/games-${row.month}.json`)).json(); }
    catch (e) { this.opening = null; $('r-msg').textContent = 'This game did not load. Choose it again to retry.'; return; }
    if (this.opening !== want) return; // another game was chosen meanwhile
    const d = m.find(g => g.id === id), moves = d.m.split(' '), best = d.b.split(' ').map((b, i) => b === '.' ? moves[i] : b);
    const g = {moves, best, evals: [...d.e], clocks: d.c, bril: new Set(d.x || []), depth: row.dp || 0, lv: d.r}, own = this.saved(id);
    if (own && own.e.length === g.evals.length) Object.assign(g, {evals: own.e, best: own.b, depth: own.d});
    this.setUp(g, ply ?? this.firstKey(g, row), row);
  },

  /* the plies of your brilliant moves in a game you added */
  shine: row => new Set(row.x.filter(p => p.san).map(p => p.ply)),

  /* open a game at your brilliant move if there is one, else at your first big mistake */
  firstKey(g, row) {
    const gr = gradeGame(g), s = row.color === 'w' ? 0 : 1, at = f => gr.findIndex((x, k) => x && k % 2 === s && f(x.k)) + 1;
    return at(k => k === 'brilliant') || at(k => BAD.has(k));
  },

  setUp(g, ply, row) {
    this.token++; this.retry = null; this.vs = null; this.side = [];
    const b = new Chess(g.start); g.fens = [b.fen()]; g.sans = [];
    for (const [k, u] of g.moves.entries()) { const m = b.move(uciMove(u)); if (!m) { g.moves.length = k; break; } g.sans.push(m.san); g.fens.push(b.fen()); }
    g.row = row; this.G = g; this.flip = row ? row.color === 'b' : this.flip;
    this.prep(); this.grade(); this.i = Math.min(ply, g.moves.length);
    this.renderGame(); this.refresh();
  },

  fromMoves(sans, flip) {
    const b = new Chess(), moves = sans.map(s => { const m = b.move(s); return m.from + m.to + (m.promotion || ''); });
    this.opening = 'line'; this.setUp({moves, evals: [], best: [], clocks: []}, moves.length); this.flip = flip; App.go('board');
  },

  loadText(t) {
    t = t.trim(); const say = m => { $('r-loadmsg').textContent = m; };
    if (!t) return say('Paste a game (PGN) or a position (FEN) first.');
    if (/^[1-8a-zA-Z]+(\/[1-8a-zA-Z]+){7}\s+[wb]\b/.test(t)) {
      const f = t.split(/\s+/), fen = [...f, ...['w', '-', '-', '0', '1'].slice(f.length - 1)].slice(0, 6).join(' '), v = new Chess().validate_fen(fen);
      if (!v.valid) return say('That position is not valid: ' + v.error);
      this.setUp({start: fen, moves: [], evals: [], best: [], clocks: []}, 0); say('Position loaded.'); return true;
    }
    const g = this.parsePgn(t); if (!g) return say("Couldn't read any moves in that text.");
    this.setUp(g.raw, 0, g.color ? g : null); App.tab('review', 'engine'); return true;
  },

  parsePgn(t) {
    const tag = k => (new RegExp(`\\[${k} "([^"]*)"`).exec(t) || [])[1] || '', clocks = [];
    const body = t.replace(/^\s*\[[^\]]*\]\s*$/gm, '').replace(/\{[^}]*\}/g, c => { const m = /%clk (\d+):(\d+):([\d.]+)/.exec(c); if (m) clocks.push(+m[1] * 3600 + +m[2] * 60 + +m[3]); return ' '; })
      .replace(/\([^()]*\)/g, ' ').replace(/\$\d+/g, ' ').replace(/\d+\.+/g, ' ');
    const start = tag('FEN') || undefined, b = new Chess(start), moves = [];
    for (const s of body.split(/\s+/)) { if (!s || /^(1-0|0-1|1\/2-1\/2|\*)$/.test(s)) continue; const m = b.move(s, {sloppy: true}); if (!m) break; moves.push(m.from + m.to + (m.promotion || '')); }
    if (!moves.length) return null;
    const me = this.index.user.toLowerCase(), w = tag('White'), bl = tag('Black');
    const color = w.toLowerCase() === me ? 'w' : bl.toLowerCase() === me ? 'b' : null;
    const [base, inc] = tag('TimeControl').split('+').map(Number), len = base + 40 * (inc || 0), tc = len ? len < 180 ? 'bullet' : len < 600 ? 'blitz' : 'rapid' : undefined;
    const r = tag('Result'), res = r === '1/2-1/2' ? .5 : r === (color === 'b' ? '0-1' : '1-0') ? 1 : 0;
    return {raw: {start, moves, evals: [], best: [], clocks}, tc, color, opp: color === 'w' ? bl : w, my: +tag(color === 'w' ? 'WhiteElo' : 'BlackElo') || '', op: +tag(color === 'w' ? 'BlackElo' : 'WhiteElo') || '', res};
  },

  /* ---- games you add here: kept in this browser ---- */
  loadAdded() {
    let a = []; try { a = JSON.parse(localStorage.getItem('games-added') || '[]'); } catch (e) { /* storage blocked */ }
    const own = a.filter(g => !this.rows.has(g.id)); // the rest are part of the site by now
    for (const {m, c, ...g} of own) this.addRow({...g, raw: {moves: m.split(' '), clocks: c, evals: [], best: []}});
    this.index.games.sort((x, y) => y.end - x.end); if (own.length < a.length) this.saveAdded();
  },
  addRow(row) { Perf.mark(row); this.index.games.push(row); this.rows.set(row.id, row); },
  saveAdded() {
    const a = this.index.games.filter(g => g.raw).map(({id, end, color, tc, my, op, opp, res, eco, n, end_by, raw}) => ({id, end, color, tc, my, op, opp, res, eco, n, end_by, m: raw.moves.join(' '), c: raw.clocks}));
    try { localStorage.setItem('games-added', JSON.stringify(a)); return true; } catch (e) { return false; }
  },

  /* Chess.com releases finished games late: when you last played, if that is after your newest game here */
  async waiting(get) {
    try { const s = await get('https://api.chess.com/pub/player/' + encodeURIComponent(this.index.user) + '/stats'), t = Math.max(...['chess_bullet', 'chess_blitz', 'chess_rapid'].map(k => s[k]?.last?.date || 0)); return t > this.index.games[0].end + 120 ? new Date(t * 1000).toLocaleTimeString('en', {hour: 'numeric', minute: '2-digit'}) : null; }
    catch (e) { return null; }
  },
  /* new games straight from Chess.com: only possible where the page may reach the internet */
  async checkNew() {
    const say = m => { $('r-loadmsg').textContent = m; }; say('Checking Chess.com…'); $('r-check').disabled = true;
    try {
      const get = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u + ': ' + r.status); return r.json(); };
      const all = (await get('https://api.chess.com/pub/player/' + encodeURIComponent(this.index.user) + '/games/archives')).archives, d = new Date((this.index.games[0]?.end || 0) * 1000 - 864e5), from = d.getUTCFullYear() + '/' + String(d.getUTCMonth() + 1).padStart(2, '0');
      const ids = [];
      for (const u of all.filter(u => u.slice(-7) >= from)) for (const g of (await get(u)).games) { // every month since your newest game
        const id = g.url.split('/').pop(); if (this.rows.has(id) || g.rules !== 'chess' || !g.pgn || g.white.result === 'aborted') continue; // an aborted game has no result
        const p = this.parsePgn(g.pgn); if (!p || !p.color || p.raw.start) continue; const [me, op] = p.color === 'w' ? [g.white, g.black] : [g.black, g.white];
        this.addRow({id, end: g.end_time, color: p.color, tc: g.time_class, my: p.my, op: p.op, opp: p.opp, res: p.res, eco: (g.eco || '').split('/').pop().replace(/-/g, ' '), n: p.raw.moves.length, end_by: p.res === 1 ? op.result : me.result, raw: p.raw}); ids.push(id);
      }
      this.index.games.sort((x, y) => y.end - x.end); const n = ids.length, kept = !n || this.saveAdded(), games = n === 1 ? '1 new game' : n + ' new games';
      if (n && $('r-auto').checked) Batch.add(this.index.games.filter(g => ids.includes(g.id)).map(g => g.id)); // newest first
      if (App.view === 'games') Games.render(); Batch.paint();
      const late = await this.waiting(get), more = late ? ` You played again until ${late}, but Chess.com has not released those games yet. Try again later, or paste one below.` : '';
      say((n ? `${games} added to the top of your list.${$('r-auto').checked ? ` Stockfish is reviewing ${n === 1 ? 'it' : 'them'} now. You can already open ${n === 1 ? 'it' : 'them'} and play through the moves.` : ''}` : late ? 'No new games to import.' : 'No new games since the last import.') + more + (kept ? '' : ' There was no room to save them, so they will be gone when you close this page.'));
    } catch (e) { console.warn(e); say("Chess.com did not answer. Try again in a minute, or paste a game below."); }
    finally { $('r-check').disabled = false; }
  },

  /* ---- repertoire comparison ---- */
  prep() {
    const g = this.G, me = g.row?.color; g.book = 0; g.left = '';
    if (!me || g.start) return;
    for (const o of Openings.data.openings.filter(x => x.color === me)) {
      for (let k = 0; k < g.moves.length; k++) {
        const n = o.nodes[posKey(g.fens[k])]; if (!n) break;
        const mv = Math.floor(k / 2) + 1 + (k % 2 ? '…' : '. ') + g.sans[k], ok = n.m ? n.m === g.sans[k] : n.r.some(r => r[0] === g.sans[k]);
        if (!ok) { if (k >= g.book) g.left = n.m ? `${o.name}: you left your preparation with ${mv}. Prepared: ${n.m}.` : n.r.length ? `${o.name}: your opponent left your preparation with ${mv}.` : `${o.name}: you reached the end of your preparation.`; break; }
        if (k + 1 > g.book) { g.book = k + 1; g.left = ''; }
      }
    }
  },

  grade() { this.G.grades = gradeGame(this.G); },

  /* ---- navigation ---- */
  fen() { return this.side.length ? this.side[this.side.length - 1].fen : this.G.fens[this.i]; },
  go(i) { this.side = []; this.retry = null; this.i = Math.max(0, Math.min(this.G.moves.length, i)); this.refresh(); },
  back() { if (this.side.length) { this.side.pop(); this.refresh(); } else this.go(this.i - 1); },
  forward() { if (!this.side.length) this.go(this.i + 1); },
  bad(k) { const x = this.G.grades[k], me = this.G.row ? (this.G.row.color === 'w' ? 0 : 1) : k % 2; return x && k % 2 === me && (BAD.has(x.k) || x.k === 'brilliant' || x.k === 'great'); },
  nextError() { for (let k = 1; k <= this.G.moves.length; k++) { const j = (this.i - 1 + k) % this.G.moves.length; if (this.bad(j) && j + 1 !== this.i) return this.go(j + 1); } $('r-msg').textContent = this.G.evals.length ? 'No key moves to show.' : 'Review this game first.'; },

  played(mv) {
    const fen = this.fen(), b = new Chess(fen), m = b.move(mv); if (!m) return;
    const u = m.from + m.to + (m.promotion || '');
    if (this.retry) return this.checkRetry(u, m, b.fen());
    if (!this.side.length && this.G.moves[this.i] === u) { this.i++; return this.refresh(); }
    if (!this.side.length && this.i === this.G.moves.length) { const g = this.G; g.moves.push(u); g.sans.push(m.san); g.fens.push(b.fen()); g.grades.push(null); this.i++; this.renderGame(); }
    else this.side.push({u, san: m.san, fen: b.fen()});
    this.refresh(); if (this.vs && b.turn() === this.vs) this.reply();
  },

  /* ---- retry a mistake ---- */
  startRetry() {
    if (this.side.length || !this.i || !this.G.grades[this.i - 1]) return;
    const k = this.i - 1; this.retry = {k}; this.i = k; this.refresh();
    $('r-name').textContent = 'Find a better move'; $('r-msg').textContent = `You played ${this.G.sans[k]}. What should you have played?`;
  },
  async checkRetry(u, m, fen) {
    const k = this.retry.k, g = this.G, tok = this.token, s = k % 2 ? -1 : 1; let loss = 0;
    this.side = [{u, san: m.san, fen}]; this.draw(); $('r-msg').textContent = 'Checking…';
    if (u !== g.best[k]) { const a = await Engine.ask({fen, nodes: Engine.spec.review}).catch(() => null); if (tok !== this.token || !this.retry) return; loss = a?.lines[0] ? Score.win(s * Score.cp(g.evals[k])) - Score.win(s * Score.cp(a.lines[0].e)) : 0; }
    this.side = [];
    if (loss < 5) { this.retry = null; this.i = k; this.side = [{u, san: m.san, fen}]; this.refresh(); $('r-name').textContent = m.san + ' is right'; $('r-msg').textContent = u === g.best[k] ? 'That is the engine\'s first choice.' : 'That is a good move too.'; }
    else { this.draw(); $('r-msg').textContent = `${m.san} isn't good enough either. Try again, or press Next to move on.`; }
  },

  /* ---- play against the engine ---- */
  toggleVs() {
    if (this.vs) { this.vs = null; this.refresh(); return; }
    this.retry = null; const t = this.fen().split(' ')[1], me = this.flip ? 'b' : 'w'; this.vs = me === 'w' ? 'b' : 'w';
    this.refresh(); if (t === this.vs) this.reply();
  },
  async reply() {
    const tok = this.token, fen = this.fen(), lv = +$('r-level').value; Engine.cancelLive();
    const a = await Engine.ask({fen, time: 350, level: lv}).catch(() => null);
    if (!a?.best || tok !== this.token || !this.vs || this.fen() !== fen) return;
    const vs = this.vs; this.vs = null; this.played(uciMove(a.best)); this.vs = vs; this.refresh();
  },

  /* ---- engine ---- */
  async analyse() {
    const fen = this.fen(), on = $('r-engine').checked && !this.retry && !this.vs, b = new Chess(fen);
    this.live = null; $('r-lines').hidden = !on; this.power();
    if (!on || b.game_over()) { Engine.cancelLive(); $('r-lines').innerHTML = b.game_over() ? '<p>The game is over.</p>' : ''; this.paintEval(); return; }
    $('r-lines').innerHTML = `<p>${Engine.worker ? 'Thinking…' : 'Starting Stockfish…'}</p>`;
    const paint = ls => { if (this.fen() !== fen) return; this.live = {fen, ls}; this.paintLines(); this.paintEval(); this.drawBoard(); };
    let last = 0;
    try { const r = await Engine.ask({fen, live: true, multipv: 3, nodes: Engine.spec.live, max: 20000, onInfo: ls => { const t = Date.now(); if (t - last > 160) { last = t; paint(ls); } }}); if (r) paint(r.lines); }
    catch (e) { $('r-lines').innerHTML = '<p>The engine could not start in this browser. Saved grades still work.</p>'; }
  },
  power(depth) { $('r-power').textContent = !$('r-engine').checked ? 'Off' : Engine.tier ? `Stockfish 19 ${Engine.spec.name} on ${Engine.threads === 1 ? 'one core' : Engine.threads + ' cores'}${depth ? ', depth ' + depth : ''}` : 'Starting Stockfish…'; },
  paintLines() {
    const {fen, ls} = this.live;
    this.power(ls[0]?.depth);
    $('r-lines').innerHTML = ls.map(l => `<button type="button" data-u="${l.pv[0]}"><b${Score.cp(l.e) < 0 ? ' class="neg"' : ''}>${Score.text(l.e)}</b><span>${esc(sanLine(fen, l.pv, 9))}</span></button>`).join('');
  },
  evalNow() {
    if (this.live && this.live.fen === this.fen() && this.live.ls[0]) return this.live.ls[0].e;
    const b = new Chess(this.fen()); if (b.in_checkmate()) return b.turn() === 'w' ? '#-0' : '#+0'; if (b.game_over()) return 0;
    return this.side.length ? null : this.G.evals[this.i] ?? null;
  },
  paintEval() {
    const e = this.evalNow(); if (e == null || this.retry) { $('r-evt').textContent = ''; return; }
    const w = Score.win(Score.cp(e)), el = $('r-eval');
    el.classList.toggle('flip', this.flip); el.firstElementChild.style.height = w + '%';
    const t = $('r-evt'), white = w >= 50; t.textContent = /#[-+]0/.test(e) ? (e === '#+0' ? '1-0' : '0-1') : Score.text(e).replace(/^[+−]/, '');
    t.classList.toggle('up', white === this.flip); t.classList.toggle('inv', !white);
  },

  /* grade every position of a game with one engine; null if it was interrupted. part: how far an earlier, interrupted search got */
  async search(eng, fens, nodes, step, part) {
    const n = fens.length - 1, {evals, best, depths} = part ||= {evals: [], best: [], depths: []}; let first = true;
    for (let k = part.k ?? n; k >= 0; k--) { // backwards, so that what it learns about later positions helps with earlier ones
      const b = new Chess(fens[k]); part.k = k; step?.(k, part);
      if (b.game_over()) { evals[k] = b.in_checkmate() ? (b.turn() === 'w' ? '#-1' : '#1') : 0; continue; }
      const a = await eng.ask({fen: fens[k], nodes, fresh: first}); first = false; if (!a) return null; if (!a.lines[0]) throw new Error('no answer for ' + fens[k]);
      evals[k] = a.lines[0].e; if (k < n) best[k] = a.best; depths.push(a.lines[0].depth);
    }
    return {evals, best, depth: depths.sort((a, b) => a - b)[depths.length >> 1] || 0};
  },

  /* review the open game at the strength chosen in Settings, and keep the result in this browser */
  async analyseAll() {
    const g = this.G, tok = ++this.token, n = g.moves.length, bar = $('r-prog'); if (!n) return;
    Engine.cancelLive(); $('r-full').disabled = true; bar.hidden = false; bar.value = 0;
    try {
      const eng = {ask: async j => { const r = await Engine.ask(j); return tok === this.token ? r : null; }};
      if (!g.lv && !g.start && n >= 2 * Perf.SHORT) { // the two ratings need the quick check that every game gets
        const k = await this.search(eng, g.fens, Batch.QUICK, k => { $('r-fulltext').textContent = `Quick check: move ${Math.ceil(k / 2)} of ${Math.ceil(n / 2)}…`; }); if (!k) return;
        Object.assign(g, {...Perf.stats({...g, grades: null, ...k, best: g.moves.map((m, i) => k.best[i] || m)}, g.row || {})});
      }
      const a = await this.search(eng, g.fens, Engine.spec.review, k => { $('r-fulltext').textContent = `Reviewing move ${Math.ceil(k / 2)} of ${Math.ceil(n / 2)}…`; bar.value = (n - k + 1) / (n + 1); });
      if (!a) return;
      Object.assign(g, a, {best: g.moves.map((m, i) => a.best[i] || m)});
      if (g.row?.raw && n === g.row.n) { $('r-fulltext').textContent = 'Looking for brilliant moves…'; const x = await Brilliant.find(eng, g.row, g); if (!x) return; g.x = x; g.bril = this.shine(g); }
      this.grade(); if (g.row?.id && n === g.row.n) this.keep(g.row, g); this.renderGame(); this.refresh(); App.tab('review', 'report');
    } catch (e) { $('r-fulltext').textContent = 'Stockfish did not start in this browser. Reload the page to try again.'; }
    finally { $('r-full').disabled = false; bar.hidden = true; if (tok !== this.token) this.credit(); }
  },
  /* store a finished review; false if this browser has no room for it */
  keep(row, g, q) {
    const f = gameFacts(g.evals, g.grades, row.color, row.res), side = row.color === 'w' ? 0 : 1, x = row.raw && (g.x || row.x), br = x ? x.filter(p => p.san).length : row.br || 0;
    const d = {v: this.V, e: g.evals, b: g.best, d: g.depth, acc: f.acc, oa: f.oa, n: f.b, f: {p: f.p, s: f.s, up: f.up, slip: f.slip, br, ...(x ? {x} : {}), ...(row.raw && g.lv ? {gr: g.gr, pl: g.pl, lv: g.lv} : row.raw && row.lv ? {gr: row.gr, pl: row.pl, lv: row.lv} : {}), q: q || row.q || (row.acc ? [row.acc, row.oa, row.p] : undefined)}};
    this.done[row.id] = d; this.credits(row, d); try { localStorage.setItem('review-' + row.id, JSON.stringify(d)); return true; } catch (e) { return false; }
  },
  credits(row, d) { Object.assign(row, {acc: d.acc, oa: d.oa, b: d.n}, d.f); Perf.mark(row); },
  /* V: reviews made before version 2 misread some of Stockfish's scores, so they are dropped and made again */
  V: 2, stale: new Set(),
  saved(id) { try { const d = this.done[id] || JSON.parse(localStorage.getItem('review-' + id)); return d?.v === this.V ? d : null; } catch (e) { return null; } },
  /* the background review finished the game that is open: show its grades, unless you are trying something out */
  arrived(row) {
    const g = this.G, d = g?.row === row && this.saved(row.id); if (!d || App.view !== 'review' || this.side.length || this.retry || this.vs || g.moves.length !== row.n) return;
    Object.assign(g, {evals: d.e, best: d.b, depth: d.d, lv: row.lv, ...(row.x ? {bril: this.shine(row)} : {})}); this.grade(); this.renderGame(); this.draw(); this.text(); this.paintEval();
  },
  credit() {
    const g = this.G, has = g.evals.length > 1; $('r-full').textContent = has ? 'Review again, deeper' : 'Review this game'; $('r-full').disabled = !g.moves.length;
    $('r-fulltext').textContent = has ? `These grades come from ${g.depth ? `Stockfish 19 at about depth ${g.depth}` : 'a quick Stockfish 18 search'}. A new review here uses ${Engine.spec.name}.` : Batch.has(g.row?.id) ? 'Stockfish will get to this game in the background. You can also review it right now.' : g.moves.length ? 'Stockfish grades every move and works out both accuracies.' : 'Play some moves first.';
  },

  /* ---- drawing ---- */
  refresh() { this.live = null; this.draw(); this.text(); this.paintEval(); this.analyse(); },
  draw() { this.drawBoard(); this.players(); document.querySelectorAll('#r-moves [data-i]').forEach(b => { const on = +b.dataset.i === this.i && !this.side.length; b.classList.toggle('now', on); if (on) { const p = $('r-moves'); p.scrollTop = Math.max(0, b.offsetTop - p.clientHeight / 2); } }); this.cursor(); },

  drawBoard() {
    const g = this.G, s = this.side[this.side.length - 1], u = s ? s.u : g.moves[this.i - 1], gr = !s && g.grades[this.i - 1], ar = [];
    if (!this.retry && !this.vs) {
      if (!s && gr && !['best', 'book', 'brilliant', 'great'].includes(gr.k) && g.best[this.i - 1] && g.best[this.i - 1] !== u) ar.push({from: g.best[this.i - 1].slice(0, 2), to: g.best[this.i - 1].slice(2, 4), c: '#81b64c', o: .9});
      if (!s && gr && gr.loss >= 10 && g.best[this.i]) ar.push({from: g.best[this.i].slice(0, 2), to: g.best[this.i].slice(2, 4), c: '#e0301e', o: .75});
      const l = this.live?.ls[0]; if (l && $('r-engine').checked && !ar.length) ar.push({from: l.pv[0].slice(0, 2), to: l.pv[0].slice(2, 4), c: '#4a90d9', o: .7});
    }
    this.board.show(new Chess(this.fen()), this.flip, {last: u && [u.slice(0, 2), u.slice(2, 4)], arrows: ar, badge: gr && !this.retry ? {sq: u.slice(2, 4), k: gr.k} : null, can: this.vs ? (this.vs === 'w' ? 'b' : 'w') : 'both'});
  },

  icon(k) { const u = $('r-ico'); u.textContent = k ? GRADES[k].s : ''; u.style.background = k ? GRADES[k].c : ''; },

  text() {
    const g = this.G, s = this.side[this.side.length - 1], gr = !s && g.grades[this.i - 1], k = this.i - 1; this.icon(null);
    const num = j => Math.floor(j / 2) + 1 + (j % 2 ? '… ' : '. '), isBad = !s && this.i && gr && !['best', 'good', 'book', 'brilliant', 'great'].includes(gr.k);
    $('r-retry').hidden = !isBad; $('r-vs').textContent = this.vs ? 'Stop playing' : 'Play from here';
    $('r-var').textContent = this.side.length ? 'Your line: ' + this.side.map(x => x.san).join(' ') : '';
    if (this.retry) return;
    if (this.vs) { $('r-name').textContent = 'You vs the engine'; $('r-msg').textContent = 'Make your move on the board.'; return; }
    if (s) { $('r-name').textContent = s.san; $('r-msg').textContent = 'Trying your own line. Press ← to go back.'; return; }
    if (!this.i) { $('r-name').textContent = g.moves.length ? 'Starting position' : 'Free board'; $('r-msg').textContent = g.moves.length ? 'Press → to step through the game.' : 'Play any moves, for both sides.'; return; }
    $('r-name').textContent = num(k) + g.sans[k] + (gr ? ': ' + GRADES[gr.k].t.toLowerCase() : ''); this.icon(gr && gr.k);
    $('r-msg').textContent = isBad ? this.explain(k) : gr ? GRADES[gr.k].d : '';
  },

  /* what was wrong with move k, in words: the better move, the punishment, and what it cost */
  explain(k) {
    const g = this.G, side = k % 2 ? 'b' : 'w', mine = !g.row || g.row.color === side, a = g.evals[k], b = g.evals[k + 1], sg = k % 2 ? -1 : 1, pc = e => Math.round(Score.win(sg * Score.cp(e))), out = [];
    const mateFor = (e, who) => typeof e === 'string' && who * Score.cp(e) > 9000 ? Math.abs(+e.slice(1)) : 0, best = g.best[k] && g.best[k] !== g.moves[k] && new Chess(g.fens[k]).move(uciMove(g.best[k]));
    if (best) out.push(mateFor(a, sg) ? `${best.san} forced mate in ${mateFor(a, sg)}.` : `${best.san} was better.`);
    const t = new Chess(g.fens[k + 1]), rep = g.best[k + 1] && t.move(uciMove(g.best[k + 1]));
    if (mateFor(b, -sg)) out.push(`${g.sans[k]} allows mate in ${mateFor(b, -sg)}${rep ? `, starting with ${rep.san}` : ''}.`);
    else if (rep) {
      const back = t.moves({verbose: true}).some(m => m.to === rep.to), mv = new Chess(g.fens[k]).move(uciMove(g.moves[k]));
      const won = rep.captured && VALUE[rep.captured] - (back ? VALUE[rep.piece] : 0) - (mv?.captured && mv.to === rep.to ? VALUE[mv.captured] : 0) >= 2 && VALUE[rep.captured] >= 3; // a plain recapture wins nothing
      out.push(`${mine ? g.sans[k] + ' allows' : 'You can answer'} ${rep.san}${won ? `, which wins ${mine ? 'your' : 'their'} ${Board.NAME[rep.captured]}` : ''}.`);
    }
    out.push(`${!g.row ? 'Winning chances' : mine ? 'Your winning chances' : 'Their winning chances'} went from ${pc(a)}% to ${pc(b)}%.`);
    return out.join(' ');
  },

  players() {
    const r = this.G.row, me = r && {n: this.index.user, e: r.my}, op = r && {n: r.opp, e: r.op}, w = r ? (r.color === 'w' ? me : op) : {n: 'White'}, b = r ? (r.color === 'w' ? op : me) : {n: 'Black'};
    const clk = s => { for (let k = this.i - 1; k >= 0; k--) if (k % 2 === s && this.G.clocks[k] != null) return App.clock(this.G.clocks[k]); return ''; };
    const row = (p, s) => `<b>${esc(p.n)}</b><span>${p.e ? '(' + esc(p.e) + ')' : ''}</span><time>${clk(s)}</time>`;
    $('r-top').innerHTML = this.flip ? row(w, 0) : row(b, 1); $('r-bot').innerHTML = this.flip ? row(b, 1) : row(w, 0);
  },

  renderGame() {
    const g = this.G, r = g.row, has = g.evals.length > 1;
    $('r-title').textContent = r ? `You ${GameCard.word(r.res)} against ${r.opp || 'your opponent'}` : 'Analysis board';
    $('r-chap').textContent = r ? [r.tc && App.cap(r.tc), r.end && App.date(r.end), r.eco].filter(Boolean).join(', ') : 'Move the pieces for both sides';
    for (const [id, d] of [['r-newer', -1], ['r-older', 1]]) { $(id).hidden = !r?.id; $(id).disabled = !r?.id || !Games.beside(r.id, d); }
    const M = r?.id ? GameCard.moments(r.id) : []; $('r-moments').innerHTML = M.length ? '<h3>Practise from this game</h3>' + M.map(m => `<a href="${m.href}"><u style="background:${GRADES[m.k].c}">${GRADES[m.k].s}</u>${esc(m.text)}<small>move ${m.no}</small></a>`).join('') : '';
    $('r-left').textContent = g.left; $('r-err').hidden = !has; $('r-graph').hidden = !has; this.credit();
    let h = '';
    for (let k = 0; k < g.moves.length; k += 2) h += `<li><i>${k / 2 + 1}.</i>` + [k, k + 1].filter(j => g.sans[j]).map(j => { const x = g.grades[j]; return `<button type="button" data-i="${j + 1}"${x && LOUD.has(x.k) ? ` style="color:color-mix(in srgb,${GRADES[x.k].c} 72%,#fff)"` : ''}>${esc(g.sans[j])}${x && LOUD.has(x.k) ? `<u>${GRADES[x.k].s}</u>` : ''}</button>`; }).join('') + '</li>';
    $('r-moves').innerHTML = h || '<li><i>No moves yet</i></li>';
    if (!has) { $('r-sum').innerHTML = `<p class="help">${Batch.has(r?.id) ? 'Stockfish is reviewing this game in the background. The report appears here when it is done.' : 'Review this game first. The button is under Engine.'}</p>`; return; }
    const cnt = (k, s) => g.grades.filter((x, j) => x && j % 2 === s && x.k === k).length, acc = (s, a = 0, b = 999) => { const v = gameAccuracy(g.grades.map((x, j) => j >= a && j < b ? x : null), s); return v == null ? null : Math.round(v); };
    const me = r ? (r.color === 'w' ? 0 : 1) : 0, names = r ? ['You', r.opp] : ['White', 'Black'], two = [me, 1 - me], cell = v => `<td>${v == null ? '–' : v}</td>`;
    const phases = [['Moves 1–12', 0, 24], ['Moves 13–30', 24, 60], ['Move 31 on', 60, 999]].map(([t, a, b]) => [t, ...two.map(s => acc(s, a, b))]).filter(p => p[1] != null || p[2] != null);
    $('r-sum').innerHTML = `<div class="duel">${two.map((s, i) => `<div><b>${acc(s) ?? '–'}%</b><span>${esc(names[i])}</span></div>`).join('')}</div>${Perf.table(g, names)}<table><thead><tr><th scope="col">Accuracy</th><th scope="col">${esc(names[0])}</th><th scope="col">${esc(names[1])}</th></tr></thead><tbody>`
      + phases.map(([t, a, b]) => `<tr><th scope="row">${t}</th>${cell(a == null ? a : a + '%')}${cell(b == null ? b : b + '%')}</tr>`).join('') + '</tbody><tbody>'
      + Object.entries(GRADES).filter(([k]) => two.some(s => cnt(k, s))).map(([k, x]) => `<tr><th scope="row"><u style="background:${x.c}">${x.s}</u>${x.t}</th>${two.map(s => cell(cnt(k, s))).join('')}</tr>`).join('') + '</tbody></table>' + Perf.others(g, names, acc(me), r?.q?.[0]);
    const E = g.evals.filter(e => e != null), n = Math.max(1, E.length - 1), y = e => 100 - Score.win(Score.cp(e));
    $('r-graph').innerHTML = `<svg viewBox="0 0 ${n} 100" preserveAspectRatio="none"><path d="M0,100L${E.map((e, j) => j + ',' + y(e).toFixed(1)).join('L')}L${n},100z"/><line x1="0" x2="${n}" y1="50" y2="50"/></svg>`
      + g.grades.map((x, j) => x && (BAD.has(x.k) || x.k === 'brilliant' || x.k === 'great') ? `<i style="left:${100 * (j + 1) / n}%;top:${y(g.evals[j + 1])}%;background:${GRADES[x.k].c}"></i>` : '').join('') + '<b id="r-cur"></b>';
  },
  cursor() { const c = $('r-cur'); if (c) c.style.left = 100 * this.i / Math.max(1, this.G.evals.filter(e => e != null).length - 1) + '%'; }
};
