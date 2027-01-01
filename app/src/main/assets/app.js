'use strict';
/* global SUBJECTS, TOPICS, Plan, Quiz, Native */
const OTHER = { id: 'other', name: 'Other: mocks, previous papers, notes' };
const SIZES = { 1: 'Small', 2: 'Medium', 3: 'Large' };
const MODES = { auto: 'Same as phone', light: 'Light', dark: 'Dark', black: 'Black' };
const COLOURS = [['Green', 165], ['Teal', 200], ['Blue', 250], ['Purple', 300], ['Pink', 350], ['Red', 25], ['Orange', 55], ['Gold', 90], ['Grey', null]];
const EXAMS = { CS: '6 or 7 February', DA: '14 February' };
const BOOK = 'https://github.com/GATEOverflow/GO-PDFs/releases/download/gatecse-2027/filter1_volume';
const byId = new Map(TOPICS.map(t => [t.id, t]));
const $ = id => document.getElementById(id);

const ui = { tab: 'today', paper: 'All', open: new Set(), quiz: null };
let state = loadState();
let addTo = { subject: 'other', topic: '' };

function loadState() {
  const fresh = { v: 1, targets: { CS: '2027-01-30', DA: '2027-02-07' }, marks: {}, sizes: {}, pdfs: {}, theme: { mode: 'auto', hue: 165 }, seen: {}, zoom: 1.7 };
  const text = Native.load();
  if (!text) return fresh;
  try { return Object.assign(fresh, JSON.parse(text)); }
  catch (e) { Native.keepBroken(); return fresh; }
}
function save() { if (!Native.save(JSON.stringify(state))) toast('Could not save. Is the phone storage full?'); }

// Text always goes in as text, never as HTML, because PDF names come from outside.
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter(k => k != null && k !== false));
  return el;
}
let toastTimer;
function toast(msg) {
  $('toast').textContent = msg; $('toast').className = 'show';
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').className = ''; }, 3500);
}
const fmt = iso => new Date(iso + 'T12:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const count = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
const subjectOf = id => SUBJECTS.find(s => s.id === id) || OTHER;
const bar = p => h('div', { className: 'bar' }, h('i', { style: `width:${p}%` }));
const pdfList = test => Object.entries(state.pdfs).map(([id, p]) => ({ id, ...p })).filter(test)
  .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

// ---- Changes ----
function mark(t, s) {
  if (s === 'todo') delete state.marks[t.id];
  else state.marks[t.id] = { s, d: Plan.localToday() };
  save(); render();
}
function setTarget(paper, value) {
  if (!value) return render();
  state.targets[paper] = value; save(); render();
}

// ---- Theme ----
const phoneDark = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const { mode, hue } = state.theme, root = document.documentElement;
  root.dataset.mode = mode === 'auto' ? (phoneDark.matches ? 'dark' : 'light') : mode;
  root.style.setProperty('--hue', hue ?? 0);
  root.style.setProperty('--tint', hue === null ? 0 : 1);
  // Android colours the strips behind the clock and the navigation bar to match.
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.fillStyle = getComputedStyle(document.body).backgroundColor;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  Native.setBars('#' + [r, g, b].map(n => n.toString(16).padStart(2, '0')).join(''), root.dataset.mode !== 'light');
}
function themeSheet() {
  const { mode, hue } = state.theme;
  const set = change => { Object.assign(state.theme, change); applyTheme(); save(); themeSheet(); };
  sheet(h('h2', {}, 'Theme'), h('h3', {}, 'Background'),
    h('div', { className: 'row modes' }, Object.entries(MODES).map(([v, label]) =>
      h('button', { className: mode === v ? 'on' : '', 'aria-pressed': String(mode === v), onclick: () => set({ mode: v }) }, label))),
    h('h3', {}, 'Colour'),
    h('div', { className: 'swatches' }, COLOURS.map(([label, v]) =>
      h('button', { className: hue === v ? 'on' : '', 'aria-pressed': String(hue === v), onclick: () => set({ hue: v }) },
        h('i', { style: `--h:${v ?? 0};--t:${v === null ? 0 : 1}` }), label))),
    h('label', {}, 'Or slide to your own colour',
      h('input', { type: 'range', id: 'hue', min: '0', max: '359', value: String(hue ?? 0),
        oninput: e => { state.theme.hue = Number(e.target.value); applyTheme(); },
        onchange: e => set({ hue: Number(e.target.value) }) })),
    h('button', { onclick: closeSheet }, 'Close'));
}
phoneDark.addEventListener('change', applyTheme);

