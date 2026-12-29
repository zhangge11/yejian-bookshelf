'use strict';

// No DOM or storage dependencies. This module also runs in the Node test runner.
function createLibrary(baseCatalog, extend, uid = () => crypto.randomUUID()) {
  const features = typeof module !== 'undefined' ? require('./reading.js') : Reading;
  const norm = (title) =>
    title
      .trim()
      .toLowerCase()
      .replace(/[《》\s，,！!？?。·]/g, '');

  function validDay(day) {
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
    const date = new Date(day + 'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
  }

  function localDay(date = new Date()) {
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  // Shift calendar dates in UTC to avoid skipped days when daylight saving changes.
  function shift(day, days) {
    if (!validDay(day)) throw new Error('日期格式有误');
    const date = new Date(day + 'T00:00:00Z');
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }

  // Editions can extend the catalog without mutating the shared book definitions.
  // The host always validates imported rows before handing them to an edition.
  const edition =
    extend?.({ catalog: baseCatalog.map((b) => ({ ...b })), norm, localDay, shift, uid }) || {};
  const catalog = edition.catalog ?? baseCatalog;
  function planFor(firstDay, index, goal) {
    const start = shift(firstDay, 14 * index);
    return { start, end: shift(start, 13), goal };
  }

  function checkPlan(plan) {
    if (plan == null) return null;
    const { start, end, goal } = plan;
    if (!validDay(start) || !validDay(end) || start > end || typeof goal !== 'string') {
      throw new Error('计划格式有误');
    }
    return { start, end, goal };
  }

  function validCover(cover) {
    return (
      cover === null ||
      (Number.isInteger(cover) && cover >= 0 && cover < 24) ||
      (typeof cover === 'string' &&
        /^data:image\/(jpeg|webp|png);base64,[a-zA-Z0-9+/]+={0,2}$/.test(cover))
    );
  }

  // Completion is a local calendar value. Date-only entries never acquire a time zone or a made-up time.
  function readRecords(book) {
    const out = features.validateReading(book);
    if (book.finishedAt !== undefined) {
      if (!features.validStamp(book.finishedAt)) throw Error('读完时间有误');
      out.finishedAt = book.finishedAt;
    }
    if (book.review !== undefined) {
      if (typeof book.review !== 'string') throw Error('书评有误');
      out.review = book.review;
    }
    if (book.quotes !== undefined) {
      if (!Array.isArray(book.quotes)) throw Error('金句列表有误');
      out.quotes = book.quotes.map((q) => {
        if (
          !q ||
          typeof q.text !== 'string' ||
          !q.text.trim() ||
          (q.location !== undefined && typeof q.location !== 'string') ||
          (q.note !== undefined && typeof q.note !== 'string')
        )
          throw Error('金句有误');
        return {
          text: q.text,
          location: q.location ?? '',
          ...(q.note !== undefined ? { note: q.note } : {}),
        };
      });
    }
    return out;
  }
  function recordWords(b) {
    return [
      b.finishedAt?.replace('T', ' '),
      b.review,
      features.readingWords(b),
      ...(b.quotes || []).flatMap((q) => [q.text, q.location, q.note]),
    ].join(' ');
  }
  function byFinished(a, b) {
    return features.latestFinish(b).localeCompare(features.latestFinish(a)) || b.added - a.added;
  }
  function completionPatch(b, finishedAt, now = Date.now()) {
    const checked = readRecords({ finishedAt });
    if (!finishedAt) return checked;
    return {
      ...checked,
      status: 2,
      ...(b.paused ? { paused: false } : {}),
      shelf: true,
      added: b.shelf ? b.added : now,
    };
  }

  function validate(rows, legacy = false) {
    if (!Array.isArray(rows)) throw new Error('书单格式有误');
    const ids = new Set();
    return rows.map((row) => {
      if (!row || typeof row.id !== 'string' || !/^[\w-]{1,100}$/.test(row.id) || ids.has(row.id)) {
        throw new Error('书籍标识缺失或重复');
      }
      ids.add(row.id);
      const { id, title, author, status, source, reason, notes, cover, added, updated } = row;
      if (
        ![title, author, reason, source, notes].every((v) => typeof v === 'string') ||
        !title.trim() ||
        ![0, 1, 2].includes(status) ||
        !validCover(cover) ||
        !Number.isFinite(added) ||
        !Number.isFinite(updated)
      )
        throw new Error('书籍内容有误');
      if (
        !legacy &&
        (typeof row.shelf !== 'boolean' ||
          typeof row.rec !== 'boolean' ||
          typeof row.category !== 'string' ||
          !row.category.trim() ||
          (!row.shelf && !row.rec) ||
          (row.plan != null && !row.shelf))
      )
        throw new Error('分类或书架状态有误');
      return {
        id,
        title,
        author,
        status,
        source,
        reason,
        notes,
        cover,
        added,
        updated,
        ...readRecords(row),
        sample: !!row.sample,
        category: legacy ? '未分类' : row.category,
        shelf: legacy || row.shelf,
        rec: !!row.rec,
        plan: legacy ? null : checkPlan(row.plan),
      };
    });
  }

  // V1 placed every record on the shelf, including unmodified examples.
  // Preserve edited records and match recommendations by normalized title.
  function migrate(rows) {
    const picks = catalog.map((b) => ({ ...b }));
    const own = validate(rows, true).filter((b) => !b.sample);
    for (const book of own) {
      const index = picks.findIndex((p) => norm(p.title) === norm(book.title));
      if (index < 0) continue;
      const [pick] = picks.splice(index, 1);
      book.rec = true;
      book.category = pick.category;
      if (!book.reason) {
        book.reason = pick.reason;
        book.source = book.source || pick.source;
      }
      book.cover ??= pick.cover;
    }
    const used = new Set(own.map((b) => b.id));
    for (const pick of picks) {
      while (used.has(pick.id)) pick.id = '_' + pick.id;
      used.add(pick.id);
    }
    return [...own, ...picks];
  }

  function restore(data) {
    if (data?.version === 1) return migrate(data.books);
    if (data?.version !== 2 && data?.version !== 3 && data?.version !== 4)
      throw new Error('未知的备份版本');
    const checked = validate(data.books);
    if (data.version === 4 || !edition.afterRestore) return checked;
    return edition.afterRestore(checked, data);
  }

  function restorePicks(books, newId) {
    const next = [...books];
    for (const pick of catalog) {
      const i = next.findIndex((b) => norm(b.title) === norm(pick.title));
      if (i < 0) next.push({ ...pick, id: newId() });
      else if (!next[i].rec) {
        const b = next[i];
        next[i] = {
          ...b,
          rec: true,
          reason: b.reason || pick.reason,
          source: b.source || pick.source,
        };
      }
    }
    return next;
  }

  function categoriesOf(books) {
    return [...new Set(books.map((b) => b.category))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }

  // Use the current record, not a potentially stale copy from a planner dialog.
  function shelveBooks(rows, selected, now = Date.now()) {
    const pending = new Map(selected.map((book) => [book.id, book]));
    const added = [];
    const add = (book) => {
      if (book.shelf) return book;
      const item = { ...book, shelf: true, added: now, updated: now };
      added.push(item);
      return item;
    };
    const next = rows.map((book) => (pending.delete(book.id) ? add(book) : book));
    // A built-in title removed from recommendations can still be picked in a template.
    for (const missing of pending.values()) next.push(add(missing));
    return { next, added };
  }

  // Edits replace the book object. Weak keys automatically retire stale indices.
  const searchIndex = new WeakMap();
  function searchText(book) {
    if (!searchIndex.has(book))
      searchIndex.set(
        book,
        [
          book.title,
          book.author,
          book.source,
          book.reason,
          book.notes,
          book.category,
          book.plan?.goal,
          recordWords(book),
        ]
          .join(' ')
          .toLowerCase(),
      );
    return searchIndex.get(book);
  }

  // The recommendation tab filters shelf membership instead of reading progress.
  function filterBooks(
    books,
    { page = 'all', filter = -1, category = '', query = '', order = 'new' } = {},
  ) {
    const words = features.keywords(query);
    const result = books.filter((b) => {
      const status = page === 'rec' ? Number(b.shelf) : b.status;
      if (filter !== -1 && filter !== status) return false;
      if (category && category !== b.category) return false;
      return !words.length || words.every((q) => searchText(b).includes(q));
    });
    if (page === 'plan')
      return result.sort(
        (a, b) => a.plan.start.localeCompare(b.plan.start) || a.plan.end.localeCompare(b.plan.end),
      );
    if (page === 'rec' && order === 'new') return result;
    const sorters = {
      finished: byFinished,
      rating: features.byRating,
      progress: features.byProgress,
      new: (a, b) => b.added - a.added,
      old: (a, b) => a.added - b.added,
      update: (a, b) => b.updated - a.updated,
      author: (a, b) => a.author.localeCompare(b.author, 'zh-CN'),
      title: (a, b) => a.title.localeCompare(b.title, 'zh-CN'),
    };
    return result.sort(sorters[order]);
  }
  return {
    edition,
    picks: catalog,
    norm,
    localDay,
    shift,
    planFor,
    restore,
    migrate,
    validate,
    restorePicks,
    shelveBooks,
    readRecords,
    completionPatch,
    filterBooks,
    categoriesOf,
  };
}

if (typeof module !== 'undefined') module.exports = createLibrary;
