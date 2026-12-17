import type { ProjectSpec } from '../projects';
import { appCss, esc, htmlDoc, jsPrelude, topbar, type TemplateParts } from './shared';

function todoApp(spec: ProjectSpec): TemplateParts {
  const html = htmlDoc(
    spec,
`<div class="app-shell">
  ${topbar(spec, 'Tasks')}
  <section class="page-head">
    <span class="pill">Stay in flow</span>
    <h1>${esc(spec.name)}</h1>
    <p>${esc(spec.tagline)}</p>
  </section>
  <div class="stats" id="todoStats"></div>
  <form class="card add-card" id="todoForm">
    <input class="input" id="todoInput" data-testid="todo-input" placeholder="What needs to be done?" maxlength="140" autocomplete="off" required>
    <select class="input priority-select" id="todoPriority" aria-label="Priority">
      <option value="normal">Normal</option>
      <option value="high">High</option>
      <option value="low">Low</option>
    </select>
    <input class="input date-input" id="todoDue" type="date" aria-label="Due date">
    <button class="btn btn-primary" data-testid="todo-add" type="submit">Add task</button>
  </form>
  <div class="row wrap toolbar">
    <div class="segmented" id="todoFilters" role="tablist">
      <button type="button" class="active" data-filter="all">All</button>
      <button type="button" data-filter="active">Active</button>
      <button type="button" data-filter="done">Done</button>
    </div>
    <input class="input search" id="todoSearch" type="search" placeholder="Search tasks" aria-label="Search tasks">
    <button class="btn btn-sm btn-ghost" id="todoClear" type="button">Clear done</button>
  </div>
  <ul class="todo-list" id="todoList" aria-live="polite"></ul>
</div>`,
    ''
  );
  const css = appCss(spec, `
.stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 14px; }
.stat { padding: 14px; border-radius: 16px; background: var(--surface); border: 1px solid var(--border); }
.stat b { display: block; font-size: 24px; letter-spacing: -0.04em; }
.stat span { color: var(--muted); font-size: 12px; font-weight: 600; }
.add-card { display: grid; grid-template-columns: 1fr 130px 150px auto; gap: 10px; padding: 12px; margin-bottom: 14px; }
.toolbar { margin-bottom: 12px; }
.search { max-width: 220px; min-height: 40px; }
.segmented { display: inline-flex; padding: 4px; border-radius: 12px; background: var(--surface-2); gap: 2px; }
.segmented button { border: 0; background: transparent; min-height: 34px; padding: 0 13px; border-radius: 9px; font-weight: 650; font-size: 13px; color: var(--muted); }
.segmented button.active { background: var(--surface); color: var(--text); box-shadow: 0 2px 8px rgba(0,0,0,.08); }
.todo-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 9px; }
.todo-item { display: flex; align-items: center; gap: 12px; padding: 13px 14px; border-radius: 15px; background: var(--surface); border: 1px solid var(--border); transition: transform .15s ease, opacity .15s ease; }
.todo-item:hover { transform: translateY(-1px); }
.todo-item.done .todo-title { text-decoration: line-through; color: var(--muted); }
.todo-check { width: 24px; height: 24px; border-radius: 8px; border: 2px solid var(--border); background: transparent; display: grid; place-items: center; flex: none; color: transparent; font-weight: 800; font-size: 13px; }
.todo-item.done .todo-check { background: var(--primary); border-color: var(--primary); color: #fff; }
.todo-main { flex: 1; min-width: 0; }
.todo-title { font-weight: 650; overflow-wrap: anywhere; }
.todo-meta { color: var(--muted); font-size: 12px; margin-top: 2px; display: flex; gap: 8px; flex-wrap: wrap; }
.tag { font-size: 11px; font-weight: 700; padding: 1px 7px; border-radius: 999px; background: var(--surface-2); }
.tag.high { color: var(--danger); }
.tag.low { color: var(--muted); }
.delete-btn { border: 0; background: transparent; color: var(--muted); font-size: 18px; width: 36px; height: 36px; border-radius: 10px; flex: none; }
.delete-btn:hover { color: var(--danger); background: color-mix(in srgb, var(--danger) 10%, transparent); }
@media (max-width: 760px) {
  .add-card { grid-template-columns: 1fr 1fr; }
  .add-card .input:first-child { grid-column: 1 / -1; }
  .add-card .btn { grid-column: 1 / -1; width: 100%; }
  .search { max-width: none; flex: 1; min-width: 140px; }
  .stats { gap: 8px; }
  .stat { padding: 12px; }
}
`);
  const js = `${jsPrelude(spec)}
  var seed = ${JSON.stringify(spec.seed)};
  var tasks = readStore('tasks', seed.map(function (title, i) {
    return { id: uid() + i, title: title, priority: i === 0 ? 'high' : 'normal', due: '', done: false, createdAt: Date.now() + i };
  }));
  var filter = 'all';
  var query = '';
  var list = $('#todoList');
  var form = $('#todoForm');
  var input = $('#todoInput');
  function save() { writeStore('tasks', tasks); }
  function renderStats() {
    var done = tasks.filter(function (t) { return t.done; }).length;
    var active = tasks.length - done;
    var pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
    $('#todoStats').innerHTML = '<div class="stat"><b>' + active + '</b><span>Active</span></div>' +
      '<div class="stat"><b>' + done + '</b><span>Completed</span></div>' +
      '<div class="stat"><b>' + pct + '%</b><span>Progress</span></div>';
  }
  function render() {
    renderStats();
    var visible = tasks.filter(function (t) {
      if (filter === 'active' && t.done) return false;
      if (filter === 'done' && !t.done) return false;
      if (query && t.title.toLowerCase().indexOf(query) === -1) return false;
      return true;
    });
    if (!visible.length) {
      list.innerHTML = '<li class="card empty">No tasks here yet. Add one above to get started.</li>';
      return;
    }
    list.innerHTML = visible.map(function (t) {
      return '<li class="todo-item' + (t.done ? ' done' : '') + '" data-testid="todo-item" data-id="' + esc(t.id) + '">' +
        '<button class="todo-check" type="button" data-action="toggle" aria-label="' + (t.done ? 'Mark active' : 'Mark done') + '">✓</button>' +
        '<div class="todo-main"><div class="todo-title">' + esc(t.title) + '</div><div class="todo-meta">' +
        '<span class="tag ' + esc(t.priority) + '">' + esc(t.priority) + '</span>' +
        (t.due ? '<span>Due ' + esc(formatDate(t.due + 'T12:00:00')) + '</span>' : '') +
        '</div></div><button class="delete-btn" type="button" data-action="delete" aria-label="Delete task">×</button></li>';
    }).join('');
  }
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var title = input.value.trim();
    if (!title) return;
    tasks.unshift({ id: uid(), title: title, priority: $('#todoPriority').value, due: $('#todoDue').value, done: false, createdAt: Date.now() });
    input.value = '';
    $('#todoDue').value = '';
    save();
    render();
    input.focus();
    toast('Task added');
  });
  list.addEventListener('click', function (event) {
    var btn = event.target.closest('[data-action]');
    if (!btn) return;
    var item = btn.closest('.todo-item');
    if (!item) return;
    var id = item.getAttribute('data-id');
    if (btn.getAttribute('data-action') === 'toggle') {
      tasks = tasks.map(function (t) { return t.id === id ? Object.assign({}, t, { done: !t.done }) : t; });
    } else {
      tasks = tasks.filter(function (t) { return t.id !== id; });
    }
    save();
    render();
  });
  $('#todoFilters').addEventListener('click', function (event) {
    var btn = event.target.closest('button[data-filter]');
    if (!btn) return;
    filter = btn.getAttribute('data-filter');
    $$('#todoFilters button').forEach(function (b) { b.classList.toggle('active', b === btn); });
    render();
  });
  $('#todoSearch').addEventListener('input', function (event) { query = event.target.value.trim().toLowerCase(); render(); });
  $('#todoClear').addEventListener('click', function () {
    tasks = tasks.filter(function (t) { return !t.done; });
    save();
    render();
    toast('Completed tasks cleared');
  });
  render();
})();
`;
  return { html, css, js };
}

