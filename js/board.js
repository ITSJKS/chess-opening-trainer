/* A chess board: draws a position, takes moves by click or drag, shows arrows, badges and hints. */
class Board {
  static NAME = {p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king'};

  constructor(el, onMove) {
    this.el = el; this.onMove = onMove; this.game = new Chess(); this.flip = false;
    this.sel = null; this.drag = null; this.opt = {};
    this.seen = {}; el.classList.add('board');
    el.addEventListener('pointerdown', e => this.down(e));
    el.addEventListener('pointermove', e => this.move(e));
    el.addEventListener('pointerup', e => this.up(e));
    el.addEventListener('pointercancel', () => { this.drag = null; this.draw(); });
  }

  /* opt: last [from,to], arrows [{from,to,c}], badge {sq,k}, hint sq, flash [sq,cls], marks [sq], can 'w' | 'b' | 'both' | null */
  show(game, flip, opt = {}) {
    const fen = game.fen(), same = fen === this.fen && flip === this.flip;
    this.game = game; this.fen = fen; this.flip = flip; this.opt = opt;
    /* a repaint of the same position (new engine lines, a hint) must not drop the piece the player picked */
    if (!same || !this.sel || !this.mine(this.sel)) { this.sel = null; this.drag = null; }
    if (this.drag) this.late = true; else this.draw();
  }

  mine(sq) {
    const p = this.game.get(sq), c = this.opt.can;
    return p && c && p.color === this.game.turn() && (c === 'both' || c === p.color);
  }

  draw() {
    this.late = false;
    const B = this.game.board(), idx = [0, 1, 2, 3, 4, 5, 6, 7], o = this.opt;
    const rows = this.flip ? [...idx].reverse() : idx, cols = rows;
    const targets = this.sel ? this.game.moves({square: this.sel, verbose: true}).map(m => m.to) : [];
    const inCheck = this.game.in_check() && this.game.turn();
    let h = '';
    for (const r of rows) for (const f of cols) {
      const sq = 'abcdefgh'[f] + (8 - r), pc = B[r][f];
      const cls = ['sq', (r + f) % 2 ? 'd' : 'l'];
      if (o.last && o.last.includes(sq)) cls.push(o.badge && LOUD.has(o.badge.k) ? 'gr' : 'lm');
      if (f === cols[7]) cls.push('edge');
      if (r === rows[0]) cls.push('roof');
      if (this.sel === sq) cls.push('sel');
      if (o.hint === sq) cls.push('hint');
      if (o.marks && o.marks.includes(sq)) cls.push('mk');
      if (pc && pc.type === 'k' && pc.color === inCheck) cls.push('chk');
      if (targets.includes(sq)) cls.push(pc ? 'cap' : 'tgt');
      if (o.flash && o.flash[0] === sq) cls.push(o.flash[1]);
      h += `<div class="${cls.join(' ')}" data-sq="${sq}" aria-label="${sq}${pc ? ' ' + (pc.color === 'w' ? 'white ' : 'black ') + Board.NAME[pc.type] : ''}">`
        + (pc ? `<span class="pc ${pc.color} t-${pc.type}"></span>` : '')
        + (r === rows[7] ? `<span class="co f">${sq[0]}</span>` : '') + (f === cols[0] ? `<span class="co r">${sq[1]}</span>` : '')
        + (o.badge && o.badge.sq === sq ? `<span class="badge" style="background:${GRADES[o.badge.k].c}">${GRADES[o.badge.k].s}</span>` : '') + '</div>';
    }
    if (o.arrows && o.arrows.length) h += this.arrows(o.arrows);
    this.el.style.setProperty('--g', o.badge ? GRADES[o.badge.k].c : 'transparent');
    this.el.innerHTML = h;
    if (o.flash) o.flash = null;
    this.slide(B);
  }

  /* slide the piece that just moved (either direction), unless it was dragged there */
  slide(B) {
    const now = {}, l = this.opt.last;
    B.forEach((row, r) => row.forEach((p, f) => { if (p) now['abcdefgh'[f] + (8 - r)] = p.color + p.type; }));
    const was = this.seen, dropped = this.dropped; this.seen = now; this.dropped = null;
    const gone = Object.keys(was).filter(s => was[s] !== now[s]), came = Object.keys(now).filter(s => now[s] !== was[s]);
    if (!gone.length || !came.length || gone.length > 4 || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    for (const to of came) {
      const from = gone.find(s => s !== to && was[s] === now[to]) || (l && l[1] === to && gone.includes(l[0]) ? l[0] : null);
      if (!from || dropped === to) continue;
      const k = this.flip ? -1 : 1, dx = k * (from.charCodeAt(0) - to.charCodeAt(0)) * 100, dy = k * (to[1] - from[1]) * 100;
      const el = this.el.querySelector(`[data-sq="${to}"] .pc`); if (!el) continue;
      el.style.zIndex = 8;
      el.animate([{transform: `translate(${dx}%,${dy}%)`}, {transform: 'none'}], {duration: 170, easing: 'ease-out'}).onfinish = () => { el.style.zIndex = ''; };
    }
  }

  arrows(list) {
    const at = s => { const f = s.charCodeAt(0) - 97, r = +s[1]; return this.flip ? [7.5 - f, r - .5] : [f + .5, 8.5 - r]; };
    return '<svg class="arrows" viewBox="0 0 8 8" aria-hidden="true">' + list.map(a => {
      const [x1, y1] = at(a.from), [x2, y2] = at(a.to), t = Math.atan2(y2 - y1, x2 - x1), c = Math.cos(t), s = Math.sin(t);
      const bx = x2 - c * .42, by = y2 - s * .42, w = .2;
      return `<g opacity="${a.o || .88}"><line x1="${x1}" y1="${y1}" x2="${bx}" y2="${by}" stroke="${a.c || '#ffaa00'}" stroke-width=".16" stroke-linecap="round"/>`
        + `<path d="M${x2 - c * .08},${y2 - s * .08}L${bx - s * w},${by + c * w}L${bx + s * w},${by - c * w}z" fill="${a.c || '#ffaa00'}"/></g>`;
    }).join('') + '</svg>';
  }

  try(from, to) {
    const p = this.game.get(from);
    if (!p || !this.game.moves({square: from, verbose: true}).some(m => m.to === to)) return false;
    this.sel = null; this.drag = null;
    this.onMove({from, to, promotion: p.type === 'p' && /[18]$/.test(to) ? 'q' : undefined});
    return true;
  }

  down(e) {
    const s = e.target.closest('[data-sq]'); if (!s) return;
    const sq = s.dataset.sq;
    if (this.sel && this.sel !== sq && !this.mine(sq)) { if (!this.try(this.sel, sq)) { this.sel = null; this.draw(); } return; }
    if (!this.mine(sq)) return;
    this.sel = sq; this.draw();
    this.drag = {sq, x: e.clientX, y: e.clientY, el: this.el.querySelector(`[data-sq="${sq}"] .pc`), moved: false};
    try { this.el.setPointerCapture(e.pointerId); } catch (err) { /* synthetic event */ }
    e.preventDefault();
  }

  move(e) {
    const d = this.drag; if (!d || !d.el) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 6) return;
    d.moved = true; d.el.classList.add('drag'); d.el.style.transform = `translate(${dx}px,${dy}px)`;
  }

  up(e) {
    const d = this.drag; this.drag = null;
    if (!d) return;
    if (!d.moved) { if (this.late) this.draw(); return; }
    const t = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-sq]');
    if (t && this.el.contains(t) && t.dataset.sq !== d.sq) { this.dropped = t.dataset.sq; if (this.try(d.sq, t.dataset.sq)) return; this.dropped = null; }
    this.draw();
  }
}
