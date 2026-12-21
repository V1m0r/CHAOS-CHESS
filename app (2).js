const h = React.createElement, { useState, useRef, useEffect } = React, E = Engine;
const COL = ['#f5f5f5', '#1b1b1b', '#ff7a59', '#5ac8fa'], NAMES = ['Белые', 'Чёрные', 'Игрок 3', 'Игрок 4'];
const load = () => { try { return JSON.parse(localStorage.getItem('chaos')) } catch { return null } };
function App() {
  const saved = useRef(load()).current;
  const [g, setG] = useState(saved?.g || E.newGame());
  const [log, setLog] = useState(saved?.log || []);
  const [undo, setUndo] = useState(saved?.undo || []);
  const [chat, setChat] = useState(saved?.chat || []);
  const [sel, setSel] = useState(null), [txt, setTxt] = useState(''), [busy, setBusy] = useState(false), [pend, setPend] = useState(null);
  const end = useRef();
  useEffect(() => { localStorage.setItem('chaos', JSON.stringify({ g, log, undo: undo.slice(-30), chat: chat.slice(-40) })); end.current?.scrollIntoView(); }, [g, log, undo, chat]);
  const L = (k, t) => ({ k, t });
  const snap = () => setUndo(u => [...u, { g, log }]);
  const hints = sel && !g.winner ? E.moves(g, sel) : [];
  function click(x, y) {
    if (g.winner != null) return;
    const hit = hints.find(m => m[0] === x && m[1] === y);
    if (hit) {
      snap(); const s = JSON.parse(JSON.stringify(g)), p = s.pieces.find(q => q.id === sel.id);
      const t = E.doMove(s, p, hit); setG(s); setLog([...log, L('move', t), ...(s.winner != null ? [L('move', '🏁 Победа: ' + NAMES[s.winner])] : [])]); setSel(null); return;
    }
    const p = E.at(g, x, y); setSel(p && p.owner === g.turn ? p : null);
  }
  async function send() {
    const message = txt.trim(); if (!message || busy) return;
    setTxt(''); setBusy(true); const c2 = [...chat, { role: 'user', content: message }]; setChat(c2); setLog(l => [...l, L('cmd', 'Команда: ' + message)]);
    const reqId = crypto.randomUUID();
    try {
      const r = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reqId, message, state: g, chat, log }) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error);
      setChat([...c2, { role: 'assistant', content: j.reply || '(действия ниже)' }]);
      if (j.actions?.length) setPend({ actions: j.actions, reply: j.reply, message });
    } catch (e) { setChat([...c2, { role: 'assistant', content: '⚠ ' + e.message }]); }
    setBusy(false);
  }
  function applyPend() {
    const { state, results } = E.applyAll(g, pend.actions);
    snap(); setG(state); setSel(null);
    const t = results.map(r => (r.ok ? '✓ ' : '✗ ') + r.a.action + ': ' + r.msg);
    setLog(l => [...l, ...t.map(x => L('change', x))]); setChat(c => [...c, { role: 'assistant', content: 'Результат:\n' + t.join('\n') }]); setPend(null);
  }
  const back = () => { const u = undo[undo.length - 1]; if (!u) return; setG(u.g); setLog(u.log); setUndo(undo.slice(0, -1)); setSel(null); };
  const reset = () => { if (confirm('Начать заново?')) { setG(E.newGame()); setLog([]); setUndo([]); setChat([]); setPend(null); setSel(null); } };
  const cells = [];
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const p = E.at(g, x, y), w = g.walls.some(q => q[0] === x && q[1] === y), hint = hints.some(m => m[0] === x && m[1] === y);
    cells.push(h('div', { key: x + '-' + y, className: 'c' + (sel && p === sel ? ' sel' : '') + (hint ? ' hint' : '') + (hint && p ? ' cap' : '') + (w ? ' wall' : ''), style: { background: (x + y) % 2 ? g.theme.dark : g.theme.light }, onClick: () => !w && click(x, y) },
      w ? '▓' : p && h('span', { className: 'pc' + (p.immortal ? ' imm' : ''), style: { color: COL[p.owner] } }, (g.types[p.type]?.g) || p.type[0])));
  }
  const st = g.winner != null ? '🏁 Победили: ' + NAMES[g.winner] : 'Идёт партия';
  return h(React.Fragment, null,
    h('div', { className: 'main' },
      h('div', { className: 'bar' }, h('b', null, 'CHAOS CHESS'), h('span', null, h('i', { className: 'dot', style: { background: COL[g.turn] } }), 'Ход: ' + NAMES[g.turn]), h('span', { style: { color: '#8b90a0' } }, st + ' · ' + g.w + '×' + g.h),
        h('button', { onClick: back, disabled: !undo.length }, '↶ Отмена'), h('button', { onClick: reset }, '⟲ Заново')),
      h('div', { className: 'board', style: { '--n': g.w, '--m': g.w / g.h * 1 && g.h } }, cells),
      g.rules.length > 0 && h('div', { className: 'box', style: { fontSize: 12 } }, 'Правила: ' + g.rules.map(r => `${r.name} (каждые ${r.every})`).join(', '))),
    h('div', { className: 'side' },
      h('div', { className: 'box chat' }, chat.length === 0 && h('div', { className: 'm ai' }, 'Скажите, что изменить: «Добавь второго ферзя», «Доска 10 на 10», «Сделай пешки бессмертными»…'),
        chat.map((m, i) => h('div', { key: i, className: 'm ' + (m.role === 'user' ? 'u' : 'ai') }, m.content)),
        pend && h('div', { className: 'pre' }, h('b', null, 'ИИ хочет изменить:'),
          pend.actions.map((a, i) => h('div', { key: i, className: E.DESTRUCTIVE.includes(a.action) ? 'warn' : '' }, (E.DESTRUCTIVE.includes(a.action) ? '⚠ ' : '• ') + a.action + ' ' + JSON.stringify({ ...a, action: undefined }))),
          h('div', { className: 'bar' }, h('button', { className: 'pri', onClick: applyPend }, 'Применить'), h('button', { onClick: () => setPend(null) }, 'Отклонить'))),
        busy && h('div', { className: 'm ai' }, 'Думаю…'), h('div', { ref: end })),
      h('div', { className: 'bar' }, h('input', { value: txt, placeholder: 'Команда на русском…', onChange: e => setTxt(e.target.value), onKeyDown: e => e.key === 'Enter' && send() }), h('button', { className: 'pri', onClick: send, disabled: busy }, '➤')),
      h('div', { className: 'box log' }, log.slice(-40).map((e, i) => h('div', { key: i }, e.t)))));
}
ReactDOM.createRoot(document.getElementById('root')).render(h(App));
