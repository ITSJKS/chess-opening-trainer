/* Tactics view: sacrifices and combinations you missed, as puzzles, and the brilliant moves you played. */
const Tactics = {
  data: null, cur: null, g: new Chess(), step: 0, busy: false, done: false, miss: 0, helped: false, filter: 'all', show: false, token: 0,

  async init() {
    this.data = await (await fetch('data/tactics.json')).json();
    this.board = new Board($('t-board'), m => this.played(m));
    $('t-hint').onclick = () => this.hintMove(); $('t-show').onclick = () => this.solve();
    $('t-next').onclick = () => this.next();
    $('t-game').onclick = () => this.cur && Review.openGame(this.cur.gid, this.cur.ply + (this.show ? 1 : 0));
    $('t-motifs').onclick = e => { const b = e.target.closest('[data-theme]'); if (b) { this.filter = b.dataset.theme; this.renderList(); this.open(this.pick()); } };
    const list = (id, rows) => { $(id).onclick = e => { const b = e.target.closest('[data-id]'); if (b) { this.open(this.data[rows].find(p => p.id === b.dataset.id)); App.toBoard('t-board'); } }; };
    list('t-list', 'puzzles'); list('t-played', 'brilliants');
    $('t-lesson').textContent = `You have played ${this.data.total} sound sacrifices in your ${Review.index ? Review.index.games.length.toLocaleString('en') + ' ' : ''}games, each checked by Stockfish. Choose one to replay it.`;
    this.renderList(); this.renderPlayed();
  },

  pool() { return this.data.puzzles.filter(p => this.filter === 'all' || p.theme === this.filter); },
  pick() {
    const now = Date.now(), st = p => Store.peek('t', p.id), all = this.pool().filter(p => p !== this.cur);
    const due = all.filter(p => st(p).seen && st(p).due <= now), fresh = all.filter(p => !st(p).seen);
    const src = due.length && (Math.random() < .5 || !fresh.length) ? due : fresh.length ? fresh.slice(0, 8) : all;
    return src[Math.floor(Math.random() * src.length)] || this.pool()[0];
  },
  next() {
    if (!this.show) return this.open(this.pick());
    const b = this.data.brilliants; this.open(b[(b.indexOf(this.cur) + 1) % b.length]);
  },

  say(t, cls) { $('t-msg').textContent = t; $('t-msg').className = cls || ''; },
  icon(k) { const u = $('t-ico'); u.textContent = k ? GRADES[k].s : ''; u.style.background = k ? GRADES[k].c : ''; },

  open(p) {
    this.token++; this.cur = p; $('t-next').classList.remove('go'); $('t-after').hidden = true;
    if (!p) { $('t-name').textContent = 'No puzzles here'; this.say('Choose another type.'); return; }
    this.show = !!p.san;
    Object.assign(this, {g: new Chess(p.before || p.fen), step: 0, busy: false, done: false, miss: 0, helped: false, arrow: null, hint: null, last: null, badge: null});
    this.me = p.fen.split(' ')[1]; $('t-hint').hidden = $('t-show').hidden = this.show;
    const me = `<b>${esc(Review.index.user)}</b><time>${p.clk != null ? App.clock(p.clk) : ''}</time>`;
    $('t-top').innerHTML = `<b>${esc(p.opp)}</b><span>(${esc(p.op)})</span>`; $('t-bot').innerHTML = me;
    document.querySelectorAll('#t-list button,#t-played button').forEach(b => b.classList.toggle('cur', b.dataset.id === p.id));
    this.draw();
    if (this.show) return this.replay();
    this.icon(null); $('t-name').textContent = (this.me === 'w' ? 'White' : 'Black') + ' to move';
    this.say(p.mate > 0 ? 'There is a forced mate.' : 'Find the winning move you missed.');
    if (p.before) {
      this.busy = true; const tok = this.token;
      setTimeout(() => { if (tok !== this.token) return; this.push(p.last); this.busy = false; this.draw(); }, 450);
    }
  },

  push(u) { const m = this.g.move(uciMove(u)); this.last = m && [m.from, m.to]; return m; },

  /* show one of your own brilliant moves, then how it works */
  async replay() {
    const p = this.cur, tok = this.token, live = async ms => { await wait(ms); return tok === this.token; }; this.busy = true;
    $('t-name').textContent = p.san + '!!'; this.icon('brilliant');
    this.say(`${App.cap(p.tc)} game against ${p.opp}, ${App.date(p.end)}. You ${p.res === 1 ? 'won' : p.res ? 'drew' : 'lost'}.`);
    $('t-sol').textContent = sanLine(p.fen, p.sol, 9); $('t-why').textContent = p.text; $('t-after').hidden = false;
    if (p.before) { if (!await live(450)) return; this.push(p.last); this.draw(); }
    if (!await live(800)) return;
    this.push(p.sol[0]); this.badge = {sq: p.sol[0].slice(2, 4), k: 'brilliant'}; this.draw();
    for (const u of p.sol.slice(1)) { if (!await live(1100)) return; this.badge = null; this.push(u); this.draw(); }
    this.done = true; $('t-next').classList.add('go');
  },

  played(mv) {
    if (this.busy || this.done) return;
    const want = this.cur.sol[this.step], prev = this.last, m = this.g.move({...mv, promotion: want[4] || mv.promotion}); if (!m) return;
    const uci = m.from + m.to + (m.promotion || '');
    if (uci === want || this.g.in_checkmate()) {
      const first = !this.step; this.last = [m.from, m.to]; this.arrow = this.hint = null; this.step++;
      this.badge = {sq: m.to, k: first && this.cur.kind === 'sac' ? 'brilliant' : 'best'};
      if (this.step >= this.cur.sol.length || this.g.in_checkmate()) return this.finish();
      this.busy = true; this.icon(this.badge.k); this.say(first && this.cur.kind === 'sac' ? 'Brilliant! Now finish it.' : 'Yes. Keep going.', 'ok'); this.draw(); const tok = this.token;
      setTimeout(() => { if (tok !== this.token) return; this.badge = null; this.push(this.cur.sol[this.step++]); this.busy = false; this.draw(); }, 700);
      return;
    }
    this.miss++; this.busy = true; this.last = [m.from, m.to]; this.flash = [m.to, 'f-bad']; this.icon('miss');
    this.say(uci === this.cur.played ? `${m.san} is what you played in the game. There is better.` : `${m.san} isn't it. Try again.`, 'bad'); this.draw();
    const tok = this.token;
    setTimeout(() => { if (tok !== this.token) return; this.g.undo(); this.last = prev; this.busy = false; this.draw(); }, 800);
  },

  expected() { const u = this.cur.sol[this.step]; return {from: u.slice(0, 2), to: u.slice(2, 4)}; },
  hintMove() {
    if (this.busy || this.done || !this.cur) return; this.helped = true;
    if (this.hint) this.arrow = this.expected(); else { this.hint = this.expected().from; this.say(this.cur.motif + '. Use the highlighted piece.'); }
    this.draw();
  },
  async solve() {
    if (this.busy || this.done || !this.cur) return; this.helped = true; this.busy = true; const tok = this.token;
    while (this.step < this.cur.sol.length) {
      const first = !this.step; this.push(this.cur.sol[this.step++]); this.hint = this.arrow = null;
      this.badge = first && this.cur.kind === 'sac' ? {sq: this.last[1], k: 'brilliant'} : null; this.draw();
      await wait(900); if (tok !== this.token) return;
    }
    this.busy = false; this.finish();
  },

  finish() {
    this.done = true; const p = this.cur, perfect = !this.miss && !this.helped;
    const w = Store.when(Store.grade('t', p.id, perfect));
    this.icon(p.kind === 'sac' ? 'brilliant' : 'best'); $('t-name').textContent = p.motif;
    this.say(perfect ? `Solved. It comes back ${w}.` : 'Solved with help. It comes back soon.', perfect ? 'ok' : '');
    const m = new Chess(p.fen).move(uciMove(p.played));
    $('t-sol').textContent = sanLine(p.fen, p.line || p.sol, 9);
    $('t-why').textContent = (p.mate > 0 ? 'It forces mate. ' : p.kind !== 'sac' && p.gain < 90 ? `It wins ${App.material(p.gain)}. ` : '') + `In the game you played ${m ? m.san : p.played}, and your winning chances fell by ${Math.round(p.loss)} points.`;
    $('t-after').hidden = false; $('t-next').classList.add('go'); this.draw(); App.stats(); this.renderList();
  },

  draw() {
    this.board.show(this.g, this.me === 'b', {last: this.last, badge: this.badge, arrows: this.arrow ? [this.arrow] : [], hint: this.hint, flash: this.flash, can: this.show || this.busy || this.done ? null : this.me});
    this.flash = null;
  },

  renderList() {
    const n = {}, all = this.data.puzzles; for (const p of all) n[p.theme] = (n[p.theme] || 0) + 1;
    $('t-motifs').innerHTML = [['all', all.length], ...Object.entries(n).sort((a, b) => (b[0] === 'Sacrifices') - (a[0] === 'Sacrifices') || (b[0] === 'Mates') - (a[0] === 'Mates') || b[1] - a[1])].map(([k, c]) => `<button type="button" data-theme="${esc(k)}" aria-pressed="${this.filter === k}">${k === 'all' ? 'All' : esc(k)}<span>${c}</span></button>`).join('');
    const ps = this.pool(), solved = ps.filter(p => Store.peek('t', p.id).box > 0).length;
    $('t-count').textContent = `${solved} of ${ps.length} solved. Hardest first. You had at least 20 seconds left in every one.`;
    $('t-list').innerHTML = ps.slice(0, 150).map(p => {
      const r = Store.peek('t', p.id), ok = r.box > 0;
      return `<button type="button" data-id="${p.id}" class="${p === this.cur ? 'cur' : ''}"><u style="background:${ok ? GRADES.best.c : r.seen ? GRADES.mistake.c : '#5a554e'}">${ok ? '✓' : r.seen ? '↻' : '?'}</u><b>vs ${esc(p.opp)} (${esc(p.op)})</b><em class="st" aria-label="difficulty ${p.stars} of 5">${'★'.repeat(p.stars)}</em><small>${App.cap(p.tc)} · ${App.date(p.end)}${p.clk != null ? ' · ' + App.clock(p.clk) + ' left' : ''}</small></button>`;
    }).join('');
  },
  renderPlayed() {
    $('t-played').innerHTML = this.data.brilliants.map(p => `<button type="button" data-id="${p.id}"><u style="background:${GRADES.brilliant.c}">!!</u><b>${esc(p.san)} · ${esc(p.motif.toLowerCase())}${p.times > 1 ? ' ×' + p.times : ''}</b><em>${p.res === 1 ? 'Won' : p.res ? 'Draw' : 'Lost'}</em><small>vs ${esc(p.opp)} · ${App.cap(p.tc)} · ${App.date(p.end)}</small></button>`).join('');
  }
};