function notesApp(spec: ProjectSpec): TemplateParts {
  const html = htmlDoc(
    spec,
`<div class="app-shell notes-shell">
  ${topbar(spec, 'Notes')}
  <section class="page-head">
    <span class="pill">Think clearly</span>
    <h1>${esc(spec.name)}</h1>
    <p>${esc(spec.tagline)}</p>
  </section>
  <div class="notes-layout">
    <aside class="card notes-side">
      <div class="row sidebar-top">
        <input class="input" id="noteSearch" type="search" placeholder="Search notes" aria-label="Search notes">
        <button class="btn btn-primary btn-sm" id="noteNew" data-testid="note-new" type="button">+ New</button>
      </div>
      <div id="noteList" class="note-list" role="list"></div>
    </aside>
    <section class="card editor-card">
      <div class="row editor-top">
        <input class="note-title" id="noteTitle" data-testid="note-title" placeholder="Note title" aria-label="Note title">
        <button class="btn btn-sm btn-ghost" id="notePin" type="button" title="Pin note">☆</button>
        <button class="btn btn-sm btn-danger" id="noteDelete" type="button" title="Delete note">Delete</button>
      </div>
      <textarea class="note-body" id="noteBody" data-testid="note-body" placeholder="Start writing…" aria-label="Note body"></textarea>
      <div class="editor-foot muted" id="noteMeta"></div>
    </section>
  </div>
</div>`,
    ''
  );
  const css = appCss(spec, `
.notes-layout { display: grid; grid-template-columns: 300px 1fr; gap: 14px; align-items: start; }
.notes-side { padding: 12px; }
.sidebar-top { margin-bottom: 10px; }
.sidebar-top .input { min-height: 40px; }
.note-list { display: grid; gap: 6px; max-height: 58vh; overflow: auto; }
.note-item { text-align: left; width: 100%; border: 1px solid transparent; background: transparent; border-radius: 12px; padding: 11px 12px; }
.note-item:hover { background: var(--surface-2); }
.note-item.active { background: color-mix(in srgb, var(--primary) 10%, transparent); border-color: color-mix(in srgb, var(--primary) 28%, transparent); }
.note-item b { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 14px; }
.note-item span { display: block; color: var(--muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }
.editor-card { min-height: 470px; padding: 14px; display: flex; flex-direction: column; }
.editor-top { margin-bottom: 10px; }
.note-title { flex: 1; min-width: 0; border: 0; background: transparent; font-size: 22px; font-weight: 800; letter-spacing: -0.03em; outline: none; padding: 8px 4px; }
.note-body { flex: 1; width: 100%; min-height: 300px; border: 0; background: transparent; resize: vertical; outline: none; line-height: 1.7; font-size: 15px; padding: 6px 4px; }
.editor-foot { font-size: 12px; padding-top: 8px; border-top: 1px solid var(--border); }
@media (max-width: 760px) {
  .notes-layout { grid-template-columns: 1fr; }
  .note-list { display: flex; gap: 8px; overflow-x: auto; max-height: none; padding-bottom: 4px; }
  .note-item { min-width: 170px; background: var(--surface-2); }
  .editor-card { min-height: 380px; }
  .note-body { min-height: 230px; }
  .notes-side { padding: 10px; }
}
`);
  const js = `${jsPrelude(spec)}
  var seed = ${JSON.stringify(spec.seed)};
  var notes = readStore('notes', seed.map(function (text, i) {
    var parts = text.split(' — ');
    return { id: 'n' + i + uid(), title: parts[0].slice(0, 40), body: parts.slice(1).join(' — ') || text, pinned: i === 0, updatedAt: Date.now() - i * 60000 };
  }));
  var activeId = notes.length ? notes[0].id : null;
  var query = '';
  function save() { writeStore('notes', notes); }
  function sorted() {
    return notes.slice().sort(function (a, b) { return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updatedAt - a.updatedAt; });
  }
  function renderList() {
    var visible = sorted().filter(function (n) {
      if (!query) return true;
      return (n.title + ' ' + n.body).toLowerCase().indexOf(query) !== -1;
    });
    var list = $('#noteList');
    if (!visible.length) { list.innerHTML = '<div class="empty">No notes found.</div>'; return; }
    list.innerHTML = visible.map(function (n) {
      return '<button type="button" role="listitem" class="note-item' + (n.id === activeId ? ' active' : '') + '" data-id="' + esc(n.id) + '">' +
        '<b>' + (n.pinned ? '★ ' : '') + esc(n.title || 'Untitled note') + '</b><span>' + esc((n.body || '').slice(0, 90) || 'No text yet') + '</span></button>';
    }).join('');
  }
  function renderEditor() {
    var note = notes.find(function (n) { return n.id === activeId; });
    var has = Boolean(note);
    $('#noteTitle').value = has ? note.title : '';
    $('#noteBody').value = has ? note.body : '';
    $('#noteTitle').disabled = !has;
    $('#noteBody').disabled = !has;
    $('#notePin').textContent = has && note.pinned ? '★' : '☆';
    $('#noteMeta').textContent = has ? 'Edited ' + formatDate(note.updatedAt) + ' · Saved in this browser' : 'Select or create a note.';
  }
  function render() { renderList(); renderEditor(); }
  function updateActive(field, value) {
    notes = notes.map(function (n) { return n.id === activeId ? Object.assign({}, n, { [field]: value, updatedAt: Date.now() }) : n; });
    save();
  }
  $('#noteNew').addEventListener('click', function () {
    var note = { id: uid(), title: 'Untitled note', body: '', pinned: false, updatedAt: Date.now() };
    notes.unshift(note);
    activeId = note.id;
    save();
    render();
    $('#noteTitle').focus();
    $('#noteTitle').select();
  });
  $('#noteList').addEventListener('click', function (event) {
    var btn = event.target.closest('.note-item');
    if (!btn) return;
    activeId = btn.getAttribute('data-id');
    render();
  });
  $('#noteTitle').addEventListener('input', function (event) { updateActive('title', event.target.value); renderList(); });
  $('#noteBody').addEventListener('input', function (event) { updateActive('body', event.target.value); renderList(); });
  $('#noteSearch').addEventListener('input', function (event) { query = event.target.value.trim().toLowerCase(); renderList(); });
  $('#notePin').addEventListener('click', function () {
    var note = notes.find(function (n) { return n.id === activeId; });
    if (!note) return;
    updateActive('pinned', !note.pinned);
    render();
    toast(note.pinned ? 'Note unpinned' : 'Note pinned');
  });
  $('#noteDelete').addEventListener('click', function () {
    if (!activeId) return;
    notes = notes.filter(function (n) { return n.id !== activeId; });
    activeId = notes.length ? sorted()[0].id : null;
    save();
    render();
    toast('Note deleted');
  });
  render();
})();
`;
  return { html, css, js };
}

function expenseApp(spec: ProjectSpec): TemplateParts {
  const html = htmlDoc(
    spec,
`<div class="app-shell">
  ${topbar(spec, 'Budget')}
  <section class="page-head">
    <span class="pill">Money, made clear</span>
    <h1>${esc(spec.name)}</h1>
    <p>${esc(spec.tagline)}</p>
  </section>
  <div class="money-grid">
    <div class="card hero-money">
      <span class="muted">Current balance</span>
      <div class="balance" id="balance">$0.00</div>
      <div class="row money-split">
        <div><span class="muted">Income</span><b id="income" class="pos">$0.00</b></div>
        <div><span class="muted">Spent</span><b id="spent" class="neg">$0.00</b></div>
      </div>
    </div>
    <form class="card tx-form" id="txForm">
      <input class="input" id="txDesc" data-testid="tx-desc" placeholder="What was it for?" maxlength="80" required>
      <input class="input" id="txAmount" data-testid="tx-amount" type="number" min="0.01" step="0.01" placeholder="Amount" required>
      <select class="input" id="txType" aria-label="Type"><option value="expense">Expense</option><option value="income">Income</option></select>
      <select class="input" id="txCategory" aria-label="Category"><option>General</option><option>Food</option><option>Bills</option><option>Transport</option><option>Shopping</option><option>Salary</option><option>Other</option></select>
      <button class="btn btn-primary" data-testid="tx-add" type="submit">Add transaction</button>
    </form>
  </div>
  <div class="money-cols">
    <section class="card list-card">
      <div class="row wrap card-head"><h2>Transactions</h2><button class="btn btn-sm btn-ghost" id="txExport" type="button">Export CSV</button></div>
      <ul id="txList" class="tx-list"></ul>
    </section>
    <section class="card list-card">
      <div class="card-head"><h2>Spending by category</h2></div>
      <div id="breakdown" class="breakdown"></div>
    </section>
  </div>
</div>`,
    ''
  );
  const css = appCss(spec, `
.money-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 14px; }
.hero-money { padding: 22px; background: linear-gradient(135deg, var(--primary), color-mix(in srgb, var(--accent) 75%, var(--primary))); color: #fff; border: 0; }
.hero-money .muted { color: rgba(255,255,255,.78); font-size: 13px; font-weight: 600; }
.balance { font-size: clamp(36px, 7vw, 52px); font-weight: 800; letter-spacing: -0.05em; margin: 6px 0 18px; }
.money-split { gap: 26px; }
.money-split b { display: block; font-size: 18px; margin-top: 2px; }
.pos { color: #d1fae5; }
.neg { color: #ffe4e6; }
.tx-form { padding: 16px; display: grid; grid-template-columns: 1fr 1fr; gap: 10px; align-content: start; }
.tx-form .btn, .tx-form .input:first-child { grid-column: 1 / -1; }
.money-cols { display: grid; grid-template-columns: 1.35fr 1fr; gap: 14px; align-items: start; }
.list-card { padding: 16px; }
.card-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 10px; }
.card-head h2 { margin: 0; font-size: 16px; letter-spacing: -0.02em; }
.tx-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; max-height: 410px; overflow: auto; }
.tx-item { display: flex; align-items: center; gap: 12px; padding: 11px 12px; border-radius: 13px; background: var(--surface-2); }
.tx-icon { width: 38px; height: 38px; border-radius: 12px; display: grid; place-items: center; background: var(--surface); font-weight: 800; color: var(--primary); flex: none; }
.tx-main { flex: 1; min-width: 0; }
.tx-main b { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tx-main span { color: var(--muted); font-size: 12px; }
.tx-amount { font-weight: 750; white-space: nowrap; }
.tx-amount.expense { color: var(--danger); }
.tx-amount.income { color: var(--ok); }
.breakdown { display: grid; gap: 13px; }
.bar-row { display: grid; gap: 5px; }
.bar-row .row { justify-content: space-between; font-size: 13px; font-weight: 600; }
.bar-track { height: 9px; border-radius: 999px; background: var(--surface-2); overflow: hidden; }
.bar-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, var(--primary), var(--accent)); }
@media (max-width: 760px) {
  .money-grid, .money-cols { grid-template-columns: 1fr; }
  .tx-form { grid-template-columns: 1fr; }
  .tx-form .input:first-child { grid-column: auto; }
}
`);
  const js = `${jsPrelude(spec)}
  var seedNames = ${JSON.stringify(spec.seed)};
  var savedTx = readStore('transactions', null);
  var txs = savedTx || seedNames.map(function (name, i) {
    return { id: 't' + i + uid(), desc: name, amount: [6.5, 42.2, 18][i % 3], type: 'expense', category: ['Food', 'Bills', 'Transport'][i % 3], at: Date.now() - i * 86400000 };
  });
  function save() { writeStore('transactions', txs); }
  function money(n) { return '$' + Number(n).toFixed(2); }
  function render() {
    var income = txs.filter(function (t) { return t.type === 'income'; }).reduce(function (s, t) { return s + t.amount; }, 0);
    var spent = txs.filter(function (t) { return t.type === 'expense'; }).reduce(function (s, t) { return s + t.amount; }, 0);
    $('#balance').textContent = money(income - spent);
    $('#income').textContent = money(income);
    $('#spent').textContent = money(spent);
    var list = $('#txList');
    if (!txs.length) {
      list.innerHTML = '<li class="empty">No transactions yet. Add your first one above.</li>';
    } else {
      list.innerHTML = txs.slice().sort(function (a, b) { return b.at - a.at; }).map(function (t) {
        return '<li class="tx-item" data-testid="tx-item"><div class="tx-icon">' + esc(t.desc.charAt(0).toUpperCase()) + '</div>' +
          '<div class="tx-main"><b>' + esc(t.desc) + '</b><span>' + esc(t.category) + ' · ' + esc(formatDate(t.at)) + '</span></div>' +
          '<span class="tx-amount ' + esc(t.type) + '">' + (t.type === 'income' ? '+' : '−') + money(t.amount) + '</span>' +
          '<button class="delete-btn" type="button" data-id="' + esc(t.id) + '" aria-label="Delete transaction">×</button></li>';
      }).join('');
    }
    var byCat = {};
    txs.filter(function (t) { return t.type === 'expense'; }).forEach(function (t) { byCat[t.category] = (byCat[t.category] || 0) + t.amount; });
    var entries = Object.keys(byCat).sort(function (a, b) { return byCat[b] - byCat[a]; });
    var total = spent || 1;
    $('#breakdown').innerHTML = entries.length ? entries.map(function (cat) {
      var pct = Math.max(3, Math.round((byCat[cat] / total) * 100));
      return '<div class="bar-row"><div class="row"><span>' + esc(cat) + '</span><span>' + money(byCat[cat]) + '</span></div><div class="bar-track"><div class="bar-fill" style="width:' + pct + '%"></div></div></div>';
    }).join('') : '<div class="empty">Add an expense to see your breakdown.</div>';
  }
  $('#txForm').addEventListener('submit', function (event) {
    event.preventDefault();
    var desc = $('#txDesc').value.trim();
    var amount = parseFloat($('#txAmount').value);
    if (!desc || !isFinite(amount) || amount <= 0) { toast('Enter a description and a valid amount'); return; }
    txs.push({ id: uid(), desc: desc, amount: Math.round(amount * 100) / 100, type: $('#txType').value, category: $('#txCategory').value, at: Date.now() });
    $('#txDesc').value = '';
    $('#txAmount').value = '';
    save();
    render();
    toast('Transaction added');
    $('#txDesc').focus();
  });
  $('#txList').addEventListener('click', function (event) {
    var btn = event.target.closest('button[data-id]');
    if (!btn) return;
    txs = txs.filter(function (t) { return t.id !== btn.getAttribute('data-id'); });
    save();
    render();
  });
  $('#txExport').addEventListener('click', function () {
    var rows = [['Description', 'Amount', 'Type', 'Category', 'Date']].concat(txs.map(function (t) {
      return [t.desc, t.amount, t.type, t.category, new Date(t.at).toISOString().slice(0, 10)];
    }));
    var csv = rows.map(function (r) { return r.map(function (v) { return '"' + String(v).replace(/"/g, '""') + '"'; }).join(','); }).join('\\n');
    var blob = new Blob([csv], { type: 'text/csv' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'transactions.csv';
    a.click();
    toast('CSV exported');
  });
  render();
})();
`;
  return { html, css, js };
}

