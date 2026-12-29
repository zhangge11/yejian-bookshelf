'use strict';

function createReadingUI(api) {
  const {
    $,
    all,
    dialog,
    detail,
    esc,
    books,
    page,
    localDay,
    modal,
    toast,
    go,
    icon,
    cover,
    render,
    find,
    commit,
    meta,
    saveSet,
    desktop,
  } = api;
  const R = Reading;
  let filters = {},
    visible = [],
    lastDraw = null;
  const actions = Object.create(null);
  const paths = {
    prevBook: 'm15 5-7 7 7 7',
    nextBook: 'm9 5 7 7-7 7',
    heart: 'M12 21C9 18 2 14 2 8a5 5 0 0 1 10-1A5 5 0 0 1 22 8c0 6-7 10-10 13Z',
    watch: 'M20 14a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM9 2h6M12 6V2M19 8l2-2M12 14l3-4',
    history: 'M3 4v6h6M3 10a9 9 0 1 1 .8 6M12 7v5l3 2',
    folder: 'M3 19V5h7l2 3h9v11Z',
    checked: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM7 12l3 3 7-7',
    dice: 'M3 6q0-3 3-3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3ZM7.5 7.5h.5v.5h-.5zM12 12h.5v.5H12zM16 16h.5v.5H16zM7.5 16h.5v.5h-.5zM16 7.5h.5v.5H16z',
    filter:
      'M3 7h5m4 0h9M3 17h9m4 0h5M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm4 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  };
  function mark(name, size = 18) {
    return paths[name]
      ? '<svg width="' +
          size +
          '" height="' +
          size +
          '" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="' +
          paths[name] +
          '"/></svg>'
      : icon(name, size);
  }
  function button(action, b, html, style = 'textBtn', value = '', attrs = '') {
    return (
      '<button type="button" class="' +
      style +
      '" data-leaf="' +
      action +
      '"' +
      (b ? ' data-b="' + esc(b.id) + '"' : '') +
      (value !== '' ? ' data-value="' + esc(value) + '"' : '') +
      attrs +
      '>' +
      html +
      '</button>'
    );
  }
  function selectBox(id, name, options, value) {
    return (
      '<span class="customSelect"><select aria-label="' +
      esc(name) +
      '" id="' +
      id +
      '">' +
      options
        .map(
          ([key, label]) =>
            '<option value="' +
            esc(key) +
            '" ' +
            (key === value ? 'selected' : '') +
            '>' +
            esc(label) +
            '</option>',
        )
        .join('') +
      '</select>' +
      mark('down', 16) +
      '</span>'
    );
  }
  const bookLine = (b) =>
    '<p class="entryBook">' + mark('s1', 17) + '<strong>' + esc(b.title) + '</strong></p>';
  function notify(message) {
    const el = document.createElement('p');
    el.role = 'status';
    el.className = 'inlineNotice';
    el.textContent = message;
    dialog.querySelector('.inner').prepend(el);
    setTimeout(() => el.remove(), 2600);
  }
  if (desktop) {
    window.chrome?.webview?.addEventListener('message', (e) => {
      const result = Interaction.receipt(e.data);
      if (!result) return;
      const action = result.reveal && {
        label: '打开所在文件夹',
        run: () => {
          try {
            window.chrome.webview.postMessage(result.reveal);
          } catch {
            toast('无法打开所在文件夹，请在资源管理器中查看。');
          }
        },
      };
      toast(result.message, null, action);
    });
  }
  function download(blob, title) {
    const filename = title
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
      .replace(/^(.{125}).+(\.[a-z0-9]{1,5})$/iu, '$1$2');
    if (desktop) {
      // Use a native Save As dialog, even for repeated exports in the same session.
      const reader = new FileReader();
      const failed = () => toast('未能导出文件。请检查文件大小和数据目录权限。');
      reader.onload = () => {
        try {
          if (!desktop.Export(filename, String(reader.result).split(',')[1])) failed();
        } catch {
          failed();
        }
      };
      reader.onerror = failed;
      reader.readAsDataURL(blob);
      return;
    }
    const a = document.createElement('a'),
      url = URL.createObjectURL(blob);
    a.download = filename;
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  document.addEventListener('click', (e) => {
    const el = e.target.closest('button[data-leaf]');
    if (!el) return;
    const { leaf, b, value } = el.dataset;
    const book = b && find(b);
    if (b && !book) return;
    actions[leaf]?.(book, value, el);
  });
  Object.assign(actions, {
    close: () => dialog.close(),
    detail,
    finished: (b) => api.journalEditor(b, 'finished'),
    edit: (b) => api.edit(b),
    join: api.join,
    rec: () => {
      dialog.close();
      go('rec');
    },
    schedule: (b) => api.schedule(b),
  });
  // Keep at most one unfinished entry per book and field, outside exported records.
  const draftKey = () => api.storage.key('yejian.drafts.v1');
  function getDrafts() {
    try {
      const saved = JSON.parse(localStorage.getItem(draftKey()));
      if (Array.isArray(saved))
        return saved
          .filter(
            (d) =>
              d &&
              typeof d.id === 'string' &&
              typeof d.text === 'string' &&
              typeof d.where === 'string' &&
              d.time > Date.now() - 30 * 86400000,
          )
          .slice(-24);
    } catch {}
    return [];
  }
  function setDrafts(list) {
    try {
      if (list.length) localStorage.setItem(draftKey(), JSON.stringify(list.slice(-24)));
      else localStorage.removeItem(draftKey());
      return true;
    } catch {
      return false;
    }
  }
  function forgetDrafts(id) {
    return setDrafts(id ? getDrafts().filter((d) => d.book !== id) : []);
  }
  function draftId(b, kind, index) {
    return JSON.stringify([b.id, b.title, kind, index ?? 'new']);
  }
  function completedDraft(b, kind, index) {
    const id = draftId(b, kind, index);
    setDrafts(getDrafts().filter((d) => d.id !== id));
  }
  function attachDraft(form, b, kind, index) {
    const field = $('#entryText');
    if (!field || kind === 'finished') return;
    const location = $('#entryLocation');
    const annotation = $('#entryNote');
    const initialNote = annotation?.value || '';
    const id = draftId(b, kind, index);
    const before = field.value,
      originalPlace = location?.value || '';
    const prior = getDrafts().find(
      (d) =>
        d.id === id &&
        d.base === before &&
        d.origin === originalPlace &&
        (d.initialNote || '') === initialNote,
    );
    const bar = document.createElement('div');
    bar.className = 'draftBar';
    form.querySelector('.foot').before(bar);
    function draw() {
      bar.hidden = !prior;
      if (!prior) return;
      bar.innerHTML =
        '<span>有未保存的草稿</span><button type="button" class="textBtn" id="useDraft">继续写</button><button type="button" class="textBtn" id="eraseDraft">丢弃</button>';
      $('#useDraft').onclick = () => {
        field.value = prior.text;
        if (location) location.value = prior.where;
        if (annotation) annotation.value = prior.note || '';
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.focus();
      };
      $('#eraseDraft').onclick = () => {
        completedDraft(b, kind, index);
        bar.hidden = true;
        field.focus();
      };
    }
    draw();
    function save() {
      const text = field.value,
        note = annotation?.value || '',
        where = location?.value || '';
      bar.hidden = false;
      const list = getDrafts().filter((d) => d.id !== id);
      if (
        (text === before && where === originalPlace && note === initialNote) ||
        (!text && !where && !note)
      ) {
        setDrafts(list);
        bar.hidden = true;
        return;
      }
      const saved = setDrafts([
        ...list,
        {
          id,
          book: b.id,
          text,
          where,
          note,
          initialNote,
          base: before,
          origin: originalPlace,
          time: Date.now(),
        },
      ]);
      bar.textContent = saved
        ? '草稿已暂存本机，点保存后加入书单。'
        : '草稿未暂存，请及时保存或复制文字。';
    }
    form.addEventListener('input', save);
  }
  function shortcuts(e) {
    if (
      e.isComposing ||
      e.keyCode === 229 ||
      e.altKey ||
      e.shiftKey ||
      e.defaultPrevented ||
      $('#question')
    )
      return;
    const key = e.key.toLowerCase(),
      control = e.ctrlKey || e.metaKey;
    if (dialog.open) {
      const form = dialog.querySelector(Interaction.forms);
      if (form && control && (key === 'enter' || (desktop && key === 's'))) {
        e.preventDefault();
        if (!e.repeat && !form.querySelector('button.primary:disabled,#ok:disabled'))
          form.requestSubmit();
      }
      return;
    }
    const editing = e.target.closest('input,textarea,select,[contenteditable=true]');
    const field = page() === 'trail' ? $('#entrySearch') : $('#query');
    if (key === 'escape' && e.target === field) {
      e.preventDefault();
      if (field.value) {
        field.value = '';
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }
      field.blur();
      return;
    }
    if (
      (!editing && key === '/' && !control) ||
      (control && (key === 'k' || (desktop && key === 'f')))
    ) {
      if (field) {
        e.preventDefault();
        field.focus();
        field.select();
      }
    }
    if (!desktop || !control || editing) return;
    if (key === 'n') {
      e.preventDefault();
      $('#add').click();
    }
    const tabs = ['all', 'rec', 'plan', 'trail'];
    if (['1', '2', '3', '4'].includes(key)) {
      e.preventDefault();
      go(tabs[Number(key) - 1]);
    }
  }
  document.addEventListener('keydown', shortcuts);

  const shared = {
    ...api,
    actions,
    button,
    mark,
    selectBox,
    bookLine,
    notify,
    download,
    forgetDrafts,
  };
  const logger = createSessions(shared);
  const trail = createTrail({ ...shared, logBook: logger.choose });
  const organizer = createOrganizer(shared);
  const arrangement = createArrangement(shared);
  const shelfUI = Bookshelf.mount({ ...shared, logger });
  function active(b) {
    return b.favorite ? mark('heart', 16) : '';
  }
  function ratingCaption(b) {
    return b.rating ? '我的评分 ' + b.rating + ' 星' : '评分与标签';
  }
  function meter(p) {
    return p.percent === null
      ? ''
      : '<span class="meter" role="progressbar" aria-label="阅读进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' +
          p.percent +
          '"><i style="width:' +
          p.percent +
          '%"></i></span>';
  }
  function progressText(p) {
    return [p.label, p.label && p.unit === 'page' && p.percent !== null ? p.percent + '%' : '']
      .filter(Boolean)
      .join(' · ');
  }
  function card(b, view) {
    const plan = page() === 'plan';
    const info =
      b.tags?.length || b.rating || b.favorite
        ? button(
            'taste',
            b,
            active(b) +
              (b.rating ? '<span>评分 ' + b.rating + ' 星</span>' : '') +
              (b.tags?.length
                ? '<span class="ellipsis">' + esc(b.tags.map((t) => '#' + t).join(' ')) + '</span>'
                : ''),
            'cardTraits' + (b.favorite ? ' liked' : ''),
          )
        : '';
    if (page() === 'rec' || (page() === 'all' && view === 'grid')) return info;
    const p = R.progress(b);
    const pace = plan ? R.planPace(b, localDay()) : '';
    const resume = b.status === 1 || (plan && b.status !== 2);
    const read = resume
      ? button(
          'log',
          b,
          '<span>' +
            mark('s1', 15) +
            esc(progressText(p) || '记进度') +
            '</span>' +
            meter(p) +
            (pace ? '<span class="paceHint">' + pace + '</span>' : ''),
          'cardMeter',
          '',
          ' aria-label="记进度《' + esc(b.title) + '》"',
        )
      : '';
    return info + read;
  }
  function detailSection(b) {
    const p = R.progress(b);
    const speed = R.speedText(b);
    const pace = R.planPace(b, localDay());
    const dateText = [
      p.round > 1 ? '第 ' + p.round + ' 轮' : '',
      b.status === 2 && p.label ? '上次记录 ' + progressText(p) : '',
      p.seconds ? R.minutesText(p.seconds) : '',
      pace,
    ]
      .filter(Boolean)
      .join(' · ');
    const tags =
      (b.tags || []).map((t) => '<span>#' + esc(t) + '</span>').join('') +
      (b.collections || [])
        .map((t) => '<span class="listName">' + mark('folder', 14) + esc(t) + '</span>')
        .join('');
    return (
      '<section class="readingBlock"><div class="row tastes">' +
      button(
        'favorite',
        b,
        mark('heart', 18) + (b.favorite ? '已收藏' : '收藏'),
        'textBtn' + (b.favorite ? ' liked' : ''),
        '',
        ' aria-pressed="' + Boolean(b.favorite) + '"',
      ) +
      button('taste', b, mark('star', 17) + ratingCaption(b), 'textBtn') +
      button('collectionEdit', b, mark('folder', 17) + '书单', 'textBtn') +
      (b.status === 1 && b.shelf
        ? button('holdBook', b, b.paused ? '暂缓中 · 恢复在读' : '暂缓读', 'textBtn')
        : '') +
      (b.status === 2 || b.finishedAt ? button('readAgain', b, '开始重读', 'textBtn') : '') +
      '</div>' +
      (tags ? '<div class="tagCloud">' + tags + '</div>' : '') +
      '<div class="row space progressHead"><strong>' +
      esc(b.status === 2 ? '本轮已读完' : progressText(p) || '阅读进度') +
      '</strong>' +
      button(
        'history',
        b,
        mark('history', 16) + '历程' + (b.sessions?.length ? ' · ' + b.sessions.length : ''),
        'textBtn',
      ) +
      '</div>' +
      (b.status === 2 ? '' : meter(p)) +
      (dateText ? '<p class="smallHint">' + dateText + '</p>' : '') +
      (speed ? '<p class="smallHint speedHint">' + esc(speed) + '</p>' : '') +
      '<div class="readingActions">' +
      button('log', b, mark('edit', 16) + '记进度', 'lineBtn') +
      button(
        'watch',
        b,
        mark('watch', 17) + (logger.getTimer()?.book === b.id ? '查看计时' : '阅读计时'),
        'lineBtn',
      ) +
      '</div></section>'
    );
  }
  function saveTaste(b, patch) {
    const changed = { ...b, ...patch, updated: Date.now() };
    if (!commit(books().map((book) => (book.id === b.id ? changed : book)))) return;
    const reviewing = dialog.open;
    render();
    if (reviewing) {
      detail(changed);
      notify('偏好已保存');
    } else toast(patch.favorite ? '已收藏' : '已取消收藏');
  }
  actions.favorite = (b) => saveTaste(b, { favorite: !b.favorite });
  actions.holdBook = (b) => {
    if (b.status !== 1) return;
    const next = { ...b, paused: !b.paused, updated: Date.now() };
    const rows = books().map((x) => (x.id === b.id ? next : x));
    const msg = next.paused ? '已暂缓，阅读进度会保留' : '已恢复在读';
    if (!dialog.open) return saveSet(rows, msg, true);
    if (commit(rows)) {
      render();
      detail(next);
      notify(msg);
    }
  };
  actions.collectionEdit = (b) => {
    actions.taste(b);
    $('#newCollection').focus();
  };
  actions.taste = (b) => {
    const tags = [...new Set(books().flatMap((item) => item.tags || []))].sort((a, b) =>
      a.localeCompare(b, 'zh-CN'),
    );
    const starButtons = [1, 2, 3, 4, 5]
      .map(
        (n) =>
          '<button type="button" aria-label="' +
          n +
          ' 星" data-score="' +
          n +
          '">' +
          mark('star', 28) +
          '</button>',
      )
      .join('');
    modal(
      '评分与标签',
      '<form id="tasteForm">' +
        bookLine(b) +
        '<div class="row space group"><strong>我的评分</strong><button type="button" class="textBtn" id="noScore">清除评分</button></div>' +
        '<div class="row scoreLine" role="group" aria-label="我的评分">' +
        starButtons +
        '<span id="scoreDesc"></span></div>' +
        '<label class="check likeCheck"><input id="markFavorite" type="checkbox" ' +
        (b.favorite ? 'checked' : '') +
        '>加入收藏</label>' +
        '<label class="group">自定义标签<input class="field" id="bookTags" value="' +
        esc((b.tags || []).join('、')) +
        '" placeholder="例如 科普、想重读、朋友推荐"></label>' +
        '<p class="smallHint">用空格或逗号分隔，也可以直接点下方已有的标签。</p>' +
        '<div class="tagCloud tasteTags">' +
        tags
          .map((t, i) => '<button type="button" data-tag-index="' + i + '">' + esc(t) + '</button>')
          .join('') +
        '</div>' +
        arrangement.collectionsInput(b.collections) +
        '<p class="formError" hidden role="alert"></p><div class="foot">' +
        button('detail', b, '取消', 'plain') +
        '<button class="primary">保存偏好</button></div></form>',
    );
    const field = $('#bookTags');
    let rating = b.rating || 0;
    function draw() {
      for (const el of all('[data-score]')) {
        el.setAttribute('aria-pressed', String(Number(el.dataset.score) === rating));
        el.classList.toggle('filled', Number(el.dataset.score) <= rating);
      }
      $('#scoreDesc').textContent = ['未评分', '1 星', '2 星', '3 星', '4 星', '5 星'][rating];
      const selected = R.tagsFrom(field.value);
      for (const el of all('[data-tag-index]'))
        el.setAttribute(
          'aria-pressed',
          String(selected.includes(tags[Number(el.dataset.tagIndex)])),
        );
    }
    $('#noScore').onclick = () => {
      rating = 0;
      draw();
    };
    for (const el of all('[data-score]'))
      el.onclick = () => {
        rating = Number(el.dataset.score);
        draw();
      };
    for (const el of all('[data-tag-index]'))
      el.onclick = () => {
        const set = new Set(R.tagsFrom(field.value)),
          tag = tags[Number(el.dataset.tagIndex)];
        if (!set.delete(tag)) set.add(tag);
        field.value = [...set].join('、');
        draw();
      };
    field.oninput = draw;
    draw();
    $('#tasteForm').onsubmit = (e) => {
      e.preventDefault();
      try {
        const patch = R.validateReading({
          rating,
          favorite: $('#markFavorite').checked,
          tags: R.tagsFrom(field.value),
          collections: arrangement.checked(),
        });
        saveTaste(b, patch);
      } catch (err) {
        $('.formError').hidden = false;
        $('.formError').textContent = err.message;
      }
    };
  };
  actions.filter = () => {
    const tags = [...new Set(books().flatMap((b) => b.tags || []))].sort((a, b) =>
      a.localeCompare(b, 'zh-CN'),
    );
    const toggles = [
      ['favorite', '只看收藏'],
      ['review', '写过书评'],
      ['quotes', '摘过金句'],
      ['paused', '暂缓读'],
    ]
      .map(
        ([id, name]) =>
          '<label class="check"><input type="checkbox" id="only-' +
          id +
          '" ' +
          (filters[id] ? 'checked' : '') +
          '>' +
          name +
          '</label>',
      )
      .join('');
    modal(
      '更多筛选',
      '<form id="extraFilters"><div class="tagCloud extras">' +
        toggles +
        '</div>' +
        '<label class="group">我的书单' +
        selectBox(
          'filterCollection',
          '按书单筛选',
          [
            ['', '全部书单'],
            ...Arrange.labels(books(), 'collections').map(([name, n]) => [
              name,
              name + ' · ' + n + ' 本',
            ]),
          ],
          filters.collection || '',
        ) +
        '</label>' +
        '<label class="group">自定义标签' +
        selectBox(
          'filterTag',
          '筛选标签',
          [['', '全部标签'], ...tags.map((t) => [t, t])],
          filters.tag || '',
        ) +
        '</label>' +
        '<label class="group">我的评分' +
        selectBox(
          'filterRating',
          '最低评分',
          [
            ['', '全部评分'],
            ['5', '5 星'],
            ['4', '4 星及以上'],
            ['3', '3 星及以上'],
            ['2', '2 星及以上'],
            ['1', '已评分'],
          ],
          String(filters.rating || ''),
        ) +
        '</label>' +
        '<div class="foot">' +
        button('clearFilter', null, '重置', 'textBtn startSide') +
        button('close', null, '取消', 'plain') +
        '<button class="primary">应用筛选</button></div></form>',
    );
    $('#extraFilters').onsubmit = (e) => {
      e.preventDefault();
      filters = {
        tag: $('#filterTag').value,
        rating: Number($('#filterRating').value),
        collection: $('#filterCollection').value,
      };
      for (const k of ['favorite', 'review', 'quotes', 'paused'])
        filters[k] = $('#only-' + k).checked;
      dialog.close();
      render();
    };
  };
  actions.clearFilter = () => {
    filters = {};
    dialog.close();
    render();
  };
  function draw(mode) {
    const pool = R.candidates(books(), visible, mode);
    const choices = pool.length > 1 ? pool.filter((b) => b.id !== lastDraw) : pool;
    const chosen = choices[Math.floor(Math.random() * choices.length)];
    lastDraw = chosen?.id;
    const options = [
      ['shown', '当前筛选'],
      ['want', '书架想读'],
      ['new', '未加入的推荐'],
      ['favorite', '我的收藏'],
    ];
    modal(
      '抽本书',
      '<section class="drawBook"><div class="row space">' +
        selectBox('drawFrom', '选书范围', options, mode) +
        '<span class="subtle">未读完 ' +
        pool.length +
        ' 本</span></div>' +
        (chosen
          ? '<div class="pickResult">' +
            cover(chosen) +
            '<h3>' +
            esc(chosen.title) +
            '</h3><p class="subtle">' +
            esc([chosen.author, chosen.category].filter(Boolean).join(' · ')) +
            '</p>' +
            (chosen.reason ? '<p>' + esc(chosen.reason) + '</p>' : '') +
            '</div><div class="foot">' +
            (pool.length > 1
              ? button('reroll', null, mark('dice') + '换一本', 'textBtn startSide', mode)
              : '') +
            button('detail', chosen, '查看详情', 'plain') +
            (chosen.shelf
              ? button('watch', chosen, '开始计时', 'primary')
              : button('join', chosen, '加入书架', 'primary')) +
            '</div>'
          : '<div class="noTrail">' +
            mark('s1', 32) +
            '<p>这个范围里还没有未读完的书，换个范围试试。</p>' +
            button('rec', null, '浏览推荐', 'plain') +
            '</div>') +
        '</section>',
    );
    $('#drawFrom').onchange = (e) => draw(e.target.value);
  }
  actions.draw = () =>
    draw(
      visible.some((b) => b.status !== 2)
        ? 'shown'
        : books().some((b) => b.shelf && b.status === 0)
          ? 'want'
          : 'new',
    );
  actions.reroll = (_, mode) => draw(mode);
  function decorate(set, list) {
    visible = list;
    const count = Object.values(filters).filter(Boolean).length;
    const plan = page() === 'plan',
      shelf = page() === 'all';
    // Keep the resume strip and the controls in place while filtering the shelf.
    shelfUI.resume(shelf ? set : []);
    const activeNames = [
      filters.favorite ? '收藏' : '',
      filters.tag ? '#' + filters.tag : '',
      filters.collection || '',
      filters.paused ? '暂缓读' : '',
      filters.rating ? filters.rating + ' 星起' : '',
      filters.review ? '有书评' : '',
      filters.quotes ? '有金句' : '',
    ].filter(Boolean);
    const calendar = plan && set.length;
    const tool = (key, symbol, label, tip = label, active = false) =>
      button(
        key,
        null,
        mark(symbol, 17) +
          '<span>' +
          esc(label) +
          '</span>' +
          (active ? '<b>' + count + '</b>' : ''),
        'toolBtn' + (active ? ' applied' : ''),
        '',
        ' title="' + esc(tip) + '" aria-label="' + esc(tip) + '"',
      );
    const summary = count ? '更多筛选 · ' + activeNames.join(' · ') : '更多筛选';
    $('#readingTools').innerHTML =
      tool('filter', 'filter', '更多筛选', summary, !!count) +
      (count
        ? button(
            'clearFilter',
            null,
            mark('close', 14),
            'clearFilter',
            '',
            ' aria-label="清除更多筛选" title="清除更多筛选"',
          )
        : '') +
      (shelf
        ? button(
            'arrange',
            null,
            mark('checked', 17) +
              '<span>' +
              (arrangement.enabled() ? '退出整理' : '批量整理') +
              '</span>',
            'toolBtn',
            '',
            ' title="批量整理" aria-label="批量整理" aria-pressed="' + arrangement.enabled() + '"',
          )
        : '') +
      (calendar ? tool('calendar', 'export', '导出日历') : tool('draw', 'dice', '抽本书'));
    logger.refreshTimer();
  }
  function openTrail() {
    const active = page() === 'trail';
    document.documentElement.dataset.library = page();
    if (active) $('.stats').dataset.kind = 'trail';
    for (const q of ['#extraShelf', '#starter', '.bar', '#readingTools', '#books'])
      $(q).hidden = active;
    $('#footprints').hidden = !active;
    if (!active) {
      $('#footprints').innerHTML = '';
      return false;
    }
    $('#add').innerHTML = mark('plus') + '记一次';
    $('footer').textContent = desktop ? '阅读数据保存在本机' : '阅读数据保存在当前浏览器';
    trail.display();
    logger.refreshTimer();
    return true;
  }
  function select(set) {
    if (filters.collection && !books().some((b) => b.collections?.includes(filters.collection)))
      delete filters.collection;
    if (filters.tag && !books().some((b) => b.tags?.includes(filters.tag))) delete filters.tag;
    return set.filter((b) => R.matches(b, filters));
  }
  function reset(to) {
    filters = {};
    if (to === 'trail') trail.reset();
  }
  function archive(b) {
    const value = { ...meta(), bin: [{ book: b, deleted: Date.now() }, ...meta().bin] };
    saveSet(
      books().filter((x) => x.id !== b.id),
      '已移至回收站',
      true,
      value,
    );
  }
  return {
    select,
    reset,
    openTrail,
    decorate,
    archive,
    arrangement,
    card,
    detailSection,
    button,
    mark,
    choose: logger.choose,
    pauseForSwitch: logger.pauseForSwitch,
    reloadTimer: logger.reloadTimer,
    controls: shelfUI.controls,
    jacket: shelfUI.jacket,
    syncWatch: shelfUI.syncWatch,
    manage: organizer.enhance,
    clippings: organizer.clippings,
    attachDraft,
    completedDraft,
    forgetDrafts,
    download,
  };
}