// ---- Shared pieces ----
function topicRow(t, showSubject) {
  const s = Plan.statusOf(t, state);
  const n = pdfList(p => p.topic === t.id).length;
  return h('div', { className: 'item ' + s, 'data-topic': t.id },
    h('input', { type: 'checkbox', checked: s === 'done', 'aria-label': 'Done: ' + t.name, onchange: e => mark(t, e.target.checked ? 'done' : 'todo') }),
    h('button', { className: 'text', onclick: () => topicSheet(t) },
      h('span', { className: 'name' }, t.name),
      h('small', {}, t.papers.flatMap((p, i) => [i ? ' + ' : '', h('span', { className: p }, p)]),
        ' · ' + SIZES[Plan.sizeOf(t, state)], showSubject ? ' · ' + subjectOf(t.subject).name : '',
        s === 'skip' ? ' · Skipped' : '', n ? ' · ' + count(n, 'PDF') : '')));
}
function pdfRow(p) {
  const t = byId.get(p.topic);
  return h('div', { className: 'item' },
    h('button', { className: 'text', onclick: () => { const err = Native.openPdf(p.id); if (err) toast(err); } },
      h('span', { className: 'name' }, p.name),
      h('small', {}, (t ? t.name + ' · ' : '') + (p.size / 1048576).toFixed(1) + ' MB')),
    h('button', { 'aria-label': 'Move or delete ' + p.name, onclick: () => pdfSheet([p.id]) }, 'Edit'));
}
function addButton(subject, topic) {
  return h('button', { className: 'main', onclick: () => { addTo = { subject, topic }; closeSheet(); Native.pickPdfs(); } }, 'Add PDFs');
}

// ---- Questions ----
const inTopic = id => Quiz.byTopic.get(id) || [];
const haveBook = vol => Native.books().includes(String(vol));
function scoreText(questions) {
  const s = Quiz.score(questions, state.seen);
  return s.tried ? `${s.tried} of ${s.total} tried, ${s.right} right` : count(s.total, 'question');
}
function loadLayout(vol, then) {
  if (Quiz.LAYOUTS[vol]) return then();
  document.head.append(h('script', { src: `q${vol}.js`, onload: then }));
}
function startQuiz(topic, name, filter = 'all') {
  const all = inTopic(topic), questions = all.filter(q => Quiz.FILTERS[filter][1](q, state.seen));
  closeSheet();
  // Carry on at the first question not tried yet.
  const next = questions.findIndex(q => !(q.id in state.seen));
  ui.tab = 'questions';
  ui.quiz = { topic, name, filter, questions, i: Math.max(next, 0), given: '', shown: false };
  if (!all.every(q => haveBook(q.vol))) { ui.quiz = null; go('questions'); return toast('Add the question books first.'); }
  loadLayout(all[0].vol, () => go('questions'));
}
function bookCard() {
  const missing = [1, 2, 3].filter(v => !haveBook(v));
  if (!missing.length) return null;
  return h('div', { className: 'card' },
    h('strong', {}, missing.length === 3 ? 'Set up once' : `Still needed: volume ${missing.join(' and ')}`),
    h('p', {}, '1. Download the free GATE Overflow books. Your browser opens, and this step needs internet.'),
    h('div', { className: 'row' }, missing.map(v => h('button', { onclick: () => openUrl(`${BOOK}${v}.pdf`) }, 'Volume ' + v))),
    h('p', { style: 'margin-top:12px' }, '2. Add the downloaded files here. After that, questions work offline.'),
    h('button', { className: 'main', onclick: () => { addTo = { subject: 'other', topic: '' }; Native.pickPdfs(); } }, 'Add the books'));
}
function openUrl(url) { const err = Native.openUrl(url); if (err) toast(err); }

