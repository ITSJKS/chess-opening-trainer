/* Endgames view: theory lessons you play through, and endgames you threw away, against Stockfish. */
const Endgames = {
  data: null, cur: null, mode: 'guide', g: new Chess(), step: 0, busy: false, done: false, miss: 0, helped: false, low: 0, moves: 0, queened: false, token: 0,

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
    $('e-modes').onclick = e => { const b = e.target.closest('[data-m]'); if (b) this.open(this.cur, b.dataset.m); };
    $('e-promo').onclick = e => { const b = e.target.closest('[data-p]'); if (b && this.pending) { const m = this.pending; this.pending = null; $('e-promo').hidden = true; this.apply({...m, promotion: b.dataset.p}); } };
    $('e-learn').onclick = () => App.go('lesson/' + this.KINDS[this.cur?.kind || 'mixed'][2]);
  },

  /* the page with every lesson and every endgame of yours */
  gallery() {
    const D = this.data, kinds = Object.fromEntries(Object.entries(this.KINDS).filter(([k]) => D.mine.some(l => l.kind === k)).map(([k, v]) => [k, v[0]]));
    const lesson = l => `<a class="pos" href="#lesson/${l.id}">${Draw.mini(l.fen, l.fen.split(' ')[1] === 'b')}${this.known(l) ? '<u class="done" title="Learned">✓</u>' : ''}<b>${esc(l.name)}</b><small>${l.goal === 'win' ? 'Win it' : 'Hold the draw'}</small></a>`;
    return new Gallery('endgames', 'Endgames', {
      lessons: {name: 'Lessons', items: D.lessons, key: this.key, href: l => '#lesson/' + l.id, next: () => D.lessons.find(l => !this.known(l)) || D.lessons[0], go: 'Next lesson',
        plain: () => [...new Set(D.lessons.map(l => l.group))].map(g => `<h2>${esc(g)}</h2><div class="grid">${D.lessons.filter(l => l.group === g).map(lesson).join('')}</div>`).join('')},
      mine: {name: 'Your endgames', items: D.mine, key: this.key, href: l => '#endgame/' + l.id, note: a => `${a.filter(l => this.known(l)).length} saved`, card: l => [l.goal === 'win' ? 'Win this one' : 'Hold this one'], group: {name: 'Type', of: l => l.kind, values: () => kinds}}
    });
  },

  key: l => 'e-' + l.id,
  known(l) { return Store.peek('t', this.key(l)).box > 0; },
  say(t, cls) { $('e-msg').textContent = t; $('e-msg').className = cls || ''; },
  icon(k) { const u = $('e-ico'); u.textContent = k ? GRADES[k].s : ''; u.style.background = k ? GRADES[k].c : ''; },
  next() {
    if (this.cur?.gid) { const l = Sift.next(App.endgames.list('mine'), this.cur, this.key); return App.go(l ? 'endgame/' + l.id : 'endgames/mine'); }
    const a = this.data.lessons; App.go('lesson/' + a[(a.indexOf(this.cur) + 1) % a.length].id);
  },
  num(l) { return this.data.lessons.indexOf(l) + 1; },

  open(l, mode) {
    this.token++; GameCard.show('e-game', l);
    const mine = !!l.gid;
    this.mode = mine ? 'play' : mode || 'guide'; const play = this.mode === 'play';
    this.start = play && l.play || l.fen; this.me = this.start.split(' ')[1];
    Object.assign(this, {cur: l, g: new Chess(l.before || this.start), step: 0, busy: false, done: false, miss: 0, helped: false, low: 0, moves: 0, queened: false, arrow: null, hint: null, last: null, badge: null, pending: null});
    $('e-promo').hidden = true; $('e-next').classList.remove('go'); $('e-show').textContent = play ? 'Take back' : 'Show move';
    $('e-top').innerHTML = mine ? `<b>${esc(l.opp)}</b><span>(${esc(l.op)})</span>` : `<b>${play ? 'Stockfish' : 'Opponent'}</b>`;
    $('e-bot').innerHTML = `<b>${esc(Review.index.user)}</b><span>${this.me === 'w' ? 'White' : 'Black'}, ${l.goal === 'win' ? 'playing to win' : 'holding the draw'}</span>`;
    $('e-name').textContent = l.goal === 'win' ? 'Play for the win' : 'Hold the draw'; $('e-modes').hidden = $('e-theory').hidden = mine; $('e-own').hidden = !mine;
    $('e-back').href = mine ? '#endgames/mine' : '#endgames/lessons'; this.icon(null);
    this.say(play ? this.task() : l.goal === 'win' ? 'Find the first winning move.' : 'Find the move that holds the draw.');
    if (mine) this.theoryMine(l); else this.theory(l);
    this.draw();
    if (l.before) { this.busy = true; const tok = this.token; setTimeout(() => { if (tok !== this.token) return; this.push(l.last); this.busy = false; this.draw(); }, 450); }
  },

  task() {
    const l = this.cur;
    return l.goal === 'draw' ? `Hold the draw for ${this.need()} moves against Stockfish.` : l.mate ? 'Checkmate Stockfish.' : 'Win it against Stockfish.';
  },
  need() { return this.cur.gid ? 20 : 15; },

  theory(l) {
    $('e-title').textContent = l.name; $('e-pos').textContent = `Lesson ${this.num(l)} of ${this.data.lessons.length}: ${l.group.toLowerCase()}`; $('e-idea').innerHTML = l.idea.map(p => `<p>${esc(p)}</p>`).join('');
    $('e-rules').innerHTML = l.rules.map(r => `<li>${esc(r)}</li>`).join(''); $('e-rules').hidden = false;
    document.querySelectorAll('#e-modes button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === this.mode));
  },
  theoryMine(l) {
    const [name, tip] = this.KINDS[l.kind], san = new Chess(l.fen).move(uciMove(l.played))?.san;
    const L = App.endgames.list('mine'), at = L.indexOf(l); $('e-title').textContent = name; $('e-pos').innerHTML = `${at < 0 ? 'Outside your current filters' : `${at + 1} of ${L.length} in your list`} ${Draw.stars(l.stars)}`;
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
    $('e-next').classList.toggle('go', ok); this.draw();
  },

  draw() {
    const l = this.cur, fresh = this.mode === 'guide' && !this.step;
    this.board.show(this.g, this.me === 'b', {last: this.last, badge: this.badge, arrows: this.arrow ? [this.arrow] : [], hint: this.hint, flash: this.flash, marks: fresh ? l.marks : null, can: this.busy || this.done || this.pending ? null : this.me});
    this.flash = null;
  }
};
