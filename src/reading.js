'use strict';

// Pure calculations shared by the browser, the single-file build and the tests.
const Reading = (() => {
  const dayMs = 86400000;
  const isInt = (v, max, min = 0) => Number.isSafeInteger(v) && v >= min && v <= max;
  const validId = (v) => typeof v === 'string' && /^[\w-]{1,100}$/.test(v);
  const dateAt = (day) => new Date(day + 'T00:00:00Z');
  function validDate(day) {
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day.startsWith('0000'))
      return false;
    const date = dateAt(day);
    return Number.isFinite(+date) && date.toISOString().slice(0, 10) === day;
  }
  const validStamp = (s) =>
    typeof s === 'string' &&
    (s === '' ||
      (/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d)?$/.test(s) && validDate(s.slice(0, 10))));
  function check(value, message = '阅读数据有误') {
    if (!value) throw new Error(message);
  }
  const tagsFrom = (text) => [
    ...new Set(
      text
        .split(/[\s,，、;；#＃]+/u)
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  ];
  const latestFinish = (book) =>
    [...(book.priorReads || []), book.finishedAt || ''].reduce(
      (latest, v) => (v > latest ? v : latest),
      '',
    );
  const roundOf = (book) => (book.priorReads?.length || 0) + 1;
  const units = ['page', 'percent'];
  function validateReading(book) {
    const out = {};
    if (book.rating !== undefined) {
      check(isInt(book.rating, 5), '评分应在 0 到 5 之间');
      out.rating = book.rating;
    }
    if (book.favorite !== undefined) {
      check(typeof book.favorite === 'boolean');
      out.favorite = book.favorite;
    }
    if (book.tags !== undefined) {
      check(
        Array.isArray(book.tags) &&
          book.tags.length <= 40 &&
          book.tags.every((tag) => typeof tag === 'string' && tag.trim() && tag.length <= 40),
        '每本书最多 40 个标签，每个最多 40 字',
      );
      out.tags = [...new Set(book.tags.map((tag) => tag.trim()))];
    }
    if (book.totalPages !== undefined) {
      check(isInt(book.totalPages, 999999), '总页数有误');
      out.totalPages = book.totalPages;
    }
    if (book.priorReads !== undefined) {
      check(
        Array.isArray(book.priorReads) && book.priorReads.every(validStamp),
        '往次读完时间有误',
      );
      out.priorReads = [...book.priorReads];
    }
    if (book.sessions !== undefined) {
      check(Array.isArray(book.sessions), '阅读记录有误');
      const ids = new Set();
      out.sessions = book.sessions.map((row) => {
        check(row && validId(row.id) && !ids.has(row.id), '阅读记录编号有误');
        ids.add(row.id);
        const { id, day, seconds, position, unit, note, round } = row;
        check(
          validDate(day) && isInt(seconds, 86400) && isInt(round, roundOf(book), 1),
          '阅读日期或时长有误',
        );
        check(
          units.includes(unit) &&
            (position === null || isInt(position, unit === 'page' ? 999999 : 100)),
          '页码或百分比有误',
        );
        if (unit === 'page' && book.totalPages && round === roundOf(book))
          check(position <= book.totalPages, '总页数不能小于本轮已记录的页码');
        check(
          typeof note === 'string' && (note.trim() || seconds > 0 || position !== null),
          '请至少填写进度、时长或随手记中的一项',
        );
        return { id, day, seconds, position, unit, note, round };
      });
    }
    return out;
  }
  function unpack(data, restore, validate) {
    if (data?.version !== 4) return { books: restore(data), goals: {}, bin: [] };
    const { goals = {}, bin = [] } = data;
    check(
      goals &&
        typeof goals === 'object' &&
        !Array.isArray(goals) &&
        Object.entries(goals).every(
          ([key, value]) => /^\d{4}$/.test(key) && key !== '0000' && isInt(value, 9999, 1),
        ),
      '年度目标有误',
    );
    check(Array.isArray(bin), '回收站格式有误');
    const removed = bin.map(({ book, deleted }) => {
      check(isInt(deleted, 8640000000000000), '删除时间有误');
      const [checked] = validate([book]);
      check((checked.shelf || checked.rec) && (!checked.plan || checked.shelf));
      return { book: checked, deleted };
    });
    // A full backup is authoritative. Avoid re-adding removed titles on import.
    const books = restore(data);
    return { books, goals: { ...goals }, bin: removed };
  }
  const pack = (books, { goals, bin }, collection) => ({
    version: 4,
    books,
    goals,
    bin,
    ...(collection ? { collection } : {}),
  });
  const sessionList = (book) =>
    [...(book.sessions || [])].reverse().sort((a, b) => b.day.localeCompare(a.day));
  function positionText(row, total) {
    if (!row || row.position == null) return '';
    return row.unit === 'percent'
      ? row.position + '%'
      : total
        ? row.position + ' / ' + total + ' 页'
        : '第 ' + row.position + ' 页';
  }
  function progress(book) {
    const round = roundOf(book);
    const rows = sessionList(book).filter((row) => row.round === round);
    const pos = rows.find((r) => r.position !== null);
    const total = book.totalPages || 0;
    const fraction =
      pos?.unit === 'percent' ? pos.position / 100 : pos && total ? pos.position / total : null;
    const percent =
      fraction === null ? null : Math.min(fraction < 1 ? 99 : 100, Math.round(fraction * 100));
    return {
      round,
      last: rows[0],
      seconds: rows.reduce((n, r) => n + r.seconds, 0),
      position: pos?.position ?? null,
      unit: pos?.unit || 'page',
      label: positionText(pos, total),
      percent,
      total,
    };
  }
  function startAgain(book) {
    check(book.status === 2 || book.finishedAt, '请先完成本轮阅读');
    return {
      shelf: true,
      status: 1,
      finishedAt: '',
      priorReads: [...(book.priorReads || []), book.finishedAt || ''],
    };
  }
  function record(
    book,
    row,
    { total = book.totalPages || 0, complete = false, now = Date.now() } = {},
  ) {
    const sessions = [...(book.sessions || [])];
    const index = sessions.findIndex((s) => s.id === row.id);
    if (index < 0) sessions.push(row);
    else sessions[index] = row;
    const clean = validateReading({ ...book, totalPages: total, sessions });
    const patch = {
      sessions: clean.sessions,
      totalPages: total,
      shelf: true,
      added: book.shelf ? book.added : now,
    };
    if (complete) {
      check(row.round === roundOf(book) && !book.finishedAt, '已有读完日期，请在详情中修改');
      patch.finishedAt = row.day;
      patch.status = 2;
    } else if (book.status === 0 && row.round === roundOf(book)) patch.status = 1;
    return patch;
  }
  function planPace(book, today) {
    const p = book.plan;
    if (!p || book.status === 2) return '';
    if (p.end < today) return '计划日期已过，可调整时间';
    const begin = p.start > today ? p.start : today;
    const days = 1 + Math.round((dateAt(p.end) - dateAt(begin)) / dayMs);
    const { unit, total, position } = progress(book);
    let text =
      p.start > today
        ? '计划 ' + days + ' 天'
        : days === 1
          ? '今天到期'
          : '含今天还剩 ' + days + ' 天';
    const left = unit === 'percent' ? 100 - position : total ? total - (position || 0) : null;
    if (left !== null && left > 0)
      text += ' · 每天约 ' + Math.ceil(left / days) + (unit === 'percent' ? '%' : ' 页');
    return text;
  }
  const matches = (book, filter) =>
    (!filter.favorite || book.favorite) &&
    (!filter.tag || book.tags?.includes(filter.tag)) &&
    (!filter.rating || book.rating >= filter.rating) &&
    (!filter.quotes || book.quotes?.length) &&
    (!filter.review || book.review);
  function readingWords(b) {
    return [
      ...(b.tags || []),
      ...(b.sessions || []).map((row) => row.day + ' ' + row.note),
      ...(b.priorReads || []),
    ].join(' ');
  }
  const byRating = (a, b) => (b.rating || 0) - (a.rating || 0) || b.updated - a.updated;
  const byProgress = (a, b) =>
    (progress(b).percent ?? -1) - (progress(a).percent ?? -1) || b.updated - a.updated;
  function candidates(books, shown, mode) {
    const set = mode === 'shown' ? shown : books;
    return set.filter(
      (b) =>
        b.status !== 2 &&
        (mode === 'want'
          ? b.shelf && b.status === 0
          : mode === 'new'
            ? b.rec && !b.shelf
            : mode === 'favorite'
              ? b.favorite
              : true),
    );
  }
  const minutesText = (seconds) => {
    if (!seconds) return '0 分钟';
    const h = Math.floor(seconds / 3600),
      m = Math.floor((seconds % 3600) / 60),
      s = seconds % 60;
    return h ? h + ' 小时' + (m ? ' ' + m + ' 分钟' : '') : m ? m + ' 分钟' : s + ' 秒';
  };
  const elapsed = (timer, now = Date.now()) =>
    Math.max(0, Math.floor((timer.ms + (timer.start ? Math.max(0, now - timer.start) : 0)) / 1000));
  const pad = (n) => String(n).padStart(2, '0');
  const clock = (s) =>
    [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map(pad).join(':');
  function timeline(books) {
    const days = new Map();
    function add(day, ob) {
      if (!days.has(day)) days.set(day, []);
      days.get(day).push(ob);
    }
    for (const book of books) {
      for (const session of book.sessions || []) add(session.day, { book, session });
      [...(book.priorReads || []), book.finishedAt].forEach((at, i) => {
        if (at) add(at.slice(0, 10), { book, at, round: i + 1 });
      });
    }
    return days;
  }
  function summary(days, period) {
    const read = new Map(),
      active = new Set(),
      finishes = [],
      dates = [],
      cats = new Map();
    let seconds = 0,
      sessions = 0;
    for (const [date, entries] of days) {
      if (!date.startsWith(period)) continue;
      dates.push(date);
      for (const e of entries) {
        active.add(e.book.id);
        if (e.session) {
          seconds += e.session.seconds;
          sessions++;
        }
        if (e.at) {
          finishes.push(e);
          read.set(e.book.id, e.book);
        }
      }
    }
    finishes.sort((a, b) => b.at.localeCompare(a.at));
    for (const b of read.values()) cats.set(b.category, (cats.get(b.category) || 0) + 1);
    return {
      count: read.size,
      active: active.size,
      finishes,
      seconds,
      sessions,
      days: dates.length,
      dates: dates.sort().reverse(),
      categories: [...cats].sort((a, b) => b[1] - a[1]),
    };
  }
  function calendar(period) {
    const first = dateAt(period + '-01');
    const blank = (first.getUTCDay() + 6) % 7;
    const last = new Date(first);
    last.setUTCMonth(last.getUTCMonth() + 1, 0);
    return {
      blank,
      dates: Array.from({ length: last.getUTCDate() }, (_, i) => period + '-' + pad(i + 1)),
    };
  }
  const extractIndex = new WeakMap();
  function indexedEntries(book) {
    if (extractIndex.has(book)) return extractIndex.get(book);
    const base = [book.title, book.author, book.category, ...(book.tags || [])]
      .join(' ')
      .toLowerCase();
    const rows = [];
    function append(kind, text, location = '', idx = null) {
      if (!text) return;
      const entry = { book, kind, text, location, idx };
      rows.push({ entry, value: base + ' ' + (text + ' ' + location).toLowerCase() });
    }
    (book.quotes || []).forEach((q, index) => append('quote', q.text, q.location, index));
    append('review', book.review);
    append('notes', book.notes);
    for (const s of sessionList(book))
      append('session', s.note, [s.day, positionText(s)].filter(Boolean).join(' · '), s.id);
    extractIndex.set(book, rows);
    return rows;
  }
  function entries(books, type = 'all', search = '') {
    const words = search.trim().toLowerCase().split(/\s+/);
    const list = [];
    for (const book of [...books].sort((a, b) => b.updated - a.updated)) {
      for (const { entry, value } of indexedEntries(book)) {
        if ((type === 'all' || type === entry.kind) && words.every((q) => value.includes(q)))
          list.push(entry);
      }
    }
    return list;
  }
  return {
    validDate,
    validStamp,
    latestFinish,
    validId,
    validateReading,
    unpack,
    pack,
    roundOf,
    progress,
    record,
    startAgain,
    planPace,
    positionText,
    sessionList,
    tagsFrom,
    readingWords,
    matches,
    byRating,
    byProgress,
    candidates,
    minutesText,
    elapsed,
    clock,
    timeline,
    summary,
    calendar,
    entries,
    pad,
  };
})();
if (typeof module !== 'undefined') module.exports = Reading;
