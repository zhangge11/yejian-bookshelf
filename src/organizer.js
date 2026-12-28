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
        b.tags?.length,
    );
  actions.notebook = () => {
    const selected = personal();
    if (!selected.length) {
      if (dialog.open) alert('有书架或阅读记录后，就能导出手记。');
      else toast('有书架或阅读记录后，就能导出手记。');
      return;
    }
    named(F.notebook(selected), 'text/markdown', '阅读手记', 'md');
  };
  actions.csv = () => named(F.csv(books()), 'text/csv', '全部书目', 'csv');
  actions.calendar = () => {
    const selected = books().filter((b) => b.plan);
    if (!selected.length) {
      if (dialog.open) alert('先制定一个阅读计划。');
      else toast('先制定一个阅读计划');
      return;
    }
    try {
      named(F.calendar(selected), 'text/calendar', '阅读计划', 'ics');
    } catch (err) {
      alert(err.message);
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
        '<label class="group">每行一本书<textarea class="field" id="batchText" rows="6" placeholder="《时间简史》——史蒂芬·霍金&#10;悉达多 | 赫尔曼·黑塞 | 文学&#10;宇宙"></textarea></label>' +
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
  actions.folder = () => {
    try {
      desktop.OpenFolder();
    } catch {
      alert('无法打开数据目录。');
    }
  };
  actions.snapshots = () => {
    let names;
    try {
      names = JSON.parse(desktop.Snapshots());
    } catch {
      alert('未能读取自动备份。');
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
        button('manage', null, '返回管理', 'plain') +
        '</div>',
    );
    for (const el of all('[data-snapshot]'))
      el.onclick = () => {
        try {
          openBackup(desktop.Snapshot(names[Number(el.dataset.snapshot)].id), actions.snapshots);
        } catch {
          alert('这份自动备份无法读取，请检查文件。');
        }
      };
  };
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
    const restore = $('#restore'),
      downloadAll = $('#download'),
      refresh = $('#refresh');
    const first = panel.querySelector('p');
    panel.innerHTML = '';
    if (!settings) panel.append(first);
    if (settings) {
      panel.insertAdjacentHTML(
        'beforeend',
        '<div class="manageGroup preferences"><h3>外观</h3><div class="preferenceRows">' +
          '<button type="button" id="pickSetting">四季风景<span>' +
          esc($('#changeScene').textContent) +
          mark('right', 16) +
          '</span></button>' +
          '<label for="compactSetting">精简横幅<input type="checkbox" role="switch" id="compactSetting"' +
          (document.documentElement.dataset.banner === 'compact' ? ' checked' : '') +
          '></label></div></div>',
      );
      $('#pickSetting').onclick = () => $('#changeScene').click();
    }
    panel.insertAdjacentHTML(
      'beforeend',
      '<p class="smallHint">' +
        (desktop
          ? '保存在本机，关掉程序后仍会保留。换电脑前建议导出完整备份。'
          : '保存在当前浏览器中。换设备、移动文件或清理浏览器前请先备份。') +
        '</p>' +
        (disabled
          ? '<p class="softNote">无法读取当前书单。请检查存储权限或使用本机自动备份。</p>'
          : '') +
        (settings
          ? ''
          : group(
              '书单整理',
              item('batch', 'plus', '批量添加') +
                item('bin', 'trash', '回收站 · ' + meta().bin.length),
            )) +
        group(
          '数据备份',
          desktop
            ? item('snapshots', 'history', '自动备份') + item('folder', 'folder', '打开数据目录')
            : '',
        ) +
        '<p class="smallHint">完整备份包含阅读记录、封面、年度目标和回收站。支持从旧版备份恢复。</p>' +
        (settings
          ? ''
          : group(
              '导出到其他应用',
              item('csv', 'grid', '书目表格 CSV') +
                item('notebook', 's1', '阅读手记 MD') +
                item('calendar', 'calendar', '日历文件 ICS'),
            ) +
            '<p class="smallHint">表格含所有书目，手记含书评和摘录，日历含所有阅读计划。用完整备份可迁移已保存的内容。</p>') +
        '<details class="manageHelp"><summary>快捷键与草稿</summary><p>Ctrl + K 或 / 聚焦搜索，Esc 清空搜索并退出，Ctrl + Enter 保存当前表单。' +
        (desktop ? 'Ctrl + 1 至 4 切换栏目，Ctrl + N 添加，Ctrl + S 保存。' : '') +
        '</p><p>书评和金句的草稿仅暂存本机，保留最近 30 天内的 24 份，未保存草稿不随备份导出。</p></details>',
    );
    const groups = all('.manageGrid');
    const backups = settings ? groups[0] : groups[1];
    if (settings) {
      refresh.hidden = true;
      panel.append(refresh);
    } else {
      groups[0].append(refresh);
    }
    backups.prepend(downloadAll, restore);
    downloadAll.innerHTML = mark('export', 18) + '完整备份 JSON';
    restore.innerHTML = mark('import', 18) + '从备份恢复';
    refresh.innerHTML = mark('star', 18) + '补回内置推荐';
    if (disabled)
      for (const el of panel.querySelectorAll('button'))
        el.disabled =
          el.id !== 'pickSetting' &&
          !(desktop && (el === restore || ['folder', 'snapshots'].includes(el.dataset.leaf)));
  }
  return { enhance };
}
