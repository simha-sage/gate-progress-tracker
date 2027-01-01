// The daily plan. Pure functions: no screen, no storage.
(function (root) {
  const DAY = 86400000;
  const toNum = iso => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / DAY; };
  const addDays = (iso, n) => new Date((toNum(iso) + n) * DAY).toISOString().slice(0, 10);
  const daysBetween = (a, b) => toNum(b) - toNum(a);
  const localToday = (now = new Date()) =>
    [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');

  const sizeOf = (t, state) => state.sizes[t.id] || t.size;
  const statusOf = (t, state) => state.marks[t.id] ? state.marks[t.id].s : 'todo';
  // A topic in both papers has to be ready for whichever target comes first.
  const deadlineOf = (t, targets) => t.papers.map(p => targets[p]).sort()[0];

  // Spreads what is left evenly over the days up to each target, today and the
  // target day included. Topics finished today still fill today's share, so
  // ticking one does not pull tomorrow's work forward.
  function makePlan(topics, state, today) {
    const days = new Map();
    const late = new Set();
    const pools = new Map();
    for (const t of topics) {
      const status = statusOf(t, state);
      const doneToday = status === 'done' && state.marks[t.id].d === today;
      if (status !== 'todo' && !doneToday) continue;
      const due = deadlineOf(t, state.targets);
      if (!pools.has(due)) pools.set(due, { done: [], todo: [] });
      pools.get(due)[doneToday ? 'done' : 'todo'].push(t);
    }
    for (const due of [...pools.keys()].sort()) {
      const { done, todo } = pools.get(due);
      let span = daysBetween(today, due) + 1;
      if (span < 1) { if (todo.length) late.add(due); span = 1; }
      const all = [...done, ...todo];
      const total = all.reduce((n, t) => n + sizeOf(t, state), 0);
      let before = 0;
      for (const t of all) {
        const day = done.includes(t) ? 0 : Math.floor(before * span / total);
        const date = addDays(today, day);
        if (!days.has(date)) days.set(date, []);
        days.get(date).push(t);
        before += sizeOf(t, state);
      }
    }
    return {
      late: [...late],
      days: [...days].sort((a, b) => a[0] < b[0] ? -1 : 1).map(([date, topics]) => ({ date, topics })),
    };
  }

  function progress(topics, state) {
    const r = { done: 0, skipped: 0, total: 0 };
    for (const t of topics) {
      const s = statusOf(t, state);
      if (s === 'skip') { r.skipped++; continue; }
      r.total++;
      if (s === 'done') r.done++;
    }
    r.left = r.total - r.done;
    r.percent = r.total ? Math.floor(100 * r.done / r.total) : 0;
    return r;
  }

  root.Plan = { makePlan, progress, sizeOf, statusOf, deadlineOf, addDays, daysBetween, localToday };
  if (typeof module !== 'undefined') module.exports = root.Plan;
})(globalThis);
