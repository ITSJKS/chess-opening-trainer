/* Openings view: drill prepared lines, or browse the whole tree. */
const Openings = {
  SPEED: 4000,
  data: null, op: null, scope: null, L: null, g: new Chess(), ply: 0, last: null,
  miss: 0, here: 0, helped: false, done: false, busy: false, arrow: null, hint: null, timer: null, clock: null, token: 0,

  async init() {
    this.data = await (await fetch('data/openings.json')).json();
    this.byId = {};
    for (const o of this.data.openings) for (const c of o.chapters) for (const l of c.lines) {
      l.op = o; l.ch = c; l.mv = l.m.split(' '); this.byId[l.id] = l;
    }
    this.convertOld();
    this.board = new Board($('o-board'), m => this.played(m));
    this.op = this.data.openings.find(o => o.id === Store.s.op) || this.data.openings[0];
    $('o-go').onclick = () => { if (this.mode === 'browse') this.setMode('drill'); App.tab('openings', 'train'); App.toBoard('o-board'); };
    $('o-hint').onclick = () => this.giveHint();
    $('o-show').onclick = () => this.reveal();
    $('o-again').onclick = () => this.mode === 'browse' ? this.browseBack() : this.L && this.start(this.L);
    $('o-next').onclick = () => this.mode === 'browse' ? this.browseStart() : this.start(this.pick());
    $('o-analyse').onclick = () => Review.fromMoves(this.g.history(), this.op.color === 'b');
    document.querySelectorAll('#o-modes button').forEach(b => b.onclick = () => this.setMode(b.dataset.m));
    $('o-skip').checked = Store.s.skip !== false;
    $('o-skip').onchange = e => { Store.s.skip = e.target.checked; Store.save(); };
    $('o-picker').onclick = e => { const b = e.target.closest('[data-op]'); if (b) this.choose(b.dataset.op); };
    $('o-chapters').onclick = e => this.listClick(e);
    $('o-tree').onclick = e => { const b = e.target.closest('[data-san]'); if (b) this.browsePlay(b.dataset.san); };
    $('o-find').oninput = () => this.renderChapters();
  },

  get mode() { return Store.s.mode; },
  get me() { return this.op.color; },
  lines() { return this.op.chapters.flatMap(c => c.lines).filter(l => !this.scope || l.ch.id === this.scope); },
  node() { return this.op.nodes[posKey(this.g.fen())]; },

  /* progress saved by the first version of this page: carry it over to lines that contain the old one */
  convertOld() {
    const s = Store.s; if (s.v === 2) return;
    for (const [id, m] of Object.entries(this.data.old || {})) {
      const r = s.p[id]; if (!r || !r.box) continue;
      for (const l of Object.values(this.byId)) if (!s.p[l.id] && (l.m + ' ').startsWith(m + ' ')) s.p[l.id] = {...r};
    }
    s.v = 2; Store.save();
  },

  choose(id, keep) {
    this.op = this.data.openings.find(o => o.id === id) || this.op; this.scope = null;
    Store.s.op = this.op.id; Store.save();
    this.render(); if (!keep) this.setMode(this.mode);
  },

  setMode(m) {
    Store.s.mode = m; Store.save();
    document.querySelectorAll('#o-modes button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === m));
    $('o-help').textContent = {
      learn: 'Arrows show every move and the idea stays visible. Nothing is scored.',
      drill: 'Play from memory. Perfect runs come back later and later.',
      speed: 'Four seconds a move, for bullet. Running out counts as a miss.',
      browse: 'Pick any reply to see what you have prepared. Click a move or play it on the board.'}[m];
    const b = m === 'browse';
    $('o-clock').hidden = m !== 'speed'; $('o-tree').hidden = !b; $('o-hint').hidden = $('o-show').hidden = b;
    $('o-again').textContent = b ? 'Back one move' : 'Restart line'; $('o-next').textContent = b ? 'Back to start' : 'Next line';
    if (b) this.browseStart(); else this.start(this.L && this.L.op === this.op && !this.done ? this.L : this.pick());
  },

  pick() {
    const now = Date.now(), all = this.lines(), st = l => Store.peek('p', l.id);
    const due = all.filter(l => st(l).seen && st(l).due <= now), fresh = all.filter(l => !st(l).seen);
    let pool = due.length && (Math.random() < .6 || !fresh.length) ? due : fresh.length ? fresh : all;
    pool = [...pool].sort((a, b) => b.p - a.p).filter(l => l !== this.L).slice(0, 4);
    return pool[Math.floor(Math.random() * pool.length)] || all[0];
  },

  reset() {
    clearTimeout(this.timer); this.stopClock(); this.token++;
    Object.assign(this, {g: new Chess(), ply: 0, last: null, miss: 0, here: 0, helped: false, done: false, busy: false, arrow: null, hint: null});
    $('o-next').classList.remove('go'); $('o-note').hidden = true;
  },

  start(l) {
    this.reset(); this.L = l; if (!l) return;
    if (l.op !== this.op) { this.op = l.op; this.render(); }
    if (Store.s.skip !== false && this.mode !== 'learn') this.skipKnown();
    this.head(); this.markCurrent(); this.step();
  },

  /* jump over the opening moves you have already answered right three times in a row */
  skipKnown() {
    const k = Store.s.k ??= {}, l = this.L; let upto = 0;
    const mineLeft = i => l.mv.slice(i).filter((_, j) => (i + j) % 2 === (this.me === 'w' ? 0 : 1)).length;
    const t = new Chess();
    for (let i = 0; i < l.mv.length; i++) {
      const my = t.turn() === this.me;
      if (my && ((k[posKey(t.fen())] || 0) < 3 || mineLeft(i) <= 2)) break;
      t.move(l.mv[i]); if (my) upto = i + 1;
    }
    for (let i = 0; i < upto; i++) { const m = this.g.move(l.mv[i]); this.last = [m.from, m.to]; }
    this.ply = upto;
  },

  say(t, cls) { $('o-msg').textContent = t; $('o-msg').className = 'msg ' + (cls || ''); },
  head() {
    const open = this.done || this.mode === 'learn', side = this.me === 'w' ? 'White' : 'Black';
    $('o-chap').textContent = this.op.name + ' · you play ' + side;
    $('o-name').textContent = open ? this.L.name : this.L.ch.name;
    if (this.mode === 'learn') this.note();
  },
  note() {
    const t = this.L.note || this.L.ch.note;
    $('o-note').hidden = !t; $('o-nt').textContent = t || '';
  },

  step() {
    if (this.ply >= this.L.mv.length) return this.finish();
    if (this.g.turn() !== this.me) {
      this.busy = true; this.draw();
      this.timer = setTimeout(() => { this.push(this.L.mv[this.ply++]); this.busy = false; this.step(); }, this.ply ? 420 : 250);
      return;
    }
    this.here = 0; this.hint = null; this.arrow = this.mode === 'learn' ? this.expected() : null;
    const r = this.L.bad && this.L.bad[this.ply - 1];
    this.say(r ? `${this.L.mv[this.ply - 1]} is a mistake. Punish it.` : 'Your move as ' + (this.me === 'w' ? 'White' : 'Black'), r ? 'gold' : '');
    this.draw(); if (this.mode === 'speed') this.startClock();
  },

  push(san) { const m = this.g.move(san); if (m) this.last = [m.from, m.to]; return m; },
  expected() { const t = new Chess(this.g.fen()), m = t.move(this.L.mv[this.ply]); return m && {from: m.from, to: m.to}; },

  played(mv) {
    if (this.mode === 'browse') { const t = new Chess(this.g.fen()), m = t.move(mv); return m && this.browsePlay(m.san); }
    if (this.busy || this.done) return;
    const before = this.g.fen(), prev = this.last, m = this.g.move(mv); if (!m) return;
    this.stopClock(); const k = posKey(before), know = Store.s.k ??= {};
    if (m.san === this.L.mv[this.ply]) {
      if (!this.here && !this.arrow && !this.hint) know[k] = (know[k] || 0) + 1;
      this.ply++; this.last = [m.from, m.to]; this.arrow = null; this.hint = null; this.flash = [m.to, 'f-ok'];
      return this.step();
    }
    know[k] = 0; this.miss++; this.here++; this.last = [m.from, m.to]; this.arrow = null; this.busy = true; this.flash = [m.to, 'f-bad'];
    const other = this.data.openings.find(o => o !== this.op && o.color === this.me && o.nodes[k]?.m === m.san);
    this.say(other ? `${m.san} is your ${other.name} move. This is the ${this.op.name}.` : `${m.san} isn't your prepared move.`, 'bad');
    this.draw();
    const tok = this.token;
    if (!other) this.judge(before, this.g.fen(), m.san, tok);
    setTimeout(() => {
      if (tok !== this.token) return;
      this.g.undo(); this.last = prev; this.busy = false;
      if (this.here >= 2) { this.arrow = this.expected(); this.helped = true; }
      this.draw(); if (this.mode === 'speed' && this.here < 2) this.startClock();
    }, 800);
  },

  /* ask the engine how bad the wrong move really is */
  async judge(before, after, san, tok) {
    try {
      const b = await Engine.ask({fen: before, nodes: 60000}), a = await Engine.ask({fen: after, nodes: 60000});
      if (tok !== this.token || !b?.lines[0] || !a?.lines[0] || this.done) return;
      const s = this.me === 'w' ? 1 : -1, d = s * (Score.cp(b.lines[0].e) - Score.cp(a.lines[0].e));
      const reply = sanLine(after, a.lines[0].pv, 1).replace(/^\S+\s/, '');
      const t = d < 35 ? `${san} is playable, but it isn't the line you are learning.`
        : d < 120 ? `${san} is a bit worse (${(d / 100).toFixed(1)} pawns). ${reply} is a good answer.`
        : d > 5000 ? `${san} runs into a forced mate after ${reply}.`
        : `${san} loses about ${(d / 100).toFixed(1)} pawns after ${reply}.`;
      this.say(t + (this.here >= 2 ? ' Play the arrow.' : ' Try again.'), 'bad');
    } catch (e) { if (this.here >= 2) this.say('Play the arrow move.', 'bad'); }
  },

  finish() {
    this.done = true; this.stopClock(); this.arrow = null; this.hint = null;
    const perfect = !this.miss && !this.helped;
    if (this.mode === 'learn') this.say('Line complete. Switch to Drill to play it from memory.');
    else {
      const w = Store.when(Store.grade('p', this.L.id, perfect));
      this.say(perfect ? `Perfect. This line comes back ${w}.` : `${this.miss ? this.miss + (this.miss > 1 ? ' mistakes' : ' mistake') : 'You used a hint'}. This line comes back soon.`, perfect ? 'ok' : '');
    }
    this.head(); this.note(); $('o-next').classList.add('go'); this.draw(); this.render(); App.stats();
  },

  giveHint() {
    if (this.done || this.busy || !this.L) return; this.helped = true;
    if (this.hint) this.arrow = this.expected(); else { this.hint = this.expected().from; this.say('Move the highlighted piece.'); }
    this.draw();
  },
  reveal() { if (this.done || this.busy || !this.L) return; this.helped = true; this.arrow = this.expected(); this.say('Play the arrow move.'); this.draw(); },

  startClock() {
    this.stopClock(); const s = $('o-clock').firstElementChild;
    s.style.width = '100%'; void s.offsetWidth; s.style.transition = `width ${this.SPEED}ms linear`; s.style.width = '0%';
    this.clock = setTimeout(() => { this.miss++; this.helped = true; this.arrow = this.expected(); this.say('Too slow. Play the arrow move.', 'bad'); this.draw(); }, this.SPEED);
  },
  stopClock() { clearTimeout(this.clock); const s = $('o-clock').firstElementChild; s.style.transition = 'none'; s.style.width = '0%'; },

  draw() {
    this.board.show(this.g, this.me === 'b', {last: this.last, arrows: this.arrow ? [this.arrow] : [], hint: this.hint, flash: this.flash,
      can: this.mode === 'browse' ? 'both' : this.busy || this.done ? null : this.me});
    this.flash = null;
    $('o-moves').innerHTML = App.moveList(this.g.history());
  },

  /* ---- browse ---- */
  browseStart() {
    this.reset(); this.L = null; this.markCurrent();
    $('o-chap').textContent = this.op.name + ' · full tree'; $('o-name').textContent = 'Browse your preparation';
    this.browseDraw();
  },
  browseBack() { this.g.undo(); const h = this.g.history({verbose: true}).pop(); this.last = h ? [h.from, h.to] : null; this.browseDraw(); },
  browsePlay(san) { if (this.push(san)) this.browseDraw(); },
  browseDraw() {
    const n = this.node(), mine = this.g.turn() === this.me; let h = '';
    if (!n) { h = '<p>Outside your preparation. Go back, or open this position in Analysis.</p>'; this.say(''); this.arrow = null; }
    else if (mine) {
      const t = new Chess(this.g.fen()), m = t.move(n.m); this.arrow = m && {from: m.from, to: m.to}; this.say('Your prepared move');
      h = `<button type="button" data-san="${esc(n.m)}" class="you"><b>${esc(n.m)}</b><span>${Score.text(n.cp * (this.me === 'w' ? 1 : -1))}</span></button>`;
    } else {
      this.arrow = null; this.say('What can your opponent play?');
      h = n.r.length ? n.r.map(([san, q, seen]) => `<button type="button" data-san="${esc(san)}"><b>${esc(san)}</b><i style="width:${Math.max(3, q * 100)}%"></i><span>${seen ? seen + (seen === 1 ? ' game' : ' games') : 'engine try'}</span></button>`).join('')
        : '<p>Your preparation ends here. You are out of the opening.</p>';
    }
    $('o-tree').innerHTML = h; this.draw();
  },

  /* ---- lists ---- */
  render() {
    const now = Date.now();
    $('o-picker').innerHTML = ['w', 'b'].map(c => `<h3>With ${c === 'w' ? 'White' : 'Black'}</h3>` + this.data.openings.filter(o => o.color === c).map(o => {
      const ls = o.chapters.flatMap(x => x.lines), known = ls.filter(l => Store.peek('p', l.id).box >= 3).length;
      return `<button type="button" data-op="${o.id}" aria-pressed="${o === this.op}"><b>${esc(o.name)}</b><small>${o.stat.n > 20 ? o.stat.score + '% in ' + o.stat.n.toLocaleString('en') : 'New for you'}</small><small>${esc(o.tag)}</small><small>${known}/${ls.length} lines</small><em><i style="width:${pct(known, ls.length)}%"></i></em></button>`;
    }).join('')).join('');
    const o = this.op, ls = o.chapters.flatMap(c => c.lines);
    $('o-title').textContent = o.name; $('o-why').textContent = o.why;
    $('o-plan').innerHTML = o.plan.map(p => `<li>${esc(p)}</li>`).join('');
    $('o-facts').innerHTML = [[o.stat.n ? o.stat.score + '%' : 'New', o.stat.n ? `your score in ${o.stat.n.toLocaleString('en')} games` : 'you have hardly played this'],
      [ls.length, 'prepared lines'], [o.cover + '%', o.coverText], [ls.filter(l => { const r = Store.peek('p', l.id); return r.seen && r.due <= now; }).length, 'due for review']]
      .map(([a, b]) => `<div><b>${esc(a)}</b><span>${esc(b)}</span></div>`).join('');
    this.renderChapters();
  },

  renderChapters() {
    const q = $('o-find').value.trim().toLowerCase(), opened = new Set([...document.querySelectorAll('#o-chapters details[open]')].map(d => d.dataset.ch));
    $('o-chapters').innerHTML = this.op.chapters.map(c => {
      const ls = q ? c.lines.filter(l => (l.m + ' ' + l.name + ' ' + c.name).toLowerCase().includes(q)) : c.lines;
      if (!ls.length) return '';
      const known = c.lines.filter(l => Store.peek('p', l.id).box >= 3).length;
      return `<details data-ch="${c.id}" ${q || opened.has(c.id) ? 'open' : ''}><summary><b>${esc(c.name)}</b><code>${esc(c.prefix)}</code><span>${known}/${c.lines.length}</span></summary>`
        + (c.note ? `<p>${esc(c.note)}</p>` : '')
        + `<button type="button" class="only" data-scope="${c.id}" aria-pressed="${this.scope === c.id}">${this.scope === c.id ? 'Training only this chapter. Train all' : 'Train only this chapter'}</button>`
        + ls.map(l => { const b = Store.peek('p', l.id).box; return `<button type="button" class="ln${this.L === l ? ' cur' : ''}" data-id="${l.id}"><span class="pips" aria-label="level ${b} of 5">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= b ? 'on' : ''}"></i>`).join('')}</span><span>${esc(l.name)}</span></button>`; }).join('') + '</details>';
    }).join('') || '<p>No line matches that search.</p>';
  },
  markCurrent() { document.querySelectorAll('#o-chapters .ln').forEach(b => b.classList.toggle('cur', !!this.L && b.dataset.id === this.L.id)); },

  listClick(e) {
    const s = e.target.closest('[data-scope]'), l = e.target.closest('.ln');
    if (s) { this.scope = this.scope === s.dataset.scope ? null : s.dataset.scope; this.renderChapters(); App.tab('openings', 'train'); if (this.mode === 'browse') this.setMode('drill'); else this.start(this.pick()); App.toBoard('o-board'); }
    else if (l) { App.tab('openings', 'train'); if (this.mode === 'browse') { Store.s.mode = 'learn'; this.L = this.byId[l.dataset.id]; this.done = false; this.setMode('learn'); } else this.start(this.byId[l.dataset.id]); App.toBoard('o-board'); }
  }
};