function calculatorApp(spec: ProjectSpec): TemplateParts {
  const html = htmlDoc(
    spec,
`<div class="app-shell calc-shell">
  ${topbar(spec, 'Calculator')}
  <section class="page-head">
    <span class="pill">Quick numbers</span>
    <h1>${esc(spec.name)}</h1>
    <p>${esc(spec.tagline)}</p>
  </section>
  <div class="calc-layout">
    <section class="card calculator" aria-label="Calculator">
      <div class="calc-screen">
        <div class="calc-expression muted" id="calcExpression">&nbsp;</div>
        <output class="calc-display" id="calcDisplay" data-testid="calc-display">0</output>
      </div>
      <div class="calc-keys">
        <button type="button" class="key fn" data-key="clear">AC</button>
        <button type="button" class="key fn" data-key="back">⌫</button>
        <button type="button" class="key fn" data-key="%">%</button>
        <button type="button" class="key op" data-key="/">÷</button>
        <button type="button" class="key" data-key="7">7</button>
        <button type="button" class="key" data-key="8">8</button>
        <button type="button" class="key" data-key="9">9</button>
        <button type="button" class="key op" data-key="*">×</button>
        <button type="button" class="key" data-key="4">4</button>
        <button type="button" class="key" data-key="5">5</button>
        <button type="button" class="key" data-key="6">6</button>
        <button type="button" class="key op" data-key="-">−</button>
        <button type="button" class="key" data-key="1">1</button>
        <button type="button" class="key" data-key="2">2</button>
        <button type="button" class="key" data-key="3">3</button>
        <button type="button" class="key op" data-key="+">+</button>
        <button type="button" class="key wide" data-key="0">0</button>
        <button type="button" class="key" data-key=".">.</button>
        <button type="button" class="key op" data-key="equals">=</button>
      </div>
    </section>
    <div class="calc-side">
      <section class="card converter">
        <h2>Unit converter</h2>
        <div class="conv-grid">
          <input class="input" id="convValue" type="number" value="1" step="any" aria-label="Value to convert">
          <select class="input" id="convFrom" aria-label="From unit"><option value="km">Kilometers</option><option value="mi">Miles</option><option value="m">Meters</option><option value="ft">Feet</option><option value="kg">Kilograms</option><option value="lb">Pounds</option><option value="c">Celsius</option><option value="f">Fahrenheit</option></select>
          <select class="input" id="convTo" aria-label="To unit"><option value="mi">Miles</option><option value="km">Kilometers</option><option value="m">Meters</option><option value="ft">Feet</option><option value="kg">Kilograms</option><option value="lb">Pounds</option><option value="c">Celsius</option><option value="f">Fahrenheit</option></select>
        </div>
        <div class="conv-result" id="convResult">1 km = 0.621371 mi</div>
      </section>
      <section class="card history">
        <div class="row" style="justify-content:space-between;margin-bottom:8px"><h2>History</h2><button class="btn btn-sm btn-ghost" id="clearHistory" type="button">Clear</button></div>
        <div id="calcHistory" class="history-list"></div>
      </section>
    </div>
  </div>
</div>`,
    ''
  );
  const css = appCss(spec, `
.calc-layout { display: grid; grid-template-columns: minmax(280px, 420px) 1fr; gap: 16px; align-items: start; }
.calculator { padding: 14px; }
.calc-screen { background: var(--surface-2); border-radius: 15px; padding: 16px; text-align: right; margin-bottom: 10px; min-height: 112px; display: flex; flex-direction: column; justify-content: flex-end; }
.calc-expression { font-size: 13px; min-height: 20px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.calc-display { font-size: clamp(34px, 8vw, 48px); font-weight: 800; letter-spacing: -0.04em; overflow: hidden; text-overflow: ellipsis; }
.calc-keys { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.key { min-height: 58px; border-radius: 15px; border: 1px solid var(--border); background: var(--surface); font-size: 20px; font-weight: 700; transition: transform .1s ease, background .15s ease; }
.key:hover { background: var(--surface-2); }
.key:active { transform: scale(0.96); }
.key.fn { color: var(--muted); background: var(--surface-2); }
.key.op { background: color-mix(in srgb, var(--primary) 13%, var(--surface)); color: var(--primary); }
.key.op[data-key="equals"] { background: var(--primary); color: #fff; }
.key.wide { grid-column: span 2; }
.calc-side { display: grid; gap: 14px; }
.converter, .history { padding: 16px; }
.converter h2, .history h2 { margin: 0 0 12px; font-size: 16px; }
.conv-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; }
.conv-result { margin-top: 12px; padding: 13px; border-radius: 12px; background: var(--surface-2); font-weight: 750; font-size: 18px; overflow-wrap: anywhere; }
.history-list { display: grid; gap: 6px; max-height: 230px; overflow: auto; }
.history-item { padding: 9px 11px; border-radius: 10px; background: var(--surface-2); font-size: 13px; cursor: pointer; overflow-wrap: anywhere; }
@media (max-width: 760px) {
  .calc-layout { grid-template-columns: 1fr; }
  .conv-grid { grid-template-columns: 1fr; }
  .calc-shell .page-head { padding-bottom: 12px; }
  .key { min-height: 54px; }
}
`);
  const js = `${jsPrelude(spec)}
  var expr = '';
  var justEvaluated = false;
  var history = readStore('history', []);
  function display() {
    var shown = expr || '0';
    $('#calcDisplay').textContent = shown.replace(/\\*/g, '×').replace(/\\//g, '÷');
    $('#calcExpression').textContent = expr ? 'Live calculation' : '\\u00a0';
  }
  function safeEval(input) {
    if (!/^[0-9+\\-*/.() %]+$/.test(input)) throw new Error('Invalid characters');
    var compact = input.replace(/%/g, '/100');
    if (/[+\\-*/]{2,}/.test(compact) || /[+*/]$/.test(compact)) throw new Error('Incomplete expression');
    var result = Function('"use strict"; return (' + compact + ')')();
    if (typeof result !== 'number' || !isFinite(result)) throw new Error('Math error');
    return Math.round(result * 1e10) / 1e10;
  }
  function press(key) {
    if (key === 'clear') { expr = ''; justEvaluated = false; display(); return; }
    if (key === 'back') { expr = expr.slice(0, -1); display(); return; }
    if (key === 'equals') {
      if (!expr) return;
      try {
        var result = safeEval(expr);
        history.unshift({ id: uid(), expr: expr, result: String(result) });
        history = history.slice(0, 20);
        writeStore('history', history);
        renderHistory();
        expr = String(result);
        justEvaluated = true;
        display();
      } catch (e) {
        $('#calcExpression').textContent = 'Check the expression';
      }
      return;
    }
    if (justEvaluated && /[0-9.]/.test(key)) { expr = ''; justEvaluated = false; }
    if (justEvaluated && /[+\\-*/]/.test(key)) justEvaluated = false;
    if ('+-*/'.indexOf(key) !== -1 && /[+\\-*/]$/.test(expr)) expr = expr.slice(0, -1) + key;
    else expr += key;
    display();
  }
  function renderHistory() {
    var el = $('#calcHistory');
    if (!history.length) { el.innerHTML = '<div class="empty">Your calculations will appear here.</div>'; return; }
    el.innerHTML = history.map(function (h) {
      return '<div class="history-item" data-expr="' + esc(h.expr) + '"><span class="muted">' + esc(h.expr) + ' =</span> <b>' + esc(h.result) + '</b></div>';
    }).join('');
  }
  $$('.key').forEach(function (btn) { btn.addEventListener('click', function () { press(btn.getAttribute('data-key')); }); });
  document.addEventListener('keydown', function (event) {
    if (event.target && /INPUT|TEXTAREA|SELECT/.test(event.target.tagName)) return;
    var k = event.key;
    if (/^[0-9.]$/.test(k) || '+-*/'.indexOf(k) !== -1) press(k);
    else if (k === 'Enter' || k === '=') { event.preventDefault(); press('equals'); }
    else if (k === 'Backspace') press('back');
    else if (k === 'Escape') press('clear');
  });
  $('#calcHistory').addEventListener('click', function (event) {
    var row = event.target.closest('.history-item');
    if (!row) return;
    expr = row.getAttribute('data-expr') || '';
    justEvaluated = false;
    display();
  });
  $('#clearHistory').addEventListener('click', function () { history = []; writeStore('history', history); renderHistory(); });
  var units = {
    km: { group: 'len', factor: 1000 }, m: { group: 'len', factor: 1 }, mi: { group: 'len', factor: 1609.344 }, ft: { group: 'len', factor: 0.3048 },
    kg: { group: 'mass', factor: 1 }, lb: { group: 'mass', factor: 0.45359237 }, c: { group: 'temp' }, f: { group: 'temp' }
  };
  var symbols = { km: 'km', m: 'm', mi: 'mi', ft: 'ft', kg: 'kg', lb: 'lb', c: '°C', f: '°F' };
  function convert() {
    var value = parseFloat($('#convValue').value);
    var from = $('#convFrom').value;
    var to = $('#convTo').value;
    if (!isFinite(value)) { $('#convResult').textContent = 'Enter a valid number'; return; }
    if (units[from].group !== units[to].group) { $('#convResult').textContent = 'Choose units from the same group'; return; }
    var result;
    if (from === 'c' && to === 'f') result = value * 9 / 5 + 32;
    else if (from === 'f' && to === 'c') result = (value - 32) * 5 / 9;
    else result = value * units[from].factor / units[to].factor;
    $('#convResult').textContent = value + ' ' + symbols[from] + ' = ' + Number(result.toPrecision(10)) + ' ' + symbols[to];
  }
  ['#convValue', '#convFrom', '#convTo'].forEach(function (sel) { $(sel).addEventListener('input', convert); $(sel).addEventListener('change', convert); });
  display();
  renderHistory();
  convert();
})();
`;
  return { html, css, js };
}

