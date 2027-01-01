/* Tactics view: combinations and mates you missed, as puzzles, and the brilliant moves you played. */
const Tactics = {
  data: null, cur: null, g: new Chess(), step: 0, busy: false, done: false, miss: 0, helped: false, set: 'puzzles', show: false, token: 0,

  async init() {
    const [a, b] = await Promise.all(['tactics', 'mates'].map(async f => (await fetch(`data/${f}.json`)).json())); this.data = {...a, ...b}; await Review.ready;
    this.board = new Board($('t-board'), m => this.played(m));
    $('t-hint').onclick = () => this.hintMove(); $('t-show').onclick = () => this.solve();
    $('t-next').onclick = () => { const L = App.puzzles.list(this.from), p = this.show ? Sift.next(L, this.cur, undefined, true) : Train.pick(L, this.cur); App.go(p ? `puzzle/${p.id}/${this.from}` : 'puzzles/' + this.from); };
  },

  /* the page with every puzzle */
  gallery() {
    const D = this.data, themes = {}, to = k => p => `#puzzle/${p.id}/${k}`, solved = a => `${a.filter(p => Store.peek('t', p.id).box > 0).length} solved`; for (const p of D.puzzles) themes[p.theme] = p.theme;
    const techs = Object.fromEntries(D.techs.map(t => [t.id, t.name])), pieces = {5: 'Queen', 4: 'Rook', 3: 'Bishop', 2: 'Knight'};
    const shine = k => ({group: {name: 'You give up a', of: p => String(p.piece), values: () => pieces}, info: a => (k === 'missed' ? Train.strip(a) : '') + Brilliant.tally(k), click: e => Brilliant.click(e, k, () => App.puzzles.render())});
    const type = p => p.tech ? 'mate' : p.kind === 'sac' ? 'gem' : 'combo', title = p => p.tech ? `Mate in ${p.n}` : p.motif;
    return new Gallery('puzzles', 'Puzzles', {
      mix: {name: 'Mixed', get items() { return [...new Map([...Brilliant.list('missed'), ...D.puzzles, ...D.mates].map(p => [p.id, p])).values()]; }, href: to('mix'), train: true, note: solved, card: p => [title(p)], info: a => Train.strip(a),
        group: {name: 'Type', of: type, values: () => ({mate: 'Mates', combo: 'Combinations', gem: 'Brilliant moves'})}},
      mates: {name: 'Missed mates', items: D.mates, href: to('mates'), train: true, note: solved, card: p => [`Mate in ${p.n}`], group: {name: 'Technique', of: p => p.tech, values: () => techs},
        info: a => { const t = D.techs.find(t => t.id === Sift.state('mates').group); return Train.strip(a) + (t ? `<div class="tech">${t.demo ? Draw.mini(t.demo[0]) : ''}<div><h2>${esc(t.name)}</h2><p><b>When to look for it.</b> ${esc(t.spot)}</p><p><b>How it works.</b> ${esc(t.how)}</p></div></div>` : ''); }},
      puzzles: {name: 'Combinations', items: D.puzzles, href: to('puzzles'), train: true, note: solved, card: p => [p.motif], info: a => Train.strip(a), group: {name: 'Theme', of: p => p.theme, values: () => themes}},
      played: {name: 'Brilliant moves', get items() { return Brilliant.list('played'); }, href: to('played'), all: true, sort: 'new', go: 'Replay them', card: p => [p.san + '!!'], ...shine('played')},
      missed: {name: 'Missed brilliants', get items() { return Brilliant.list('missed'); }, href: to('missed'), train: true, sort: 'new', note: solved, card: p => [p.motif], ...shine('missed')}
    });
  },

  say(t, cls) { $('t-msg').textContent = t; $('t-msg').className = cls || ''; },
  icon(k) { const u = $('t-ico'); u.textContent = k ? GRADES[k].s : ''; u.style.background = k ? GRADES[k].c : ''; },

  open(p, from) {
    this.token++; this.cur = p; $('t-next').classList.remove('go'); $('t-after').hidden = true;
    GameCard.show('t-game', p, p.ply + (p.san ? 1 : 0));
    this.show = !!p.san; this.set = p.san ? 'played' : p.tech ? 'mates' : p.kind === 'sac' ? 'missed' : 'puzzles';
    this.from = from || this.set; $('t-back').href = '#puzzles/' + this.from; this.won = null; $('t-rate').hidden = this.show;
    $('t-title').textContent = {played: 'Brilliant move', missed: 'Missed brilliant', mates: 'Missed mate', puzzles: 'Missed combination'}[this.set]; $('t-pos').innerHTML = (p.stars ? Draw.stars(p.stars) + ' ' : '') + (this.show ? '' : `Puzzle rating ${Train.of(p)}, ${Store.peek('t', p.id).seen ? 'seen before' : 'new to you'}`);
    if (!this.show) { Train.shown(p); $('t-rate').innerHTML = Train.badge(); }
    Object.assign(this, {g: new Chess(p.before || p.fen), step: 0, busy: false, done: false, miss: 0, helped: false, arrow: null, hint: null, last: null, badge: null});
    this.me = p.fen.split(' ')[1]; $('t-hint').hidden = $('t-show').hidden = this.show;
    const me = `<b>${esc(Review.index.user)}</b><time>${p.clk != null ? App.clock(p.clk) : ''}</time>`;
    $('t-top').innerHTML = `<b>${esc(p.opp)}</b><span>(${esc(p.op)})</span>`; $('t-bot').innerHTML = me;
    this.draw();
    if (this.show) return this.replay();
    this.icon(null); $('t-name').textContent = (this.me === 'w' ? 'White' : 'Black') + ' to move';
    this.say(p.tech ? `You missed mate in ${p.n} here. Find it.` : this.set === 'missed' ? 'There is a brilliant sacrifice here. Find it.' : p.mate > 0 ? 'There is a forced mate.' : 'Find the winning move you missed.');
    if (p.before) {
      this.busy = true; const tok = this.token;
      setTimeout(() => { if (tok !== this.token) return; this.push(p.last); this.busy = false; this.draw(); }, 450);
    }
  },

  /* your first try counts, and only once */
  settle(won) { if (this.won != null) return; this.won = won; $('t-rate').innerHTML = Train.badge(this.change = Train.settle(this.cur, won)); },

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
    if (this.cur.alts?.[this.step / 2]?.includes(uci)) { // a different mate, just as fast
      this.g.undo(); this.say(`${m.san} mates just as fast. Try the other way too.`, 'ok'); return this.draw();
    }
    this.miss++; this.settle(false); this.busy = true; this.last = [m.from, m.to]; this.flash = [m.to, 'f-bad']; this.icon('miss');
    this.say(uci === this.cur.played ? `${m.san} is what you played in the game. There is better.` : `${m.san} isn't it. Try again.`, 'bad'); this.draw();
    const tok = this.token;
    setTimeout(() => { if (tok !== this.token) return; this.g.undo(); this.last = prev; this.busy = false; this.draw(); }, 800);
  },

  expected() { const u = this.cur.sol[this.step]; return {from: u.slice(0, 2), to: u.slice(2, 4)}; },
  hintMove() {
    if (this.busy || this.done || !this.cur) return; this.helped = true; this.settle(false);
    if (this.hint) this.arrow = this.expected(); else { this.hint = this.expected().from; this.say((this.cur.tech ? this.techOf(this.cur).name : this.cur.motif) + '. Use the highlighted piece.'); }
    this.draw();
  },
  async solve() {
    if (this.busy || this.done || !this.cur) return; this.helped = true; this.settle(false); this.busy = true; const tok = this.token;
    while (this.step < this.cur.sol.length) {
      const first = !this.step; this.push(this.cur.sol[this.step++]); this.hint = this.arrow = null;
      this.badge = first && this.cur.kind === 'sac' ? {sq: this.last[1], k: 'brilliant'} : null; this.draw();
      await wait(900); if (tok !== this.token) return;
    }
    this.busy = false; this.finish();
  },

  finish() {
    this.done = true; const p = this.cur, perfect = !this.miss && !this.helped; this.settle(perfect);
    this.icon(p.kind === 'sac' ? 'brilliant' : 'best'); $('t-name').textContent = p.tech ? this.techOf(p).name : p.motif;
    this.say(perfect ? `Solved first time: ${Train.sign(this.change)}, so your puzzle rating is ${Train.s.r}.` : `Not first time: ${Train.sign(this.change)}. This one will come up again later.`, perfect ? 'ok' : '');
    const m = new Chess(p.fen).move(uciMove(p.played));
    $('t-sol').textContent = sanLine(p.fen, p.line || p.sol, 9);
    if (p.tech) { const t = this.techOf(p); $('t-why').textContent = `${t.name}. ${t.how} In the game you played ${m ? m.san : p.played} and ${p.res === 1 ? 'still won' : p.res ? 'only drew' : 'lost'}.`; }
    else $('t-why').textContent = (p.text ? p.text + ' ' : p.mate > 0 ? 'It forces mate. ' : p.kind !== 'sac' && p.gain < 90 ? `It wins ${App.material(p.gain)}. ` : '') + `In the game you played ${m ? m.san : p.played}, and your winning chances fell by ${Math.round(p.loss)} points.`;
    $('t-after').hidden = false; $('t-next').classList.add('go'); this.draw();
  },

  draw() {
    this.board.show(this.g, this.me === 'b', {last: this.last, badge: this.badge, arrows: this.arrow ? [this.arrow] : [], hint: this.hint, flash: this.flash, can: this.show || this.busy || this.done ? null : this.me});
    this.flash = null;
  },

  techOf(p) { return this.data.techs.find(t => t.id === p.tech); }
};
