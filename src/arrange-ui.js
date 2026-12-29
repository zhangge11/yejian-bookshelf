'use strict';

function createArrangement(api) {
  const {
    $,
    all,
    button,
    actions,
    esc,
    books,
    saveSet,
    mark,
    meta,
    modal,
    dialog,
    render,
    page,
    selectBox,
    download,
    localDay,
    toast,
  } = api;
  const A = Arrange,
    chosen = new Set(),
    grid = $('#books'),
    dock = $('#selectionBar');
  const names = (field) => A.labels(books(), field);
  const fields = { category: '分类', tags: '标签', collections: '书单' };
  let enabled = false,
    visible = [];
  new ResizeObserver(() => {
    if (!dock.hidden)
      document.documentElement.style.setProperty('--dock-size', dock.offsetHeight + 'px');
  }).observe(dock);
  const selected = () => books().filter((b) => b.shelf && chosen.has(b.id));
  const checkboxList = (field, picked = []) =>
    '<div class="checkList">' +
    names(field)
      .map(
        ([name, count]) =>
          '<label class="check"><input type="checkbox" value="' +
          esc(name) +
          '" ' +
          (picked.includes(name) ? 'checked' : '') +
          '><span>' +
          esc(name) +
          '</span><small>' +
          count +
          '</small></label>',
      )
      .join('') +
    '</div>';
  function collectionsInput(picked = []) {
    return (
      '<fieldset class="collectionInput"><legend>我的书单</legend>' +
      checkboxList('collections', picked) +
      '<input class="field" id="newCollection" aria-label="新建书单" maxlength="40" placeholder="新建书单，例如 2026 必读">' +
      '<p class="smallHint">可勾选多个书单。填写新名称后，保存时一并加入。</p></fieldset>'
    );
  }
  function checked() {
    const list = all('dialog .checkList input:checked').map((el) => el.value);
    const name = $('#newCollection')?.value.trim();
    if (name && !list.includes(name)) list.push(name);
    return list;
  }
  function syncCard(node, book) {
    // Cached tiles can leave and re-enter the document while this mode changes.
    const layer = node.querySelector(':scope > .selectBook');
    if (enabled && book) {
      const control = layer || document.createElement('button');
      if (!layer) {
        for (const child of node.children) child.inert = true;
        control.type = 'button';
        control.className = 'selectBook';
        control.dataset.selectId = book.id;
        control.setAttribute('aria-label', '选择《' + book.title + '》');
        control.innerHTML = '<span>' + mark('checked', 22) + '</span>';
        node.append(control);
      }
      control.setAttribute('aria-pressed', String(chosen.has(book.id)));
    } else if (layer) {
      layer.remove();
      for (const child of node.children) child.inert = false;
    }
  }
  function report() {
    const hidden = chosen.size - visible.filter((b) => chosen.has(b.id)).length;
    $('#selectionSize').textContent =
      '已选 ' + chosen.size + ' 本' + (hidden ? ' · 含隐藏 ' + hidden + ' 本' : '');
    $('#selectShown').disabled = !visible.some((b) => !chosen.has(b.id));
    for (const el of dock.querySelectorAll('[data-batch],#selectNone')) el.disabled = !chosen.size;
  }
  function sync(list) {
    visible = list;
    dock.hidden = !enabled;
    document.documentElement.classList.toggle('arranging', enabled);
    if (enabled) {
      const ids = new Set(
        books()
          .filter((b) => b.shelf)
          .map((b) => b.id),
      );
      for (const id of chosen) if (!ids.has(id)) chosen.delete(id);
      report();
    }
    if (enabled || grid.querySelector('.selectBook')) {
      for (const [i, node] of Array.from(grid.children).entries()) {
        if (node.classList.contains('book')) syncCard(node, list[i]);
      }
    }
  }
  function stop() {
    chosen.clear();
    enabled = false;
    dock.hidden = true;
    document.documentElement.classList.remove('arranging');
  }
  actions.arrange = () => {
    if (enabled) stop();
    else enabled = true;
    render();
    $('#readingTools [data-leaf="arrange"]')?.focus({ preventScroll: true });
  };
  grid.addEventListener(
    'click',
    (e) => {
      if (!enabled) return;
      const card = e.target.closest('.book');
      const control = card?.querySelector('.selectBook');
      if (!control) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      const id = control.dataset.selectId;
      if (!chosen.delete(id)) chosen.add(id);
      control.setAttribute('aria-pressed', String(chosen.has(id)));
      report();
    },
    true,
  );
  document.addEventListener('keydown', (e) => {
    if (
      enabled &&
      e.key === 'Escape' &&
      !e.isComposing &&
      !dialog.open &&
      !e.target.closest('input,textarea,select')
    )
      actions.arrange();
  });
  dock.innerHTML =
    '<div class="selectSummary"><strong id="selectionSize" role="status"></strong>' +
    '<button id="selectShown" class="textBtn">全选当前筛选</button><button id="selectNone" class="textBtn">清空选择</button></div>' +
    '<div class="selectActions">' +
    [
      ['status', 's1', '状态'],
      ['category', 'folder', '分类'],
      ['tags', 'edit', '标签'],
      ['collections', 'plus', '书单'],
      ['shelf', 'trash', '移出书架'],
    ]
      .map(
        ([field, symbol, name]) =>
          '<button type="button" class="plain' +
          (field === 'shelf' ? ' red' : '') +
          '" data-batch="' +
          field +
          '">' +
          mark(symbol, 15) +
          name +
          '</button>',
      )
      .join('') +
    button('arrange', null, '完成', 'primary') +
    '</div>';
  $('#selectShown').onclick = () => {
    for (const b of visible) chosen.add(b.id);
    sync(visible);
  };
  $('#selectNone').onclick = () => {
    chosen.clear();
    sync(visible);
  };
  for (const el of dock.querySelectorAll('[data-batch]'))
    el.onclick = () => batchForm(el.dataset.batch);

  function batchForm(field) {
    const items = selected();
    if (!items.length) return;
    const heading = {
      status: '修改阅读状态',
      category: '更改分类',
      tags: '整理标签',
      collections: '整理书单',
      shelf: '移出书架',
    }[field];
    const multi = field === 'tags' || field === 'collections';
    const choice = multi
      ? '<div class="row modeOptions">' +
        '<label class="check"><input type="radio" name="op" value="add" checked>' +
        (field === 'tags' ? '追加标签' : '加入书单') +
        '</label>' +
        '<label class="check"><input type="radio" name="op" value="remove">' +
        (field === 'tags' ? '移除标签' : '移出书单') +
        '</label></div>'
      : '';
    const input =
      field === 'status'
        ? '<label class="group">阅读状态' +
          selectBox(
            'groupStatus',
            '批量修改阅读状态',
            [
              ['', '请选择'],
              ['0', '想读'],
              ['1', '在读'],
              ['2', '已读'],
            ],
            '',
          ) +
          '</label><p class="smallHint">保留历史记录与已填的读完日期。切换到在读会同时恢复暂缓的书。</p>'
        : field === 'category'
          ? '<label class="group">选择或输入分类<input id="groupCategory" class="field" list="arrangeCats" maxlength="40" placeholder="例如 科学与宇宙"></label><datalist id="arrangeCats">' +
            names(field)
              .map(([n]) => '<option value="' + esc(n) + '"></option>')
              .join('') +
            '</datalist>'
          : field === 'tags'
            ? checkboxList('tags') +
              '<input class="field" id="groupTags" placeholder="追加新标签，多个用空格或逗号分隔" aria-label="新标签">'
            : field === 'collections'
              ? collectionsInput()
              : '';
    modal(
      heading,
      '<form id="arrangeForm"><p class="entryBook">已选 ' +
        items.length +
        ' 本</p><p class="smallHint selectionNames">' +
        items
          .slice(0, 4)
          .map((b) => '《' + esc(b.title) + '》')
          .join('、') +
        (items.length > 4 ? ' 等' : '') +
        '</p>' +
        choice +
        input +
        '<p class="softNote" id="arrangePreview" role="status"></p><div class="foot">' +
        button('close', null, '取消', 'plain') +
        '<button id="applyBatch" type="submit" class="' +
        (field === 'shelf' ? 'danger' : 'primary') +
        '">' +
        (field === 'shelf' ? '确认移出' : '应用修改') +
        '</button></div></form>',
    );
    const form = $('#arrangeForm'),
      hint = $('#arrangePreview'),
      ok = $('#applyBatch');
    function preview() {
      const remove = multi && form.elements.op.value === 'remove';
      ok.disabled = true;
      if (multi) {
        const entry = $('#newCollection') || $('#groupTags');
        entry.hidden = remove;
        if ($('#newCollection')) entry.nextElementSibling.hidden = remove;
      }
      if (field === 'status' && !$('#groupStatus').value) {
        hint.textContent = '请选择要应用的阅读状态。';
        return;
      }
      const value =
        field === 'status'
          ? Number($('#groupStatus').value)
          : field === 'category'
            ? $('#groupCategory').value
            : multi
              ? remove
                ? all('dialog .checkList input:checked').map((el) => el.value)
                : [...checked(), ...Reading.tagsFrom($('#groupTags')?.value || '')]
              : false;
      try {
        const result = A.batch(books(), chosen, { field, value, remove });
        ok.disabled = result.count === 0;
        hint.textContent =
          field === 'shelf'
            ? '移出 ' +
              result.count +
              ' 本，其中 ' +
              result.removed.length +
              ' 本连同记录进入回收站，另 ' +
              (result.count - result.removed.length) +
              ' 本保留在推荐区。' +
              (result.plans ? '同时移出 ' + result.plans + ' 项阅读计划。' : '')
            : result.count
              ? '将修改 ' + result.count + ' 本，其他书籍保持原样。'
              : '所选书籍没有需要更改的内容。';
        return result;
      } catch (err) {
        hint.textContent = err.message;
      }
    }
    form.oninput = preview;
    preview();
    form.onsubmit = (e) => {
      e.preventDefault();
      const change = preview();
      if (!change?.count) return;
      const settings = change.removed.length
        ? { ...meta(), bin: [...change.removed, ...meta().bin] }
        : meta();
      if (
        saveSet(
          change.next,
          (field === 'shelf' ? '已移出 ' : '已整理 ') + change.count + ' 本',
          true,
          settings,
        )
      ) {
        stop();
        render();
      }
    };
  }
  function taxonomy(field = 'category') {
    const rows = names(field);
    modal(
      '分类与标签',
      '<div class="labelManager"><div class="seg" role="group" aria-label="整理项目">' +
        Object.entries(fields)
          .map(
            ([key, name]) =>
              '<button type="button" data-label-tab="' +
              key +
              '" aria-pressed="' +
              String(key === field) +
              '">' +
              name +
              ' · ' +
              names(key).length +
              '</button>',
          )
          .join('') +
        '</div><p class="smallHint">统计书架和推荐区的书籍，同一本书只计一次。</p>' +
        (rows.length > 8
          ? '<input class="field" type="search" id="searchLabels" placeholder="搜索' +
            fields[field] +
            '" aria-label="搜索' +
            fields[field] +
            '">'
          : '') +
        '<div class="labelList"></div></div><div class="foot">' +
        button('manage', null, '返回书单管理', 'plain') +
        '</div>',
    );
    for (const el of all('[data-label-tab]')) el.onclick = () => taxonomy(el.dataset.labelTab);
    const host = $('.labelList');
    const display = () => {
      const q = $('#searchLabels')?.value.trim().toLowerCase() || '';
      host.innerHTML =
        rows
          .map(([name, count], i) =>
            !name.toLowerCase().includes(q)
              ? ''
              : '<div class="labelRow"><span><strong>' +
                esc(name) +
                '</strong><small>' +
                count +
                ' 本</small></span>' +
                (field === 'collections'
                  ? '<button type="button" data-md="' + i + '" class="textBtn">导出 MD</button>'
                  : '') +
                '<button type="button" class="textBtn" data-rename="' +
                i +
                '">重命名 / 合并</button>' +
                (field !== 'category'
                  ? '<button type="button" class="textBtn red" data-delete="' +
                    i +
                    '">删除</button>'
                  : '') +
                '</div>',
          )
          .join('') ||
        '<p class="smallHint">' +
          (q
            ? '没有匹配的项目。'
            : field === 'collections'
              ? '可在书籍详情或批量整理中新建书单。'
              : '可在书籍详情中添加标签。') +
          '</p>';
    };
    if ($('#searchLabels')) Interaction.bindSearch($('#searchLabels'), display);
    display();
    host.onclick = (e) => {
      const el = e.target.closest('button');
      if (!el) return;
      const d = el.dataset;
      if (d.md !== undefined) {
        const name = rows[+d.md][0];
        download(
          new Blob([ReadingFiles.collection(books(), name)], {
            type: 'text/markdown;charset=utf-8',
          }),
          '页间-书单-' + name + '-' + localDay() + '.md',
        );
        return;
      }
      const [source, count] = rows[Number(d.rename ?? d.delete)];
      const remove = d.delete !== undefined;
      const others = rows.filter(([n]) => n !== source);
      modal(
        (remove ? '删除' : '整理') + fields[field],
        '<form id="labelForm"><p class="entryBook">' +
          esc(source) +
          ' · ' +
          count +
          ' 本</p>' +
          (remove
            ? ''
            : '<label class="group">重命名为<input id="labelName" class="field" maxlength="40" placeholder="输入新名称"></label>' +
              (others.length
                ? '<label class="group">或合并到已有' +
                  fields[field] +
                  selectBox(
                    'mergeInto',
                    '合并到已有项',
                    [['', '选择已有项'], ...others.map(([n, c]) => [n, n + ' · ' + c + ' 本'])],
                    '',
                  ) +
                  '</label>'
                : '')) +
          '<p id="labelHint" role="status" class="softNote"></p><div class="foot"><button type="button" class="plain" id="cancel">返回</button><button class="' +
          (remove ? 'danger' : 'primary') +
          '" id="applyLabel">确认</button></div></form>',
      );
      $('#cancel').onclick = () => taxonomy(field);
      const form = $('#labelForm'),
        hint = $('#labelHint'),
        ok = $('#applyLabel');
      function preview(e) {
        if (e?.target.id === 'labelName' && $('#mergeInto')) $('#mergeInto').value = '';
        if (e?.target.id === 'mergeInto' && e.target.value) $('#labelName').value = '';
        ok.disabled = true;
        try {
          const result = A.editLabels(
            books(),
            field,
            source,
            remove ? null : $('#mergeInto')?.value || $('#labelName').value,
          );
          hint.textContent = remove
            ? '将从 ' + count + ' 本书中删除这个' + fields[field] + '，书籍和记录都会保留。'
            : '将修改 ' +
              count +
              ' 本书的' +
              fields[field] +
              '，' +
              (result.merged ? '合并到' : '更名为') +
              '「' +
              result.dest +
              '」。';
          ok.disabled = false;
          ok.textContent = remove ? '确认删除' : result.merged ? '确认合并' : '确认重命名';
          return result;
        } catch (err) {
          hint.textContent = err.message;
        }
      }
      form.oninput = preview;
      preview();
      form.onsubmit = (event) => {
        event.preventDefault();
        const result = preview();
        if (result)
          saveSet(result.next, '已更新 ' + result.count + ' 本书的' + fields[field], true);
      };
    };
  }
  actions.labels = () => taxonomy();
  actions.collections = () => taxonomy('collections');
  return { sync, stop, collectionsInput, checked, enabled: () => enabled };
}