function questionsTab() {
  if (ui.quiz) return quizView(ui.quiz);
  return [
    h('h1', {}, 'Questions'),
    h('p', { className: 'dim' }, `Previous questions by topic, newest first: ${scoreText(Quiz.list)}.`),
    bookCard(),
    SUBJECTS.map(s => {
      const rows = [...s.topics, { id: s.id, name: 'Other questions' }].filter(t => inTopic(t.id).length);
      if (!rows.length) return h('div', { className: 'card dim' }, s.name + ': the books have no section for this subject.');
      const all = rows.flatMap(t => inTopic(t.id)), sc = Quiz.score(all, state.seen);
      return details('q:' + s.id, [h('div', { className: 'between' }, h('strong', {}, s.name), h('span', { className: 'dim' }, `${sc.tried}/${sc.total}`)), bar(100 * sc.tried / sc.total)],
        rows.map(t => h('div', { className: 'item' }, h('button', { className: 'text', onclick: () => startQuiz(t.id, t.name) },
          h('span', { className: 'name' }, t.name), h('small', {}, scoreText(inTopic(t.id)))))));
    }),
    h('p', { className: 'dim', style: 'margin-top:16px' }, 'Questions and answers are from the GATE Overflow books. The app reads them from your own copy.'),
  ];
}
function quizView(z) {
  const top = [
    h('div', { className: 'row' }, h('button', { onclick: () => { ui.quiz = null; render(); } }, 'Back'),
      h('label', { style: 'margin:0;flex:2' }, h('select', { 'aria-label': 'Which questions', style: 'margin:0', onchange: e => startQuiz(z.topic, z.name, e.target.value) },
        Object.entries(Quiz.FILTERS).map(([k, [label, test]]) =>
          h('option', { value: k, selected: k === z.filter }, `${label} (${inTopic(z.topic).filter(q => test(q, state.seen)).length})`))))),
    h('h2', {}, z.name)];
  const q = z.questions[z.i];
  if (!q) return [...top, h('p', { className: 'dim' }, 'No questions here. Choose another list above.')];
  const before = state.seen[q.id];
  const room = $('main').clientWidth - 56;
  const move = n => { Object.assign(z, { i: z.i + n, given: '', shown: false, original: false }); render(); $('main').scrollTop = 0; };
  const settle = right => { state.seen[q.id] = right ? 1 : 0; z.shown = true; z.right = right; save(); render(); };
  const zoom = by => { state.zoom = Math.min(3, Math.max(1.1, state.zoom + by)); save(); render(); };
  const options = q.type === 't' ? ['True', 'False'] : [...q.options];
  const choose = o => {
    if (q.type !== 's') z.given = o;
    else {
      const set = new Set(z.given ? z.given.split(';') : []);
      set[set.has(o) ? 'delete' : 'add'](o);
      z.given = [...set].sort().join(';');
    }
    render();
  };
  return [...top,
    h('div', { className: 'between' },
      h('p', { className: 'dim' }, `${z.i + 1} of ${z.questions.length} · ${q.title}` + (before === undefined || z.shown ? '' : before ? ' · right last time' : ' · wrong last time')),
      h('div', { className: 'row' }, h('button', { 'aria-label': 'Smaller text', onclick: () => zoom(-0.2) }, 'A−'), h('button', { 'aria-label': 'Larger text', onclick: () => zoom(0.2) }, 'A+'))),
    Quiz.draw(q, state.zoom, room, z.original),
    h('button', { className: 'link', onclick: () => { z.original = !z.original; render(); } }, z.original ? 'Show fitted to screen' : 'Looks odd? Show the original'),
    q.type === 'r' ? null : q.type === 'n'
      ? h('label', {}, 'Your answer', h('input', { type: 'text', id: 'number', value: z.given, disabled: z.shown, autocomplete: 'off', oninput: e => { z.given = e.target.value; $('check').disabled = !z.given.trim(); } }))
      : [q.type === 's' ? h('p', { className: 'dim', style: 'margin-top:12px' }, 'One or more can be correct.') : null,
        h('div', { className: 'opts' }, options.map(o => { const on = z.given.split(';').includes(o);
          return h('button', { className: on ? 'on' : '', 'aria-pressed': String(on), disabled: z.shown, onclick: () => choose(o) }, o); }))],
    q.type !== 'r' && !z.shown ? h('button', { className: 'main', id: 'check', style: 'width:100%;margin-top:12px', disabled: !z.given.trim(), onclick: () => {
      if (q.type === 'n' && Number.isNaN(Number(z.given.trim().replace(',', '.')))) return toast('Type the answer as a number, such as 2.5');
      settle(Quiz.isRight(q, z.given));
    } }, 'Check answer') : null,
    q.type !== 'r' && z.shown ? h('p', { className: 'result', id: 'result' }, (z.right ? 'Right. ' : 'Not right. ') + 'Answer: ' + Quiz.answerText(q)) : null,
    q.type === 'r' ? [h('p', { className: 'dim', style: 'margin-top:12px' }, 'The book gives no single answer for this one. Check the solution online, then mark yourself.'),
      h('div', { className: 'opts' }, h('button', { className: before === 1 ? 'on' : '', onclick: () => settle(true) }, 'I was right'), h('button', { className: before === 0 ? 'on' : '', onclick: () => settle(false) }, 'I was wrong'))] : null,
    z.shown || q.type === 'r' ? h('button', { className: 'link', onclick: () => openUrl('https://gateoverflow.in/' + q.id) }, 'Open the solution online (needs internet)') : null,
    h('div', { className: 'row', style: 'margin-top:12px' },
      h('button', { disabled: z.i === 0, onclick: () => move(-1) }, 'Previous'),
      h('button', { className: z.shown ? 'main' : '', disabled: z.i === z.questions.length - 1, onclick: () => move(1) }, 'Next')),
  ];
}