function pomodoroApp(spec: ProjectSpec): TemplateParts {
  const html = htmlDoc(
    spec,
`<div class="app-shell focus-shell">
  ${topbar(spec, 'Focus')}
  <section class="page-head">
    <span class="pill">Less scroll, more done</span>
    <h1>${esc(spec.name)}</h1>
    <p>${esc(spec.tagline)}</p>
  </section>
  <div class="focus-layout">
    <section class="card timer-card">
      <div class="mode-row" id="modeRow">
        <button type="button" class="mode active" data-mode="focus">Focus</button>
        <button type="button" class="mode" data-mode="short">Short break</button>
        <button type="button" class="mode" data-mode="long">Long break</button>
      </div>
      <div class="timer-ring" id="timerRing">
        <div class="timer-inner">
          <div class="timer-label muted" id="timerLabel">Focus session</div>
          <div class="timer-display" id="timerDisplay" data-testid="timer-display">25:00</div>
          <div class="timer-count muted" id="timerCount">0 sessions completed</div>
        </div>
      </div>
      <div class="row timer-actions">
        <button class="btn btn-primary big" id="timerToggle" data-testid="timer-toggle" type="button">Start focus</button>
        <button class="btn" id="timerReset" type="button">Reset</button>
      </div>
    </section>
    <section class="card task-card">
      <h2>Session goals</h2>
      <form id="focusForm" class="row" style="margin-bottom:12px">
        <input class="input grow" id="focusInput" placeholder="What will you finish?" maxlength="100">
        <button class="btn btn-primary btn-sm" type="submit">Add</button>
      </form>
      <ul id="focusList" class="focus-list"></ul>
    </section>
  </div>
</div>`,
    ''
  );
  const css = appCss(spec, `
.focus-layout { display: grid; grid-template-columns: 1.2fr 1fr; gap: 16px; align-items: start; }
.timer-card { padding: 18px; text-align: center; }
.mode-row { display: inline-flex; padding: 4px; gap: 3px; background: var(--surface-2); border-radius: 13px; margin-bottom: 18px; }
.mode { border: 0; background: transparent; min-height: 36px; padding: 0 13px; border-radius: 10px; font-size: 13px; font-weight: 650; color: var(--muted); }
.mode.active { background: var(--surface); color: var(--text); box-shadow: 0 2px 8px rgba(0,0,0,.08); }
.timer-ring { width: min(290px, 72vw); aspect-ratio: 1; margin: 0 auto 18px; border-radius: 50%; display: grid; place-items: center; background: conic-gradient(var(--primary) 0deg, var(--surface-2) 0deg); transition: background .3s linear; }
.timer-inner { width: 86%; height: 86%; border-radius: 50%; background: var(--surface); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; box-shadow: inset 0 0 0 1px var(--border); }
.timer-label { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .12em; }
.timer-display { font-size: clamp(48px, 13vw, 70px); font-weight: 800; letter-spacing: -0.06em; line-height: 1; }
.timer-count { font-size: 12px; }
.timer-actions { justify-content: center; gap: 10px; }
.btn.big { min-width: 160px; min-height: 50px; font-size: 16px; }
.task-card { padding: 18px; }
.task-card h2 { margin: 0 0 12px; font-size: 17px; }
.focus-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
.focus-item { display: flex; align-items: center; gap: 10px; padding: 11px 12px; border-radius: 13px; background: var(--surface-2); }
.focus-item.done span { text-decoration: line-through; color: var(--muted); }
.focus-item .grow { overflow-wrap: anywhere; }
@media (max-width: 760px) { .focus-layout { grid-template-columns: 1fr; } .timer-card { padding: 14px; } }
`);
  const js = `${jsPrelude(spec)}
  var durations = { focus: 25 * 60, short: 5 * 60, long: 15 * 60 };
  var labels = { focus: 'Focus session', short: 'Short break', long: 'Long break' };
  var mode = readStore('mode', 'focus');
  var remaining = durations[mode];
  var running = false;
  var timer = null;
  var count = readStore('count', 0);
  var goals = readStore('goals', ${JSON.stringify(spec.seed)}.map(function (t, i) { return { id: 'g' + i + uid(), text: t, done: false }; }));
  function saveGoals() { writeStore('goals', goals); }
  function renderGoals() {
    var list = $('#focusList');
    if (!goals.length) { list.innerHTML = '<li class="empty">Add a goal for this session.</li>'; return; }
    list.innerHTML = goals.map(function (g) {
      return '<li class="focus-item' + (g.done ? ' done' : '') + '" data-id="' + esc(g.id) + '"><button class="todo-check" type="button" data-action="toggle" aria-label="Toggle goal">✓</button><span class="grow">' + esc(g.text) + '</span><button class="delete-btn" type="button" data-action="delete" aria-label="Delete goal">×</button></li>';
    }).join('');
  }
  function renderTimer() {
    var mins = Math.floor(remaining / 60);
    var secs = remaining % 60;
    var text = String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
    $('#timerDisplay').textContent = text;
    $('#timerLabel').textContent = labels[mode];
    $('#timerCount').textContent = count + (count === 1 ? ' session completed' : ' sessions completed');
    $('#timerToggle').textContent = running ? 'Pause' : (remaining < durations[mode] ? 'Resume' : 'Start ' + (mode === 'focus' ? 'focus' : 'break'));
    var total = durations[mode];
    var deg = Math.round(((total - remaining) / total) * 360);
    $('#timerRing').style.background = 'conic-gradient(var(--primary) ' + deg + 'deg, var(--surface-2) ' + deg + 'deg)';
    $$('#modeRow .mode').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-mode') === mode); });
  }
  function stopTimer() { running = false; clearInterval(timer); timer = null; }
  function tick() {
    if (remaining > 0) remaining--;
    if (remaining <= 0) {
      stopTimer();
      if (mode === 'focus') { count++; writeStore('count', count); toast('Focus session complete! Take a break.'); }
      else { toast('Break is over. Ready to focus?'); }
      remaining = durations[mode];
    }
    renderTimer();
  }
  function setMode(next) {
    stopTimer();
    mode = next;
    writeStore('mode', mode);
    remaining = durations[mode];
    renderTimer();
  }
  $('#timerToggle').addEventListener('click', function () {
    if (running) { stopTimer(); renderTimer(); return; }
    running = true;
    timer = setInterval(tick, 1000);
    renderTimer();
  });
  $('#timerReset').addEventListener('click', function () { stopTimer(); remaining = durations[mode]; renderTimer(); });
  $('#modeRow').addEventListener('click', function (event) {
    var btn = event.target.closest('.mode');
    if (btn) setMode(btn.getAttribute('data-mode'));
  });
  $('#focusForm').addEventListener('submit', function (event) {
    event.preventDefault();
    var text = $('#focusInput').value.trim();
    if (!text) return;
    goals.unshift({ id: uid(), text: text, done: false });
    $('#focusInput').value = '';
    saveGoals();
    renderGoals();
  });
  $('#focusList').addEventListener('click', function (event) {
    var btn = event.target.closest('[data-action]');
    if (!btn) return;
    var row = btn.closest('.focus-item');
    var id = row.getAttribute('data-id');
    if (btn.getAttribute('data-action') === 'toggle') goals = goals.map(function (g) { return g.id === id ? Object.assign({}, g, { done: !g.done }) : g; });
    else goals = goals.filter(function (g) { return g.id !== id; });
    saveGoals();
    renderGoals();
  });
  renderTimer();
  renderGoals();
})();
`;
  return { html, css, js };
}

