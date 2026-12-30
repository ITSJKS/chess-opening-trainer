/* Shared helpers: storage, spaced repetition, score maths, move grading. */
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const posKey = fen => fen.split(' ').slice(0, 3).join(' ');
const wait = ms => new Promise(r => setTimeout(r, ms));
const pct = (a, b) => b ? Math.round(100 * a / b) : 0;
const uciMove = u => ({from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4]});

const Store = {
  key: 'opening-trainer-v1',
  INT: [0, 10 * 60e3, 864e5, 3 * 864e5, 7 * 864e5, 21 * 864e5],
  load() {
    this.s = {p: {}, t: {}, off: {}, mode: 'drill', day: '', n: 0, ok: 0};
    try { Object.assign(this.s, JSON.parse(localStorage.getItem(this.key) || '{}')); } catch (e) { /* storage blocked */ }
    this.s.t ??= {};
    this.roll();
  },
  roll() {
    const d = new Date(), day = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
    if (this.s.day !== day) Object.assign(this.s, {day, n: 0, ok: 0});
  },
  save() { try { localStorage.setItem(this.key, JSON.stringify(this.s)); } catch (e) { /* storage blocked */ } },
  peek(kind, id) { return this.s[kind][id] || {box: 0, due: 0, seen: 0}; },
  /* record a result; returns the wait before the next review */
  grade(kind, id, perfect) {
    this.roll();
    const r = this.s[kind][id] ??= {box: 0, due: 0, seen: 0};
    r.seen++; this.s.n++;
    if (perfect) { this.s.ok++; r.box = Math.min(r.box + 1, 5); } else r.box = 0;
    r.due = Date.now() + this.INT[r.box];
    this.save();
    return this.INT[r.box];
  },
  when(ms) {
    if (!ms) return 'soon';
    if (ms < 36e5) return 'in ' + Math.round(ms / 6e4) + ' minutes';
    const d = Math.round(ms / 864e5);
    return d === 1 ? 'tomorrow' : 'in ' + d + ' days';
  }
};

/* Evaluations are centipawns from White's side, or "#n" for mate (negative: Black mates). */
const Score = {
  cp(e) { if (typeof e !== 'string') return e; const n = +e.slice(1); return n > 0 || e === '#+0' ? 10000 - Math.abs(n) : -10000 + Math.abs(n); },
  win(cp) { const c = Math.max(-1500, Math.min(1500, cp)); return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1); },
  text(e) {
    if (e == null) return '…';
    if (typeof e === 'string') return (e.includes('-') ? '−' : '') + 'M' + Math.abs(+e.slice(1));
    return (e >= 5 ? '+' : e <= -5 ? '−' : '') + (Math.abs(e) / 100).toFixed(Math.abs(e) >= 1000 ? 0 : 1);
  },
  accuracy(loss) { return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669)); }
};

const GRADES = {
  brilliant: {t: 'Brilliant', s: '!!', c: '#1ea896', d: 'A sound sacrifice, and the best move.'},
  great: {t: 'Great find', s: '!', c: '#5b8bb0', d: 'Your opponent slipped and this is the move that punishes it.'},
  best: {t: 'Best', s: '★', c: '#6ba53a', d: 'The engine\'s first choice.'},
  good: {t: 'Good', s: '✓', c: '#7d9f63', d: 'A solid move.'},
  book: {t: 'Book', s: '≡', c: '#a88865', d: 'Part of your prepared openings.'},
  inaccuracy: {t: 'Inaccuracy', s: '?!', c: '#dfae20', d: ''},
  mistake: {t: 'Mistake', s: '?', c: '#e8893a', d: ''},
  miss: {t: 'Missed win', s: '✕', c: '#e8604f', d: ''},
  blunder: {t: 'Blunder', s: '??', c: '#e0301e', d: ''}
};
const LOUD = new Set(['brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder']);
const BAD = new Set(['blunder', 'miss', 'mistake']);
const VALUE = {p: 1, n: 3, b: 3, r: 5, q: 9, k: 0};

