/* Small pictures used all over the site: mini boards, the shape of a game, line charts. */
const Draw = {
  /* a position as a small picture; last: the move that led to it */
  mini(fen, flip, last) {
    let h = '', r = 0, f = 0; const at = (f, r) => `left:${(flip ? 7 - f : f) * 12.5}%;top:${(flip ? 7 - r : r) * 12.5}%`;
    for (const u of last ? [last.slice(0, 2), last.slice(2, 4)] : []) h += `<s style="${at(u.charCodeAt(0) - 97, 8 - u[1])}"></s>`;
    for (const c of fen.split(' ')[0]) {
      if (c === '/') { r++; f = 0; } else if (c > '0' && c < '9') f += +c;
      else { const l = c.toLowerCase(); h += `<i class="pc ${c === l ? 'b' : 'w'} t-${l}" style="${at(f, r)}"></i>`; f++; }
    }
    return `<span class="mini" aria-hidden="true">${h}</span>`;
  },

  /* the shape of a game: above the middle you were better, below it they were. The dot marks where a won game slipped. */
  shape(g) {
    if (!g?.s) return '';
    const v = [...g.s].map(c => 35 - parseInt(c, 36)), x = i => (i * 100 / (v.length - 1)).toFixed(1), m = 17.5;
    const area = f => `M0,${m}L${v.map((y, i) => x(i) + ',' + f(y)).join('L')}L100,${m}z`;
    const at = g.slip ? Math.min(100, 100 * g.slip / g.n) : null, dot = at == null ? '' : `<b style="left:${at.toFixed(1)}%"></b>`;
    return `<span class="shape" role="img" aria-label="${g.slip ? 'You were winning and let it slip' : g.res === 1 ? 'You won' : g.res ? 'Draw' : 'You lost'}"><svg viewBox="0 0 100 35" preserveAspectRatio="none"><path class="up" d="${area(y => Math.min(y, m))}"/><path class="dn" d="${area(y => Math.max(y, m))}"/></svg>${dot}</span>`;
  },

  /* a line chart. sets: [{name, cls, v: [numbers]}], labels: text under the first and last point */
  lines(sets, {labels, unit = '', pad = 4} = {}) {
    const all = sets.flatMap(s => s.v), lo = Math.floor(Math.min(...all) - pad), hi = Math.ceil(Math.max(...all) + pad), n = sets[0].v.length;
    const y = v => 100 - 100 * (v - lo) / (hi - lo), x = i => n > 1 ? 100 * i / (n - 1) : 50, step = [1, 2, 5, 10, 20, 50, 100, 200, 500].find(k => (hi - lo) / k <= 4) || 1000, ticks = [];
    for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) ticks.push(t);
    return `<div class="chart"><div class="plot">${ticks.map(t => `<i style="top:${y(t)}%"><span>${t}${unit}</span></i>`).join('')}<svg viewBox="0 0 100 100" preserveAspectRatio="none">${sets.map(s => `<polyline class="${s.cls}" points="${s.v.map((v, i) => x(i).toFixed(2) + ',' + y(v).toFixed(2)).join(' ')}"/>`).join('')}</svg>`
      + sets.map(s => `<b class="${s.cls}" style="left:${x(n - 1)}%;top:${y(s.v[n - 1])}%"></b>`).join('') + `</div><p><span>${labels[0]}</span><span>${labels[1]}</span></p></div>`;
  },

  stars: n => `<em class="stars" role="img" aria-label="difficulty ${n} of 5">${'★'.repeat(n)}<i>${'★'.repeat(5 - n)}</i></em>`,
  result: r => `<u class="res ${r === 1 ? 'won' : r ? 'drew' : 'lost'}">${r === 1 ? 'Won' : r ? 'Draw' : 'Lost'}</u>`
};
