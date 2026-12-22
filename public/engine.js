
(function (root) {
  const F = 'abcdefghijklmnop';

  function expand(m) {
    const [a, b] = m.v;
    let o = [];

    if (m.sym === 'all') {
      [[a, b], [b, a]].forEach(([p, q]) =>
        [1, -1].forEach(s => [1, -1].forEach(t => o.push([p * s, q * t])))
      );
    } else if (m.sym === 'orth') {
      o = [[a, b], [-b, a], [-a, -b], [b, -a]];
    } else if (m.sym === 'diag') {
      [1, -1].forEach(s => [1, -1].forEach(t => o.push([a * s, b * t])));
    } else {
      o = [[a, b]];
    }

    const seen = new Set();
    return o.filter(v => !seen.has(v + '') && seen.add(v + ''));
  }

  const O = { v: [1, 0], sym: 'orth' };
  const D = { v: [1, 1], sym: 'diag' };

  const types0 = () => ({
    K: { g: '♚', royal: 1, moves: [O, D] },
    Q: { g: '♛', moves: [{ ...O, slide: 1 }, { ...D, slide: 1 }] },
    R: { g: '♜', moves: [{ ...O, slide: 1 }] },
    B: { g: '♝', moves: [{ ...D, slide: 1 }] },
    N: { g: '♞', moves: [{ v: [1, 2], sym: 'all', leap: 1 }] },
    P: { g: '♟\uFE0E', pawn: 1, moves: [] }
  });

  function newGame() {
    const s = {
      w: 8,
      h: 8,
      players: 2,
      turn: 0,
      types: types0(),
      pieces: [],
      walls: [],
      rules: [],
      out: [],
      winner: null,
      draw: false,
      moveCount: 0,
      nid: 1,
      lastMove: null,
      theme: {
        light: '#b8c0d4',
        dark: '#667396'
      }
    };

    const back = 'RNBQKBNR';

    for (let x = 0; x < 8; x++) {
      s.pieces.push(
        { id: s.nid++, type: back[x], owner: 1, x, y: 0, moved: 0 },
        { id: s.nid++, type: 'P', owner: 1, x, y: 1, moved: 0 },
        { id: s.nid++, type: 'P', owner: 0, x, y: 6, moved: 0 },
        { id: s.nid++, type: back[x], owner: 0, x, y: 7, moved: 0 }
      );
    }

    return s;
  }

  const at = (s, x, y) => s.pieces.find(p => p.x === x && p.y === y);
  const wall = (s, x, y) => s.walls.some(w => w[0] === x && w[1] === y);
  const inb = (s, x, y) => x >= 0 && y >= 0 && x < s.w && y < s.h;
  const name = (s, x, y) => F[x] + (s.h - y);

  function parse(s, str) {
    const m = /^([a-p])(\d{1,2})$/i.exec(String(str || '').trim());
    if (!m) return null;

    const x = F.indexOf(m[1].toLowerCase());
    const y = s.h - +m[2];

    return inb(s, x, y) ? [x, y] : null;
  }

  const alive = s =>
    [...Array(s.players).keys()].filter(i => !s.out.includes(i));

  function royal(s, owner) {
    return s.pieces.find(p =>
      p.owner === owner && s.types[p.type]?.royal
    );
  }

  function attacked(s, x, y, byOwner) {
    for (const p of s.pieces) {
      if (p.owner !== byOwner) continue;

      const t = s.types[p.type];
      if (!t) continue;

      if (t.pawn) {
        const d = p.owner % 2 ? 1 : -1;

        if (
          Math.abs(p.x - x) === 1 &&
          p.y + d === y
        ) return true;

        continue;
      }

      for (const m of t.moves || []) {
        for (const [dx, dy] of expand(m)) {
          const max = m.slide ? (m.max || 99) : (m.max || 1);

          for (let i = 1; i <= max; i++) {
            const nx = p.x + dx * i;
            const ny = p.y + dy * i;

            if (!inb(s, nx, ny) || wall(s, nx, ny)) break;

            if (nx === x && ny === y) return true;

            if (at(s, nx, ny)) break;

            if (!m.slide || m.leap) break;
          }
        }
      }
    }

    return false;
  }

  function inCheck(s, owner) {
    const k = royal(s, owner);
    if (!k) return false;

    return s.pieces.some(p =>
      p.owner !== owner &&
      !s.out.includes(p.owner) &&
      attacked(s, k.x, k.y, p.owner)
    );
  }

  function pseudoMoves(s, p) {
    const t = s.types[p.type];
    if (!t) return [];

    const out = [];
    const free = (x, y) =>
      inb(s, x, y) && !wall(s, x, y);

    if (t.pawn) {
      const d = p.owner % 2 ? 1 : -1;
      const y = p.y + d;

      if (free(p.x, y) && !at(s, p.x, y)) {
        out.push([p.x, y]);

        if (
          !p.moved &&
          free(p.x, y + d) &&
          !at(s, p.x, y + d)
        ) {
          out.push([p.x, y + d]);
        }
      }

      [-1, 1].forEach(dx => {
        const nx = p.x + dx;
        const ny = y;
        const q = at(s, nx, ny);

        if (
          free(nx, ny) &&
          q &&
          q.owner !== p.owner &&
          !q.immortal &&
          !s.types[q.type]?.royal
        ) {
          out.push([nx, ny]);
        }

        // Взятие на проходе
        const lm = s.lastMove;
        const ep = at(s, nx, p.y);

        if (
          !q &&
          ep &&
          s.types[ep.type]?.pawn &&
          ep.owner !== p.owner &&
          lm &&
          lm.id === ep.id &&
          lm.fromY === ep.y - d * 2 &&
          lm.toY === ep.y &&
          Math.abs(lm.fromY - lm.toY) === 2 &&
          free(nx, ny)
        ) {
          out.push([nx, ny]);
        }
      });

      return out;
    }

    const add = (x, y, m) => {
      if (!free(x, y)) return false;

      const q = at(s, x, y);

      if (q) {
        if (
          q.owner !== p.owner &&
          !q.immortal &&
          !s.types[q.type]?.royal &&
          m.capture !== 'no'
        ) {
          out.push([x, y]);
        }

        return false;
      }

      if (m.capture !== 'only') out.push([x, y]);

      return true;
    };

    (t.moves || []).forEach(m => {
      expand(m).forEach(([dx, dy]) => {
        if (m.leap) {
          add(p.x + dx, p.y + dy, m);
          return;
        }

        const max = m.slide ? (m.max || 99) : (m.max || 1);

        for (let i = 1; i <= max; i++) {
          if (!add(p.x + dx * i, p.y + dy * i, m)) break;
        }
      });
    });

    // Рокировка для стандартных шахмат
    if (
      p.type === 'K' &&
      s.w === 8 &&
      s.h === 8 &&
      !p.moved &&
      !inCheck(s, p.owner)
    ) {
      const row = p.y;

      [0, 7].forEach(rx => {
        const r = at(s, rx, row);
        if (!r || r.type !== 'R' || r.owner !== p.owner || r.moved) return;

        const dir = rx < p.x ? -1 : 1;
        const path = [];

        for (let x = p.x + dir; x !== rx; x += dir) {
          if (at(s, x, row) || wall(s, x, row)) return;
          path.push(x);
        }

        const mid = p.x + dir;
        const dest = p.x + dir * 2;

        if (
          inb(s, dest, row) &&
          !attacked(s, mid, row, 1 - p.owner) &&
          !attacked(s, dest, row, 1 - p.owner)
        ) {
          out.push([dest, row]);
        }
      });
    }

    return out;
  }

  function rawMove(s, p, to) {
    const q = at(s, to[0], to[1]);
    const oldX = p.x;
    const oldY = p.y;

    // Взятие на проходе
    if (
      s.types[p.type]?.pawn &&
      oldX !== to[0] &&
      !q &&
      s.lastMove
    ) {
      const ep = at(s, to[0], oldY);

      if (
        ep &&
        s.types[ep.type]?.pawn &&
        ep.owner !== p.owner
      ) {
        s.pieces = s.pieces.filter(z => z !== ep);
      }
    }

    if (q) s.pieces = s.pieces.filter(z => z !== q);

    // Рокировка: перемещение ладьи
    if (
      p.type === 'K' &&
      Math.abs(to[0] - oldX) === 2
    ) {
      const rx = to[0] > oldX ? 7 : 0;
      const rook = at(s, rx, oldY);

      if (rook) {
        rook.x = to[0] + (to[0] > oldX ? -1 : 1);
        rook.moved = 1;
      }
    }

    p.x = to[0];
    p.y = to[1];
    p.moved = 1;

    // Превращение пешки
    if (
      s.types[p.type]?.pawn &&
      (p.y === 0 || p.y === s.h - 1) &&
      s.types.Q
    ) {
      p.type = 'Q';
    }

    s.lastMove = {
      id: p.id,
      fromX: oldX,
      fromY: oldY,
      toX: p.x,
      toY: p.y
    };

    return q;
  }

  function legalMoves(s, p) {
    const out = [];

    for (const to of pseudoMoves(s, p)) {
      const copy = JSON.parse(JSON.stringify(s));
      const cp = copy.pieces.find(z => z.id === p.id);

      if (!cp) continue;

      rawMove(copy, cp, to);

      if (!inCheck(copy, p.owner)) out.push(to);
    }

    return out;
  }

  function moves(s, p) {
    if (!p || p.owner !== s.turn || s.out.includes(p.owner)) return [];

    return legalMoves(s, p);
  }

  function nextTurn(s) {
    for (let i = 1; i <= s.players; i++) {
      const n = (s.turn + i) % s.players;

      if (!s.out.includes(n)) {
        s.turn = n;
        return;
      }
    }
  }

  function effect(s, e) {
    if (e.kind === 'swap_colors') {
      s.pieces.forEach(p => {
        if (p.owner < 2) p.owner = 1 - p.owner;
      });
    } else if (e.kind === 'shuffle') {
      const c = s.pieces
        .map(p => [p.x, p.y])
        .sort(() => Math.random() - .5);

      s.pieces.forEach((p, i) => {
        p.x = c[i][0];
        p.y = c[i][1];
      });
    } else if (e.kind === 'spawn' && s.types[e.type]) {
      spawn(s, e.type, e.owner ?? s.turn, null);
    }
  }

  function spawn(s, type, owner, pos) {
    let c = pos;

    if (!c) {
      const fr = [];

      for (let x = 0; x < s.w; x++) {
        for (let y = 0; y < s.h; y++) {
          if (!at(s, x, y) && !wall(s, x, y)) fr.push([x, y]);
        }
      }

      if (!fr.length) return false;

      c = fr[Math.random() * fr.length | 0];
    }

    if (at(s, c[0], c[1]) || wall(s, c[0], c[1])) return false;

    s.pieces.push({
      id: s.nid++,
      type,
      owner,
      x: c[0],
      y: c[1],
      moved: 1
    });

    return true;
  }

  function doMove(s, p, to) {
    const legal = legalMoves(s, p);

    if (!legal.some(m => m[0] === to[0] && m[1] === to[1])) {
      return 'Недопустимый ход';
    }

    const from = name(s, p.x, p.y);
    const q = rawMove(s, p, to);

    s.moveCount++;

    const txt =
      `${['Белые', 'Чёрные', 'Игрок 3', 'Игрок 4'][p.owner]}: ` +
      `${p.type} ${from}→${name(s, p.x, p.y)}` +
      (q ? ' ×' + q.type : '');

    nextTurn(s);

    s.rules.forEach(r => {
      if (s.moveCount % r.every === 0) effect(s, r.effect);
    });

    const current = s.turn;
    const k = royal(s, current);

    if (k) {
      const check = inCheck(s, current);
      const any = s.pieces
        .filter(z => z.owner === current)
        .some(z => legalMoves(s, z).length > 0);

      if (!any && check) {
        s.winner = p.owner;
        return txt + ' — МАТ!';
      }

      if (!any && !check) {
        s.draw = true;
        return txt + ' — ПАТ!';
      }

      if (check) return txt + ' — ШАХ!';
    }

    const al = alive(s);
    if (al.length === 1) s.winner = al[0];

    return txt;
  }

  const BAD = /win|victor|побед|выигр|auto|instant/i;

  function match(s, sel = {}) {
    const c = sel.pos ? parse(s, sel.pos) : null;

    return s.pieces.filter(p =>
      (sel.all || sel.type || sel.owner != null || c) &&
      (!sel.type || p.type === sel.type) &&
      (sel.owner == null || p.owner === sel.owner) &&
      (!c || (p.x === c[0] && p.y === c[1]))
    );
  }

  const A = {
    add_piece(s, a) {
      if (!s.types[a.type]) return 'неизвестный тип ' + a.type;

      let n = 0;

      for (let i = 0; i < Math.min(a.count || 1, 64); i++) {
        if (spawn(s, a.type, a.owner ?? s.turn, a.pos ? parse(s, a.pos) : null)) n++;
      }

      return n ? `добавлено: ${n}× ${a.type}` : 'нет места/клетка занята';
    },

    remove_pieces(s, a) {
      const m = match(s, a.selector);

      if (m.some(p => s.types[p.type]?.royal)) {
        throw new Error('удаление королей запрещено (это эквивалент победы)');
      }

      s.pieces = s.pieces.filter(p => !m.includes(p));

      return `удалено: ${m.length}`;
    },

    modify_pieces(s, a) {
      const m = match(s, a.selector);
      const st = a.set || {};

      if (st.type && !s.types[st.type]) throw new Error('неизвестный тип');

      if (
        st.owner != null &&
        m.some(p => s.types[p.type]?.royal)
      ) {
        throw new Error('нельзя менять владельца королей');
      }

      m.forEach(p => {
        if (st.immortal != null) p.immortal = !!st.immortal;
        if (st.owner != null) p.owner = st.owner;
        if (st.type) p.type = st.type;
      });

      return `изменено: ${m.length}`;
    },

    define_piece_type(s, a) {
      if (!a.name || BAD.test(a.name)) throw new Error('недопустимое имя типа');
      if (!Array.isArray(a.moves)) throw new Error('moves обязателен');

      const mv = a.moves.map(m => {
        if (
          !Array.isArray(m.v) ||
          m.v.length !== 2 ||
          m.v.some(z => !Number.isInteger(z))
        ) {
          throw new Error('плохой вектор');
        }

        return {
          v: m.v,
          sym: m.sym || null,
          slide: !!m.slide,
          max: m.max | 0 || undefined,
          leap: !!m.leap,
          capture: m.capture
        };
      });

      s.types[a.name] = {
        g: (a.glyph || a.name[0]).slice(0, 4),
        royal: 0,
        moves: mv
      };

      return 'тип ' + a.name;
    },

    set_board_size(s, a) {
      const w = a.w | 0;
      const h = a.h | 0;

      if (w < 2 || h < 2 || w > 16 || h > 16) {
        throw new Error('размер 2..16');
      }

      const dx = (w - s.w) >> 1;
      const dy = (h - s.h) >> 1;

      s.pieces.forEach(p => {
        p.x += dx;
        p.y += dy;
      });

      s.walls = s.walls.map(q => [q[0] + dx, q[1] + dy]);

      s.w = w;
      s.h = h;

      s.pieces = s.pieces.filter(p => inb(s, p.x, p.y));
      s.walls = s.walls.filter(q => inb(s, q[0], q[1]));

      return `доска ${w}×${h}`;
    },

    add_walls(s, a) {
      let n = 0;

      const cs = (a.cells || [])
        .map(c => parse(s, c))
        .filter(Boolean);

      if (a.row) {
        for (let x = 0; x < s.w; x++) {
          cs.push([x, s.h - a.row]);
        }
      }

      cs.forEach(([x, y]) => {
        if (inb(s, x, y) && !at(s, x, y) && !wall(s, x, y)) {
          s.walls.push([x, y]);
          n++;
        }
      });

      return `стен: ${n}`;
    },

    remove_walls(s) {
      s.walls = [];
      return 'стены убраны';
    },

    swap_colors(s) {
      effect(s, { kind: 'swap_colors' });
      return 'цвета поменяны';
    },

    set_players(s, a) {
      const n = a.n | 0;

      if (n < 2 || n > 4) throw new Error('2..4 игрока');

      s.players = n;

      return n + ' игрока (новым игрокам добавьте фигуры)';
    },

    add_rule(s, a) {
      const e = a.effect || {};

      if (
        !['swap_colors', 'shuffle', 'spawn'].includes(e.kind) ||
        BAD.test(a.name || '')
      ) {
        throw new Error('неподдерживаемый эффект/имя');
      }

      if (e.kind === 'spawn' && !s.types[e.type]) {
        throw new Error('неизвестный тип');
      }

      s.rules.push({
        name: a.name,
        every: Math.max(1, a.every | 0 || 1),
        effect: {
          kind: e.kind,
          type: e.type,
          owner: e.owner
        }
      });

      return 'правило: ' + a.name;
    },

    remove_rules(s) {
      s.rules = [];
      return 'правила удалены';
    },

    set_theme(s, a) {
      const ok = c => /^#[0-9a-f]{3,8}$/i.test(c || '');

      if (ok(a.light)) s.theme.light = a.light;
      if (ok(a.dark)) s.theme.dark = a.dark;

      return 'тема';
    }
  };

  const DESTRUCTIVE = [
    'remove_pieces',
    'set_board_size',
    'remove_walls',
    'remove_rules',
    'swap_colors'
  ];

  function applyAll(s0, actions) {
    const s = JSON.parse(JSON.stringify(s0));
    const res = [];

    for (const a of actions) {
      try {
        if (!A[a.action]) throw new Error('неизвестное действие ' + a.action);

        res.push({
          ok: 1,
          a,
          msg: A[a.action](s, a)
        });
      } catch (e) {
        res.push({
          ok: 0,
          a,
          msg: e.message
        });
      }
    }

    return { state: s, results: res };
  }

  root.Engine = {
    newGame,
    moves,
    doMove,
    at,
    name,
    applyAll,
    DESTRUCTIVE,
    alive,
    inCheck
  };
})(window);
