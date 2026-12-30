/* Analysis view: your games with graded moves, a free board, live engine lines, and play against the engine. */
const Review = {
  index: null, months: {}, G: null, opening: null, i: 0, side: [], flip: false, live: null, retry: null, vs: null, shown: 40, token: 0,

  async init() {
    this.index = await (await fetch('data/games.json')).json(); this.rows = new Map(this.index.games.map(g => [g.id, g]));
    this.board = new Board($('r-board'), m => this.played(m));
    const on = (id, f) => { $(id).onclick = f; };
    on('r-first', () => this.go(0)); on('r-prev', () => this.back()); on('r-nextm', () => this.forward()); on('r-last', () => this.go(this.G.moves.length));
    on('r-flip', () => { this.flip = !this.flip; this.draw(); });
    on('r-err', () => this.nextError()); on('r-retry', () => this.startRetry()); on('r-full', () => this.analyseAll());
    on('r-new', () => { this.setUp({moves: [], evals: [], best: [], clocks: []}, 0); App.tab('analysis', 'review'); });
    on('r-load', () => { if (this.loadText($('r-text').value)) App.tab('analysis', 'review'); }); on('r-check', () => this.checkNew());
    on('r-vs', () => this.toggleVs());
    $('r-engine').checked = Store.s.engine !== false;
    $('r-engine').onchange = e => { Store.s.engine = e.target.checked; Store.save(); this.analyse(); };
    $('r-moves').onclick = e => { const b = e.target.closest('[data-i]'); if (b) this.go(+b.dataset.i); };
    $('r-lines').onclick = e => { const b = e.target.closest('[data-u]'); if (b) this.played(uciMove(b.dataset.u)); };
    $('r-graph').onclick = e => { const r = $('r-graph').getBoundingClientRect(); this.go(Math.round((e.clientX - r.left) / r.width * (this.G.evals.length - 1))); };
    $('r-list').onclick = e => { const b = e.target.closest('[data-g]'); if (b) { this.openGame(b.dataset.g, null); App.tab('analysis', 'review'); App.toBoard('r-board'); } };
    on('r-more', () => { this.shown += 40; this.renderList(); });
    for (const id of ['r-q', 'r-tc', 'r-res', 'r-op', 'r-sort']) $(id).oninput = () => { this.shown = 40; this.renderList(); };
    $('r-moments').onclick = e => { const b = e.target.closest('[data-n]'); if (b) GameCard.go(this.moments[+b.dataset.n]); };
  },
  row(id) { return this.rows.get(id); },

  /* ---- loading ---- */
  async openGame(id, ply) {
    const row = this.index.games.find(g => g.id === id); if (!row) return;
    const want = this.opening = id;
    App.show('analysis');
    if (row.raw) { this.setUp(row.raw, ply ?? 0, row); return; }
    let m;
    try { m = this.months[row.month] ??= await (await fetch(`data/games-${row.month}.json`)).json(); }
    catch (e) { this.opening = null; $('r-msg').textContent = 'This game did not load. Choose it again to retry.'; return; }
    if (this.opening !== want) return; // another game was chosen meanwhile
    const d = m.find(g => g.id === id), moves = d.m.split(' '), best = d.b.split(' ').map((b, i) => b === '.' ? moves[i] : b);
    this.setUp({moves, best, evals: [...d.e], clocks: d.c, bril: new Set(d.x || [])}, ply ?? this.firstKey({moves, best, evals: d.e, bril: new Set(d.x || [])}, row), row);
    App.tab('analysis', 'review');
  },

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
    this.flip = flip; this.opening = 'line'; App.show('analysis'); App.tab('analysis', 'review'); this.setUp({moves, evals: [], best: [], clocks: []}, moves.length);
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
    this.setUp(g.raw, 0, g.color ? g : null); say(`Loaded ${g.raw.moves.length} half-moves. Press "Review this game" to grade it.`); return true;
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
    const r = tag('Result'), res = r === '1/2-1/2' ? .5 : r === (color === 'b' ? '0-1' : '1-0') ? 1 : 0;
    return {raw: {start, moves, evals: [], best: [], clocks}, color, opp: color === 'w' ? bl : w, my: +tag(color === 'w' ? 'WhiteElo' : 'BlackElo') || '', op: +tag(color === 'w' ? 'BlackElo' : 'WhiteElo') || '', res};
  },

  /* new games straight from Chess.com: only possible where the page may reach the internet (the local copy) */
  async checkNew() {
    const say = m => { $('r-loadmsg').textContent = m; }; say('Checking Chess.com…');
    try {
      const base = 'https://api.chess.com/pub/player/' + encodeURIComponent(this.index.user) + '/games/', a = (await (await fetch(base + 'archives')).json()).archives.slice(-2);
      const have = new Set(this.index.games.map(g => g.id)); let n = 0;
      for (const u of a) for (const g of (await (await fetch(u)).json()).games) {
        const id = g.url.split('/').pop(); if (have.has(id) || g.rules !== 'chess' || !g.pgn) continue;
        const p = this.parsePgn(g.pgn); if (!p || !p.color) continue;
        const row = {id, end: g.end_time, color: p.color, tc: g.time_class, my: p.my, op: p.op, opp: p.opp, res: p.res, eco: (g.eco || '').split('/').pop().replace(/-/g, ' '), n: p.raw.moves.length, raw: p.raw}; this.index.games.push(row); this.rows.set(id, row); n++;
      }
      this.index.games.sort((x, y) => y.end - x.end); this.renderList();
      say(n ? `${n} new ${n === 1 ? 'game' : 'games'} added to the list.` : 'No new games since the last import.');
    } catch (e) { say("This online page can't reach Chess.com. Paste a game's PGN here, or use the copy on your Mac, which can."); }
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
    if (u !== g.best[k]) { const a = await Engine.ask({fen, nodes: 200000}).catch(() => null); if (tok !== this.token || !this.retry) return; loss = a?.lines[0] ? Score.win(s * Score.cp(g.evals[k])) - Score.win(s * Score.cp(a.lines[0].e)) : 0; }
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
    this.live = null; $('r-lines').hidden = !on;
    if (!on || b.game_over()) { Engine.cancelLive(); $('r-lines').innerHTML = b.game_over() ? '<p>The game is over.</p>' : ''; this.paintEval(); return; }
    $('r-lines').innerHTML = `<p>${Engine.worker ? 'Thinking…' : 'Starting Stockfish…'}</p>`;
    const paint = ls => { if (this.fen() !== fen) return; this.live = {fen, ls}; this.paintLines(); this.paintEval(); this.drawBoard(); };
    let last = 0;
    try { const r = await Engine.ask({fen, live: true, multipv: 3, nodes: 1500000, onInfo: ls => { const t = Date.now(); if (t - last > 160) { last = t; paint(ls); } }}); if (r) paint(r.lines); }
    catch (e) { $('r-lines').innerHTML = '<p>The engine could not start in this browser. Saved grades still work.</p>'; }
  },
  paintLines() {
    const {fen, ls} = this.live;
    $('r-lines').innerHTML = `<small>Stockfish 19 · depth ${ls[0]?.depth || 0}</small>` + ls.map(l => `<button type="button" data-u="${l.pv[0]}"><b${Score.cp(l.e) < 0 ? ' class="neg"' : ''}>${Score.text(l.e)}</b><span>${esc(sanLine(fen, l.pv, 9))}</span></button>`).join('');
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

  async analyseAll() {
    const g = this.G, tok = ++this.token, n = g.moves.length; if (!n) return; Engine.cancelLive(); $('r-full').disabled = true;
    try {
      for (let k = 0; k <= n; k++) {
        const b = new Chess(g.fens[k]);
        if (b.game_over()) g.evals[k] = b.in_checkmate() ? (b.turn() === 'w' ? '#-1' : '#1') : 0;
        else { const a = await Engine.ask({fen: g.fens[k], nodes: 90000}); if (tok !== this.token) return; g.evals[k] = a.lines[0].e; g.best[k] = a.best; }
        $('r-msg').textContent = `Reviewing move ${Math.ceil(k / 2)} of ${Math.ceil(n / 2)}…`;
      }
      this.grade(); this.renderGame(); this.refresh();
    } catch (e) { $('r-msg').textContent = 'The engine could not start in this browser.'; }
    finally { $('r-full').disabled = false; }
  },

  /* ---- drawing ---- */
  refresh() { this.live = null; this.draw(); this.text(); this.paintEval(); this.analyse(); },
  draw() { this.drawBoard(); this.players(); document.querySelectorAll('#r-moves [data-i]').forEach(b => { const on = +b.dataset.i === this.i && !this.side.length; b.classList.toggle('now', on); if (on) { const p = $('r-moves'); p.scrollTop = Math.max(0, b.offsetTop - p.clientHeight / 2); } }); this.cursor(); },

  drawBoard() {
    const g = this.G, s = this.side[this.side.length - 1], u = s ? s.u : g.moves[this.i - 1], gr = !s && g.grades[this.i - 1], ar = [];
    if (!this.retry && !this.vs) {
      if (!s && gr && !['best', 'book', 'brilliant', 'great'].includes(gr.k) && g.best[this.i - 1] && g.best[this.i - 1] !== u) ar.push({from: g.best[this.i - 1].slice(0, 2), to: g.best[this.i - 1].slice(2, 4), c: '#81b64c', o: .9});
      const l = this.live?.ls[0]; if (l && $('r-engine').checked) ar.push({from: l.pv[0].slice(0, 2), to: l.pv[0].slice(2, 4), c: '#4a90d9', o: .7});
    }
    if (this.board.drag) return;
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
    $('r-name').textContent = num(k) + g.sans[k] + (gr ? ' · ' + GRADES[gr.k].t : ''); this.icon(gr && gr.k);
    const bs = g.best[k] && isBad ? new Chess(g.fens[k]).move(uciMove(g.best[k])) : null;
    $('r-msg').textContent = bs ? `${bs.san} was better. ${gr.k === 'miss' ? 'Your opponent had just slipped and this let it go. ' : ''}It cost ${Math.round(gr.loss)} points of winning chance.` : gr ? GRADES[gr.k].d : '';
  },

  players() {
    const r = this.G.row, me = r && {n: this.index.user, e: r.my}, op = r && {n: r.opp, e: r.op}, w = r ? (r.color === 'w' ? me : op) : {n: 'White'}, b = r ? (r.color === 'w' ? op : me) : {n: 'Black'};
    const clk = s => { for (let k = this.i - 1; k >= 0; k--) if (k % 2 === s && this.G.clocks[k] != null) return App.clock(this.G.clocks[k]); return ''; };
    const row = (p, s) => `<b>${esc(p.n)}</b><span>${p.e ? '(' + esc(p.e) + ')' : ''}</span><time>${clk(s)}</time>`;
    $('r-top').innerHTML = this.flip ? row(w, 0) : row(b, 1); $('r-bot').innerHTML = this.flip ? row(b, 1) : row(w, 0);
  },

  renderGame() {
    const g = this.G, r = g.row, has = g.evals.length > 1;
    $('r-chap').textContent = r ? `You ${GameCard.word(r.res)} · ${App.cap(r.tc)}${r.end ? ' · ' + App.date(r.end) : ''}${r.eco ? ' · ' + r.eco : ''}` : 'Analysis board';
    this.moments = r ? GameCard.moments(r.id) : []; $('r-moments').hidden = !this.moments.length;
    $('r-moments').innerHTML = this.moments.map((m, i) => `<button type="button" data-n="${i}"><u style="background:${GRADES[m.k].c}">${GRADES[m.k].s}</u>${esc(m.text)}</button>`).join('');
    $('r-left').textContent = g.left; $('r-full').hidden = has || !g.moves.length; $('r-err').hidden = !has; $('r-sum').hidden = !has; $('r-graph').hidden = !has;
    let h = '';
    for (let k = 0; k < g.moves.length; k += 2) h += `<li><i>${k / 2 + 1}.</i>` + [k, k + 1].filter(j => g.sans[j]).map(j => { const x = g.grades[j]; return `<button type="button" data-i="${j + 1}"${x && LOUD.has(x.k) ? ` style="color:color-mix(in srgb,${GRADES[x.k].c} 72%,#fff)"` : ''}>${esc(g.sans[j])}${x && LOUD.has(x.k) ? `<u>${GRADES[x.k].s}</u>` : ''}</button>`; }).join('') + '</li>';
    $('r-moves').innerHTML = h || '<li><i>No moves yet</i></li>';
    if (!has) return;
    const cnt = (k, s) => g.grades.filter((x, j) => x && j % 2 === s && x.k === k).length, f = s => { const a = gameAccuracy(g.grades, s); return a == null ? '–' : a.toFixed(0) + '%'; };
    const me = r ? (r.color === 'w' ? 0 : 1) : 0, names = r ? ['You', r.opp] : ['White', 'Black'];
    const row = (name, s) => `<div><b>${f(s)}</b><span>${esc(name)}</span><p>${Object.entries(GRADES).filter(([k]) => k !== 'good' && k !== 'book' && cnt(k, s)).map(([k, x]) => `<i title="${x.t}"><u style="background:${x.c}">${x.s}</u>${cnt(k, s)}</i>`).join('')}</p></div>`;
    const part = (name, a, b) => { const v = gameAccuracy(g.grades.map((x, j) => j >= a && j < b ? x : null), me); return v == null ? '' : `<span>${name} <b>${v.toFixed(0)}%</b></span>`; };
    $('r-sum').innerHTML = row(names[0], me) + (r ? `<p class="parts">${part('Moves 1–12', 0, 24)}${part('13–30', 24, 60)}${part('31 on', 60, 999)}</p>` : '') + row(names[1], 1 - me);
    const E = g.evals.filter(e => e != null), n = Math.max(1, E.length - 1), y = e => 100 - Score.win(Score.cp(e));
    $('r-graph').innerHTML = `<svg viewBox="0 0 ${n} 100" preserveAspectRatio="none"><path d="M0,100L${E.map((e, j) => j + ',' + y(e).toFixed(1)).join('L')}L${n},100z"/><line x1="0" x2="${n}" y1="50" y2="50"/></svg>`
      + g.grades.map((x, j) => x && (BAD.has(x.k) || x.k === 'brilliant' || x.k === 'great') ? `<i style="left:${100 * (j + 1) / n}%;top:${y(g.evals[j + 1])}%;background:${GRADES[x.k].c}"></i>` : '').join('') + '<b id="r-cur"></b>';
  },
  cursor() { const c = $('r-cur'); if (c) c.style.left = 100 * this.i / Math.max(1, this.G.evals.filter(e => e != null).length - 1) + '%'; },

  renderList() {
    const q = $('r-q').value.trim().toLowerCase(), tc = $('r-tc').value, rs = $('r-res').value, lv = $('r-op').value, by = $('r-sort').value;
    const near = g => !lv || (lv === 'up' ? g.op > g.my : (([a, b]) => g.op >= a && g.op <= b)(lv.split('-').map(Number)));
    const L = this.index.games.filter(g => (!tc || g.tc === tc) && (!rs || (rs === '!!' ? g.br : rs === 'pz' ? GameCard.linked().has(g.id) : String(g.res) === rs)) && near(g) && (!q || (g.opp + ' ' + g.eco).toLowerCase().includes(q)));
    const order = {best: (a, b) => b.acc - a.acc, worst: (a, b) => (a.acc || 999) - (b.acc || 999), strong: (a, b) => b.op - a.op, weak: (a, b) => a.op - b.op}[by]; if (order) L.sort(order);
    $('r-n').textContent = L.length.toLocaleString('en') + (L.length === 1 ? ' game' : ' games');
    const C = {0: ['−', '#c4453a'], 0.5: ['=', '#7d776f'], 1: ['+', '#6ba53a']};
    $('r-list').innerHTML = L.slice(0, this.shown).map(g => `<button type="button" data-g="${esc(g.id)}"><u class="sqr" style="background:${C[g.res][1]}" aria-label="${g.res === 1 ? 'won' : g.res ? 'draw' : 'lost'}">${C[g.res][0]}</u><b>${esc(g.opp)} (${esc(g.op)})</b><em>${g.acc ? g.acc + '%' : 'new'}</em><small>${g.color === 'w' ? 'White' : 'Black'} · ${esc(App.cap(g.tc))} · ${App.date(g.end)} · ${esc(g.eco)}</small>${g.br ? `<em class="hi">!!${g.br > 1 ? ' ' + g.br : ''}</em>` : ''}</button>`).join('') || '<p>No games match.</p>';
    $('r-more').hidden = L.length <= this.shown;
  }
};