function habitApp(spec: ProjectSpec): TemplateParts {
  const days = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  const html = htmlDoc(
    spec,
`<div class="app-shell">
  ${topbar(spec, 'Habits')}
  <section class="page-head">
    <span class="pill">Small steps daily</span>
    <h1>${esc(spec.name)}</h1>
    <p>${esc(spec.tagline)}</p>
  </section>
  <form class="card habit-form" id="habitForm">
    <input class="input grow" id="habitInput" data-testid="habit-input" placeholder="New habit (for example: Drink 8 glasses of water)" maxlength="70" required>
    <button class="btn btn-primary" data-testid="habit-add" type="submit">Add habit</button>
  </form>
  <div class="card habit-board">
    <div class="habit-head muted"><span>Habit</span><div class="week-labels">${days.map((d) => `<span>${d}</span>`).join('')}<span>Streak</span></div></div>
    <div id="habitList"></div>
  </div>
  <p class="muted tiny-note">Tap a day to check in. Your streak counts back from today.</p>
</div>`,
    ''
  );
  const css = appCss(spec, `
.habit-form { display: flex; gap: 10px; padding: 12px; margin-bottom: 14px; }
.habit-board { padding: 14px; overflow-x: auto; }
.habit-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 0 6px 8px; font-size: 12px; font-weight: 700; min-width: 560px; }
.week-labels { display: grid; grid-template-columns: repeat(7, 34px) 58px; gap: 5px; text-align: center; }
.habit-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 6px; border-top: 1px solid var(--border); min-width: 560px; }
.habit-name { font-weight: 650; min-width: 140px; flex: 1; overflow-wrap: anywhere; }
.habit-days { display: grid; grid-template-columns: repeat(7, 34px) 58px; gap: 5px; align-items: center; justify-items: center; }
.day-check { width: 32px; height: 32px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface-2); color: transparent; font-size: 13px; font-weight: 800; }
.day-check.done { background: var(--primary); border-color: var(--primary); color: #fff; }
.day-check.today { box-shadow: 0 0 0 2px color-mix(in srgb, var(--primary) 35%, transparent); }
.streak { font-weight: 750; color: var(--primary); text-align: center; grid-column: 8; }
.habit-del { border: 0; background: transparent; color: var(--muted); font-size: 18px; width: 34px; height: 34px; border-radius: 9px; }
.habit-del:hover { color: var(--danger); background: var(--surface-2); }
.tiny-note { font-size: 12px; margin-top: 12px; }
@media (max-width: 640px) { .habit-form { flex-direction: column; } }
`);
  const js = `${jsPrelude(spec)}
  var seed = ${JSON.stringify(spec.seed)};
  function mondayIso(date) {
    var d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    var day = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - day);
    return d;
  }
  function iso(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  var weekStart = mondayIso(new Date());
  var weekDates = [];
  for (var w = 0; w < 7; w++) {
    var dd = new Date(weekStart);
    dd.setDate(weekStart.getDate() + w);
    weekDates.push(iso(dd));
  }
  var todayIso = iso(new Date());
  var habits = readStore('habits', seed.map(function (name, i) {
    var checks = {};
    for (var j = 1; j <= i + 2; j++) {
      var past = new Date();
      past.setDate(past.getDate() - j);
      checks[iso(past)] = true;
    }
    return { id: 'h' + i + uid(), name: name, checks: checks };
  }));
  function save() { writeStore('habits', habits); }
  function streak(habit) {
    var count = 0;
    var cursor = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
    if (!habit.checks[iso(cursor)]) cursor.setDate(cursor.getDate() - 1);
    while (habit.checks[iso(cursor)]) { count++; cursor.setDate(cursor.getDate() - 1); }
    return count;
  }
  function render() {
    var el = $('#habitList');
    if (!habits.length) { el.innerHTML = '<div class="empty">No habits yet. Add one above and check in today.</div>'; return; }
    el.innerHTML = habits.map(function (h) {
      var cells = weekDates.map(function (date) {
        var done = Boolean(h.checks[date]);
        return '<button type="button" class="day-check' + (done ? ' done' : '') + (date === todayIso ? ' today' : '') + '" data-habit="' + esc(h.id) + '" data-date="' + date + '" aria-label="' + (done ? 'Uncheck ' : 'Check ') + esc(h.name) + ' for ' + date + '">✓</button>';
      }).join('');
      return '<div class="habit-row" data-testid="habit-item"><span class="habit-name">' + esc(h.name) + '</span><div class="habit-days">' + cells +
        '<span class="streak">' + streak(h) + ' d</span><button type="button" class="habit-del" data-del="' + esc(h.id) + '" aria-label="Delete habit">×</button></div></div>';
    }).join('');
  }
  $('#habitForm').addEventListener('submit', function (event) {
    event.preventDefault();
    var value = $('#habitInput').value.trim();
    if (!value) return;
    habits.push({ id: uid(), name: value, checks: {} });
    $('#habitInput').value = '';
    save();
    render();
    toast('Habit added');
  });
  $('#habitList').addEventListener('click', function (event) {
    var check = event.target.closest('.day-check');
    if (check) {
      var id = check.getAttribute('data-habit');
      var date = check.getAttribute('data-date');
      habits = habits.map(function (h) {
        if (h.id !== id) return h;
        var checks = Object.assign({}, h.checks);
        if (checks[date]) delete checks[date]; else checks[date] = true;
        return Object.assign({}, h, { checks: checks });
      });
      save();
      render();
      return;
    }
    var del = event.target.closest('[data-del]');
    if (del) {
      habits = habits.filter(function (h) { return h.id !== del.getAttribute('data-del'); });
      save();
      render();
    }
  });
  render();
})();
`;
  return { html, css, js };
}

function quizApp(spec: ProjectSpec): TemplateParts {
  const html = htmlDoc(
    spec,
`<div class="app-shell quiz-shell">
  ${topbar(spec, 'Quiz')}
  <section class="page-head">
    <span class="pill">Learn by playing</span>
    <h1>${esc(spec.name)}</h1>
    <p>${esc(spec.tagline)}</p>
  </section>
  <section class="card quiz-card" id="quizCard">
    <div id="quizStart" class="quiz-start">
      <div class="quiz-emoji" aria-hidden="true">🧠</div>
      <h2>Ready for a quick challenge?</h2>
      <p class="muted">${spec.seed.length} questions · pick one answer each · see your score at the end.</p>
      <button class="btn btn-primary big" id="quizStartBtn" data-testid="quiz-start" type="button">Start quiz</button>
      <div class="muted small">Best score: <b id="quizBest">0</b> / ${spec.seed.length}</div>
    </div>
    <div id="quizPlay" class="quiz-play" hidden>
      <div class="row quiz-top"><span class="muted" id="quizProgress">Question 1 of ${spec.seed.length}</span><span class="pill" id="quizScore">Score 0</span></div>
      <div class="quiz-bar"><div class="quiz-bar-fill" id="quizBar"></div></div>
      <h2 id="quizQuestion" class="quiz-question"></h2>
      <div id="quizOptions" class="quiz-options"></div>
      <div class="quiz-feedback" id="quizFeedback" role="status"></div>
      <button class="btn btn-primary" id="quizNext" data-testid="quiz-next" type="button" hidden>Next question</button>
    </div>
    <div id="quizDone" class="quiz-start" hidden>
      <div class="quiz-emoji" aria-hidden="true">🎉</div>
      <h2>Quiz complete!</h2>
      <p class="quiz-final">You scored <b id="quizFinalScore" data-testid="quiz-score">0</b> out of ${spec.seed.length}.</p>
      <p class="muted" id="quizMessage"></p>
      <button class="btn btn-primary big" id="quizRestart" type="button">Play again</button>
    </div>
  </section>
</div>`,
    ''
  );
  const css = appCss(spec, `
.quiz-shell { max-width: 760px; }
.quiz-card { padding: clamp(20px, 5vw, 38px); text-align: center; min-height: 430px; display: grid; align-items: center; }
.quiz-start { display: flex; flex-direction: column; align-items: center; gap: 12px; }
.quiz-emoji { font-size: 58px; line-height: 1; }
.quiz-start h2 { margin: 0; font-size: clamp(24px, 5vw, 32px); letter-spacing: -0.03em; }
.quiz-start p { margin: 0; max-width: 42ch; }
.btn.big { min-height: 50px; padding: 0 26px; font-size: 16px; }
.small { font-size: 13px; margin-top: 6px; }
.quiz-play { display: grid; gap: 16px; text-align: left; }
.quiz-play[hidden] { display: none; }
.quiz-top { justify-content: space-between; font-size: 13px; font-weight: 650; }
.quiz-bar { height: 8px; border-radius: 999px; background: var(--surface-2); overflow: hidden; }
.quiz-bar-fill { height: 100%; width: 0; border-radius: 999px; background: linear-gradient(90deg, var(--primary), var(--accent)); transition: width .25s ease; }
.quiz-question { margin: 4px 0 0; font-size: clamp(21px, 4vw, 27px); line-height: 1.25; letter-spacing: -0.025em; }
.quiz-options { display: grid; gap: 10px; }
.quiz-option { text-align: left; min-height: 54px; padding: 12px 16px; border-radius: 14px; border: 1px solid var(--border); background: var(--surface); font-weight: 650; transition: transform .12s ease, border-color .15s ease, background .15s ease; }
.quiz-option:hover:not(:disabled) { border-color: var(--primary); transform: translateY(-1px); }
.quiz-option.correct { border-color: var(--ok); background: color-mix(in srgb, var(--ok) 14%, var(--surface)); }
.quiz-option.wrong { border-color: var(--danger); background: color-mix(in srgb, var(--danger) 12%, var(--surface)); }
.quiz-option:disabled { cursor: default; }
.quiz-feedback { min-height: 24px; font-weight: 650; color: var(--muted); }
.quiz-final { font-size: 19px; margin: 0; }
`);
  const js = `${jsPrelude(spec)}
  var rawQuestions = ${JSON.stringify(spec.seed)};
  var questions = rawQuestions.map(function (line) {
    var p = line.split('|');
    return { q: p[0], options: p.slice(1) };
  }).filter(function (item) { return item.q && item.options.length >= 2; });
  if (!questions.length) questions = [{ q: 'What is 2 + 2?', options: ['3', '4', '5', '6'] }];
  var order = [];
  var index = 0;
  var score = 0;
  var answered = false;
  var best = readStore('best', 0);
  $('#quizBest').textContent = best;
  function shuffle(arr) {
    var copy = arr.slice();
    for (var i = copy.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = copy[i]; copy[i] = copy[j]; copy[j] = t;
    }
    return copy;
  }
  function show(panel) {
    $('#quizStart').hidden = panel !== 'start';
    $('#quizPlay').hidden = panel !== 'play';
    $('#quizDone').hidden = panel !== 'done';
  }
  function start() {
    order = shuffle(questions);
    index = 0;
    score = 0;
    show('play');
    renderQuestion();
  }
  function renderQuestion() {
    answered = false;
    var item = order[index];
    var opts = shuffle(item.options);
    $('#quizProgress').textContent = 'Question ' + (index + 1) + ' of ' + order.length;
    $('#quizScore').textContent = 'Score ' + score;
    $('#quizQuestion').textContent = item.q;
    $('#quizBar').style.width = Math.round((index / order.length) * 100) + '%';
    $('#quizFeedback').textContent = '';
    $('#quizNext').hidden = true;
    $('#quizOptions').innerHTML = opts.map(function (opt) {
      return '<button type="button" class="quiz-option" data-testid="quiz-option" data-opt="' + esc(opt) + '">' + esc(opt) + '</button>';
    }).join('');
  }
  function choose(btn) {
    if (answered) return;
    answered = true;
    var item = order[index];
    var picked = btn.getAttribute('data-opt');
    var correct = picked === item.options[0];
    if (correct) score++;
    $$('#quizOptions .quiz-option').forEach(function (b) {
      b.disabled = true;
      if (b.getAttribute('data-opt') === item.options[0]) b.classList.add('correct');
      else if (b === btn) b.classList.add('wrong');
    });
    $('#quizScore').textContent = 'Score ' + score;
    $('#quizFeedback').textContent = correct ? 'Correct! Nice work.' : 'Not quite. The answer is ' + item.options[0] + '.';
    $('#quizNext').hidden = false;
    $('#quizNext').textContent = index === order.length - 1 ? 'See results' : 'Next question';
  }
  $('#quizStartBtn').addEventListener('click', start);
  $('#quizRestart').addEventListener('click', start);
  $('#quizOptions').addEventListener('click', function (event) {
    var btn = event.target.closest('.quiz-option');
    if (btn) choose(btn);
  });
  $('#quizNext').addEventListener('click', function () {
    if (!answered) return;
    index++;
    if (index >= order.length) {
      show('done');
      $('#quizFinalScore').textContent = score;
      var pct = score / order.length;
      $('#quizMessage').textContent = pct === 1 ? 'Perfect score. You nailed every question.' : pct >= 0.6 ? 'Great job. Review the ones you missed and try again.' : 'Good start. Try again and beat your score.';
      if (score > best) { best = score; writeStore('best', best); $('#quizBest').textContent = best; }
      $('#quizBar').style.width = '100%';
    } else {
      renderQuestion();
    }
  });
  show('start');
})();
`;
  return { html, css, js };
}

