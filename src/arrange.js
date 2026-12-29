'use strict';

// Build immutable previews. Only the confirmed preview is passed to saveSet.
const Arrange = (() => {
  const R = typeof module !== 'undefined' ? require('./reading.js') : Reading;
  function labels(books, field) {
    if (!['tags', 'collections', 'category'].includes(field)) throw Error('无法识别的分类类型');
    const counts = new Map();
    for (const book of books) {
      for (const name of field === 'category' ? [book.category] : new Set(book[field] || []))
        counts.set(name, (counts.get(name) || 0) + 1);
    }
    return [...counts].sort(([a], [b]) => a.localeCompare(b, 'zh-CN'));
  }
  function nameOf(value, field) {
    if (typeof value !== 'string' || !value.trim()) throw Error('请填写名称');
    const name = value.trim();
    if (field === 'collections') return R.collectionsOf([name])[0];
    if (name.length > 40 || /[\p{Cc}\u2028\u2029]/u.test(name)) throw Error('请使用 1 到 40 个字');
    if (field === 'tags' && R.tagsFrom(name)[0] !== name)
      throw Error('每个标签请使用一个词，不含空格或分隔符');
    return name;
  }
  function editLabels(books, field, source, target, now = Date.now()) {
    const names = new Map(labels(books, field));
    if (!names.has(source)) throw Error('找不到原来的名称');
    if (target === null && field === 'category') throw Error('请为书籍保留一个分类');
    const dest = target === null ? null : names.has(target) ? target : nameOf(target, field);
    if (dest === source) throw Error('请填写不同的名称');
    const next = books.map((b) => {
      if (field === 'category')
        return b.category === source ? { ...b, category: dest, updated: now } : b;
      if (!b[field]?.includes(source)) return b;
      const list = b[field].map((t) => (t === source ? dest : t)).filter((t) => t !== null);
      return { ...b, [field]: [...new Set(list)], updated: now };
    });
    return { next, count: names.get(source), merged: names.has(dest), dest };
  }
  function batch(books, ids, change, now = Date.now()) {
    const selected = new Set(ids);
    const { field, remove = false } = change;
    if (!['category', 'tags', 'collections', 'status', 'shelf'].includes(field))
      throw Error('未知的整理操作');
    let value = change.value;
    if (field === 'status' && ![0, 1, 2].includes(value)) throw Error('请选择阅读状态');
    if (field === 'category') value = nameOf(value, field);
    const multi = ['tags', 'collections'].includes(field);
    if (multi) {
      if (!Array.isArray(value) || !value.length) throw Error('请至少选择一项');
      value = [...new Set(value.map((t) => (remove ? t : nameOf(t, field))))];
    }
    const next = [],
      removed = [];
    let count = 0,
      plans = 0;
    for (const b of books) {
      if (!b.shelf || !selected.has(b.id)) {
        next.push(b);
        continue;
      }
      let patch;
      if (field === 'shelf') {
        if (b.plan) plans++;
        if (!b.rec) {
          removed.push({ book: b, deleted: now });
          count++;
          continue;
        }
        patch = { shelf: false, plan: null };
      } else if (multi) {
        const previous = b[field] || [];
        const list = remove
          ? previous.filter((v) => !value.includes(v))
          : [...new Set([...previous, ...value])];
        if (list.length !== previous.length) patch = R.validateReading({ [field]: list });
      } else if (b[field] !== value || (field === 'status' && b.paused)) {
        patch = { [field]: value };
        if (field === 'status' && b.paused) patch.paused = false;
      }
      if (patch) count++;
      next.push(patch ? { ...b, ...patch, updated: now } : b);
    }
    return { next, removed, count, plans };
  }
  return { labels, editLabels, batch, nameOf };
})();
if (typeof module !== 'undefined') module.exports = Arrange;