/* Grade every move of a game. fens[i] is the position before move i. */
function gradeGame(g) {
  const out = [];
  for (let i = 0; i < g.moves.length; i++) {
    const a = g.evals[i], b = g.evals[i + 1];
    if (a == null || b == null) { out.push(null); continue; }
    const sg = i % 2 ? -1 : 1, before = Score.win(sg * Score.cp(a)), after = Score.win(sg * Score.cp(b));
    const loss = Math.max(0, before - after), isBest = g.best[i] === g.moves[i];
    const prev = i && g.evals[i - 1] != null ? Score.win(sg * Score.cp(g.evals[i - 1])) : before;
    let k;
    if (g.book && i < g.book) k = 'book';
    else if (isBest || loss < 1) k = 'best';
    else if (loss < 5) k = 'good';
    else if (loss < 10) k = 'inaccuracy';
    else if (before >= 65 && before - prev >= 15 && after >= 35) k = 'miss';
    else k = loss < 20 ? 'mistake' : 'blunder';
    if (g.bril ? g.bril.has(i) : k === 'best' && g.fens && after >= 45 && sacrifice(g.fens[i], g.moves[i], before < 95 ? 'nbrq' : isBest && forced(b, sg) ? 'rq' : '')) k = 'brilliant';
    else if (k === 'best' && isBest && g.fens && before - prev >= 15 && after >= 55 && after < 99.5 && quiet(g.fens[i], g.moves[i], g.moves[i - 1])) k = 'great';
    out.push({k, loss, acc: isBest ? 100 : Score.accuracy(loss)});
  }
  return out;
}

/* not just taking a piece, taking back, or the only legal move */
function quiet(fen, uci, prev) {
  const g = new Chess(fen), m = g.moves({verbose: true}).length > 2 && g.move(uciMove(uci));
  return !!m && !m.captured && !m.promotion && !(prev && prev.slice(2, 4) === m.to);
}

/* a forced mate for the side that just moved */
const forced = (e, sg) => typeof e === 'string' && sg * Score.cp(e) > 9000;

/* did this move leave a knight or bigger to be taken for less? */
function sacrifice(fen, uci, worth = 'nbrq') {
  const g = new Chess(fen), m = g.move(uciMove(uci));
  if (!m || !worth.includes(m.piece) || m.promotion) return false;
  const gain = m.captured ? VALUE[m.captured] : 0;
  const takers = g.moves({verbose: true}).filter(x => x.to === m.to);
  return takers.some(x => {
    if (VALUE[m.piece] - gain < 2) return false;
    g.move(x);
    const back = g.moves({verbose: true}).some(y => y.to === m.to);
    g.undo();
    return !back || VALUE[m.piece] - gain - VALUE[x.piece] >= 2;
  });
}

const gameAccuracy = (grades, side) => {
  const a = grades.filter((g, i) => g && i % 2 === side).map(g => g.acc);
  if (!a.length) return null;
  const mean = a.reduce((x, y) => x + y, 0) / a.length;
  const harm = a.length / a.reduce((x, y) => x + 1 / Math.max(y, 8), 0);
  return (mean + harm) / 2;
};

/* How a graded game went, from one side: both accuracies, blunders, accuracy by phase, its shape in 32 steps,
   whether it was ever winning (held for a full move), and the move where a won game slipped. */
function gameFacts(evals, grades, color, points) {
  const side = color === 'w' ? 0 : 1, round = v => v == null ? 0 : Math.round(v);
  const phase = (a, b) => { const v = gameAccuracy(grades.map((x, i) => i >= a && i < b ? x : null), side); return v == null ? null : Math.round(v); };
  const w = evals.map(e => e == null ? 50 : Score.win((side ? -1 : 1) * Score.cp(e))), s = Array.from({length: 32}, (_, i) => Math.round(w[Math.round(i * (w.length - 1) / 31)] * .35).toString(36)).join('');
  const first = w.findIndex((x, i) => i >= 10 && x >= 85 && w[i + 1] >= 80 && w[i + 2] >= 80); let slip = 0;
  if (first >= 0 && points < 1) {
    slip = w.map((x, i) => x >= 70 ? i : 0).reduce((a, b) => Math.max(a, b)); let top = 20;
    grades.forEach((x, i) => { if (x && i >= first && i % 2 === side && w[i] >= 65 && x.loss >= top) { top = x.loss; slip = i + 1; } });
  }
  return {acc: round(gameAccuracy(grades, side)), oa: round(gameAccuracy(grades, 1 - side)), b: grades.filter((x, i) => x && i % 2 === side && x.loss >= 20).length, p: [phase(0, 24), phase(24, 60), phase(60, 999)], s, up: first >= 0 ? 1 : 0, slip};
}