function weatherApp(spec: ProjectSpec): TemplateParts {
  const html = htmlDoc(
    spec,
`<div class="app-shell weather-shell">
  ${topbar(spec, 'Weather')}
  <section class="page-head">
    <span class="pill">Live forecast</span>
    <h1>${esc(spec.name)}</h1>
    <p>${esc(spec.tagline)}</p>
  </section>
  <form class="card weather-search" id="weatherForm">
    <input class="input grow" id="weatherInput" data-testid="weather-input" placeholder="Search a city (for example: London)" autocomplete="off">
    <button class="btn btn-primary" data-testid="weather-form" type="submit">Check weather</button>
    <button class="btn" id="weatherLocate" type="button" title="Use my location">My location</button>
  </form>
  <div class="quick-cities" id="quickCities"></div>
  <div id="weatherStatus" class="muted weather-status">Loading forecast…</div>
  <section class="card current-weather" id="currentWeather" hidden>
    <div class="weather-main">
      <div><div class="muted" id="weatherPlace">—</div><div class="weather-temp" id="weatherTemp">—</div><div id="weatherDesc">—</div></div>
      <div class="weather-icon" id="weatherIcon" aria-hidden="true">☀️</div>
    </div>
    <div class="weather-stats" id="weatherStats"></div>
  </section>
  <section id="forecastWrap" hidden>
    <h2 class="section-title">5-day forecast</h2>
    <div class="forecast-grid" id="forecastGrid"></div>
  </section>
</div>`,
    ''
  );
  const css = appCss(spec, `
.weather-shell { max-width: 860px; }
.weather-search { display: flex; gap: 10px; padding: 12px; margin-bottom: 10px; }
.quick-cities { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 16px; }
.city-chip { border: 1px solid var(--border); background: var(--surface); min-height: 36px; padding: 0 13px; border-radius: 999px; font-size: 13px; font-weight: 650; }
.city-chip:hover { border-color: var(--primary); }
.weather-status { padding: 8px 2px 14px; }
.current-weather { padding: 24px; margin-bottom: 18px; background: linear-gradient(135deg, var(--primary), color-mix(in srgb, var(--accent) 72%, var(--primary))); color: #fff; border: 0; }
.weather-main { display: flex; align-items: center; justify-content: space-between; gap: 18px; }
.weather-main .muted { color: rgba(255,255,255,.8); font-weight: 650; }
.weather-temp { font-size: clamp(54px, 14vw, 86px); font-weight: 800; letter-spacing: -0.06em; line-height: 1; margin: 6px 0; }
.weather-icon { font-size: clamp(64px, 16vw, 96px); line-height: 1; }
.weather-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 22px; }
.weather-stat { background: rgba(255,255,255,.14); border-radius: 13px; padding: 12px; }
.weather-stat span { display: block; font-size: 12px; opacity: .82; }
.weather-stat b { font-size: 17px; }
.section-title { font-size: 17px; margin: 0 0 10px; }
.forecast-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 9px; }
.forecast-day { padding: 13px 8px; text-align: center; border-radius: 15px; background: var(--surface); border: 1px solid var(--border); }
.forecast-day .emoji { font-size: 27px; display: block; margin: 5px 0; }
.forecast-day b { display: block; font-size: 16px; }
.forecast-day span { color: var(--muted); font-size: 12px; }
@media (max-width: 640px) {
  .weather-search { flex-wrap: wrap; }
  .weather-search .input { flex-basis: 100%; }
  .forecast-grid { grid-template-columns: repeat(3, 1fr); }
  .weather-stats { grid-template-columns: 1fr 1fr 1fr; }
}
`);
  const js = `${jsPrelude(spec)}
  var cities = ${JSON.stringify(spec.seed)};
  var codes = {
    0: ['Clear sky', '☀️'], 1: ['Mostly clear', '🌤️'], 2: ['Partly cloudy', '⛅'], 3: ['Overcast', '☁️'],
    45: ['Foggy', '🌫️'], 48: ['Icy fog', '🌫️'], 51: ['Light drizzle', '🌦️'], 53: ['Drizzle', '🌦️'], 55: ['Heavy drizzle', '🌧️'],
    61: ['Light rain', '🌦️'], 63: ['Rain', '🌧️'], 65: ['Heavy rain', '🌧️'], 71: ['Light snow', '🌨️'], 73: ['Snow', '🌨️'], 75: ['Heavy snow', '❄️'],
    80: ['Rain showers', '🌦️'], 81: ['Rain showers', '🌧️'], 82: ['Heavy showers', '⛈️'], 95: ['Thunderstorm', '⛈️'], 96: ['Storm', '⛈️'], 99: ['Severe storm', '⛈️']
  };
  function codeInfo(code) { return codes[code] || ['Cloudy', '⛅']; }
  $('#quickCities').innerHTML = cities.map(function (c) { return '<button type="button" class="city-chip" data-city="' + esc(c) + '">' + esc(c) + '</button>'; }).join('');
  function setStatus(text) { $('#weatherStatus').textContent = text; }
  async function loadByCoords(lat, lon, label) {
    setStatus('Loading forecast…');
    try {
      var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon + '&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=5';
      var res = await fetch(url);
      if (!res.ok) throw new Error('Weather service returned ' + res.status);
      var data = await res.json();
      var cur = data.current;
      var info = codeInfo(cur.weather_code);
      $('#weatherPlace').textContent = label;
      $('#weatherTemp').textContent = Math.round(cur.temperature_2m) + '°';
      $('#weatherDesc').textContent = info[0];
      $('#weatherIcon').textContent = info[1];
      $('#weatherStats').innerHTML =
        '<div class="weather-stat"><span>Feels like</span><b>' + Math.round(cur.apparent_temperature) + '°C</b></div>' +
        '<div class="weather-stat"><span>Humidity</span><b>' + cur.relative_humidity_2m + '%</b></div>' +
        '<div class="weather-stat"><span>Wind</span><b>' + Math.round(cur.wind_speed_10m) + ' km/h</b></div>';
      var daily = data.daily;
      $('#forecastGrid').innerHTML = daily.time.map(function (date, i) {
        var d = new Date(date + 'T12:00:00');
        var dayName = i === 0 ? 'Today' : d.toLocaleDateString(undefined, { weekday: 'short' });
        var di = codeInfo(daily.weather_code[i]);
        return '<div class="forecast-day"><span>' + esc(dayName) + '</span><span class="emoji">' + di[1] + '</span><b>' + Math.round(daily.temperature_2m_max[i]) + '° / ' + Math.round(daily.temperature_2m_min[i]) + '°</b><span>' + esc(di[0]) + '</span></div>';
      }).join('');
      $('#currentWeather').hidden = false;
      $('#forecastWrap').hidden = false;
      setStatus('');
      writeStore('lastCity', label);
    } catch (error) {
      setStatus('Could not load weather right now. Check your connection and try again.');
    }
  }
  async function loadCity(city) {
    var name = (city || '').trim();
    if (!name) return;
    setStatus('Finding ' + name + '…');
    try {
      var res = await fetch('https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(name) + '&count=1&language=en&format=json');
      var data = await res.json();
      if (!data.results || !data.results.length) { setStatus('No city found for "' + name + '". Try another spelling.'); return; }
      var place = data.results[0];
      var label = place.name + (place.country_code ? ', ' + place.country_code : '');
      await loadByCoords(place.latitude, place.longitude, label);
    } catch (error) {
      setStatus('Could not search for that city right now. Check your connection and try again.');
    }
  }
  $('#weatherForm').addEventListener('submit', function (event) {
    event.preventDefault();
    loadCity($('#weatherInput').value);
  });
  $('#quickCities').addEventListener('click', function (event) {
    var chip = event.target.closest('.city-chip');
    if (!chip) return;
    var city = chip.getAttribute('data-city');
    $('#weatherInput').value = city;
    loadCity(city);
  });
  $('#weatherLocate').addEventListener('click', function () {
    if (!navigator.geolocation) { setStatus('Location is not supported in this browser.'); return; }
    setStatus('Getting your location…');
    navigator.geolocation.getCurrentPosition(function (pos) {
      loadByCoords(pos.coords.latitude, pos.coords.longitude, 'My location');
    }, function () { setStatus('Location permission was denied. Search for a city instead.'); }, { timeout: 8000 });
  });
  loadCity(readStore('lastCity', cities[0] || 'London'));
})();
`;
  return { html, css, js };
}

