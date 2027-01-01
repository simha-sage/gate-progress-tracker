// Questions: pure helpers, and drawing a question from the PDF page.
(function (root) {
  const LAYOUTS = root.LAYOUTS = {};
  const list = (root.QUESTIONS || (typeof require !== 'undefined' && require('./questions.js')))
    .map(([id, vol, topic, title, type, answer, e]) => ({
      id, vol, topic, title, type, answer, options: e ? 'ABCDE' : 'ABCD',
      year: Number((title.match(/(19|20)\d\d/) || [0])[0]), da: /DA |DS&AI/.test(title),
    }))
    .sort((a, b) => b.year - a.year); // newest first
  const byTopic = new Map();
  for (const q of list) { if (!byTopic.has(q.topic)) byTopic.set(q.topic, []); byTopic.get(q.topic).push(q); }

  const ranges = a => a.split(';').map(r => r.split(':').map(Number)).map(([lo, hi = lo]) => lo <= hi ? [lo, hi] : [hi, lo]);
  function isRight(q, given) {
    if (q.type === 'n') {
      const text = String(given).trim().replace(',', '.');
      const v = text === '' ? NaN : Number(text);
      return ranges(q.answer).some(([lo, hi]) => v >= lo - 1e-9 && v <= hi + 1e-9);
    }
    // "A;C" on a one-option question means either is accepted.
    if (q.type === 'm') return q.answer.split(';').includes(given);
    return given === q.answer; // s: "A;C", in order; t: "True"
  }
  function answerText(q) {
    if (q.type === 'n') return ranges(q.answer).map(([lo, hi]) => lo === hi ? String(lo) : `${lo} to ${hi}`).join(' or ');
    return q.answer.split(';').join(q.type === 's' ? ', ' : ' or ');
  }
  const FILTERS = {
    all: ['All', () => true], new: ['Not tried', (q, s) => !(q.id in s)], wrong: ['Got wrong', (q, s) => s[q.id] === 0],
    recent: ['From 2017', q => q.year >= 2017], da: ['DA papers', q => q.da],
  };
  function score(questions, seen) {
    const tried = questions.filter(q => q.id in seen);
    return { total: questions.length, tried: tried.length, right: tried.filter(q => seen[q.id] === 1).length };
  }

  // Draws one question, z pixels per point. Words wrap to the screen; figures, code and tables stay whole.
  const LEFT = 500, WIDTH = 5100;
  function draw(q, z, room, original) {
    const paper = document.createElement('div');
    paper.className = 'paper';
    paper.setAttribute('role', 'img');
    paper.setAttribute('aria-label', 'Question ' + q.title);
    const k = z / 10, px = v => v.toFixed(2) + 'px';
    const piece = (src, top, high, x, y, w, h, scale) => {
      const i = document.createElement('i');
      i.style.cssText = `width:${px(w * scale)};height:${px(h * scale)};background-image:url("${src}");` +
        `background-size:${px(WIDTH * scale)} ${px(high * scale)};background-position:${px((LEFT - x) * scale)} ${px((top - y) * scale)}`;
      return i;
    };
    let para = null;
    for (const [page, rows] of LAYOUTS[q.vol][q.id]) {
      const top = Math.floor(Math.min(...rows.map(r => r[0])) / 10) * 10;
      const high = Math.ceil(Math.max(...rows.map(r => r[0] + r[1])) / 10) * 10 - top;
      const src = `https://book.invalid/${q.vol}/${page}/${top / 10}/${high / 10}`;
      for (const r of original ? [[top, high, LEFT, WIDTH]] : rows) {
        if (r.length === 4) {
          const [y, h, x, w] = r, box = document.createElement('div');
          const scale = Math.max(Math.min(k, room / w), k * 0.6);
          box.className = 'whole';
          // Shrink a wide figure to the screen, but not below a readable size: then it scrolls sideways.
          box.append(piece(src, top, high, x, y, w, h, scale));
          paper.append(box); para = null;
          if (w * scale > room + 2) {
            const hint = document.createElement('div');
            hint.className = 'hint'; hint.textContent = 'Swipe sideways to see the rest →';
            paper.append(hint);
          }
          continue;
        }
        const [y, h, drop, x, fresh, parts, indent = x] = r;
        if (fresh || !para) {
          para = document.createElement('div');
          para.className = 'para';
          para.style.marginLeft = px(Math.min(Math.max(indent - 540, 0), 300) * k);
          paper.append(para);
        }
        for (let n = 0, at = x; n < parts.length; n += 2) {
          at += parts[n];
          const i = piece(src, top, high, at, y, parts[n + 1], h, k);
          at += parts[n + 1];
          const gap = n + 2 < parts.length ? parts[n + 2] : 28;
          i.style.verticalAlign = px(-drop * k);
          i.style.marginRight = px(Math.min(gap, 300) * k);
          i.style.marginBottom = '4px';
          para.append(i);
        }
      }
    }
    return paper;
  }

  root.Quiz = { LAYOUTS, list, byTopic, isRight, answerText, FILTERS, score, draw };
  if (typeof module !== 'undefined') module.exports = root.Quiz;
})(globalThis);
