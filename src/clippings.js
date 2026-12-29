'use strict';

// Parsing, matching and merging run entirely in memory. No step here can write the library.
const Clippings = (() => {
  const clean = (s) =>
    String(s || '')
      .trim()
      .replace(/[\u200B\uFEFF]/gu, '');
  const compact = (s) => clean(s).normalize('NFKC').replace(/\s+/gu, '');
  function identify(line) {
    const plain = clean(line).replace(/^#{1,6}\s+|^书名\s*[:：]\s*/, '');
    const pair =
      plain.match(/^《([^》]+)》\s*(?:[—\-－·:：]+\s*)?(.*)$/u) ||
      plain.match(/^(.+)\s*[(（]([^()（）]+)[)）]$/u);
    const title = clean(pair?.[1] || plain).replace(/^《(.+)》$/u, '$1');
    const author = clean(pair?.[2])
      .replace(/^[(（](.+)[)）]$/, '$1')
      .replace(/^(?:作者|著者)[:：]\s*/, '');
    return { title, author };
  }
  const keyRange = (value) => value?.replace(/[,\s]/g, '').replace(/[–—~～至]/g, '-');
  function kindlePosition(info) {
    const plain = info.split(/(?:Added (?:on|at)|添加于|添加时间|标注时间)/i, 1)[0];
    const number = '([0-9,]{1,16}(?:\\s*[-–—~～至]\\s*[0-9,]{1,16})?)';
    const loc = keyRange(
      plain.match(new RegExp('(?:locations?|loc\\.?|位置)\\s*[:：#＃]?\\s*' + number, 'i'))?.[1],
    );
    const page = keyRange(
      plain.match(new RegExp('pages?\\s*[:#]?\\s*' + number, 'i'))?.[1] ||
        plain.match(new RegExp('(?:第\\s*)?' + number + '\\s*页'))?.[1],
    );
    const [from, end] = (loc || '').split('-').map(Number);
    return {
      location: [page ? '第 ' + page + ' 页' : '', loc ? '位置 ' + loc : '']
        .filter(Boolean)
        .join(' · '),
      from,
      end: end || from,
      page,
    };
  }
  function addNote(previous, note) {
    if (
      !note ||
      compact(note) === compact(previous) ||
      (previous || '').split(/\n{2,}/).some((n) => compact(n) === compact(note))
    )
      return previous;
    return [previous, note].filter(Boolean).join('\n\n');
  }
  function kindle(raw) {
    const highlights = [],
      notes = [];
    let skipped = 0,
      duplicates = 0;
    for (const block of raw.split(/^[ \t]*={5,}[ \t]*$/m)) {
      if (!block.trim()) continue;
      const parts = block.trim().split('\n');
      const book = identify(parts.shift().slice(0, 600));
      const info = clean(parts.shift()),
        text = clean(parts.join('\n'));
      if (
        !book.title ||
        !/^[-–—]/.test(info) ||
        !text ||
        !/(highlight|note|标注|笔记|划线|高亮|注释|註記|筆記|標註)/i.test(info) ||
        /bookmark|书签|書籤/i.test(info)
      ) {
        skipped++;
        continue;
      }
      const row = { ...book, ...kindlePosition(info), text };
      if (/note|笔记|注释|註記|筆記/i.test(info)) notes.push(row);
      else highlights.push(row);
      if (notes.length + highlights.length > 5000)
        throw Error('每次最多导入 5000 条，请分批处理。');
    }
    // Notes can precede the highlight or address a single location in its range.
    const groups = new Map();
    for (const row of highlights) {
      const key = compact(row.title);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    for (const note of notes) {
      const candidates = groups.get(compact(note.title)) || [];
      const matches = candidates.filter((r) =>
        r.from && note.from
          ? note.from >= r.from && note.from <= r.end
          : r.page && r.page === note.page,
      );
      const exact = matches.filter((r) => r.from && r.from === note.from);
      const pool = exact.length ? exact : matches;
      // Duplicate highlights in an export do not make a note ambiguous.
      const match =
        pool.length && pool.every((r) => r.location === pool[0].location && r.text === pool[0].text)
          ? pool[0]
          : null;
      if (match) {
        const next = addNote(match.note, note.text);
        if (next === match.note) {
          match.duplicateNotes = (match.duplicateNotes || 0) + 1;
          duplicates++;
        } else match.note = next;
      } else highlights.push({ ...note, standalone: true });
    }
    return { format: 'Kindle', rows: highlights, skipped, duplicates };
  }
  const sourceLine =
    /^(?:[-—–\s]*来自\s*微信读书|微信读书(?:笔记|导出)?\s*$|(?:共\s*)?\d+\s*(?:个|条|处)?\s*(?:笔记|想法|划线|标注|书评|条评论)|已读\s*\d+[%％])/;
  const chapterLine =
    /^(?:第[零〇一二三四五六七八九十百千万两\d]+\s*[部章节卷篇讲回]|前言|序言|序章|序幕|引言|绪论|导言|后记|结语|附录|尾声|译后记|推荐序|作者序|Chapter\s+\d+|[\d一二三四五六七八九十]+[.、]\s+)/i;
  const original =
    /^(?:[>》]\s*)?(?:📌\s*|(?:原文|摘录|摘抄|划线(?:内容|原文)?|高亮|原句)\s*[:：]\s*|>>\s*)/u;
  const thought = /^(?:[>》]\s*)?(?:💭\s*|(?:我的)?(?:想法|笔记|批注|感想|评论|点评)\s*[:：]\s*)/u;
  const when =
    /^(?:\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?(?:\s+\d{1,2}:\d\d)?\s*)?(?:发表(?:了)?想法|写下想法|我的想法)/;
  const reviewLine =
    /^(?:#{1,6}\s+)?(?:\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?(?:\s+\d{1,2}:\d\d)?\s*)?(?:发表(?:了)?|我的)?(?:书评|书籍点评|读后感)(?:\s*[:：]\s*|$)/u;
  function weRead(raw, fallback) {
    const lines = raw.split('\n').map(clean);
    const rows = [];
    let book = null,
      chapter = '',
      record = null,
      mode = '',
      skipped = 0;
    const hasHeader = (s) => /^《[^》]+》|^书名\s*[:：]|^#\s+《/.test(s);
    const first = lines.findIndex(Boolean);
    const prefix = lines.slice(first + 1, first + 5);
    if (
      first >= 0 &&
      !hasHeader(lines[first]) &&
      !/^(?:◆|##)/.test(lines[first]) &&
      !original.test(lines[first]) &&
      !chapterLine.test(lines[first]) &&
      !reviewLine.test(lines[first]) &&
      ((/^#\s+\S/.test(lines[first]) &&
        !fallback?.title &&
        !chapterLine.test(lines[first].replace(/^#\s+/, ''))) ||
        prefix.some((s) =>
          /^(?:作者\s*[:：]|(?:共\s*)?\d+\s*(?:个|条|处)?\s*(?:笔记|想法|划线))/.test(s),
        ))
    ) {
      book = identify(lines[first].slice(0, 600));
      lines[first] = '';
    }
    const flush = () => {
      if (!record) return;
      if (rows.length >= 5000) throw Error('每次最多导入 5000 条，请分批处理。');
      const text = clean(record.text),
        note = clean(record.note);
      if (text || note) {
        const name = book?.title ? book : fallback;
        rows.push({
          title: name?.title || '',
          author: name?.author || '',
          location: record.location,
          text: text || note,
          ...(text && note ? { note } : {}),
          ...(!text ? { standalone: true } : {}),
          ...(record.review ? { review: true } : {}),
        });
      } else skipped++;
      record = null;
    };
    const begin = (field, value = '') => {
      flush();
      record = { text: '', note: '', location: chapter };
      mode = field;
      record[field] = value;
    };
    for (let i = 0; i < lines.length; i++) {
      let line = lines[i];
      if (/^[-—–\s]*来自\s*微信读书/.test(line)) {
        flush();
        book = null;
        chapter = '';
        continue;
      }
      if (!line || sourceLine.test(line)) continue;
      if (hasHeader(line) && (!record || /^书名|^#\s+《/.test(line))) {
        flush();
        book = identify(line.slice(0, 600));
        chapter = '';
        continue;
      }
      const bullet = /^(?:[-*]\s+)?[◆◇▪●•]\s*/.test(line);
      if (bullet) line = line.replace(/^(?:[-*]\s+)?[◆◇▪●•]\s*/, '');
      if (reviewLine.test(line)) {
        begin('text', line.replace(reviewLine, ''));
        record.review = true;
        continue;
      }
      if (when.test(line)) {
        begin('note', line.replace(when, '').replace(/^[:：\s]+/, ''));
        continue;
      }
      if (original.test(line)) {
        const content = line.replace(original, '');
        if (record && !record.text && (record.note || mode === 'note')) {
          record.text = content;
          mode = 'text';
        } else begin('text', content);
        continue;
      }
      if (thought.test(line)) {
        const note = line.replace(thought, '');
        if (!record || (bullet && record.note)) begin('note', note);
        else {
          mode = 'note';
          record.note = addNote(record.note, note) || '';
        }
        continue;
      }
      if (
        /^#{1,6}\s+|^章节[:：]/.test(line) ||
        (chapterLine.test(line) && line.length <= 100) ||
        (bullet && line.length <= 50 && /^>>|^>\s*📌/.test(lines[i + 1] || ''))
      ) {
        flush();
        chapter = line.replace(/^(?:#{1,6}\s+|章节[:：]\s*)/, '');
        continue;
      }
      if (bullet) {
        begin('text', line);
        continue;
      }
      if (/^>\s+/.test(line)) {
        begin('text', line.replace(/^>\s+/, ''));
        continue;
      }
      if (record) {
        if (/^(?:页码|位置)\s*[:：]/.test(line)) {
          record.location = [chapter, line].filter(Boolean).join(' · ');
        } else record[mode] = [record[mode], line].filter(Boolean).join('\n');
      } else if (book && !book.author && line.length <= 100 && !chapter && !/^[-—=]+$/.test(line)) {
        book.author = line.replace(/^(?:作者|著者)[:：]\s*/, '');
      }
    }
    flush();
    return { format: '微信读书', rows, skipped, duplicates: 0 };
  }
  function parse(input, fallback) {
    if (typeof input !== 'string' || input.length > 8 * 1024 * 1024 || input.includes('\0'))
      throw Error('请选择可读的 TXT 或 Markdown 文件，最大 8 MB。');
    const raw = input
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .trim();
    if (raw.split('\n').some((s) => s.length > 64000)) throw Error('单行过长，请分段粘贴。');
    const isKindle =
      /^[ \t]*={5,}[ \t]*$/m.test(raw) ||
      /^[-–—]\s*(?:Your (?:Highlight|Note|Bookmark)|您(?:的|在)|我的标注)/im.test(raw);
    const result = isKindle ? kindle(raw) : weRead(raw, fallback);
    if (result.rows.length > 5000) throw Error('每次最多导入 5000 条，请分批处理。');
    return result;
  }
  function preview(input, books, norm, fallback) {
    const parsed = parse(input, fallback);
    const indexed = new Map(),
      groups = new Map();
    for (const b of books) {
      const key = norm(b.title);
      const match = indexed.get(key);
      if (!match || (b.shelf && !match.shelf && match.id !== fallback?.id) || b.id === fallback?.id)
        indexed.set(key, b);
    }
    let { skipped, duplicates } = parsed,
      missing = 0;
    const where = (q) => compact(q.location).replace(/^(?:第\d+页·)?位置[#＃]?/, '位置');
    const keyOf = (q) => JSON.stringify([compact(q.text), where(q)]);
    for (const row of parsed.rows) {
      const key = norm(row.title);
      if (!key) {
        missing++;
        continue;
      }
      if (row.title.length > 300 || row.author.length > 200) {
        skipped++;
        continue;
      }
      if (!groups.has(key)) {
        const old = indexed.get(key);
        const quotes = [...(old?.quotes || [])];
        const lookup = new Map(quotes.map((q, i) => [keyOf(q), i]));
        groups.set(key, {
          key,
          old,
          title: old?.title || row.title,
          author: old?.author || row.author,
          quotes,
          lookup,
          notes: old?.notes || '',
          review: old?.review || '',
          reviewsAdded: 0,
          notesAdded: 0,
          added: 0,
          merged: 0,
          duplicates: 0,
          samples: [],
        });
      }
      const group = groups.get(key);
      group.duplicates += row.duplicateNotes || 0;
      const duplicate = () => {
        group.duplicates++;
        duplicates++;
      };
      if (row.review) {
        if (compact(group.review).includes(compact(row.text))) {
          duplicate();
          continue;
        }
        group.review = addNote(group.review, row.text);
        group.reviewsAdded++;
      } else if (row.standalone) {
        if (parsed.format === 'Kindle' && row.from) {
          const matches = [];
          group.quotes.forEach((quote, i) => {
            const pos = kindlePosition(quote.location || '');
            if (pos.from && row.from >= pos.from && row.from <= pos.end) matches.push(i);
          });
          if (matches.length === 1) {
            const i = matches[0],
              q = group.quotes[i];
            const note = addNote(q.note, row.text);
            if (note === q.note) {
              duplicate();
              continue;
            }
            group.quotes[i] = { ...q, note };
            group.merged++;
            if (group.samples.length < 2)
              group.samples.push({ ...row, text: q.text, note: row.text });
            continue;
          }
        }
        const content = (row.location ? '【' + row.location + '】' : '') + row.text;
        if (group.notes && compact(group.notes).includes(compact(content))) {
          duplicate();
          continue;
        }
        group.notes = [group.notes, content].filter(Boolean).join('\n\n');
        group.notesAdded++;
      } else {
        const code = keyOf(row),
          i = group.lookup.get(code);
        if (i !== undefined) {
          const q = group.quotes[i];
          const note = addNote(q.note, row.note);
          if (note === q.note) {
            duplicate();
            continue;
          }
          group.quotes[i] = { ...q, note };
          group.merged++;
        } else {
          group.lookup.set(code, group.quotes.length);
          group.quotes.push({
            text: row.text,
            location: row.location || '',
            ...(row.note ? { note: row.note } : {}),
          });
          group.added++;
        }
      }
      if (group.samples.length < 2) group.samples.push(row);
    }
    let count = 0;
    const list = Array.from(groups.values());
    for (const group of list) {
      delete group.lookup;
      group.count = group.added + group.notesAdded + group.reviewsAdded + group.merged;
      count += group.count;
    }
    return { format: parsed.format, groups: list, count, duplicates, skipped, missing };
  }
  // A selection is a new preview. The input stays intact, so toggling a group
  // never mutates a book, consumes an ID, or re-parses a long Kindle file.
  function select(result, include) {
    const groups = result.groups.filter(include);
    let count = 0,
      duplicates = 0,
      fresh = 0;
    for (const group of groups) {
      count += group.count;
      duplicates += group.duplicates;
      if (!group.old) fresh++;
    }
    return { ...result, groups, count, duplicates, fresh };
  }
  function apply(result, books, uid, now = Date.now()) {
    const changes = new Map(),
      fresh = [];
    for (const g of result.groups) {
      if (!g.count) continue;
      const patch = { notes: g.notes, quotes: g.quotes, updated: now };
      if (g.reviewsAdded) patch.review = g.review;
      if (g.old) changes.set(g.old.id, patch);
      else
        fresh.push({
          id: uid(),
          title: g.title,
          author: g.author,
          category: '未分类',
          status: 0,
          shelf: true,
          rec: false,
          reason: '',
          source: '',
          cover: null,
          plan: null,
          sample: false,
          added: now,
          ...patch,
        });
    }
    return [
      ...fresh,
      ...books.map((b) => (changes.has(b.id) ? { ...b, ...changes.get(b.id) } : b)),
    ];
  }
  return { parse, preview, select, apply };
})();
if (typeof module !== 'undefined') module.exports = Clippings;