function recipeApp(spec: ProjectSpec): TemplateParts {
  const html = htmlDoc(
    spec,
`<div class="app-shell recipe-shell">
  ${topbar(spec, 'Recipes')}
  <section class="page-head">
    <span class="pill">Cook something good</span>
    <h1>${esc(spec.name)}</h1>
    <p>${esc(spec.tagline)}</p>
  </section>
  <div class="row wrap recipe-tools">
    <input class="input search grow" id="recipeSearch" type="search" placeholder="Search recipes or ingredients" aria-label="Search recipes">
    <button class="btn btn-primary" id="recipeNew" data-testid="recipe-add" type="button">+ Add recipe</button>
  </div>
  <div id="recipeList" class="recipe-grid"></div>
  <div class="modal" id="recipeModal" hidden>
    <div class="modal-backdrop" data-close="1"></div>
    <section class="card modal-panel" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
      <div class="row" style="justify-content:space-between;margin-bottom:12px"><h2 id="modalTitle">Recipe</h2><button class="icon-btn" type="button" data-close="1" aria-label="Close">×</button></div>
      <div id="recipeView"></div>
      <form id="recipeForm" class="recipe-form" hidden>
        <input class="input" id="recipeName" data-testid="recipe-name" placeholder="Recipe name" required>
        <input class="input" id="recipeTime" type="number" min="1" placeholder="Minutes">
        <textarea class="input" id="recipeIngredients" rows="4" placeholder="Ingredients (one per line)"></textarea>
        <textarea class="input" id="recipeSteps" rows="5" placeholder="Steps (one per line)"></textarea>
        <button class="btn btn-primary" type="submit">Save recipe</button>
      </form>
    </section>
  </div>
</div>`,
    ''
  );
  const css = appCss(spec, `
.recipe-shell { max-width: 980px; }
.recipe-tools { margin-bottom: 14px; }
.recipe-tools .search { max-width: 380px; min-height: 44px; }
.recipe-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 13px; }
.recipe-card { padding: 16px; display: flex; flex-direction: column; gap: 8px; cursor: pointer; transition: transform .15s ease, border-color .15s ease; text-align: left; }
.recipe-card:hover { transform: translateY(-2px); border-color: color-mix(in srgb, var(--primary) 45%, var(--border)); }
.recipe-art { height: 96px; border-radius: 13px; display: grid; place-items: center; font-size: 42px; background: linear-gradient(135deg, color-mix(in srgb, var(--primary) 20%, var(--surface-2)), color-mix(in srgb, var(--accent) 20%, var(--surface-2))); }
.recipe-card h3 { margin: 2px 0 0; font-size: 17px; letter-spacing: -0.02em; }
.recipe-card p { margin: 0; color: var(--muted); font-size: 13px; }
.modal[hidden] { display: none; }
.modal { position: fixed; inset: 0; z-index: 80; display: grid; place-items: center; padding: 16px; }
.modal-backdrop { position: absolute; inset: 0; background: rgba(0,0,0,.55); backdrop-filter: blur(4px); }
.modal-panel { position: relative; width: min(560px, 100%); max-height: 88vh; overflow: auto; padding: 18px; }
.modal-panel h2 { margin: 0; font-size: 20px; }
.ingredients { padding-left: 20px; line-height: 1.9; }
.steps { padding-left: 20px; line-height: 1.7; }
.steps li { margin-bottom: 8px; }
.recipe-form { display: grid; gap: 10px; }
@media (max-width: 760px) { .recipe-grid { grid-template-columns: 1fr 1fr; } }
@media (max-width: 480px) { .recipe-grid { grid-template-columns: 1fr; } .recipe-tools .btn { width: 100%; } }
`);
  const js = `${jsPrelude(spec)}
  var seedNames = ${JSON.stringify(spec.seed)};
  var emojis = ['🥗', '🍝', '🍓', '🍜', '🌮', '🥞', '🍲', '🍛'];
  var seedRecipes = seedNames.map(function (name, i) {
    return {
      id: 'r' + i + uid(), name: name, time: [15, 25, 10][i % 3], emoji: emojis[i % emojis.length],
      ingredients: ['2 cups fresh ingredients', '1 tbsp olive oil', 'Salt and pepper to taste', 'A squeeze of lemon'],
      steps: ['Prepare and wash all ingredients.', 'Heat a pan over medium heat and add the oil.', 'Cook for a few minutes until golden and fragrant.', 'Season, plate, and serve warm.']
    };
  });
  var recipes = readStore('recipes', seedRecipes);
  var query = '';
  var currentId = null;
  function save() { writeStore('recipes', recipes); }
  function renderList() {
    var visible = recipes.filter(function (r) {
      if (!query) return true;
      return (r.name + ' ' + r.ingredients.join(' ')).toLowerCase().indexOf(query) !== -1;
    });
    var list = $('#recipeList');
    if (!visible.length) { list.innerHTML = '<div class="card empty" style="grid-column:1/-1">No recipes found. Add one to start your cookbook.</div>'; return; }
    list.innerHTML = visible.map(function (r) {
      return '<button type="button" class="card recipe-card" data-id="' + esc(r.id) + '"><div class="recipe-art" aria-hidden="true">' + esc(r.emoji || '🍽️') + '</div><h3>' + esc(r.name) + '</h3><p>' + esc(r.time) + ' min · ' + r.ingredients.length + ' ingredients</p></button>';
    }).join('');
  }
  function openView(id) {
    var r = recipes.find(function (x) { return x.id === id; });
    if (!r) return;
    currentId = id;
    $('#modalTitle').textContent = r.name;
    $('#recipeForm').hidden = true;
    var view = $('#recipeView');
    view.hidden = false;
    view.innerHTML = '<p class="muted">Ready in ' + esc(r.time) + ' minutes</p><h3>Ingredients</h3><ul class="ingredients">' + r.ingredients.map(function (i) { return '<li>' + esc(i) + '</li>'; }).join('') + '</ul><h3>Steps</h3><ol class="steps">' + r.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol><button class="btn btn-danger btn-sm" id="recipeDelete" type="button">Delete recipe</button>';
    $('#recipeDelete').addEventListener('click', function () {
      recipes = recipes.filter(function (x) { return x.id !== currentId; });
      save(); renderList(); closeModal(); toast('Recipe deleted');
    });
    $('#recipeModal').hidden = false;
  }
  function closeModal() { $('#recipeModal').hidden = true; currentId = null; }
  function openForm() {
    currentId = null;
    $('#modalTitle').textContent = 'Add a recipe';
    $('#recipeView').hidden = true;
    $('#recipeForm').hidden = false;
    $('#recipeForm').reset();
    $('#recipeModal').hidden = false;
    setTimeout(function () { $('#recipeName').focus(); }, 30);
  }
  $('#recipeNew').addEventListener('click', openForm);
  $('#recipeSearch').addEventListener('input', function (event) { query = event.target.value.trim().toLowerCase(); renderList(); });
  $('#recipeList').addEventListener('click', function (event) {
    var card = event.target.closest('.recipe-card');
    if (card) openView(card.getAttribute('data-id'));
  });
  $('#recipeModal').addEventListener('click', function (event) {
    if (event.target.closest('[data-close]')) closeModal();
  });
  $('#recipeForm').addEventListener('submit', function (event) {
    event.preventDefault();
    var name = $('#recipeName').value.trim();
    if (!name) return;
    var lines = function (v) { return v.split('\\n').map(function (s) { return s.trim(); }).filter(Boolean); };
    var recipe = {
      id: uid(), name: name, time: parseInt($('#recipeTime').value, 10) || 20, emoji: emojis[Math.floor(Math.random() * emojis.length)],
      ingredients: lines($('#recipeIngredients').value), steps: lines($('#recipeSteps').value)
    };
    if (!recipe.ingredients.length) recipe.ingredients = ['Add your ingredients next time'];
    if (!recipe.steps.length) recipe.steps = ['Write down the steps for this recipe.'];
    recipes.unshift(recipe);
    save();
    renderList();
    closeModal();
    toast('Recipe saved');
  });
  document.addEventListener('keydown', function (event) { if (event.key === 'Escape') closeModal(); });
  renderList();
})();
`;
  return { html, css, js };
}

