'use strict';

function createOrganizer(api) {
  const {
    $,
    all,
    books,
    meta,
    desktop,
    esc,
    dialog,
    modal,
    toast,
    confirmAction,
    commit,
    render,
    go,
    actions,
    button,
    mark,
    saveSet,
    download,
    uid,
    norm,
    localDay,
    selectBox,
    openBackup,
    forgetDrafts,
    locked,
  } = api;
  const F = ReadingFiles;
  actions.bookNote = (b) => named(F.bookNote(b), 'text/markdown', b.title + '-手记', 'md');
  function named(text, type, name, ext) {
    return download(
      new Blob([text], { type: type + ';charset=utf-8' }),
      '页间-' + name + '-' + localDay() + '.' + ext,
    );
  }
  const personal = () =>
    books().filter(
      (b) =>
        b.shelf ||
        b.review ||
        b.notes ||
        b.quotes?.length ||
        b.sessions?.length ||
        b.finishedAt ||
        b.priorReads?.length ||
        b.rating ||
        b.favorite ||
        b.tags?.length ||
        b.collections?.length,
    );
  actions.notebook = () => {
    const selected = personal();
    if (!selected.length) {
      toast('有书架或阅读记录后，就能导出手记。');
      return;
    }
    named(F.notebook(selected), 'text/markdown', '阅读手记', 'md');
  };
  actions.csv = () => named(F.csv(books()), 'text/csv', '全部书目', 'csv');
  actions.calendar = () => {
    const selected = books().filter((b) => b.plan);
    if (!selected.length) {
      toast('先制定一个阅读计划。');
      return;
    }
    try {
      named(F.calendar(selected), 'text/calendar', '阅读计划', 'ics');
    } catch (err) {
      toast(err.message);
    }
  };
  actions.bin = () => {
    const bin = meta().bin;
    const rows = bin
      .map(
        ({ book: b, deleted }, i) =>
          '<div class="recycleItem"><div><strong>' +
          esc(b.title) +
          '</strong><small>' +
          esc(
            [
              b.author,
              new Date(deleted).toLocaleDateString('zh-CN'),
              b.sessions?.length ? b.sessions.length + ' 次记录' : '',
              b.quotes?.length ? b.quotes.length + ' 条金句' : '',
            ]
              .filter(Boolean)
              .join(' · '),
          ) +
          '</small></div><div class="row">' +
          button('recover', null, '还原', 'lineBtn', i) +
          button('purge', null, '永久删除', 'textBtn red', i) +
          '</div></div>',
      )
      .join('');
    modal(
      '回收站',
      '<p class="smallHint">' +
        (rows
          ? '这里的书不会自动清除。还原时会一并恢复阅读记录和计划。'
          : '回收站是空的。仅移出计划或仍留在推荐中的书不在这里。') +
        '</p>' +
        rows +
        '<div class="foot">' +
        button('manage', null, '返回管理', 'plain') +
        '</div>',
    );
  };
  function recover(index, removeOnly) {
    const { bin } = meta();
    const old = bin[index]?.book;
    if (!old) return;
    let next = books();
    const same = next.some((b) => norm(b.title) === norm(old.title));
    if (!removeOnly) {
      let title = old.title;
      if (same) {
        let count = 1;
        while (next.some((b) => norm(b.title) === norm(title)))
          title = old.title.slice(0, 160) + '（恢复 ' + count++ + '）';
      }
      next = [
        {
          ...old,
          id: next.some((b) => b.id === old.id) ? uid() : old.id,
          title,
          updated: Date.now(),
        },
        ...next,
      ];
    }
    const persist = () => {
      if (commit(next, { ...meta(), bin: bin.filter((_, i) => i !== index) })) {
        render();
        if (removeOnly) {
          forgetDrafts(old.id);
          actions.bin();
          api.notify('已从回收站移除');
        } else {
          dialog.close();
          go(old.shelf ? 'all' : 'rec');
          toast('已恢复《' + next[0].title + '》');
        }
      }
    };
    if (same && !removeOnly) {
      confirmAction(
        '已有同名书',
        '保留现有书籍，将回收站中的书另存为《' + next[0].title + '》。',
        '另存并恢复',
        persist,
      );
      $('#ok').className = 'primary';
      $('#cancel').onclick = actions.bin;
    } else if (removeOnly) {
      confirmAction(
        '永久删除',
        '从回收站彻底删除《' + old.title + '》和所有相关记录？只能通过之前的备份找回。',
        '永久删除',
        persist,
      );
      $('#cancel').onclick = actions.bin;
    } else persist();
  }
  actions.recover = (_, i) => recover(Number(i), false);
  actions.purge = (_, i) => recover(Number(i), true);
  actions.batch = () => {
    const target = api.page() === 'rec' ? 'rec' : 'shelf';
    modal(
      '批量添加',
      '<form id="batchEntry"><label class="group topField">添加到' +
        selectBox(
          'batchTarget',
          '批量添加到',
          [
            ['shelf', '我的书架'],
            ['rec', '好书推荐'],
          ],
          target,
        ) +
        '</label>' +
        '<label class="group">每行一本书<textarea class="field" id="batchText" rows="6" placeholder="《时间简史》——斯蒂芬·霍金&#10;悉达多 | 赫尔曼·黑塞 | 文学&#10;宇宙"></textarea></label>' +
        '<p class="smallHint">可只填书名，也可以用竖线分隔书名、作者、分类，或从表格粘贴三列。遇到同名书会沿用原有记录。</p>' +
        '<div role="status" class="batchCount" id="batchCount"></div><div id="batchRows"></div>' +
        '<div class="foot">' +
        button('manage', null, '取消', 'plain') +
        '<button type="submit" id="batchSave" disabled class="primary">确认添加</button></div></form>',
    );
    const input = $('#batchText'),
      where = $('#batchTarget'),
      ok = $('#batchSave');
    let rows = [];
    function preview() {
      try {
        rows = F.parseList(input.value, books(), where.value, norm);
      } catch (err) {
        $('#batchCount').textContent = err.message;
        $('#batchRows').textContent = '';
        ok.disabled = true;
        return;
      }
      const count = rows.filter((r) => !r.reason).length;
      ok.disabled = !count;
      ok.textContent = count ? '添加 ' + count + ' 本' : '确认添加';
      $('#batchCount').textContent = rows.length
        ? '可添加 ' + count + ' 本 · 跳过 ' + (rows.length - count) + ' 本'
        : '';
      $('#batchRows').innerHTML = rows
        .map(
          (r) =>
            '<div class="row space"><span>' +
            esc(r.title) +
            (r.author ? ' · ' + esc(r.author) : '') +
            '</span><em>' +
            (r.reason || (r.old ? '沿用原记录' : '新增')) +
            '</em></div>',
        )
        .join('');
    }
    input.oninput = where.onchange = preview;
    input.focus();
    $('#batchEntry').onsubmit = (e) => {
      e.preventDefault();
      preview();
      if (ok.disabled) return;
      const next = F.addList(rows, books(), where.value, uid);
      if (saveSet(next, '已添加 ' + rows.filter((r) => !r.reason).length + ' 本', true))
        go(where.value === 'rec' ? 'rec' : 'all');
    };
  };
  actions.manage = () => $('#manage').click();
  function clippings(book, initialFile) {
    modal(
      '导入划线笔记',
      '<form id="clippingForm">' +
        '<p class="smallHint">粘贴微信读书笔记，或拖入 Kindle My Clippings.txt、Markdown 文件。只在本机解析。</p>' +
        '<label class="group">划线内容<textarea id="clipText" class="field" rows="5" maxlength="8388608" placeholder="《书名》&#10;第一章&#10;◆ 划线原文&#10;想法：我的批注"></textarea></label>' +
        '<div class="row modeOptions"><button class="lineBtn" type="button" id="pickClips">' +
        mark('folder', 16) +
        '选择文件</button>' +
        '<input hidden id="clipFile" type="file" accept=".txt,.md"><span class="smallHint" id="clipFileName">TXT / MD · 最大 8 MB</span></div>' +
        '<label class="group">未标书名的笔记归入<input id="clipTitle" class="field" maxlength="300" list="clipNames" value="' +
        esc(book?.title) +
        '" placeholder="输入书名，或选择已有书籍"></label>' +
        '<datalist id="clipNames">' +
        books()
          .map((b) => '<option value="' + esc(b.title) + '"></option>')
          .join('') +
        '</datalist>' +
        '<p id="clipSummary" role="status" class="smallHint"></p><div id="clipBooks"></div>' +
        '<div class="foot">' +
        button(book ? 'detail' : 'manage', book, '取消', 'plain') +
        '<button class="primary" disabled id="clipSave">确认导入</button></div></form>',
    );
    const form = $('#clippingForm'),
      input = $('#clipText'),
      file = $('#clipFile'),
      target = $('#clipTitle');
    const ok = $('#clipSave'),
      hint = $('#clipSummary'),
      list = $('#clipBooks'),
      filename = $('#clipFileName');
    let job = 0,
      loading = false,
      pending;
    function preview() {
      clearTimeout(pending);
      ok.disabled = true;
      list.replaceChildren();
      if (loading) return;
      if (!input.value.trim()) {
        hint.textContent = '预览后再确认，同一位置的重复原文会自动跳过。';
        return;
      }
      try {
        const data = Clippings.preview(input.value, books(), norm, {
          title: target.value.trim(),
          id: book?.id,
        });
        const fresh = data.groups.filter((g) => !g.old).length;
        hint.textContent =
          data.format +
          ' · 可导入 ' +
          data.count +
          ' 条 · 跳过重复 ' +
          data.duplicates +
          ' 条' +
          (data.skipped ? ' · 未识别 ' + data.skipped + ' 条' : '') +
          (data.missing
            ? ' · 还有 ' + data.missing + ' 条缺少书名，请填写归属。'
            : !data.groups.length
              ? '。请检查书名与划线格式。'
              : '。匹配 ' + (data.groups.length - fresh) + ' 本，新建 ' + fresh + ' 本。');
        const sample = (s) => esc(s.length > 95 ? s.slice(0, 95) + '…' : s);
        list.innerHTML = data.groups
          .map(
            (g) =>
              '<div class="clipPreview"><strong>' +
              esc(g.title) +
              ' · ' +
              (g.old ? '沿用已有书籍' : '新建并加入书架') +
              '</strong><small>' +
              [
                '新增金句 ' + g.added + ' 条',
                g.merged ? '补充批注 ' + g.merged + ' 条' : '',
                g.reviewsAdded ? '追加书评 ' + g.reviewsAdded + ' 条' : '',
                g.notesAdded ? '独立笔记 ' + g.notesAdded + ' 条' : '',
                g.duplicates ? '重复 ' + g.duplicates + ' 条' : '',
              ]
                .filter(Boolean)
                .join(' · ') +
              '</small>' +
              g.samples
                .map(
                  (r) =>
                    '<p>' +
                    sample(r.text) +
                    '</p><small>' +
                    [r.location, r.note ? '批注 · ' + r.note : '']
                      .filter(Boolean)
                      .map(sample)
                      .join(' · ') +
                    '</small>',
                )
                .join('') +
              '</div>',
          )
          .join('');
        ok.disabled = !data.count || !!data.missing;
        return data;
      } catch (error) {
        hint.textContent = error.message;
      }
    }
    form.onsubmit = (e) => {
      e.preventDefault();
      const data = preview();
      if (ok.disabled) return;
      const next = Clippings.apply(data, books(), uid);
      if (
        saveSet(next, '已导入 ' + data.count + ' 条划线与笔记', true) &&
        data.groups.some((g) => !g.old) &&
        api.page() === 'rec'
      )
        go('all');
    };
    const refresh = () => {
      clearTimeout(pending);
      ok.disabled = true;
      pending = setTimeout(preview, 180);
    };
    input.oninput = () => {
      job++;
      loading = false;
      filename.textContent = '已编辑文本';
      refresh();
    };
    target.oninput = refresh;
    async function read(file) {
      if (!file) return;
      const id = ++job;
      loading = ok.disabled = true;
      try {
        if (!(await Interaction.acceptFile(file, 'clippings'))) throw Error();
        const bytes = new Uint8Array(await file.arrayBuffer());
        const charset =
          bytes[0] === 255 && bytes[1] === 254
            ? 'utf-16le'
            : bytes[0] === 254 && bytes[1] === 255
              ? 'utf-16be'
              : 'utf-8';
        const text = new TextDecoder(charset, { fatal: true }).decode(bytes);
        if (id !== job || !form.isConnected || !dialog.open) return;
        input.value = [input.value.trim(), text].filter(Boolean).join('\n');
        filename.textContent = file.name;
        loading = false;
        preview();
      } catch {
        if (id !== job || !form.isConnected) return;
        loading = false;
        preview();
        toast('请使用 8 MB 以内的 UTF-8 或带字节标记的 UTF-16 文本文件。');
      }
    }
    $('#pickClips').onclick = () => file.click();
    file.onchange = () => {
      read(file.files[0]);
      file.value = '';
    };
    form.addEventListener('clipfile', (e) => read(e.detail));
    input.focus();
    preview();
    if (initialFile) read(initialFile);
  }
  actions.clippings = (book) => clippings(book);
  actions.folder = () => {
    try {
      desktop.OpenFolder();
    } catch {
      toast('无法打开数据目录。');
    }
  };
  actions.settings = () => $('#settings').click();
  actions.pickLocation = () => api.storage.choose(false);
  actions.resetLocation = () => api.storage.choose(true);
  actions.snapshots = () => showSnapshots(!!$('#compactSetting'));
  function showSnapshots(fromSettings) {
    let names;
    try {
      names = JSON.parse(desktop.Snapshots());
    } catch {
      toast('未能读取自动备份。');
      return;
    }
    modal(
      '本机自动备份',
      '<p class="smallHint">每天首次更改前会保存上次的书单，替换书单前也会另存一份。最多保留 30 份。还原前可预览书架数量。</p>' +
        (names
          .map(
            (s, i) =>
              '<div class="row space snapshot"><span>' +
              esc(s.label) +
              '</span><button type="button" data-snapshot="' +
              i +
              '" class="lineBtn">查看备份</button></div>',
          )
          .join('') || '<p class="smallHint">还没有历史版本。下次更新书单前会自动保存。</p>') +
        '<div class="foot">' +
        button('folder', null, '打开数据目录', 'textBtn startSide') +
        (fromSettings
          ? button('settings', null, '返回设置', 'plain')
          : button('manage', null, '返回管理', 'plain')) +
        '</div>',
    );
    for (const el of all('[data-snapshot]'))
      el.onclick = () => {
        try {
          openBackup(desktop.Snapshot(names[Number(el.dataset.snapshot)].id), () =>
            showSnapshots(fromSettings),
          );
        } catch {
          toast('这份自动备份无法读取，请检查文件。');
        }
      };
  }
  function enhance(settings) {
    const panel = $('.manage');
    const disabled = locked();
    const group = (label, content) =>
      '<div class="manageGroup"><h3>' +
      label +
      '</h3><div class="manageGrid">' +
      content +
      '</div></div>';
    const item = (key, sym, title) => button(key, null, mark(sym, 18) + title, 'plain');
    if (settings) {
      const location = desktop ? api.storage.info() : null;
      panel.innerHTML =
        '<div class="manageGroup preferences"><h3>外观</h3><div class="preferenceRows">' +
        '<button type="button" id="pickSetting">四季风景<span>' +
        esc($('#changeScene').textContent) +
        mark('right', 16) +
        '</span></button>' +
        '<label for="compactSetting">精简横幅<input type="checkbox" role="switch" id="compactSetting"' +
        (document.documentElement.dataset.banner === 'compact' ? ' checked' : '') +
        '></label></div></div>' +
        group(
          '书库',
          item('manage', 'data', '书单管理') +
            (desktop
              ? item('snapshots', 'history', '自动备份') +
                item('pickLocation', 'folder', '更换书库位置') +
                (location.isDefault ? '' : item('resetLocation', 'history', '恢复默认位置'))
              : ''),
        ) +
        (desktop
          ? '<p class="storagePath">' +
            (location.unavailable ? '原书库位置不可用，已暂停写入。' : esc(location.current)) +
            '</p><p class="smallHint">可选择本地同步文件夹。只复制书库文件，窗口偏好、自动备份与缓存保留在本机。</p>'
          : '') +
        '<p class="smallHint">在书单管理中批量添加书籍、恢复备份或导出数据。</p>' +
        '<details class="manageHelp"><summary>快捷键与草稿</summary><p>Ctrl + K 或 / 聚焦搜索，Esc 清空搜索并退出，Ctrl + Enter 保存当前表单。' +
        (desktop ? 'Ctrl + 1 至 4 切换栏目，Ctrl + N 添加，Ctrl + S 保存。' : '') +
        '</p><p>书评和金句的草稿仅暂存本机，保留最近 30 天内的 24 份，未保存草稿不随备份导出。</p></details>' +
        '<p class="smallHint about">页间 · ' +
        (desktop ? '桌面版' : '网页版') +
        ' 2.3.0 · 数据仅保存在' +
        (desktop ? '所选书库目录' : '当前浏览器') +
        '</p>';
      $('#pickSetting').onclick = () => $('#changeScene').click();
      return;
    }
    const command = (id, sym, label) =>
      '<button type="button" class="plain" id="' + id + '">' + mark(sym, 18) + label + '</button>';
    const list = books();
    panel.innerHTML =
      '<p>书架 ' +
      list.filter((b) => b.shelf).length +
      ' 本 · 推荐 ' +
      list.filter((b) => b.rec).length +
      ' 本 · 计划 ' +
      list.filter((b) => b.plan).length +
      ' 项</p>' +
      (disabled
        ? '<p class="softNote">无法读取当前书单。请检查存储权限或使用本机自动备份。</p>'
        : '') +
      group(
        '书单整理',
        item('batch', 'plus', '批量添加') +
          item('clippings', 'import', '导入划线笔记') +
          item('labels', 'folder', '分类与标签') +
          item('collections', 's1', '我的书单') +
          item('bin', 'trash', '回收站 · ' + meta().bin.length) +
          command('refresh', 'star', '补回内置推荐'),
      ) +
      group(
        '数据备份',
        command('download', 'export', '完整备份 JSON') +
          command('restore', 'import', '从备份恢复') +
          (desktop
            ? item('snapshots', 'history', '自动备份') + item('folder', 'folder', '打开数据目录')
            : ''),
      ) +
      '<p class="smallHint">完整备份包含阅读记录、封面、年度目标和回收站。可将 JSON 文件拖入窗口，预览后再恢复。' +
      (desktop ? '换电脑前请先导出完整备份。' : '换设备、移动文件或清理浏览器前请先备份。') +
      '</p>' +
      group(
        '导出到其他应用',
        item('csv', 'grid', '书目表格 CSV') +
          item('notebook', 's1', '阅读手记 MD') +
          item('calendar', 'calendar', '日历文件 ICS'),
      ) +
      '<p class="smallHint">表格含所有书目，手记含书评和摘录，日历含所有阅读计划。</p>';
    if (disabled)
      for (const el of panel.querySelectorAll('button'))
        el.disabled = !(
          desktop &&
          (el.id === 'restore' || ['folder', 'snapshots'].includes(el.dataset.leaf))
        );
  }
  return { enhance, clippings };
}