// ---- Tabs ----
function todayTab() {
  const today = Plan.localToday();
  const plan = Plan.makePlan(TOPICS, state, today);
  const now = plan.days.find(d => d.date === today);
  const later = plan.days.filter(d => d.date > today);
  const left = now ? now.topics.filter(t => Plan.statusOf(t, state) === 'todo').length : 0;
  return [
    h('div', { className: 'between' }, h('div', {}, h('h1', {}, 'Today'), h('p', { className: 'dim' }, fmt(today))),
      h('button', { onclick: themeSheet }, 'Theme')),
    plan.late.length ? h('div', { className: 'card warn' }, 'A target date has passed with topics left, so they are all listed today. Choose a later date, or skip some topics.') : null,
    h('h2', {}, left ? `To do today: ${left}` : 'Today is done'),
    now ? h('div', { className: 'card', id: 'today-list' }, now.topics.map(t => topicRow(t, true)))
      : h('p', { className: 'dim' }, 'Nothing is left to study. Use the time for revision and mocks.'),
    h('h2', {}, 'Targets'),
    ['CS', 'DA'].map(paper => {
      const p = Plan.progress(TOPICS.filter(t => t.papers.includes(paper)), state);
      const days = Plan.daysBetween(today, state.targets[paper]) + 1;
      return h('div', { className: 'card' },
        h('div', { className: 'between' }, h('strong', { className: paper }, paper), h('span', {}, `${p.percent}% · ${p.done} of ${p.total}`)),
        bar(p.percent),
        h('p', { className: 'dim' }, `${count(p.left, 'topic')} left · ` + (days > 0 ? count(days, 'day') + ' including today' : 'target passed')),
        h('label', {}, `Finish by (exam ${EXAMS[paper]}, tentative)`,
          h('input', { type: 'date', id: 'target-' + paper, value: state.targets[paper], onchange: e => setTarget(paper, e.target.value) })));
    }),
    later.length ? details('later', h('strong', {}, 'Coming days'), later.map(d => [
      h('h3', {}, fmt(d.date) + ' · ' + count(d.topics.length, 'topic')), d.topics.map(t => topicRow(t, true))])) : null,
  ];
}
function details(key, summary, kids) {
  return h('details', { className: 'card', open: ui.open.has(key), ontoggle: e => ui.open[e.target.open ? 'add' : 'delete'](key) },
    h('summary', {}, summary), kids);
}
function syllabusTab() {
  const match = t => ui.paper === 'All' || t.papers.includes(ui.paper);
  const all = Plan.progress(TOPICS.filter(match), state);
  return [
    h('h1', {}, 'Syllabus'),
    h('p', { className: 'dim' }, `${all.done} of ${all.total} done` + (all.skipped ? `, ${all.skipped} skipped` : '') + '. Tap a topic to skip it or change its size.'),
    h('div', { className: 'row card' }, ['All', 'CS', 'DA'].map(p =>
      h('button', { className: ui.paper === p ? 'on' : '', 'aria-pressed': String(ui.paper === p), onclick: () => { ui.paper = p; render(); } }, p))),
    SUBJECTS.map(s => {
      const topics = s.topics.filter(match);
      if (!topics.length) return null;
      const p = Plan.progress(topics, state);
      return details('s:' + s.id, [h('div', { className: 'between' }, h('strong', {}, s.name), h('span', { className: 'dim' }, `${p.done}/${p.total}`)), bar(p.percent)],
        topics.map(t => topicRow(t)));
    }),
  ];
}
function pdfsTab() {
  const groups = [...SUBJECTS, OTHER].map(s => [s, pdfList(p => p.subject === s.id)]).filter(g => g[1].length);
  return [
    h('h1', {}, 'PDFs'),
    h('p', { className: 'dim' }, groups.length ? 'Tap a PDF to open it.' : 'Add your notes and books here, then open them by subject or topic.'),
    h('div', { className: 'row card' }, addButton('other', '')),
    groups.map(([s, list]) => details('p:' + s.id, h('div', { className: 'between' }, h('strong', {}, s.name), h('span', { className: 'dim' }, String(list.length))), list.map(pdfRow))),
  ];
}
function render() {
  const main = $('main'), top = main.scrollTop;
  main.replaceChildren(...{ today: todayTab, syllabus: syllabusTab, questions: questionsTab, pdfs: pdfsTab }[ui.tab]().flat(Infinity).filter(Boolean));
  main.scrollTop = top;
  for (const b of $('nav').children) b.setAttribute('aria-current', b.dataset.tab === ui.tab ? 'page' : 'false');
}
function go(tab) { if (tab !== 'questions') ui.quiz = null; ui.tab = tab; render(); $('main').scrollTop = 0; }

