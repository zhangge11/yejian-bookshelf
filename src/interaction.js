'use strict';

// Small, dependency-free adapters shared by both editions and their tests.
const Interaction = (() => {
  const forms =
    '#journalEditor,#readLog,#editor,#tasteForm,#schedule,#goalForm,#batchEntry,#pastRead,#template,#weekPlanner,#clippingForm,#arrangeForm,#labelForm';
  const sortKey = 'yejian.books.v2.sort';
  function sortPreference(options, storage = () => localStorage) {
    const valid = (name) => (options.includes(name) ? name : 'new');
    let shelf = 'new';
    try {
      shelf = valid(storage().getItem(sortKey));
    } catch {}
    return {
      read: (page) => (page === 'all' ? shelf : 'new'),
      save(page, name) {
        if (page !== 'all') return;
        shelf = valid(name);
        try {
          storage().setItem(sortKey, shelf);
        } catch {}
      },
    };
  }

  function bindSearch(field, apply, delay = 135) {
    let timer,
      composing = false;
    const cancel = () => {
      clearTimeout(timer);
      composing = false;
    };
    function schedule(event) {
      clearTimeout(timer);
      if (composing || event.isComposing) return;
      const search = () => {
        if (field.isConnected) apply(field.value);
      };
      if (!field.value) search();
      else timer = setTimeout(search, delay);
    }
    field.addEventListener('compositionstart', () => {
      cancel();
      composing = true;
    });
    field.addEventListener('compositionend', () => {
      composing = false;
      schedule({});
    });
    field.addEventListener('input', schedule);
    return cancel;
  }

  function statusChange(rows, id, status, now = Date.now()) {
    const old = rows.find((b) => b.id === id);
    if (!old || ![0, 1, 2].includes(status) || old.status === status) return null;
    const book = { ...old, status, updated: now };
    if (status !== 1 && book.paused) book.paused = false;
    const next = rows.map((b) => (b === old ? book : b));
    return {
      book,
      next,
      previous: rows,
      // Both actions undo to the same original state, including the old update time.
      markToday:
        status === 2 && !old.finishedAt
          ? (day) =>
              next.map((b) => (b === book ? { ...book, finishedAt: day, updated: Date.now() } : b))
          : null,
    };
  }

  // Only replace text nodes in the requested fields. Neither a search string
  // nor a passage is ever interpreted as markup or a regular expression.
  function highlighter(query) {
    const words = [...new Set(query.trim().split(/\s+/u).filter(Boolean))];
    if (!words.length || query.length > 4096) return null;
    const escape = (word) => word.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
    const pattern = new RegExp(
      words
        .sort((a, b) => b.length - a.length)
        .map(escape)
        .join('|'),
      'giu',
    );
    return (text) => {
      const parts = [];
      let cursor = 0;
      for (const match of text.matchAll(pattern)) {
        if (match.index > cursor) parts.push([text.slice(cursor, match.index), false]);
        parts.push([match[0], true]);
        cursor = match.index + match[0].length;
      }
      if (cursor < text.length) parts.push([text.slice(cursor), false]);
      return parts;
    };
  }
  function highlight(root, selector, query) {
    const split = highlighter(query);
    if (!split) return;
    for (const field of root.querySelectorAll(selector)) {
      for (const node of [...field.childNodes]) {
        if (node.nodeType !== Node.TEXT_NODE) continue;
        const parts = split(node.data);
        if (!parts.some(([, matched]) => matched)) continue;
        const fragment = document.createDocumentFragment();
        for (const [value, matched] of parts) {
          const child = matched ? document.createElement('mark') : document.createTextNode('');
          child.textContent = value;
          fragment.append(child);
        }
        node.replaceWith(fragment);
      }
    }
  }
  function snapshot(message) {
    if (message === 'missing\n') return { revision: null, raw: null };
    if (typeof message !== 'string' || !/^[a-f0-9]{64}\n/.test(message))
      throw Error('未能读取文件版本');
    return { revision: message.slice(0, 64), raw: message.slice(65) };
  }
  function savedRevision(message) {
    return typeof message === 'string' && /^ok:[0-9a-f]{64}$/.test(message)
      ? message.slice(3)
      : null;
  }
  function timerMessage(active, clock, title) {
    if (!active) return 'yejian-timer|idle';
    const name = [
      ...String(title || '')
        .replace(/[\p{Cc}\p{Cf}|\u2028\u2029]+/gu, ' ')
        .trim(),
    ]
      .slice(0, 80)
      .join('');
    return 'yejian-timer|' + clock.replace(/^00:(?=\d\d:\d\d$)/, '') + '|' + (name || '阅读计时');
  }
  function receipt(data) {
    if (data?.type !== 'yejian-export') return null;
    const messages = new Map([
      ['saved', '文件已导出'],
      ['cancelled', '已取消导出'],
      ['failed', '导出失败，请检查目标文件夹权限、磁盘空间或文件占用。'],
      ['blocked', '请在程序数据目录以外保存，并保留原有扩展名。'],
      ['missing', '找不到刚才导出的文件，可能已移动或删除。'],
      ['unavailable', '无法打开所在文件夹，请在资源管理器中查看。'],
    ]);
    if (!messages.has(data.state)) return null;
    const reveal =
      data.state === 'saved' && typeof data.token === 'string' && /^[a-f0-9]{32}$/.test(data.token)
        ? 'yejian-reveal|' + data.token
        : null;
    return { message: messages.get(data.state), reveal };
  }

  const imageMime = /^image\/[^\s/]+$/i;
  const maxImageBytes = 32 * 1024 * 1024;
  // Clipboard file names are synthetic. Acquire the file while the paste event
  // is still active, before the browser revokes access to DataTransfer.items.
  function pastedImage(data) {
    let untyped = null;
    for (const item of Array.from(data?.items || [])) {
      if (item.kind !== 'file' || (item.type && !imageMime.test(item.type))) continue;
      try {
        const file = item.getAsFile();
        if (!file || (file.type && !imageMime.test(file.type))) continue;
        if (imageMime.test(item.type) || imageMime.test(file.type)) return file;
        untyped ??= file;
      } catch {
        // Some providers expose an unusable item but populate files instead.
      }
    }
    for (const file of Array.from(data?.files || [])) {
      if (imageMime.test(file.type)) return file;
      if (!file.type) untyped ??= file;
    }
    return untyped;
  }

  async function imageFormat(file) {
    try {
      const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
      const starts = (bytes, offset = 0) => bytes.every((byte, i) => head[i + offset] === byte);
      if (starts([137, 80, 78, 71, 13, 10, 26, 10])) return 'png';
      if (starts([255, 216, 255])) return 'jpeg';
      if (starts([82, 73, 70, 70]) && starts([87, 69, 66, 80], 8)) return 'webp';
    } catch {
      // Unreadable or expired files are rejected before decoding.
    }
    return null;
  }

  async function acceptFile(file, kind) {
    if (!Number.isSafeInteger(file?.size) || file.size < 1) return false;
    if (file.type != null && typeof file.type !== 'string') return false;
    const mime = (file.type ?? '').toLowerCase();
    if (kind === 'pasted-image') {
      if (file.size > maxImageBytes || (mime && !imageMime.test(mime))) return false;
      return !!(await imageFormat(file));
    }
    if (typeof file.name !== 'string' || !file.name.includes('.')) return false;
    const ext = file.name.split('.').pop().toLowerCase();
    if (kind === 'clippings')
      return (
        ['md', 'txt'].includes(ext) &&
        file.size <= 8 * 1024 * 1024 &&
        ['', 'text/plain', 'text/markdown', 'text/x-markdown', 'application/octet-stream'].includes(
          mime,
        )
      );
    if (kind === 'json')
      return (
        ext === 'json' &&
        file.size <= 128 * 1024 * 1024 &&
        ['', 'application/json', 'text/json', 'text/plain', 'application/octet-stream'].includes(
          mime,
        )
      );
    if (
      kind !== 'image' ||
      file.size > maxImageBytes ||
      !['png', 'jpg', 'jpeg', 'webp'].includes(ext)
    )
      return false;
    const format = ext === 'jpg' ? 'jpeg' : ext;
    if (mime && mime !== 'image/' + format) return false;
    return (await imageFormat(file)) === format;
  }
  return {
    highlighter,
    highlight,
    forms,
    sortPreference,
    bindSearch,
    statusChange,
    snapshot,
    savedRevision,
    timerMessage,
    receipt,
    pastedImage,
    acceptFile,
  };
})();

if (typeof module !== 'undefined') module.exports = Interaction;
