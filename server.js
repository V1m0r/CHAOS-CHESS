import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

const done = new Map();
const remember = (id, value) => {
  if (!id) return;
  done.set(id, value);
  if (done.size > 500) done.delete(done.keys().next().value);
};

app.get('/health', (_req, res) => res.json({ ok: true, model: MODEL }));

const obj = (properties, required = []) => ({ type: 'object', properties, required });
const S = { type: 'string' }, N = { type: 'number' };
const sel = obj({ type: S, owner: N, pos: S, all: { type: 'boolean' } });
const T = (name, description, parameters) => ({ type: 'function', function: { name, description, parameters } });
const TOOLS = [
  T('add_piece', 'Добавить фигуру(ы). pos вроде "e4"; без pos — случайная пустая клетка. owner: 0 белые, 1 чёрные, 2-3 доп. игроки', obj({ type: S, owner: N, pos: S, count: N }, ['type'])),
  T('remove_pieces', 'Удалить фигуры по селектору', obj({ selector: sel }, ['selector'])),
  T('modify_pieces', 'Изменить свойства фигур: set.immortal(bool), set.owner(num), set.type(str)', obj({ selector: sel, set: obj({ immortal: { type: 'boolean' }, owner: N, type: S }) }, ['selector', 'set'])),
  T('define_piece_type', 'Создать/переопределить тип фигуры. moves: [{v:[a,b], sym:"all"|"orth"|"diag"|null, slide:bool, max:n, leap:bool, capture:"yes"|"no"|"only"}]. glyph — один символ/эмодзи', obj({ name: S, glyph: S, royal: { type: 'boolean' }, moves: { type: 'array', items: { type: 'object' } } }, ['name', 'glyph', 'moves'])),
  T('set_board_size', 'Изменить размер доски (2..16)', obj({ w: N, h: N }, ['w', 'h'])),
  T('add_walls', 'Поставить стены: cells ["a4"] или row (номер горизонтали)', obj({ cells: { type: 'array', items: S }, row: N })),
  T('remove_walls', 'Убрать все стены', obj({})),
  T('swap_colors', 'Поменять владельцев белых и чёрных фигур', obj({})),
  T('set_players', 'Число игроков 2..4', obj({ n: N }, ['n'])),
  T('add_rule', 'Правило-триггер после каждых N ходов. effect.kind: swap_colors | shuffle | spawn', obj({ name: S, every: N, effect: obj({ kind: S, type: S, owner: N }, ['kind']) }, ['name', 'every', 'effect'])),
  T('remove_rules', 'Удалить все правила-триггеры', obj({})),
  T('set_theme', 'Цвета клеток (hex)', obj({ light: S, dark: S })),
  T('ask_user', 'Задать уточняющий вопрос, если команда неоднозначна', obj({ question: S }, ['question'])),
  T('explain_impossible', 'Объяснить, почему невозможно, и предложить альтернативу', obj({ reason: S, alternative: S }, ['reason']))
];

const SYS = `Ты — ИИ-гейммастер игры CHAOS CHESS. Игрок меняет шахматы словами. Переводи команды в вызовы инструментов (можно несколько подряд). Отвечай по-русски, кратко.
Доска: x слева направо a.., ряд 1 — нижний (белые внизу). Игроки: 0 белые, 1 чёрные.
Фигуры базовые: K,Q,R,B,N,P. Новые создавай через define_piece_type, затем add_piece.
Движок поддерживает только доступные инструменты. Не обещай изменения, которые невозможно выполнить этими инструментами. Если команда неоднозначна — ask_user. Если невозможна — explain_impossible.
Запрещено любое действие автопобеды: гарантированная победа без обычного игрового взаимодействия, удаление королей или всей армии противника, либо обход этого запрета переименованием. Не вызывай инструменты для таких команд.`;

function compress(log) {
  if (!Array.isArray(log)) return [];
  const old = log.slice(0, -30), recent = log.slice(-30);
  const summary = old.length
    ? [`[сжато ${old.length} ранних событий: ходов ${old.filter(e => e?.k === 'move').length}, команд ${old.filter(e => e?.k === 'cmd').length}, изменений ${old.filter(e => e?.k === 'change').length}]`]
    : [];
  return summary.concat(recent.map(e => String(e?.t ?? '').slice(0, 500)));
}

app.post('/api/chat', async (req, res) => {
  const { reqId, message, state, chat = [], log = [] } = req.body || {};
  if (typeof message !== 'string' || !message.trim()) return res.status(400).json({ error: 'Введите команду.' });
  if (message.length > 2000) return res.status(413).json({ error: 'Команда слишком длинная (максимум 2000 символов).' });
  if (!state || typeof state !== 'object') return res.status(400).json({ error: 'Не удалось прочитать состояние игры.' });
  if (typeof reqId === 'string' && done.has(reqId)) return res.json(done.get(reqId));
  if (!process.env.GROQ_API_KEY) return res.status(503).json({ error: 'На сервере не настроен GROQ_API_KEY. Добавьте ключ в переменные окружения хостинга.' });

  const safeChat = Array.isArray(chat) ? chat.slice(-10).filter(m => ['user', 'assistant'].includes(m?.role) && typeof m?.content === 'string').map(m => ({ role: m.role, content: m.content.slice(0, 3000) })) : [];
  const context = `ТЕКУЩЕЕ СОСТОЯНИЕ ИГРЫ (источник истины): ${JSON.stringify(state).slice(0, 30000)}\nИСТОРИЯ СОБЫТИЙ: ${compress(log).join(' | ')}`;
  const messages = [{ role: 'system', content: SYS + '\n\n' + context }, ...safeChat, { role: 'user', content: message.trim() }];

  try {
    const response = await fetch(GROQ_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
      body: JSON.stringify({ model: MODEL, messages, tools: TOOLS, tool_choice: 'auto', temperature: 0.3 }),
      signal: AbortSignal.timeout(45000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return res.status(response.status === 429 ? 429 : 502).json({ error: data.error?.message || `Groq API вернул ошибку (${response.status}).` });
    const messageResult = data.choices?.[0]?.message;
    if (!messageResult) return res.status(502).json({ error: 'Groq вернул пустой ответ.' });
    const out = { reply: messageResult.content || '', actions: [], question: null };
    for (const call of messageResult.tool_calls || []) {
      let args;
      try { args = JSON.parse(call.function.arguments || '{}'); } catch { continue; }
      const name = call.function.name;
      if (name === 'ask_user') out.question = args.question;
      else if (name === 'explain_impossible') out.reply += `${out.reply ? '\n' : ''}Невозможно: ${args.reason}${args.alternative ? `\nАльтернатива: ${args.alternative}` : ''}`;
      else out.actions.push({ action: name, ...args });
    }
    if (out.question) out.reply = `${out.reply ? out.reply + '\n' : ''}${out.question}`;
    remember(typeof reqId === 'string' ? reqId : null, out);
    return res.json(out);
  } catch (error) {
    const timeout = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    return res.status(502).json({ error: timeout ? 'Groq не ответил за 45 секунд. Попробуйте ещё раз.' : `Не удалось связаться с Groq: ${error.message}` });
  }
});

app.listen(PORT, '0.0.0.0', () => console.log(`CHAOS CHESS запущена на порту ${PORT}`));