// ---- Sheets ----
function sheet(...kids) { $('panel').replaceChildren(...kids.flat(Infinity).filter(Boolean)); $('sheet').hidden = false; $('panel').scrollTop = 0; $('panel').focus(); }
function closeSheet() { $('sheet').hidden = true; }

function topicSheet(t) {
  const s = Plan.statusOf(t, state), pdfs = pdfList(p => p.topic === t.id);
  const pick = v => { mark(t, v); topicSheet(t); };
  sheet(h('h2', {}, t.name), h('p', { className: 'dim' }, `${subjectOf(t.subject).name} · ${t.papers.join(' + ')}`),
    h('h3', {}, 'Status'),
    h('div', { className: 'row' }, [['todo', 'To do'], ['done', 'Done'], ['skip', 'Skip']].map(([v, label]) =>
      h('button', { className: s === v ? 'on' : '', 'aria-pressed': String(s === v), onclick: () => { if (s !== v) pick(v); } }, label))),
    h('h3', {}, 'Size, used to share out the days'),
    h('div', { className: 'row' }, [1, 2, 3].map(n =>
      h('button', { className: Plan.sizeOf(t, state) === n ? 'on' : '', 'aria-pressed': String(Plan.sizeOf(t, state) === n), onclick: () => { state.sizes[t.id] = n; save(); render(); topicSheet(t); } }, SIZES[n]))),
    h('h3', {}, 'PDFs'), pdfs.length ? h('div', { className: 'card' }, pdfs.map(pdfRow)) : h('p', { className: 'dim' }, 'None yet.'),
    addButton(t.subject, t.id),
    inTopic(t.id).length ? h('button', { onclick: () => startQuiz(t.id, t.name) }, `Previous questions: ${scoreText(inTopic(t.id))}`) : null,
    h('button', { onclick: closeSheet }, 'Close'));
}
function pdfSheet(ids) {
  const first = state.pdfs[ids[0]], one = ids.length === 1;
  const topicSel = h('select', { id: 'pdf-topic' });
  const fill = (subject, chosen) => topicSel.replaceChildren(h('option', { value: '' }, 'Whole subject'),
    ...(subjectOf(subject).topics || []).map(t => h('option', { value: t.id, selected: t.id === chosen }, t.name)));
  const subjectSel = h('select', { id: 'pdf-subject', onchange: e => fill(e.target.value, '') },
    [...SUBJECTS, OTHER].map(s => h('option', { value: s.id, selected: s.id === first.subject }, s.name)));
  fill(first.subject, first.topic);
  const name = one ? h('input', { type: 'text', id: 'pdf-name', value: first.name, maxLength: 120 }) : null;
  sheet(h('h2', {}, one ? first.name : count(ids.length, 'PDF')),
    one ? h('label', {}, 'Name', name) : null,
    h('label', {}, 'Subject', subjectSel), h('label', {}, 'Topic (optional)', topicSel),
    h('button', { className: 'main', onclick: () => {
      for (const id of ids) Object.assign(state.pdfs[id], { subject: subjectSel.value, topic: topicSel.value });
      if (one && name.value.trim()) first.name = name.value.trim();
      ui.open.add('p:' + subjectSel.value); save(); closeSheet(); render(); toast('Saved');
    } }, 'Save'),
    one ? h('button', { className: 'bad', onclick: () => deleteSheet(ids[0]) }, 'Delete from this app') : null,
    h('button', { onclick: closeSheet }, 'Cancel'));
}
function deleteSheet(id) {
  sheet(h('h2', {}, 'Delete this PDF?'), h('p', {}, state.pdfs[id].name),
    h('p', { className: 'dim' }, 'This removes the app’s copy. Your original file stays where it is.'),
    h('button', { className: 'bad', onclick: () => {
      if (Native.deletePdf(id)) { delete state.pdfs[id]; save(); } else toast('Could not delete it.');
      closeSheet(); render();
    } }, 'Delete'),
    h('button', { onclick: closeSheet }, 'Keep'));
}

