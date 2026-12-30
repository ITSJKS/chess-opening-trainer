/* Endgames view: theory lessons you play through, and endgames you threw away, against Stockfish. */
const Endgames = {
  data: null, cur: null, mode: 'guide', g: new Chess(), step: 0, busy: false, done: false, miss: 0, helped: false, low: 0, moves: 0, queened: false, filter: 'all', token: 0,

  KINDS: {
    pawn: ['Pawn endings', 'Get your king in front of your pawns and count the tempo moves. One king step usually decides it.', 'opp'],
    rook: ['Rook endings', 'Keep the rook active, even at the cost of a pawn. Put it behind passed pawns, yours or theirs, and cut their king off.', 'philidor'],
    minor: ['Bishops and knights', 'Bring the king to the centre first. Put your pawns on the opposite colour to your own bishop, and keep a knight close to a passed pawn.', 'wrong'],
    opposite: ['Opposite bishops', 'An extra pawn often isn\'t enough. The side that is better needs passed pawns far apart, and the defender needs a block on one colour.', 'ocb'],
    queen: ['Queen endings', 'The furthest passed pawn matters more than the number of pawns. Keep your king away from open lines and watch for perpetual check.', 'qp'],
    queenpawn: ['Queen against pawns', 'Come closer with checks and force their king in front of its own pawn.', 'qp'],
    mixed: ['Mixed pieces', 'Before every trade, picture the ending that is left. Swap pieces when you are ahead and pawns when you are behind.', 'lucena']
  },

  async init() {
    this.data = await (await fetch('data/endgames.json')).json(); await Review.ready;
    this.board = new Board($('e-board'), m => this.played(m));
    const on = (id, f) => { $(id).onclick = f; };
    on('e-next', () => this.next()); on('e-hint', () => this.hintMove()); on('e-show', () => this.mode === 'play' ? this.takeBack() : this.reveal());
    on('e-again', () => this.cur && this.open(this.cur, this.mode));
    GameCard.bind('e-game'); Sift.mount('e-sift', 'mine', () => { this.renderMine(); this.open(this.pool()[0]); });
    $('e-modes').onclick = e => { const b = e.target.closest('[data-m]'); if (b) this.open(this.cur, b.dataset.m); };
    $('e-promo').onclick = e => { const b = e.target.closest('[data-p]'); if (b && this.pending) { const m = this.pending; this.pending = null; $('e-promo').hidden = true; this.apply({...m, promotion: b.dataset.p}); } };
    const list = (id, rows) => { $(id).onclick = e => { const b = e.target.closest('[data-id]'); if (b) { this.open(this.data[rows].find(l => l.id === b.dataset.id)); App.toBoard('e-board'); } }; };
    list('e-list', 'lessons'); list('e-mine', 'mine');
    $('e-kinds').onclick = e => { const b = e.target.closest('[data-kind]'); if (b) { this.filter = b.dataset.kind; this.renderMine(); this.open(this.pool()[0]); } };
    $('e-learn').onclick = () => { App.tab('endgames', 'lessons'); this.open(this.data.lessons.find(l => l.id === this.KINDS[this.cur?.kind || 'mixed'][2])); };
    document.querySelector('[data-view=endgames] .tabs').addEventListener('click', e => {
      const t = e.target.closest('[data-tab]')?.dataset.tab; if (!t || (t === 'mine') === !!this.cur?.gid) return;
      this.open(t === 'mine' ? this.pool()[0] : this.data.lessons.find(l => !this.known(l)) || this.data.lessons[0]);
    });
    this.renderList(); this.renderMine();
  },

  key: l => 'e-' + l.id,
  known(l) { return Store.peek('t', this.key(l)).box > 0; },
  sifted() { return Sift.apply('mine', this.data.mine, this.key); },
  pool() { return this.sifted().filter(l => this.filter === 'all' || l.kind === this.filter); },
  say(t, cls) { $('e-msg').textContent = t; $('e-msg').className = cls || ''; },
  icon(k) { const u = $('e-ico'); u.textContent = k ? GRADES[k].s : ''; u.style.background = k ? GRADES[k].c : ''; },
  next() { if (this.cur?.gid || !this.cur) return this.open(Sift.next(this.pool(), this.cur, this.key)); const a = this.data.lessons; this.open(a[(a.indexOf(this.cur) + 1) % a.length]); },
  num(l) { return this.data.lessons.indexOf(l) + 1; },

  open(l, mode) {
    this.token++; GameCard.show('e-game', l);
    if (!l) { this.cur = null; this.done = true; this.icon(null); $('e-name').textContent = 'Nothing matches'; this.say('Change or clear your filters.'); return; }
    const mine = !!l.gid;
    this.mode = mine ? 'play' : mode || 'guide'; const play = this.mode === 'play';
    this.start = play && l.play || l.fen; this.me = this.start.split(' ')[1];
    Object.assign(this, {cur: l, g: new Chess(l.before || this.start), step: 0, busy: false, done: false, miss: 0, helped: false, low: 0, moves: 0, queened: false, arrow: null, hint: null, last: null, badge: null, pending: null});
    $('e-promo').hidden = true; $('e-next').classList.remove('go'); $('e-show').textContent = play ? 'Take back' : 'Show move';
    $('e-top').innerHTML = mine ? `<b>${esc(l.opp)}</b><span>(${esc(l.op)})</span>` : `<b>${play ? 'Stockfish' : 'Opponent'}</b>`;
    $('e-bot').innerHTML = `<b>${esc(Review.index.user)}</b><span>${this.me === 'w' ? 'White' : 'Black'}, ${l.goal === 'win' ? 'playing to win' : 'holding the draw'}</span>`;
    $('e-name').textContent = mine ? (l.goal === 'win' ? 'Win this one' : 'Hold this one') : l.name; this.icon(null);
    this.say(play ? this.task() : l.goal === 'win' ? 'Find the first winning move.' : 'Find the move that holds the draw.');
    if (mine) this.theoryMine(l); else this.theory(l);
    document.querySelectorAll('#e-list button,#e-mine button').forEach(b => b.classList.toggle('cur', b.dataset.id === l.id)); this.draw();
    if (l.before) { this.busy = true; const tok = this.token; setTimeout(() => { if (tok !== this.token) return; this.push(l.last); this.busy = false; this.draw(); }, 450); }
  },

  task() {
    const l = this.cur;
    return l.goal === 'draw' ? `Hold the draw for ${this.need()} moves against Stockfish.` : l.mate ? 'Checkmate Stockfish.' : 'Win it against Stockfish.';
  },
  need() { return this.cur.gid ? 20 : 15; },

  theory(l) {
    $('e-title').textContent = l.name; $('e-idea').innerHTML = l.idea.map(p => `<p>${esc(p)}</p>`).join('');
    $('e-rules').innerHTML = l.rules.map(r => `<li>${esc(r)}</li>`).join(''); $('e-rules').hidden = false;
    document.querySelectorAll('#e-modes button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === this.mode));
  },
  theoryMine(l) {
    const [name, tip] = this.KINDS[l.kind], san = new Chess(l.fen).move(uciMove(l.played))?.san;
    $('e-mtitle').textContent = name;
    $('e-mtext').textContent = `${l.goal === 'win' ? 'You were winning here' : 'This was level'} with ${App.clock(l.clk)} left. You played ${san}, and it became ${l.after <= -350 ? 'lost' : 'a draw'}.`;
    $('e-mtip').textContent = tip; $('e-mline').hidden = true;
  },

  push(u) { const m = this.g.move(typeof u === 'string' ? uciMove(u) : u); if (m) this.last = [m.from, m.to]; return m; },

  played(mv) {
    if (this.busy || this.done) return;
    if (mv.promotion) { this.pending = mv; $('e-promo').hidden = false; this.say('Promote to which piece?'); this.draw(); return; }
    this.apply(mv);
  },
  apply(mv) {
    $('e-promo').hidden = true;
    const prev = this.last, m = this.push(mv); if (!m) return; const uci = m.from + m.to + (m.promotion || '');
    this.arrow = this.hint = this.badge = null;
    if (this.mode === 'play') return this.answer(m);
    const l = this.cur, ok = l.ok[this.step] || [], tok = this.token;
    if (uci === l.line[this.step]) return this.good(m);
    const fine = ok.includes(uci), stale = this.g.in_stalemate(); this.busy = true;
    if (fine) this.say(`${m.san} also ${l.goal === 'win' ? 'wins' : 'draws'}. Look for the move this lesson is about.`);
    else { this.miss++; this.flash = [m.to, 'f-bad']; this.icon('miss'); this.say(stale ? `${m.san} is stalemate.` : l.goal === 'win' ? `${m.san} throws the win away.` : `${m.san} loses.`, 'bad'); }
    this.draw();
    setTimeout(() => { if (tok !== this.token) return; this.g.undo(); this.last = prev; this.busy = false; this.draw(); }, fine ? 1300 : 1000);
  },

  good(m) {
    const l = this.cur, i = this.step, only = l.only.includes(i), k = only ? 'great' : 'best', tok = this.token;
    this.step++; this.badge = {sq: m.to, k}; this.icon(k);
    this.say(l.notes[i] || (only ? 'The only move that works.' : 'Yes.'), 'ok');
    if (this.step >= l.line.length) return this.finish(true);
    this.busy = true; this.draw();
    setTimeout(() => {
      if (tok !== this.token) return; this.badge = null; this.push(l.line[this.step++]); this.busy = false;
      if (this.step >= l.line.length) this.finish(true); else this.draw();
    }, 900);
  },

  async hintMove() {
    if (this.busy || this.done || !this.cur) return; this.helped = true;
    if (this.mode === 'guide') {
      const u = this.cur.line[this.step], a = {from: u.slice(0, 2), to: u.slice(2, 4)};
      if (this.hint) this.arrow = a; else this.hint = a.from; return this.draw();
    }
    const tok = this.token, fen = this.g.fen(), a = await Engine.ask({fen, time: 600}).catch(() => null);
    if (!a?.best || tok !== this.token || this.g.fen() !== fen) return;
    this.arrow = {from: a.best.slice(0, 2), to: a.best.slice(2, 4)}; this.draw();
  },
  reveal() {
    if (this.busy || this.done || !this.cur) return; this.helped = true; this.arrow = this.hint = this.pending = null; $('e-promo').hidden = true;
    this.good(this.push(this.cur.line[this.step]));
  },
  takeBack() {
    if (this.mode !== 'play' || !this.moves) return; this.token++; this.helped = true;
    if (this.g.turn() === this.me) this.g.undo(); this.g.undo(); this.moves--; this.low = 0;
    Object.assign(this, {busy: false, done: false, last: null, badge: null, arrow: null, pending: null}); $('e-next').classList.remove('go'); this.icon(null); this.say('Your move again.'); this.draw();
  },

  /* what is on the board for one side, kings left out */
  men(c) { return this.g.board().flat().filter(p => p && p.color === c && p.type !== 'k').map(p => p.type).join(''); },

  /* playing it out: Stockfish answers, and we watch whether the result is still there */
  async answer(m) {
    const l = this.cur, g = this.g, win = l.goal === 'win', them = this.me === 'w' ? 'b' : 'w'; this.moves++; if (m.promotion) this.queened = true;
    if (g.in_checkmate()) return this.finish(true, 'Checkmate.');
    if (g.in_stalemate() && win) return this.finish(false, 'Stalemate. Their king had no move and wasn\'t in check.');
    if (g.game_over()) return this.finish(!win, 'The game is a draw.');
    if (win && !l.mate && !this.men(them) && /[qr]/.test(this.men(this.me))) return this.finish(true, 'Only their king is left. This is won.');
    this.busy = true; this.say(win ? 'Stockfish is thinking…' : `Move ${this.moves} of ${this.need()}. Stockfish is thinking…`); this.draw();
    const tok = this.token, a = await Engine.ask({fen: g.fen(), time: 450, level: 20}).catch(() => null); if (tok !== this.token) return;
    if (!a?.best) { this.busy = false; this.say('The engine did not answer. Restart to try again.', 'bad'); return; }
    const e = a.lines[0]?.e ?? 0, cp = (this.me === 'w' ? 1 : -1) * Score.cp(e), mated = cp < -9000;
    this.push(a.best); this.busy = false;
    if (g.in_checkmate()) return this.finish(false, 'You were checkmated.');
    if (g.game_over()) return this.finish(!win, 'The game is a draw.');
    if (win) {
      if (!l.mate && (this.queened ? cp >= 600 : l.gid && this.moves >= 6 && cp >= 1000)) return this.finish(true, 'Stockfish has nothing left. This is won.');
      this.low = cp < 40 ? this.low + 1 : 0;
      if (this.low >= 2) return this.finish(false, cp < -300 ? 'Stockfish is winning now.' : 'Stockfish sees a draw now. The win has slipped.');
      this.say(this.moves === 1 ? 'Your move. Keep going.' : `Your move ${this.moves + 1}.`);
    } else {
      if (mated || (cp <= -600 && (l.gid || this.men(them).includes('q')))) return this.finish(false, 'Stockfish is winning now. The draw has slipped.');
      if (this.moves >= this.need()) return this.finish(true, `You held for ${this.moves} moves.`);
      this.say(`Held for ${this.moves} of ${this.need()} moves. Your move.`);
    }
    this.draw();
  },

  finish(ok, text) {
    this.done = true; const l = this.cur, perfect = ok && !this.miss && !this.helped, note = $('e-msg').textContent;
    const when = Store.when(Store.grade('t', this.key(l), perfect));
    this.icon(ok ? 'best' : 'miss'); if (this.mode === 'guide') this.say(`${note} ${perfect ? `Lesson learned. It comes back ${when}.` : 'Now try it without help.'}`, 'ok');
    else this.say(`${text} ${ok ? '' : 'Take back or restart.'}`.trim(), ok ? 'ok' : 'bad');
    if (l.gid) { $('e-mline').hidden = false; $('e-mline').textContent = 'Stockfish\'s line: ' + sanLine(l.fen, l.line, 9); }
    $('e-next').classList.toggle('go', ok); this.draw(); App.stats(); this.renderList(); this.renderMine();
  },

  draw() {
    const l = this.cur, fresh = this.mode === 'guide' && !this.step;
    this.board.show(this.g, this.me === 'b', {last: this.last, badge: this.badge, arrows: this.arrow ? [this.arrow] : [], hint: this.hint, flash: this.flash, marks: fresh ? l.marks : null, can: this.busy || this.done || this.pending ? null : this.me});
    this.flash = null;
  },

  row(l, title, small) {
    const r = Store.peek('t', this.key(l)), ok = r.box > 0;
    return `<button type="button" data-id="${l.id}" class="${l === this.cur ? 'cur' : ''}"><u style="background:${ok ? GRADES.best.c : r.seen ? GRADES.mistake.c : '#5a554e'}">${ok ? '✓' : r.seen ? '↻' : l.gid ? '?' : this.num(l)}</u><b>${esc(title)}</b><em class="st"${l.stars ? ` aria-label="difficulty ${l.stars} of 5"` : ''}>${'★'.repeat(l.stars || 0)}</em><small>${esc(small)}</small></button>`;
  },
  renderList() {
    let group = '', h = '';
    for (const l of this.data.lessons) { if (l.group !== group) h += `<h3>${esc(group = l.group)}</h3>`; h += this.row(l, l.name, l.goal === 'win' ? 'Win' : 'Hold the draw'); }
    $('e-list').innerHTML = h;
  },
  renderMine() {
    const all = this.sifted(), n = {}; for (const l of this.data.mine) n[l.kind] = 0; for (const l of all) n[l.kind]++;
    $('e-kinds').innerHTML = [['all', all.length], ...Object.entries(n).sort((a, b) => b[1] - a[1])].map(([k, c]) => `<button type="button" data-kind="${k}" aria-pressed="${this.filter === k}">${k === 'all' ? 'All' : esc(this.KINDS[k][0])}<span>${c}</span></button>`).join('');
    $('e-mine').innerHTML = all.filter(l => this.filter === 'all' || l.kind === this.filter).map(l => this.row(l, `vs ${l.opp} (${l.op})`, `${l.goal === 'win' ? 'Was winning' : 'Was level'} · ${Sift.result(l.res)} · ${App.cap(l.tc)} · ${App.date(l.end)}`)).join('') || '<p class="help">Nothing matches.</p>';
  }
};
