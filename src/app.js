'use strict';
(function () {
  const {
    migrate,
    validate,
    restore,
    shift,
    localDay,
    norm,
    categoriesOf,
    planFor,
    filterBooks,
    restorePicks,
    shelveBooks,
    readRecords,
    completionPatch,
  } = createLibrary(catalog);
  const $ = (q) => document.querySelector(q),
    $$ = (q) => [...document.querySelectorAll(q)];
  const paths = {
    trail: 'M4 19V9M10 19V5M16 19v-7M22 19V2M2 22h20',
    quote: 'M10 6H4v8h5c0 3-1 4-4 5M20 6h-6v8h5c0 3-1 4-4 5',
    calendar: 'M3 5h18v16H3zM7 3v4M17 3v4M3 10h18M7 14h3M14 14h3M7 17h3',
    library: 'M4 4v16M8 4v16M12 4v16M16 5l4 14',
    star: 'M12 3l2.9 5.9 6.6 1-4.8 4.6 1.2 6.5-5.9-3.1L6.1 21l1.2-6.5-4.8-4.6 6.6-1z',
    data: 'M3 6C3 1 21 1 21 6S3 11 3 6ZM3 6v12c0 5 18 5 18 0V6M3 12c0 5 18 5 18 0',
    plus: 'M12 4v16M4 12h16',
    search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6',
    grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    list: 'M4 5h1M4 12h1M4 19h1M9 5h12M9 12h12M9 19h12',
    right: 'M9 5l7 7-7 7',
    down: 'M6 9l6 6 6-6',
    more: 'M4 12h.1M12 12h.1M20 12h.1',
    s0: 'M6 4Q6 3 7 3h10q1 0 1 1v17l-6-4-6 4Z',
    s1: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
    s2: 'M4 12l5 5L20 6',
    close: 'M6 6l12 12M18 6 6 18',
    edit: 'M14 6l4 4M4 16l13-13a1 1 0 0 1 1.5 0L21 5.5a1 1 0 0 1 0 1.5L8 20l-5 1z',
    trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
    export: 'M12 3v12M7 10l5 5 5-5M4 15v6h16v-6',
    import: 'M12 15V3M7 8l5-5 5 5M4 15v6h16v-6',
    photo: 'M3 4h18v16H3zM3 17l5-5 4 4 3-4 6 6M16 9a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  };
  function icon(k, w = 19) {
    return (
      '<svg aria-hidden="true" width="' +
      w +
      '" height="' +
      w +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' +
      (k === 'more' ? 3.4 : 1.85) +
      '" stroke-linecap="round" stroke-linejoin="round"><path d="' +
      paths[k] +
      '"/></svg>'
    );
  }
  $$('[data-icon]').forEach((b) => b.insertAdjacentHTML('afterbegin', icon(b.dataset.icon)));
  $$('.sort').forEach((el) => el.insertAdjacentHTML('beforeend', icon('down', 16)));
  const states = ['想读', '在读', '已读'],
    key = 'yejian.books.v2',
    dialog = $('dialog'),
    menu = $('#menu'),
    query = $('#query'),
    sort = $('#sort');
  const esc = (s) =>
    String(s ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');

  // Browser storage and record changes
  let books = [],
    view = 'grid',
    page = 'all',
    filter = -1,
    timer,
    locked = false;
  const uid = () =>
    crypto.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
  const categoryFilter = $('#cat'),
    legacyKey = 'yejian.books.v1';
  const collectionName = undefined;
  const desktop = window.yejianDesktop || null;
  let saved,
    extras = { goals: {}, bin: [] };
  function decodeLibrary(raw, allowLegacyArray = false) {
    const data = JSON.parse(raw);
    if (!allowLegacyArray && Array.isArray(data)) throw Error('请选择完整备份');
    const source = Array.isArray(data)
      ? { version: 2, books: data, collection: localStorage.getItem(key + '.collection') }
      : data;
    return Reading.unpack(source, restore, validate, collectionName);
  }
  try {
    saved = desktop ? desktop.Read() || null : localStorage.getItem(key);
    if (saved === null) {
      const old = desktop ? null : localStorage.getItem(legacyKey);
      books = migrate(old ? JSON.parse(old) : []);
    } else {
      const loaded = decodeLibrary(saved, true);
      books = loaded.books;
      extras = { goals: loaded.goals, bin: loaded.bin };
    }
    if (localStorage.getItem(key + '.view') === 'list') view = 'list';
  } catch {
    locked = true;
    books = [];
  }
  function packData(next = books, settings = extras) {
    return Reading.pack(next, settings, collectionName);
  }
  function commit(next, settings = extras, replacing = false) {
    try {
      if (
        (locked && !(desktop && replacing && typeof saved === 'string')) ||
        (!desktop && localStorage.getItem(key) !== saved)
      ) {
        alert('书单已在其他页面更新或无法读取，请重新打开后再操作。');
        return false;
      }
      const json = JSON.stringify(packData(next, settings));
      if (desktop) {
        const result = desktop.Write(saved || '', json, replacing);
        if (result !== 'ok') {
          alert(result);
          return false;
        }
      } else localStorage.setItem(key, json);
      if (replacing) {
        locked = false;
        reader.forgetDrafts();
      }
      saved = json;
      books = next;
      extras = settings;
      const welcome = $('#welcome');
      if (welcome) welcome.hidden = true;
      return true;
    } catch {
      alert(
        desktop
          ? '未能写入本机数据文件。请检查磁盘空间和文件权限。'
          : '保存失败。请检查浏览器是否允许本地存储，或导出备份后减少上传的封面数量。',
      );
      return false;
    }
  }
  function openBackup(raw, back) {
    const incoming = decodeLibrary(raw);
    const next = incoming.books;
    const msg =
      '备份中有 ' +
      next.filter((b) => b.shelf).length +
      ' 本藏书、' +
      next.filter((b) => b.rec).length +
      ' 本推荐、' +
      next.filter((b) => b.plan).length +
      ' 项计划和 ' +
      next.reduce((n, b) => n + (b.sessions?.length || 0), 0) +
      ' 次阅读记录。确认后将替换当前书单、目标和回收站。' +
      (desktop ? '操作前会自动备份当前书单。' : '请先备份现有数据。');
    confirmAction('恢复备份', msg, '确认替换', () => {
      if (saveSet(next, '备份已恢复', !locked, { goals: incoming.goals, bin: incoming.bin }, true))
        go('all');
    });
    if (back) $('#cancel').onclick = back;
  }

  page = books.some((b) => b.shelf) ? 'all' : 'rec';
  const find = (id) => books.find((b) => b.id === id);
  function saveSet(next, msg, undoable = false, settings = extras, replacing = false) {
    const prev = { books, extras };
    if (!commit(next, settings, replacing)) return false;
    dialog.close();
    render();
    toast(msg, undoable ? prev : null);
    return true;
  }
  function update(b, patch, msg, undo = false) {
    return saveSet(
      books.map((o) => (o.id === b.id ? { ...b, ...patch, updated: Date.now() } : o)),
      msg,
      undo,
    );
  }
  function shelfAction(b) {
    return b.shelf
      ? btn('locate', b.id, icon('s2', 15) + '已在书架' + icon('right', 14), 'mini locate')
      : btn('join', b.id, icon('plus', 15) + '加入书架', 'mini');
  }

  function showOnShelf(book) {
    if (!book?.shelf) return;
    dialog.close();
    go('all');
    const tile = $$('#books .art').find((el) => el.dataset.id === book.id);
    if (!tile) return;
    tile.focus({ preventScroll: true });
    tile.scrollIntoView({ block: 'center' });
    tile.closest('article').classList.add('located');
  }

  function shelfOnlyButton(form, selection) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'plain shelfOnly';
    button.textContent = '仅加入书架';
    form.querySelector('.foot').classList.add('planFoot');
    form.querySelector('#ok').before(button);
    button.onclick = () => {
      const { next, added } = shelveBooks(books, selection());
      if (!added.length) return;
      const msg =
        added.length === 1
          ? '《' + added[0].title + '》已加入书架'
          : '已加入书架 ' + added.length + ' 本';
      if (saveSet(next, msg, true)) showOnShelf(added[0]);
    };
    return button;
  }

  // Individual additions keep the selection and date fields open for further planning.
  function addShelfChoices(form, rows, candidates) {
    const items = rows.map((row, index) => {
      const book = candidates[index];
      const checkbox = row.querySelector('input');
      const group = document.createElement('div');
      group.className = 'planPick';
      const action = document.createElement('button');
      action.type = 'button';
      row.before(group);
      group.append(row, action);
      return { book, checkbox, action };
    });
    const selected = () => items.filter((item) => item.checkbox.checked).map((item) => item.book);
    const bulk = shelfOnlyButton(form, selected);
    const live = document.createElement('p');
    live.setAttribute('role', 'status');
    live.className = 'shelfMessage';
    bulk.parentElement.before(live);
    function refresh() {
      for (const { book, action } of items) {
        const onShelf = !!find(book.id)?.shelf;
        if (action.dataset.onShelf === String(onShelf)) continue;
        action.dataset.onShelf = String(onShelf);
        action.disabled = onShelf;
        action.className = onShelf ? 'joined' : 'mini';
        action.innerHTML = onShelf ? icon('s2', 14) + '已在书架' : icon('plus', 14) + '加入书架';
        action.setAttribute(
          'aria-label',
          (onShelf ? '已在书架' : '加入书架') + '《' + book.title + '》',
        );
      }
      bulk.disabled = !selected().some((book) => !find(book.id)?.shelf);
    }
    for (const { book, action } of items) {
      action.onclick = () => {
        const { next, added } = shelveBooks(books, [book]);
        if (!added.length || !commit(next)) return;
        render();
        live.textContent = '《' + book.title + '》已加入书架';
        form.querySelector('#cancel').textContent = '完成';
        form.dispatchEvent(new Event('input'));
      };
    }
    form.addEventListener('input', refresh);
    form.addEventListener('change', refresh);
    refresh();
    return refresh;
  }

  function join(b) {
    if (!b.shelf)
      update(b, { shelf: true, added: Date.now() }, '《' + b.title + '》已加入书架', true);
  }
  function drop(b, from) {
    const shelf = from === 'all',
      plan = from === 'plan',
      label = plan ? '移出计划' : shelf ? '移出书架' : '移除推荐';
    const note = plan
      ? '书籍和阅读记录仍会留在书架。'
      : shelf
        ? (b.plan ? '同时移出阅读计划。' : '') +
          (b.rec ? '推荐和所有阅读记录会保留。' : '这本书和所有阅读记录将移到回收站。')
        : b.shelf
          ? '书架上的书和所有阅读记录会保留。'
          : '这条推荐和所有阅读记录将移到回收站。';
    confirmAction(label, '《' + b.title + '》' + note, label, () => {
      if (plan) update(b, { plan: null }, '已移出计划', true);
      else if (shelf && b.rec) update(b, { shelf: false, plan: null }, '已移出书架', true);
      else if (!shelf && b.shelf) update(b, { rec: false }, '已移除推荐', true);
      else reader.archive(b);
    });
  }
  window.addEventListener('storage', (e) => {
    if (!desktop && (e.key === key || e.key === null) && !dialog.open) location.reload();
  });
  function toast(msg, undo) {
    clearTimeout(timer);
    const el = $('#toast');
    el.hidden = false;
    el.textContent = msg;
    if (undo) {
      const after = saved;
      el.insertAdjacentHTML('beforeend', '<button>撤销</button>');
      el.querySelector('button').onclick = () => {
        if (saved === after && commit(undo.books, undo.extras)) {
          render();
          toast('已撤销');
        } else toast('书单已经更新');
      };
    }
    timer = setTimeout(() => (el.hidden = true), undo ? 6500 : 2600);
  }
  function cover(b) {
    const n = typeof b.cover === 'number' ? b.cover % 12 : b.cover;
    if (typeof n === 'number')
      return (
        '<span class="cover sheet ' +
        (b.cover >= 12 ? 'special' : '') +
        '" style="background-position:' +
        ((n % 4) * 33.06 + 0.42) +
        '% ' +
        (Math.floor(n / 4) * 49.5 + 0.5) +
        '%"></span>'
      );
    if (n) return '<span class="cover" style="background-image:url(' + n + ')"></span>';
    const tone = ['#406854', '#ab5037', '#446484', '#786286', '#94672b', '#305862'][
      [...b.title].reduce((n, c) => n + c.codePointAt(0), 0) % 6
    ];
    return (
      '<span class="cover typographic" style="background-color:' +
      tone +
      '"><strong>' +
      esc([...b.title].slice(0, 16).join('')) +
      '</strong><small>' +
      esc([...b.author].slice(0, 9).join('')) +
      '</small></span>'
    );
  }
  function statusBox(b) {
    return (
      '<label class="status s' +
      b.status +
      '">' +
      icon('s' + b.status, 15) +
      '<select data-state="' +
      b.id +
      '" aria-label="' +
      esc(b.title) +
      '的阅读状态">' +
      states
        .map(
          (s, i) =>
            '<option value="' +
            i +
            '" ' +
            (b.status === i ? 'selected' : '') +
            '>' +
            s +
            '</option>',
        )
        .join('') +
      '</select>' +
      icon('down', 14) +
      '</label>'
    );
  }

  function modal(title, content) {
    dialog.innerHTML =
      '<div class="mhead"><h2 id="modalTitle">' +
      title +
      '</h2><button type="button" class="icon" aria-label="关闭" id="close">' +
      icon('close', 21) +
      '</button></div><div class="inner">' +
      content +
      '</div>';
    $('#close').onclick = () => dialog.close();
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }
  function foot(ok, danger = false) {
    return (
      '<div class="foot"><button type="button" class="plain" id="cancel">取消</button><button id="ok" class="' +
      (danger ? 'danger' : 'primary') +
      '">' +
      ok +
      '</button></div>'
    );
  }
  function confirmAction(title, msg, label, action) {
    modal(title, '<p style="overflow-wrap:anywhere">' + esc(msg) + '</p>' + foot(label, true));
    $('#cancel').onclick = () => dialog.close();
    $('#ok').onclick = action;
  }

  // Book cards, filters, forms and navigation
  async function compress(file) {
    const image = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = 300;
    canvas.height = 450;
    const c = canvas.getContext('2d'),
      scale = Math.max(300 / image.width, 450 / image.height);
    c.fillStyle = '#fff';
    c.fillRect(0, 0, 300, 450);
    c.drawImage(
      image,
      (300 - image.width * scale) / 2,
      (450 - image.height * scale) / 2,
      image.width * scale,
      image.height * scale,
    );
    image.close();
    return canvas.toDataURL('image/webp', 0.78);
  }

  const titles = { all: '我的书架', rec: '好书推荐', plan: '阅读计划', trail: '阅读足迹' };
  const btn = (action, id, txt, cls = 'plain') =>
    '<button data-do="' +
    action +
    '" data-id="' +
    id +
    '" class="' +
    cls +
    '">' +
    txt +
    '</button>';
  function card(b) {
    const rec = page === 'rec',
      plan = page === 'plan',
      t = esc(b.title),
      id = b.id;
    const open = ' data-do="detail" data-id="' + id + '"';
    const more =
      '<button class="icon more" data-more="' +
      id +
      '" aria-label="管理《' +
      t +
      '》" title="更多操作">' +
      icon('more', 20) +
      '</button>';
    const tag = '<span class="tag">' + esc(b.category) + '</span>';
    const content = rec
      ? '<button class="reason"' + open + '>' + esc(b.reason || '点击填写推荐理由') + '</button>'
      : plan
        ? '<p class="dates">' +
          b.plan.start +
          ' 至 ' +
          b.plan.end +
          '</p><p class="goal">' +
          esc(b.plan.goal) +
          '</p>'
        : view === 'list'
          ? '<button class="reason"' + open + '>' + esc(b.notes || b.reason) + '</button>'
          : '';
    return (
      '<article class="book"><button class="art"' +
      open +
      ' aria-label="查看《' +
      t +
      '》">' +
      cover(b) +
      '</button><div class="meta"><div class="booktop"><button class="name ellipsis" title="' +
      t +
      '"' +
      open +
      '>' +
      t +
      '</button>' +
      (rec || plan ? more : '') +
      '</div><p class="author ellipsis" title="' +
      esc(b.author) +
      '">' +
      esc(b.author || '作者未填') +
      '</p>' +
      content +
      reader.card(b) +
      recordSummary(b) +
      '</div><div class="sides">' +
      (rec
        ? tag +
          (b.shelf
            ? btn('detail', id, icon('s2', 15) + '已在书架', 'joined')
            : btn('join', id, icon('plus', 15) + '加入书架', 'mini'))
        : plan
          ? statusBox(b) + shelfAction(b) + btn('schedule', id, '编辑计划', 'link')
          : statusBox(b) + more) +
      '</div></article>'
    );
  }
  function render() {
    menu.hidden = true;
    const rec = page === 'rec',
      plan = page === 'plan',
      set = books.filter((b) => (rec ? b.rec : plan ? b.plan : b.shelf));
    const cats = categoriesOf(set),
      oldCat = categoryFilter.value;
    categoryFilter.innerHTML =
      '<option value="">全部分类</option>' +
      cats.map((v) => '<option>' + esc(v) + '</option>').join('');
    categoryFilter.value = cats.includes(oldCat) ? oldCat : '';
    $('#heading').textContent = titles[page];
    $('#add').innerHTML = icon('plus') + (rec ? '添加推荐' : plan ? '制定计划' : '添加书籍');
    $$('nav button').forEach((b) => {
      b.classList.toggle('active', b.dataset.page === page);
      b.setAttribute('aria-pressed', b.dataset.page === page);
    });
    $$('[data-view]').forEach((b) => {
      b.classList.toggle('active', b.dataset.view === view);
      b.setAttribute('aria-pressed', b.dataset.view === view);
    });
    if (reader.openTrail()) return;
    const byState = states.map((s, i) => [set.filter((b) => b.status === i).length, s]);
    const counts = rec
      ? [
          [set.length, '本推荐'],
          [cats.length, '个分类'],
          [set.filter((b) => b.shelf).length, '已加入'],
        ]
      : [[set.length, plan ? '本计划' : '本藏书'], ...byState];
    $('.stats').innerHTML = counts
      .map(([n, s]) => '<span><b>' + n + '</b>' + s + '</span>')
      .join('');
    $('#starter').innerHTML = plan
      ? '<section class="starter"><div><h3>慢读计划 · 四本书</h3><p>时间简史 · 悉达多 · 纳瓦尔宝典 · 金钱心理学</p></div>' +
        btn('template', '', '查看安排') +
        '</section>'
      : '';
    const labels = rec ? ['全部', '未加入', '已加入'] : ['全部', ...states];
    $('.tabs').innerHTML = labels
      .map(
        (s, i) =>
          '<button data-filter="' +
          (i - 1) +
          '" aria-pressed="' +
          (i - 1 === filter) +
          '" class="' +
          (i - 1 === filter ? 'active' : '') +
          '">' +
          s +
          '</button>',
      )
      .join('');
    $('.tabs').setAttribute('aria-label', rec ? '加入状态筛选' : '阅读状态筛选');
    sort.parentElement.hidden = plan;
    const list = filterBooks(reader.select(set), {
      page,
      filter,
      category: categoryFilter.value,
      query: query.value,
      order: sort.value,
    });
    reader.decorate(set, list);
    const grid = $('#books');
    grid.className = view + (rec || plan ? ' recs' : '') + (plan ? ' plans' : '');
    grid.innerHTML =
      list.map(card).join('') ||
      '<div class="empty">' +
        icon(plan ? 'calendar' : rec ? 'star' : 's1', 36) +
        '<p>' +
        (set.length
          ? '没有符合条件的书'
          : plan
            ? '先挑一本喜欢的书，给它留一段时间。'
            : rec
              ? '还没有推荐书籍'
              : '书架还空着，去推荐区挑一本吧。') +
        '</p>' +
        btn(
          set.length ? 'reset' : plan ? 'schedule' : rec ? 'new' : 'discover',
          '',
          set.length ? '清除筛选' : plan ? '制定计划' : rec ? '添加推荐' : '浏览好书推荐',
        ) +
        '</div>';
    $('footer').textContent = locked
      ? '读取书单失败，请检查浏览器存储权限。'
      : '显示 ' + list.length + (desktop ? ' 本 · 数据保存在本机' : ' 本 · 数据保存在当前浏览器');
  }
  function go(p) {
    page = p;
    reader.reset(p);
    filter = -1;
    query.value = '';
    categoryFilter.value = '';
    sort.value = 'new';
    render();
  }
  $$('[data-page]').forEach((b) => (b.onclick = () => go(b.dataset.page)));
  $$('[data-view]').forEach(
    (b) =>
      (b.onclick = () => {
        view = b.dataset.view;
        try {
          localStorage.setItem(key + '.view', view);
        } catch {}
        render();
      }),
  );
  $('.tabs').onclick = (e) => {
    if (e.target.dataset.filter) {
      filter = +e.target.dataset.filter;
      render();
    }
  };
  query.oninput = render;
  categoryFilter.onchange = sort.onchange = render;
  $('#add').onclick = () =>
    page === 'trail' ? reader.choose() : page === 'plan' ? schedule() : edit();
  document.addEventListener('change', (e) => {
    const id = e.target.dataset.state;
    if (!id) return;
    const prev = find(id),
      status = +e.target.value,
      b = { ...prev, status, updated: Date.now() };
    if (!commit(books.map((o) => (o.id === id ? b : o)))) {
      e.target.value = prev.status;
      return;
    }
    render();
    if (dialog.open) detail(b);
    else toast('已标为「' + states[status] + '」');
  });
  function finishText(value) {
    return value.replace('T', ' ').replaceAll('-', '.');
  }
  function recordSummary(b) {
    if (!b.shelf || page !== 'all') return '';
    const count = b.quotes?.length || 0;
    const date = b.finishedAt
      ? btn(
          'finished',
          b.id,
          icon('calendar', 14) + finishText(b.finishedAt.slice(0, 10)),
          'readDate',
        )
      : b.status === 2
        ? btn('finished', b.id, icon('calendar', 14) + '补记读完时间', 'readDate')
        : '';
    const words = [b.review ? '书评' : '', count ? count + ' 条金句' : '']
      .filter(Boolean)
      .join(' · ');
    const link = words ? btn('detail', b.id, icon('s1', 14) + words, 'readWords') : '';
    return date || link ? '<div class="recordSummary">' + date + link + '</div>' : '';
  }
  function journalPanel(b) {
    const list = b.quotes || [];
    const when = b.finishedAt
      ? '<time datetime="' + esc(b.finishedAt) + '">' + finishText(b.finishedAt) + '</time>'
      : '';
    const label = b.finishedAt && b.status !== 2 ? '上次读完' : '读完时间';
    const review = b.review ? '<div class="reviewCopy">' + esc(b.review) + '</div>' : '';
    const quotes = list
      .map(
        (q, i) =>
          '<figure class="excerpt"><blockquote>' +
          esc(q.text) +
          '</blockquote><figcaption><span>' +
          esc(q.location) +
          '</span>' +
          reader.button(
            'quoteCard',
            b,
            reader.mark('photo', 15) + '制卡',
            'textBtn quotePoster',
            i,
          ) +
          '<button class="journalLink" type="button" data-book="' +
          b.id +
          '" data-quote-index="' +
          i +
          '" aria-label="编辑第 ' +
          (i + 1) +
          ' 条金句">' +
          icon('edit', 15) +
          '编辑</button></figcaption></figure>',
      )
      .join('');
    return (
      '<section class="journal" aria-label="阅读记录">' +
      '<div class="journalSection" id="finishedSection"><div class="journalHead"><h3>' +
      icon('calendar', 17) +
      label +
      '</h3>' +
      when +
      btn('finished', b.id, b.finishedAt ? '修改时间' : '记录时间', 'journalLink') +
      '</div></div>' +
      '<div class="journalSection" id="reviewSection"><div class="journalHead"><h3>' +
      icon('edit', 17) +
      '我的书评</h3>' +
      btn('review', b.id, b.review ? '编辑书评' : '写书评', 'journalLink') +
      '</div>' +
      review +
      '</div>' +
      '<div class="journalSection" id="quoteSection"><div class="journalHead"><h3>' +
      icon('quote', 18) +
      '金句摘录' +
      (list.length ? '<small>' + list.length + ' 条</small>' : '') +
      '</h3>' +
      btn('quote', b.id, icon('plus', 15) + '摘录金句', 'journalLink') +
      '</div>' +
      quotes +
      '</div></section>'
    );
  }
  function finishFields(b) {
    const [day, clock = ''] = (b.finishedAt || '').split('T');
    return (
      '<div class="finishedFields"><label class="group">读完日期<input class="field" id="finishDay" type="date" min="0001-01-01" max="9999-12-31" value="' +
      esc(day) +
      '"></label>' +
      '<label class="group">具体时间 <span class="optional">选填</span><input class="field" id="finishClock" type="time" step="60" value="' +
      esc(clock) +
      '"></label></div>'
    );
  }
  function readFinishFields() {
    const day = $('#finishDay'),
      clock = $('#finishClock');
    day.setCustomValidity('');
    if (!day.value && clock.value) day.setCustomValidity('请先选择读完日期。');
    if (!day.reportValidity() || !clock.reportValidity()) return null;
    return day.value + (clock.value ? 'T' + clock.value : '');
  }
  function resetFinishError() {
    $('#finishDay').oninput = $('#finishClock').oninput = () =>
      $('#finishDay').setCustomValidity('');
  }
  function setupBookDate(form, b, shelf) {
    if (!shelf) return;
    form.querySelector('.statuses').parentElement.insertAdjacentHTML('afterend', finishFields(b));
    const group = form.querySelector('.finishedFields');
    function showFields() {
      const active = form.elements.progress.value === '2';
      group.hidden = !active;
      for (const input of group.querySelectorAll('input')) input.disabled = !active;
    }
    for (const input of form.querySelectorAll('[name=progress]')) input.onchange = showFields;
    resetFinishError();
    showFields();
  }
  function saveJournal(b, patch, section, message, index, draftIndex) {
    const changed = { ...b, ...patch, updated: Date.now() };
    if (!commit(books.map((old) => (old.id === b.id ? changed : old)))) return;
    if (section !== 'finished') reader.completedDraft(b, section, draftIndex);
    render();
    detail(changed);
    const area = $('#' + section + 'Section');
    const target = index == null ? area : area.querySelectorAll('.excerpt')[index] || area;
    const note = document.createElement('span');
    note.setAttribute('role', 'status');
    note.className = 'recordSaved';
    note.textContent = message;
    target.prepend(note);
    setTimeout(() => note.remove(), 2700);
    const action = target.querySelector('button');
    if (action) action.focus({ preventScroll: true });
    if (target.getBoundingClientRect().bottom > dialog.getBoundingClientRect().bottom)
      target.scrollIntoView({ block: 'start' });
  }
  function journalEditor(b, kind, index) {
    const quotes = b.quotes || [];
    const quote = kind === 'quote' && index != null ? quotes[index] : null;
    const date = kind === 'finished',
      review = kind === 'review';
    const title = date
      ? '读完时间'
      : review
        ? b.review
          ? '编辑书评'
          : '写书评'
        : quote
          ? '编辑金句'
          : '摘录金句';
    let fields,
      remove = '';
    if (date) {
      fields =
        finishFields(b) +
        '<p class="muted">' +
        (!b.shelf
          ? '保存后会加入书架并标为「已读」。'
          : b.status !== 2
            ? '保存后会标为「已读」。'
            : '只记得哪一天，可以留空具体时间。') +
        '</p>';
      if (b.finishedAt) remove = '清除时间';
    } else if (review) {
      fields =
        '<label class="group">我的书评<textarea class="field journalText" rows="8" id="entryText" required placeholder="读完后，什么想法留了下来？">' +
        esc(b.review) +
        '</textarea></label>';
      if (b.review) remove = '删除书评';
    } else {
      fields =
        '<label class="group">金句原文<textarea class="field journalText" rows="5" id="entryText" required placeholder="摘录一段想再读的话">' +
        esc(quote?.text) +
        '</textarea></label>' +
        '<label class="group">页码或章节 <span class="optional">选填</span><input class="field" id="entryLocation" placeholder="如 第 37 页 · 第二章" value="' +
        esc(quote?.location) +
        '"></label>';
      if (quote) remove = '删除金句';
    }
    const saveLabel = date ? '保存时间' : review ? '保存书评' : '保存金句';
    const removeButton = remove
      ? '<button class="deleteEntry red" type="button" id="removeEntry">' + remove + '</button>'
      : '';
    modal(
      title,
      '<form id="journalEditor"><p class="entryBook">' +
        icon('s1', 17) +
        '<strong>' +
        esc(b.title) +
        '</strong></p>' +
        fields +
        '<div class="foot">' +
        removeButton +
        '<button type="button" class="plain" id="cancel">取消</button><button class="primary" type="submit">' +
        saveLabel +
        '</button></div></form>',
    );
    const form = $('#journalEditor');
    reader.attachDraft(form, b, kind, index);
    const back = () => detail(b);
    $('#cancel').onclick = back;
    if (date) {
      $('#finishDay').required = true;
      resetFinishError();
      $('#finishDay').focus();
    } else {
      const field = $('#entryText');
      field.oninput = () => field.setCustomValidity('');
      field.focus();
    }
    if (remove)
      $('#removeEntry').onclick = () => {
        const question = date
          ? '仅清除《' + b.title + '》的读完时间，保留阅读状态。'
          : review
            ? '删除《' + b.title + '》的书评？'
            : '删除《' + b.title + '》的这条金句？';
        confirmAction(remove, question, remove, () => {
          const patch = date
            ? { finishedAt: '' }
            : review
              ? { review: '' }
              : { quotes: quotes.filter((q, i) => i !== index) };
          saveJournal(
            b,
            patch,
            kind,
            date ? '已清除时间' : review ? '已删除书评' : '已删除金句',
            undefined,
            index,
          );
        });
        $('#cancel').onclick = back;
      };
    form.onsubmit = (e) => {
      e.preventDefault();
      if (date) {
        const value = readFinishFields();
        if (value)
          saveJournal(
            b,
            completionPatch(b, value),
            kind,
            b.shelf ? '已保存读完时间' : '已加入书架并标为已读',
          );
        return;
      }
      const field = $('#entryText'),
        text = field.value.trim();
      if (!text) {
        field.setCustomValidity(review ? '请写下书评。' : '请填写金句原文。');
        field.reportValidity();
        return;
      }
      if (review) {
        saveJournal(b, { review: text }, kind, '书评已保存');
        return;
      }
      const item = { text, location: $('#entryLocation').value.trim() };
      const next = quote ? quotes.map((q, i) => (i === index ? item : q)) : [item, ...quotes];
      saveJournal(b, { quotes: next }, kind, '金句已保存', index ?? 0, index);
    };
  }

  function detail(b) {
    const block = (s, v) =>
      v ? '<div class="detail"><h3>' + esc(s) + '</h3>' + esc(v) + '</div>' : '';
    modal(
      '书籍详情',
      '<div class="info">' +
        cover(b) +
        '<div><h3>' +
        esc(b.title) +
        '</h3><p class="author">' +
        esc(b.author || '作者未填') +
        '</p><div class="row wraprow"><span class="tag">' +
        esc(b.category) +
        '</span>' +
        (b.shelf ? statusBox(b) : '') +
        (page === 'plan' && b.shelf ? shelfAction(b) : '') +
        '</div></div></div>' +
        reader.detailSection(b) +
        journalPanel(b) +
        block('推荐理由' + (b.source ? ' · ' + b.source : ''), b.reason) +
        block('阅读笔记', b.notes) +
        (b.plan ? block('阅读计划', b.plan.start + ' 至 ' + b.plan.end + '\n' + b.plan.goal) : '') +
        '<div class="foot wraprow">' +
        btn('edit', b.id, '编辑') +
        btn(
          'drop',
          b.id,
          page === 'plan' && b.plan
            ? '移出计划'
            : page === 'rec' && b.rec
              ? '移除推荐'
              : b.shelf
                ? '移出书架'
                : '移除推荐',
          'plain red',
        ) +
        (b.shelf
          ? btn('schedule', b.id, b.plan ? '编辑计划' : '加入计划', 'primary')
          : btn('join', b.id, '加入书架', 'primary')) +
        '</div>',
    );
  }
  document.addEventListener('click', (e) => {
    const el = e.target.closest('button');
    menu.hidden = true;
    if (!el) return;
    const { do: action, id, more } = el.dataset;
    if (el.dataset.quoteIndex !== undefined)
      return journalEditor(find(el.dataset.book), 'quote', Number(el.dataset.quoteIndex));
    if (action) {
      const b = find(id);
      switch (action) {
        case 'finished':
        case 'review':
        case 'quote':
          return journalEditor(b, action);
        case 'locate':
          return showOnShelf(b);
        case 'join':
          return join(b);
        case 'edit':
          return edit(b);
        case 'detail':
          return detail(b);
        case 'drop':
          return drop(
            b,
            page === 'plan' && b.plan
              ? 'plan'
              : page === 'rec' && b.rec
                ? 'rec'
                : b.shelf
                  ? 'all'
                  : 'rec',
          );
        case 'schedule':
          return schedule(b);
        case 'template':
          return template();
        case 'discover':
          return go('rec');
        case 'new':
          return edit();
        case 'reset':
          return go(page);
      }
    }
    if (!more) return;
    const b = find(more);
    menu.innerHTML =
      btn('detail', more, icon('s1', 16) + '阅读记录', '') +
      reader.button('log', b, icon('edit', 16) + '记进度', '') +
      reader.button(
        'favorite',
        b,
        reader.mark('heart', 16) + (b.favorite ? '取消收藏' : '收藏这本书'),
        '',
      ) +
      reader.button('taste', b, icon('star', 16) + '评分与标签', '') +
      btn('edit', more, icon('edit', 16) + '编辑书籍', '') +
      (b.shelf
        ? btn('schedule', more, icon('calendar', 16) + (b.plan ? '编辑计划' : '加入计划'), '')
        : '') +
      btn(
        'drop',
        more,
        icon('trash', 16) +
          (page === 'rec' ? '移除推荐' : page === 'plan' ? '移出计划' : '移出书架'),
        'red',
      );
    const r = el.getBoundingClientRect();
    menu.hidden = false;
    menu.style.left =
      Math.max(6, Math.min(innerWidth - menu.offsetWidth - 6, r.right - menu.offsetWidth)) + 'px';
    menu.style.top =
      Math.max(
        6,
        Math.min(
          innerHeight - menu.offsetHeight - 6,
          r.bottom + menu.offsetHeight > innerHeight ? r.top - menu.offsetHeight : r.bottom,
        ),
      ) + 'px';
  });
  window.onscroll = window.onresize = () => (menu.hidden = true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') menu.hidden = true;
  });

  function edit(book) {
    const shelf = book ? book.shelf : page === 'all';
    const b = book || {
      title: '',
      author: '',
      status: page === 'all' && filter !== -1 ? filter : 0,
      cover: null,
      rec: page === 'rec',
      reason: '',
      source: '',
      notes: '',
    };
    let image = b.cover;
    const opts = [...new Set([...categories, ...categoriesOf(books), '未分类'])];
    modal(
      book ? '编辑书籍' : b.rec ? '添加推荐' : '添加书籍',
      '<form id="editor"><div class="formtop"><button type="button" id="upload" aria-label="上传封面"></button><input hidden id="image" type="file" accept="image/png,image/jpeg,image/webp"><div>' +
        '<label class="group">书名 *<input class="field" id="title" required maxlength="180" placeholder="输入书名" value="' +
        esc(b.title) +
        '"></label>' +
        '<label class="group">作者<input class="field" id="author" maxlength="150" placeholder="输入作者姓名" value="' +
        esc(b.author) +
        '"></label></div></div>' +
        '<button type="button" class="link muted" id="resetCover">移除封面</button>' +
        '<label class="group">分类<input id="category" class="field" list="categories" maxlength="30" placeholder="选择分类或输入新分类" value="' +
        esc(b.category || '') +
        '"><datalist id="categories">' +
        opts.map((c) => '<option value="' + esc(c) + '"></option>').join('') +
        '</datalist></label>' +
        '<div ' +
        (shelf ? '' : 'hidden') +
        ' class="group">阅读状态<div class="statuses">' +
        states
          .map(
            (s, i) =>
              '<label><input type="radio" name="progress" value="' +
              i +
              '" ' +
              (i === b.status ? 'checked' : '') +
              '><span>' +
              icon('s' + i, 16) +
              s +
              '</span></label>',
          )
          .join('') +
        '</div></div>' +
        '<label ' +
        (!shelf ? 'hidden' : '') +
        ' class="check"><input type="checkbox" id="rec" ' +
        (b.rec ? 'checked' : '') +
        '>加入「好书推荐」</label>' +
        '<div id="fields"><label class="group">推荐人或来源<input class="field" id="source" maxlength="150" placeholder="例如：朋友小林、播客" value="' +
        esc(b.source) +
        '"></label>' +
        '<label class="group">推荐理由<textarea id="reason" class="field" rows="3" placeholder="这本书为什么值得读？">' +
        esc(b.reason) +
        '</textarea></label></div>' +
        '<label class="group">阅读笔记<textarea class="field" id="notes" rows="2" placeholder="记下想法或读到的页码">' +
        esc(b.notes) +
        '</textarea></label>' +
        foot(book ? '保存修改' : b.rec ? '保存推荐' : '添加到书架') +
        '</form>',
    );
    const form = $('#editor'),
      ok = $('#ok'),
      title = $('#title'),
      rec = $('#rec'),
      file = $('#image');
    setupBookDate(form, b, shelf);
    $('#category').parentElement.insertAdjacentHTML(
      'afterend',
      '<label class="group">全书页数 <span class="optional">选填，可用于估算计划进度</span><input class="field" type="number" inputmode="numeric" min="1" max="999999" id="volume" value="' +
        (b.totalPages || '') +
        '" placeholder="按你手里的版本填写"></label>',
    );
    const volume = $('#volume');
    volume.oninput = () => volume.setCustomValidity('');
    function checkPages(book) {
      if (!volume.value) return true;
      try {
        Reading.validateReading({ ...book, totalPages: Number(volume.value) });
        return true;
      } catch (error) {
        volume.setCustomValidity(error.message);
        volume.reportValidity();
        return false;
      }
    }

    function refreshCover() {
      $('#upload').innerHTML =
        image !== null
          ? cover({ cover: image }) + '<span class="change">更换封面</span>'
          : icon('photo', 23) + '上传封面';
      $('#resetCover').hidden = image === null;
    }
    refreshCover();
    $('#resetCover').onclick = () => {
      image = null;
      file.value = '';
      refreshCover();
    };
    $('#upload').onclick = () => file.click();
    file.onchange = async () => {
      if (!file.files[0]) return;
      ok.disabled = true;
      try {
        image = await compress(file.files[0]);
        if (form.isConnected) refreshCover();
      } catch {
        alert('图片读取失败，请试试 JPG、PNG 或 WebP 格式。');
      } finally {
        ok.disabled = false;
      }
    };
    rec.onchange = () => ($('#fields').hidden = !rec.checked);
    rec.onchange();
    $('#cancel').onclick = () => dialog.close();
    title.oninput = () => title.setCustomValidity('');
    form.onsubmit = (e) => {
      e.preventDefault();
      if (!title.value.trim()) {
        title.setCustomValidity('请输入书名');
        title.reportValidity();
        return;
      }
      const now = Date.now(),
        o = {
          id: book?.id || uid(),
          title: title.value.trim(),
          author: $('#author').value.trim(),
          status: +form.elements.progress.value,
          rec: rec.checked,
          source: $('#source').value.trim(),
          reason: $('#reason').value.trim(),
          notes: $('#notes').value.trim(),
          cover: image,
          sample: false,
          added: book?.added || now,
          updated: now,
        };
      Object.assign(o, readRecords(b));
      if (!checkPages(b)) return;
      if (volume.value || b.totalPages !== undefined) o.totalPages = Number(volume.value);
      if (shelf && o.status === 2) {
        const when = readFinishFields();
        if (when === null) return;
        o.finishedAt = when;
      }
      o.category = $('#category').value.trim() || '未分类';
      o.shelf = shelf;
      o.plan = book?.plan || null;
      if (!o.shelf) o.rec = true;
      const base = books;
      const same = base.find((x) => x.id !== o.id && norm(x.title) === norm(o.title));
      if (same && (!book || norm(book.title) !== norm(o.title))) {
        if (!checkPages(same)) return;
        if (!book && shelf && !same.shelf) {
          if (confirm('推荐区已有这本书。直接加入书架并使用现有书籍信息吗？'))
            update(
              same,
              {
                shelf: true,
                added: now,
                ...(o.status !== 0 ? { status: o.status } : {}),
                ...(o.finishedAt ? { finishedAt: o.finishedAt } : {}),
                ...(!same.totalPages && o.totalPages ? { totalPages: o.totalPages } : {}),
                notes: [same.notes, o.notes].filter(Boolean).join('\n'),
              },
              '已加入书架',
              true,
            );
          return;
        }
        if (!book && !shelf && !same.rec) {
          if (confirm('书架已有这本书，将推荐信息添加到现有记录吗？')) {
            update(
              same,
              {
                rec: true,
                source: o.source,
                reason: o.reason,
                category: o.category === '未分类' ? same.category : o.category,
                notes: [same.notes, o.notes].filter(Boolean).join('\n'),
              },
              '已加入好书推荐',
            );
          }
          return;
        }
        alert('已有同名书籍，可直接编辑现有记录。');
        return;
      }
      if (!commit(book ? base.map((x) => (x.id === o.id ? o : x)) : [o, ...base])) return;
      dialog.close();
      if (!book) go(page);
      else render();
      toast(book ? '已保存修改' : shelf ? '已添加到书架' : '已添加推荐');
    };
    title.focus();
  }
  const dateInput = (label, id, day) =>
    '<label class="group">' +
    label +
    '<input class="field" id="' +
    id +
    '" type="date" min="1900-01-01" max="9998-12-31" value="' +
    day +
    '" required></label>';
  function schedule(book) {
    const candidates = books
      .filter((b) => !b.plan || book?.id === b.id)
      .sort((a, b) => Number(b.shelf) - Number(a.shelf));
    if (!candidates.length) {
      modal(
        '制定计划',
        '<p>当前书籍都已安排。可以编辑已有计划，或从推荐区挑本新书。</p><div class="foot"><button class="plain" id="done">知道了</button></div>',
      );
      $('#done').onclick = () => dialog.close();
      return;
    }
    const start = book?.plan?.start || localDay();
    modal(
      book?.plan ? '编辑计划' : '制定计划',
      '<form id="schedule"><label class="group first">选择书籍<select class="field" id="choice" ' +
        (book ? 'disabled' : '') +
        '>' +
        candidates
          .map(
            (b) =>
              '<option value="' +
              b.id +
              '" ' +
              (b.id === book?.id ? 'selected' : '') +
              '>' +
              esc(b.title) +
              (b.shelf ? '' : ' · 推荐') +
              '</option>',
          )
          .join('') +
        '</select></label><p class="muted" id="joinNote">可直接加入书架。保存计划也会自动加入书架。</p><div class="dategrid">' +
        dateInput('开始日期', 'start', start) +
        dateInput('目标日期', 'end', book?.plan?.end || shift(start, 13)) +
        '</div><label class="group">阅读目标<textarea class="field" rows="3" id="goal" placeholder="例如，读完感兴趣的章节，记下一个新问题">' +
        esc(book?.plan?.goal || '') +
        '</textarea></label>' +
        foot('保存计划') +
        '</form>',
    );
    const select = $('#choice'),
      end = $('#end');
    const shelfOnly = shelfOnlyButton($('#schedule'), () => [find(select.value)]);
    select.onchange = () => {
      shelfOnly.hidden = $('#joinNote').hidden = find(select.value).shelf;
    };
    select.onchange();
    $('#start').onchange = () => {
      if ($('#start').value && $('#start').value > end.value)
        end.value = shift($('#start').value, 13);
      end.min = $('#start').value;
    };
    $('#start').onchange();
    $('#cancel').onclick = () => dialog.close();
    $('#schedule').onsubmit = (e) => {
      e.preventDefault();
      const b = find(select.value);
      if (
        update(
          b,
          {
            shelf: true,
            added: b.shelf ? b.added : Date.now(),
            plan: { start: $('#start').value, end: end.value, goal: $('#goal').value.trim() },
          },
          b.shelf ? '阅读计划已保存' : '已保存计划并加入书架',
          true,
        )
      )
        go('plan');
    };
  }
  function template() {
    const goals = [
      '挑一个最感兴趣的问题，读完相关章节。',
      '读到河边，想想自己愿意过怎样的生活。',
      '选一条值得尝试的建议，也记下一条不同意的。',
      '读几个故事，想想对自己来说多少钱算足够。',
    ];
    const picks = catalog
      .slice(0, 4)
      .map((original, i) => ({
        b: books.find((b) => norm(b.title) === norm(original.title)),
        goal: goals[i],
      }))
      .filter((o) => o.b);
    modal(
      '慢读计划',
      '<form id="template"><p class="muted">点「加入书架」可单独收藏。勾选多本后可仅加入书架，或按顺序每本安排两周。</p>' +
        dateInput('从哪天开始', 'start', localDay()) +
        '<div id="picks">' +
        picks
          .map(
            ({ b, goal }, i) =>
              '<label class="check"><input type="checkbox" value="' +
              i +
              '" ' +
              (b.plan || b.status === 2 ? 'disabled' : 'checked') +
              '><div><b>' +
              esc(b.title) +
              '</b><p class="muted">' +
              (b.plan ? '已有计划' : b.status === 2 ? '已读' : goal) +
              '</p><p class="dates"></p></div></label>',
          )
          .join('') +
        '</div><p class="note" id="templateNote"></p>' +
        foot('保存计划') +
        '</form>',
    );
    const start = $('#start');
    let planned;
    function preview() {
      planned = new Map();
      let count = 0;
      $$('#picks input').forEach((input) => {
        const node = input.closest('label').querySelector('.dates');
        node.textContent = '';
        if (!start.value || !start.validity.valid || !input.checked) return;
        const { b, goal } = picks[Number(input.value)];
        const plan = planFor(start.value, planned.size, goal);
        planned.set(b.id, plan);
        node.textContent = plan.start + ' 至 ' + plan.end;
        if (!find(b.id)?.shelf) count++;
      });
      $('#templateNote').textContent = planned.size
        ? '将安排 ' + planned.size + ' 本书，其中 ' + count + ' 本会新加入书架。'
        : '没有选中可安排的书。';
      $('#ok').disabled = !planned.size;
    }
    addShelfChoices(
      $('#template'),
      $$('#picks label'),
      picks.map((item) => item.b),
    );
    $('#template').oninput = preview;
    preview();
    $('#cancel').onclick = () => dialog.close();
    $('#template').onsubmit = (e) => {
      e.preventDefault();
      preview();
      if (!planned.size) return;
      if (
        saveSet(
          books.map((b) =>
            planned.has(b.id)
              ? {
                  ...b,
                  shelf: true,
                  added: b.shelf ? b.added : Date.now(),
                  updated: Date.now(),
                  plan: planned.get(b.id),
                }
              : b,
          ),
          '已保存 ' + planned.size + ' 项计划，书籍已在书架',
          true,
        )
      )
        go('plan');
    };
  }

  $('#manage').onclick = () => {
    modal(
      '书单管理',
      '<div class="manage"><p>书架 ' +
        books.filter((b) => b.shelf).length +
        ' 本 · 推荐 ' +
        books.filter((b) => b.rec).length +
        ' 本 · 计划 ' +
        books.filter((b) => b.plan).length +
        ' 项</p><button class="plain" id="download"></button><button class="plain" id="restore"></button><button class="plain" id="refresh"></button></div>',
    );
    reader.manage();
    $('#download').onclick = () =>
      reader.download(
        new Blob([JSON.stringify(packData(), null, 2)], { type: 'application/json' }),
        '页间书单-' + localDay() + '.json',
      );
    $('#restore').onclick = () => $('#backup').click();
    $('#refresh').onclick = () => {
      const next = restorePicks(books, uid);
      if (saveSet(next, '已补回内置推荐', true)) go('rec');
    };
  };
  $('#backup').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = '';
    try {
      if (file.size > 128 * 1024 * 1024) throw Error();
      openBackup(await file.text());
    } catch {
      alert('无法导入。请选择从「页间」导出的完整 JSON 备份文件。');
    }
  };
  const reader = createReadingUI({
    $,
    all: $$,
    dialog,
    modal,
    detail,
    journalEditor,
    confirmAction,
    localDay,
    esc,
    icon,
    edit,
    schedule,
    go,
    commit,
    saveSet,
    desktop,
    find,
    render,
    toast,
    uid,
    norm,
    cover,
    join,
    openBackup,
    books: () => books,
    page: () => page,
    meta: () => extras,
    locked: () => locked,
  });
  if (desktop) {
    document.documentElement.classList.add('desktop');
    if (saved === null && !locked) {
      $('#welcome').hidden = false;
      $('#importOld').onclick = () => $('#backup').click();
      $('#dismissWelcome').onclick = () => ($('#welcome').hidden = true);
    }
  }
  if (locked) {
    $('#welcome').hidden = false;
    $('#welcome').textContent = desktop
      ? '无法读取当前书单。请到「书单管理」查看自动备份，或选择完整备份恢复。'
      : '无法读取当前书单。为保护数据，已暂停写入，请检查浏览器权限。';
  }
  createLandscape().mount({ $, $$, dialog, modal, toast });
  render();
})();