// ---- Called by the Android side ----
// The PDF folder is the truth: anything in it that we do not know yet is new.
function syncPdfs() {
  const files = JSON.parse(Native.listPdfs()), present = new Set(files.map(f => f.id)), added = [];
  for (const f of files) if (!state.pdfs[f.id]) { state.pdfs[f.id] = { name: f.name, size: f.size, ...addTo }; added.push(f.id); }
  let gone = 0;
  for (const id of Object.keys(state.pdfs)) if (!present.has(id)) { delete state.pdfs[id]; gone++; }
  if (added.length || gone) save();
  return added;
}
window.onImported = (failed, books) => {
  const added = syncPdfs();
  render();
  if (books) toast(haveBook(1) && haveBook(2) && haveBook(3) ? 'All three books added. Pick a topic to start.' : count(books, 'book') + ' added');
  else if (ui.tab === 'questions' && added.length) toast('These are not the 2027 edition’s volumes, so they went to your PDFs.');
  if (added.length) { ui.tab = 'pdfs'; ui.open.add('p:' + addTo.subject); render(); pdfSheet(added); }
  if (failed) toast(count(failed, 'file') + ' could not be added: not a PDF, unreadable, or storage is full.');
};
window.onImporting = () => toast('Copying…');
window.onShown = () => { if (!ui.quiz) render(); }; // the date may have changed while the app was in the background
window.onBack = () => {
  if (!$('sheet').hidden) { closeSheet(); return true; }
  if (ui.quiz) { ui.quiz = null; render(); return true; }
  if (ui.tab !== 'today') { go('today'); return true; }
  return false;
};

$('nav').addEventListener('click', e => { if (e.target.dataset.tab) { ui.quiz = null; go(e.target.dataset.tab); } });
$('shade').addEventListener('click', closeSheet);
applyTheme();
syncPdfs();
render();