function eventsApp(spec: ProjectSpec): TemplateParts {
  const html = htmlDoc(
    spec,
`<div class="app-shell events-shell">
  ${topbar(spec, 'Events')}
  <section class="page-head">
    <span class="pill">Plan it with ease</span>
    <h1>${esc(spec.name)}</h1>
    <p>${esc(spec.tagline)}</p>
  </section>
  <form class="card event-form" id="eventForm">
    <input class="input" id="eventTitle" data-testid="event-title" placeholder="Event title" maxlength="80" required>
    <input class="input" id="eventDate" type="date" required aria-label="Event date">
    <input class="input" id="eventGuests" type="number" min="0" placeholder="Guests" aria-label="Guest count">
    <button class="btn btn-primary" data-testid="event-add" type="submit">Add event</button>
  </form>
  <div class="row wrap hide-mobile" style="margin-bottom:12px" id="eventFilters">
    <button type="button" class="btn btn-sm filter-btn active" data-status="all">All</button>
    <button type="button" class="btn btn-sm filter-btn" data-status="planned">Planned</button>
    <button type="button" class="btn btn-sm filter-btn" data-status="confirmed">Confirmed</button>
    <button type="button" class="btn btn-sm filter-btn" data-status="done">Done</button>
  </div>
  <div id="eventList" class="event-list"></div>
</div>`,
    ''
  );
  const css = appCss(spec, `
.events-shell { max-width: 900px; }
.event-form { display: grid; grid-template-columns: 1.4fr 1fr 100px auto; gap: 10px; padding: 12px; margin-bottom: 14px; }
.filter-btn.active { background: var(--primary); color: #fff; border-color: transparent; }
.event-list { display: grid; gap: 10px; }
.event-card { padding: 15px; display: flex; align-items: center; gap: 14px; }
.event-date { width: 58px; height: 58px; border-radius: 15px; background: color-mix(in srgb, var(--primary) 12%, var(--surface-2)); display: flex; flex-direction: column; align-items: center; justify-content: center; flex: none; color: var(--primary); }
.event-date b { font-size: 20px; line-height: 1; }
.event-date span { font-size: 11px; font-weight: 700; text-transform: uppercase; }
.event-main { flex: 1; min-width: 0; }
.event-main b { display: block; font-size: 16px; overflow-wrap: anywhere; }
.event-main span { color: var(--muted); font-size: 12px; }
.event-actions { display: flex; align-items: center; gap: 6px; flex: none; }
.status-select { min-height: 36px; width: auto; padding: 0 8px; font-size: 12px; font-weight: 650; }
@media (max-width: 700px) {
  .event-form { grid-template-columns: 1fr 1fr; }
  .event-form .input:first-child, .event-form .btn { grid-column: 1 / -1; }
  .event-card { flex-wrap: wrap; }
  .event-actions { width: 100%; justify-content: flex-end; }
}
`);
  const js = `${jsPrelude(spec)}
  var seedNames = ${JSON.stringify(spec.seed)};
  var saved = readStore('events', null);
  var events = saved || seedNames.map(function (title, i) {
    var d = new Date(); d.setDate(d.getDate() + i + 2);
    return { id: 'e' + i + uid(), title: title, date: d.toISOString().slice(0, 10), guests: [8, 24, 15][i % 3], status: ['planned', 'confirmed', 'planned'][i % 3] };
  });
  var filter = 'all';
  function save() { writeStore('events', events); }
  function render() {
    var visible = events.filter(function (e) { return filter === 'all' || e.status === filter; }).sort(function (a, b) { return a.date.localeCompare(b.date); });
    var list = $('#eventList');
    if (!visible.length) { list.innerHTML = '<div class="card empty">No events here. Add one above to start planning.</div>'; return; }
    list.innerHTML = visible.map(function (e) {
      var d = new Date(e.date + 'T12:00:00');
      return '<article class="card event-card" data-testid="event-item"><div class="event-date"><b>' + (isNaN(d) ? '--' : d.getDate()) + '</b><span>' + (isNaN(d) ? '' : d.toLocaleDateString(undefined, { month: 'short' })) + '</span></div>' +
        '<div class="event-main"><b>' + esc(e.title) + '</b><span>' + esc(formatDate(e.date + 'T12:00:00')) + ' · ' + esc(e.guests) + ' guests</span></div>' +
        '<div class="event-actions"><select class="input status-select" data-id="' + esc(e.id) + '" aria-label="Event status">' +
        ['planned', 'confirmed', 'done'].map(function (s) { return '<option value="' + s + '"' + (e.status === s ? ' selected' : '') + '>' + s[0].toUpperCase() + s.slice(1) + '</option>'; }).join('') +
        '</select><button class="delete-btn" type="button" data-del="' + esc(e.id) + '" aria-label="Delete event">×</button></div></article>';
    }).join('');
  }
  $('#eventForm').addEventListener('submit', function (event) {
    event.preventDefault();
    var title = $('#eventTitle').value.trim();
    var date = $('#eventDate').value;
    if (!title || !date) { toast('Add a title and date'); return; }
    events.push({ id: uid(), title: title, date: date, guests: parseInt($('#eventGuests').value, 10) || 0, status: 'planned' });
    $('#eventForm').reset();
    save();
    render();
    toast('Event added');
  });
  $('#eventList').addEventListener('click', function (event) {
    var del = event.target.closest('[data-del]');
    if (!del) return;
    events = events.filter(function (e) { return e.id !== del.getAttribute('data-del'); });
    save();
    render();
  });
  $('#eventList').addEventListener('change', function (event) {
    var sel = event.target.closest('.status-select');
    if (!sel) return;
    var id = sel.getAttribute('data-id');
    events = events.map(function (e) { return e.id === id ? Object.assign({}, e, { status: sel.value }) : e; });
    save();
    render();
  });
  $('#eventFilters').addEventListener('click', function (event) {
    var btn = event.target.closest('.filter-btn');
    if (!btn) return;
    filter = btn.getAttribute('data-status');
    $$('#eventFilters .filter-btn').forEach(function (b) { b.classList.toggle('active', b === btn); });
    render();
  });
  render();
})();
`;
  return { html, css, js };
}

function chatApp(spec: ProjectSpec): TemplateParts {
  const html = htmlDoc(
    spec,
`<div class="app-shell chat-shell">
  ${topbar(spec, 'Chat')}
  <section class="page-head">
    <span class="pill">Talk it out</span>
    <h1>${esc(spec.name)}</h1>
    <p>${esc(spec.tagline)}</p>
  </section>
  <div class="chat-layout card">
    <aside class="channels" id="channels" aria-label="Channels">
      <div class="channels-title">Channels</div>
      <button type="button" class="channel active" data-channel="general"># general</button>
      <button type="button" class="channel" data-channel="design"># design</button>
      <button type="button" class="channel" data-channel="random"># random</button>
      <div class="chat-you"><span class="avatar">Y</span><div><b>You</b><br><span class="muted">Local demo</span></div></div>
    </aside>
    <section class="chat-main">
      <div class="chat-head"><b id="channelName"># general</b><span class="muted" id="chatCount"></span></div>
      <div class="chat-messages" id="chatMessages" aria-live="polite"></div>
      <form class="chat-compose" id="chatForm">
        <input class="input grow" id="chatInput" data-testid="chat-input" placeholder="Write a message…" maxlength="400" autocomplete="off">
        <button class="btn btn-primary" data-testid="chat-send" type="submit">Send</button>
      </form>
    </section>
  </div>
</div>`,
    ''
  );
  const css = appCss(spec, `
.chat-shell { max-width: 980px; }
.chat-layout { display: grid; grid-template-columns: 190px 1fr; min-height: 520px; overflow: hidden; }
.channels { padding: 14px 10px; background: var(--surface-2); display: flex; flex-direction: column; gap: 4px; }
.channels-title { font-size: 11px; text-transform: uppercase; letter-spacing: .1em; font-weight: 750; color: var(--muted); padding: 4px 10px 8px; }
.channel { border: 0; background: transparent; text-align: left; min-height: 40px; padding: 0 11px; border-radius: 10px; font-weight: 650; color: var(--muted); }
.channel:hover { background: color-mix(in srgb, var(--surface) 60%, transparent); color: var(--text); }
.channel.active { background: var(--surface); color: var(--primary); box-shadow: 0 2px 8px rgba(0,0,0,.06); }
.chat-you { margin-top: auto; display: flex; align-items: center; gap: 9px; padding: 10px; font-size: 12px; border-top: 1px solid var(--border); }
.avatar { width: 34px; height: 34px; border-radius: 11px; background: linear-gradient(135deg, var(--primary), var(--accent)); color: #fff; display: grid; place-items: center; font-weight: 800; flex: none; }
.chat-main { display: flex; flex-direction: column; min-width: 0; }
.chat-head { padding: 13px 16px; border-bottom: 1px solid var(--border); display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.chat-messages { flex: 1; padding: 16px; display: flex; flex-direction: column; gap: 12px; overflow-y: auto; max-height: 390px; background: var(--bg); }
.msg { display: flex; gap: 10px; max-width: 86%; }
.msg.mine { align-self: flex-end; flex-direction: row-reverse; }
.bubble { padding: 10px 13px; border-radius: 15px; background: var(--surface); border: 1px solid var(--border); overflow-wrap: anywhere; }
.msg.mine .bubble { background: var(--primary); color: #fff; border-color: transparent; border-bottom-right-radius: 5px; }
.bubble .meta { font-size: 11px; opacity: .72; margin-top: 4px; display: block; }
.chat-compose { display: flex; gap: 9px; padding: 12px; border-top: 1px solid var(--border); background: var(--surface); }
@media (max-width: 640px) {
  .chat-layout { grid-template-columns: 1fr; }
  .channels { flex-direction: row; overflow-x: auto; padding: 8px; }
  .channels-title, .chat-you { display: none; }
  .channel { white-space: nowrap; }
  .chat-messages { max-height: 340px; }
}
`);
  const js = `${jsPrelude(spec)}
  var names = { general: 'General chat', design: 'Design', random: 'Random' };
  var seed = ${JSON.stringify(spec.seed)};
  var channels = readStore('channels', null) || {
    general: seed.map(function (text, i) { return { id: 'm' + i, author: i === 0 ? 'Lurk Bot' : 'Alex', text: text, at: Date.now() - (seed.length - i) * 60000, mine: false }; }),
    design: [{ id: 'd1', author: 'Maya', text: 'Share your favorite colors and typography ideas here.', at: Date.now() - 120000, mine: false }],
    random: [{ id: 'r1', author: 'Sam', text: 'What is everyone building this week?', at: Date.now() - 300000, mine: false }]
  };
  var channel = 'general';
  function save() { writeStore('channels', channels); }
  function render() {
    var msgs = channels[channel] || [];
    $('#channelName').textContent = '# ' + channel;
    $('#chatCount').textContent = msgs.length + (msgs.length === 1 ? ' message' : ' messages');
    var wrap = $('#chatMessages');
    if (!msgs.length) { wrap.innerHTML = '<div class="empty">No messages yet. Say hello!</div>'; return; }
    wrap.innerHTML = msgs.map(function (m) {
      return '<div class="msg' + (m.mine ? ' mine' : '') + '" data-testid="chat-message"><span class="avatar" style="width:28px;height:28px;font-size:12px;border-radius:9px">' + esc((m.author || 'U').charAt(0).toUpperCase()) + '</span><div class="bubble">' + esc(m.text) + '<span class="meta">' + esc(m.author) + ' · ' + new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '</span></div></div>';
    }).join('');
    wrap.scrollTop = wrap.scrollHeight;
  }
  $('#channels').addEventListener('click', function (event) {
    var btn = event.target.closest('.channel');
    if (!btn) return;
    channel = btn.getAttribute('data-channel');
    $$('.channel').forEach(function (b) { b.classList.toggle('active', b === btn); });
    render();
  });
  $('#chatForm').addEventListener('submit', function (event) {
    event.preventDefault();
    var input = $('#chatInput');
    var text = input.value.trim();
    if (!text) return;
    if (!channels[channel]) channels[channel] = [];
    channels[channel].push({ id: uid(), author: 'You', text: text, at: Date.now(), mine: true });
    input.value = '';
    save();
    render();
    var replyChannel = channel;
    var botText = channel === 'design' ? 'Love that idea. Want to turn it into a quick mockup?' : channel === 'random' ? 'That sounds fun! Tell us more.' : 'Got it — noted. What should we tackle next?';
    setTimeout(function () {
      if (!channels[replyChannel]) return;
      channels[replyChannel].push({ id: uid(), author: 'Lurk Bot', text: botText, at: Date.now(), mine: false });
      save();
      if (channel === replyChannel) render();
    }, 650);
  });
  render();
})();
`;
  return { html, css, js };
}

export function buildAppTemplate(spec: ProjectSpec): TemplateParts {
  switch (spec.archetype) {
    case 'todo': return todoApp(spec);
    case 'notes': return notesApp(spec);
    case 'expense': return expenseApp(spec);
    case 'calculator': return calculatorApp(spec);
    case 'pomodoro': return pomodoroApp(spec);
    case 'habit': return habitApp(spec);
    case 'quiz': return quizApp(spec);
    case 'weather': return weatherApp(spec);
    case 'recipe': return recipeApp(spec);
    case 'events': return eventsApp(spec);
    case 'chat': return chatApp(spec);
    default: return todoApp(spec);
  }
}
