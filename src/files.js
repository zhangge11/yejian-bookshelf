'use strict';

// Portable, offline exports. Only the JSON backup is intended for a full restore.
const ReadingFiles = (() => {
  const R = typeof module !== 'undefined' ? require('./reading.js') : Reading;
  const states = ['想读', '在读', '已读'];
  const stamp = (s) => (s || '').replace('T', ' ');
  const wrap = (value) => {
    const text = String(value ?? '');
    const inert =
      /^[\s\u0000-\u001f]*[=+\-@＝＋－＠]/u.test(text) || /^[\t\r\n]/.test(text)
        ? "'" + text
        : text;
    return '"' + inert.replaceAll('"', '""') + '"';
  };
  function csv(books) {
    const rows = [
      [
        '书名',
        '作者',
        '分类',
        '阅读状态',
        '在书架',
        '在推荐',
        '标签',
        '收藏',
        '我的评分',
        '读到',
        '总页数',
        '读完时间',
        '往次读完',
        '累计秒数',
        '阅读次数',
        '推荐人',
        '推荐理由',
        '阅读笔记',
        '书评',
        '金句',
        '计划开始',
        '计划结束',
        '计划目标',
        '书单',
        '暂缓读',
      ],
    ];
    for (const b of books) {
      const p = R.progress(b);
      rows.push([
        b.title,
        b.author,
        b.category,
        states[b.status],
        b.shelf ? '是' : '否',
        b.rec ? '是' : '否',
        (b.tags || []).join('、'),
        b.favorite ? '是' : '否',
        b.rating || '',
        p.label,
        b.totalPages || '',
        stamp(b.finishedAt),
        (b.priorReads || []).map((v) => stamp(v) || '日期未记').join(' / '),
        (b.sessions || []).reduce((n, s) => n + s.seconds, 0),
        b.sessions?.length || 0,
        b.source,
        b.reason,
        b.notes,
        b.review,
        (b.quotes || [])
          .map(
            (q) =>
              q.text +
              (q.location ? '（' + q.location + '）' : '') +
              (q.note ? '\n批注 · ' + q.note : ''),
          )
          .join('\n'),
        b.plan?.start,
        b.plan?.end,
        b.plan?.goal,
        (b.collections || []).join('、'),
        b.paused ? '是' : '否',
      ]);
    }
    return '\uFEFF' + rows.map((row) => row.map(wrap).join(',')).join('\r\n') + '\r\n';
  }
  const md = (s) =>
    String(s ?? '')
      .replace(/([\\`*_\[\]{}<>#!|~])/g, '\\$1')
      .replace(/\r\n?/g, '\n');
  const line = (s) => md(s).replace(/\n/g, ' ');
  const block = (text) =>
    md(text)
      .split('\n')
      .map((s) => '> ' + s)
      .join('\n');
  function frontmatter(b) {
    // JSON string literals and flow lists are valid YAML. Escape Unicode line
    // breaks as well, so a title containing "---" cannot add metadata fields.
    const yaml = (value) =>
      JSON.stringify(value).replace(
        /[\u007f-\u009f\u2028\u2029]/gu,
        (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
      );
    const updated = new Date(b.updated);
    const fields = {
      title: b.title,
      author: b.author || '',
      category: b.category || '',
      status: states[b.status],
      rating: b.rating || 0,
      tags: b.tags || [],
      collections: b.collections || [],
      finished: b.finishedAt || null,
      updated: Number.isFinite(+updated) ? updated.toISOString() : null,
    };
    if (b.paused) fields.paused = true;
    return ['---', ...Object.entries(fields).map(([k, v]) => k + ': ' + yaml(v)), '---', ''];
  }
  function collection(books, name) {
    const rows = books.filter((b) => b.collections?.includes(name));
    const out = ['# ' + line(name), '', rows.length + ' 本', ''];
    for (const b of rows) {
      out.push(
        '## 《' + line(b.title) + '》',
        '',
        [line(b.author), line(b.category), b.paused ? '暂缓读' : states[b.status]]
          .filter(Boolean)
          .join(' · '),
        '',
      );
      if (b.reason) out.push(block(b.reason), '');
    }
    return out.join('\n');
  }
  function notebook(books, single = false) {
    const out = single ? frontmatter(books[0]) : ['# 页间 · 阅读手记', ''];
    for (const b of books) {
      out.push(
        (single ? '#' : '##') + ' 《' + line(b.title) + '》',
        '',
        [
          line(b.author),
          line(b.category),
          b.paused ? '暂缓读' : states[b.status],
          b.rating ? b.rating + ' 星' : '',
          b.favorite ? '已收藏' : '',
          ...(b.tags || []).map(line),
          ...(b.collections || []).map(line),
        ]
          .filter(Boolean)
          .join(' · '),
        '',
      );
      if (b.source || b.reason)
        out.push(
          '### 推荐理由' + (b.source ? ' · ' + line(b.source) : ''),
          '',
          block(b.reason),
          '',
        );
      if (b.plan)
        out.push(
          '计划于 ' + b.plan.start + ' 至 ' + b.plan.end + ' 阅读。',
          block(b.plan.goal),
          '',
        );
      if (b.notes) out.push('### 笔记', '', block(b.notes), '');
      if (b.review) out.push('### 书评', '', block(b.review), '');
      if (b.quotes?.length) {
        out.push('### 金句', '');
        for (const q of b.quotes) {
          out.push(block(q.text) + (q.location ? '\n> \n> ' + line(q.location) : ''), '');
          if (q.note) out.push('**我的批注**', '', block(q.note), '');
        }
      }
      const rounds = [...(b.priorReads || []), b.finishedAt];
      const sessions = R.sessionList(b);
      rounds.forEach((at, i) => {
        const records = sessions.filter((s) => s.round === i + 1);
        if (!records.length && !at && i === rounds.length - 1 && b.status !== 2) return;
        out.push('### 第 ' + (i + 1) + ' 次阅读', '');
        if (at || i < rounds.length - 1 || b.status === 2)
          out.push(at ? '读完于 ' + stamp(at) : '已读，日期未记', '');
        for (const s of records) {
          out.push(
            '- ' +
              [
                s.day,
                R.positionText(s, i === rounds.length - 1 ? b.totalPages : 0),
                s.seconds ? R.clock(s.seconds) : '',
              ]
                .filter(Boolean)
                .join(' · '),
          );
          if (s.note) out.push(block(s.note).replace(/^/gm, '  '));
        }
        out.push('');
      });
      if (!single) out.push('---', '');
    }
    return out.join('\n');
  }
  const cleanICS = (s) =>
    String(s || '')
      .replaceAll('\\', '\\\\')
      .replace(/\r\n?|\n/g, '\\n')
      .replace(/[;,]/g, '\\$&')
      .replace(/[\u0000-\u001f\u007f]/g, '');
  function fold(line) {
    const enc = new TextEncoder();
    let bytes = 0,
      out = '';
    for (const c of line) {
      const n = enc.encode(c).length;
      if (bytes + n > 75) {
        out += '\r\n ';
        bytes = 1;
      }
      out += c;
      bytes += n;
    }
    return out;
  }
  function calendar(books, now = new Date()) {
    const stamp = now.toISOString().slice(0, 19).replace(/[-:]/g, '') + 'Z';
    const rows = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'CALSCALE:GREGORIAN',
      'PRODID:-//Yejian//Reading plan//ZH',
    ];
    for (const { id, title, plan } of books) {
      if (!plan) continue;
      const last = new Date(plan.end + 'T00:00:00Z');
      last.setUTCDate(last.getUTCDate() + 1);
      if (!R.validDate(plan.start) || !R.validDate(plan.end) || last.getUTCFullYear() > 9999)
        throw Error('请先检查计划的起止日期');
      rows.push(
        'BEGIN:VEVENT',
        'UID:reading-' + id + '@yejian.local',
        'DTSTAMP:' + stamp,
        'DTSTART;VALUE=DATE:' + plan.start.replaceAll('-', ''),
        'DTEND;VALUE=DATE:' + last.toISOString().slice(0, 10).replaceAll('-', ''),
        'SUMMARY:阅读《' + cleanICS(title) + '》',
        'DESCRIPTION:' + cleanICS(plan.goal),
        'TRANSP:TRANSPARENT',
        'END:VEVENT',
      );
    }
    return [...rows, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
  }
  // Accept a pasted table or one title per line, including common Chinese book-list punctuation.
  function splitTable(text, separator) {
    if (!separator) return text.split('\n').map((s) => [s]);
    const rows = [];
    let row = [],
      q = false,
      value = '';
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"' && (q || !value)) {
        if (q && text[i + 1] === '"') {
          value += '"';
          i++;
        } else q = !q;
      } else if (!q && (c === separator || c === '\n')) {
        row.push(value);
        value = '';
        if (c === '\n') {
          rows.push(row);
          row = [];
        }
      } else value += c;
    }
    if (q) throw Error('表格中的双引号没有配对');
    if (row.length || value) rows.push([...row, value]);
    return rows;
  }
  function parseList(input, books, target, norm) {
    const text = input
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .trim();
    if (!text) return [];
    const firstLine = text.split('\n', 1)[0];
    const csvFile = /^(?:"?书名"?[,]|\s*"?title"?,|".+?",")/i.test(firstLine);
    const sep = csvFile ? ',' : text.includes('\t') ? '\t' : text.includes('|') ? '|' : '';
    const raw = splitTable(text, sep);
    if (raw.length > 2001) throw Error('请分批添加，每次最多 2000 行');
    const byTitle = new Map(books.map((b) => [norm(b.title), b]));
    const seen = new Set(),
      rows = [];
    for (const parts of raw) {
      let [title, author = '', category = ''] = parts.map((s) => s.trim());
      if (!title || (/^(书名|title)$/i.test(title) && !rows.length)) continue;
      if (parts.length === 1) {
        title = title.replace(/^([-*•]|\d+[.、)])\s+/, '');
        const pair = title.match(/^《(.+?)》\s*(?:[—\-－·:：]+\s*)?([^《]*)$/);
        if (pair) {
          title = pair[1];
          author = pair[2];
        } else if (title.includes('——')) [title, author = ''] = title.split('——');
      }
      title = title
        .trim()
        .replace(/^《(.+)》$/, '$1')
        .trim();
      author = author.trim();
      const k = norm(title),
        old = byTitle.get(k);
      let reason = '';
      if (!k || title.length > 180 || author.length > 150 || category.length > 40)
        reason = '书名、作者或分类长度有误';
      else if (seen.has(k)) reason = '本次重复';
      else if (old?.[target]) reason = target === 'shelf' ? '已在书架' : '已在推荐';
      if (!reason) seen.add(k);
      if (rows.length >= 2000) throw Error('请分批添加，每次最多 2000 行');
      rows.push({ title, author, category: category || '未分类', old, reason });
    }
    return rows;
  }
  function addList(rows, books, target, uid, now = Date.now()) {
    const fresh = [],
      modify = new Set();
    for (const { old, reason, title, author, category } of rows) {
      if (reason) continue;
      if (old) {
        modify.add(old.id);
        continue;
      }
      fresh.push({
        id: uid(),
        title,
        author,
        category,
        status: 0,
        shelf: target === 'shelf',
        rec: target === 'rec',
        reason: '',
        source: '',
        notes: '',
        cover: null,
        plan: null,
        sample: false,
        added: now,
        updated: now,
      });
    }
    const next = books.map((b) =>
      modify.has(b.id)
        ? { ...b, [target]: true, updated: now, added: target === 'shelf' ? now : b.added }
        : b,
    );
    return [...fresh, ...next];
  }
  function bookNote(b) {
    return notebook([b], true).replace(/^### /gm, '## ');
  }
  return { csv, notebook, bookNote, collection, calendar, parseList, addList };
})();
if (typeof module !== 'undefined') module.exports = ReadingFiles;
