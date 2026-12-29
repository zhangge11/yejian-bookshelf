'use strict';

// Desktop-only coordinator. The web edition retains its original localStorage keys.
function createStorage(api) {
  const { $, dialog, desktop, saved, locked, dirty, ask, modal, toast, esc, decode, pack, adopt } =
    api;
  if (!desktop) return { key: (name) => name };
  const host = window.chrome.webview;
  const banner = $('#diskNotice');
  const reload = $('#reloadLibrary');
  const info = () => JSON.parse(desktop.StorageInfo());
  let scope = info().scope;
  const key = (name) => (scope ? name + '.' + scope : name);
  function locate() {
    // A modal makes the page underneath inert. Keep reload reachable in either state.
    if (dialog.open && dialog.querySelector('.mhead')) {
      if (banner.parentNode !== dialog) dialog.querySelector('.mhead').after(banner);
    } else if (banner.parentNode !== $('main')) $('#welcome').before(banner);
  }
  const watch = new MutationObserver(locate);
  watch.observe(dialog, { attributes: true, attributeFilter: ['open'], childList: true });
  function notice(message) {
    locate();
    banner.hidden = !message;
    banner.querySelector('span').textContent = message || '';
  }
  function conflict() {
    notice('检测到书库在外部更新');
    host.postMessage('yejian-disk|check');
  }
  function load() {
    try {
      const state = Interaction.snapshot(desktop.Read());
      if (state.raw === null) throw Error();
      const incoming = decode(state.raw, true);
      notice('');
      adopt(incoming, state.revision, false);
      toast('已重新加载书库');
    } catch {
      notice('暂时无法读取外部更新，当前书库已保留');
      toast('请等待同步完成，或到设置检查书库位置。');
    }
  }
  reload.onclick = () => {
    if ($('#question')) return;
    if (dirty())
      ask('放弃未保存的修改并重新加载？', '当前表单的修改还没有写入书库。', '重新加载', load, true);
    else load();
  };
  function showPreview(data) {
    if (data.error) return toast(data.error);
    if (!dialog.open || !$('.manage .storagePath') || dirty() || $('#question')) return;
    let state, incoming;
    try {
      state = Interaction.snapshot(desktop.InspectLocation(data.id));
    } catch {
      return toast('无法读取该目录中的书库，请检查文件、权限或可用空间。');
    }
    const exists = state.raw !== null;
    if (exists) {
      try {
        incoming = decode(state.raw, true);
      } catch {
        /* A damaged target may only be backed up and replaced. */
      }
    }
    const options = [];
    if (incoming) options.push(['use', '直接使用目标书库', '保留两处原文件，只切换当前书库。']);
    if (!exists && data.isDefault && locked() && info().unavailable)
      options.push([
        'new',
        '新建默认书库',
        '原位置不可用。本机将从内置推荐开始，原目录中的文件不会改动。',
      ]);
    if (!locked())
      options.push(
        exists
          ? [
              'replace',
              '备份后覆盖迁移',
              '先在本机备份目标文件，再用当前书库的副本替换它。原目录保持不变。',
            ]
          : ['copy', '复制并切换', '将当前书库复制到这里，保留原目录的副本。'],
      );
    const note = !exists
      ? '目标目录中还没有 library.json。'
      : incoming
        ? '目标书库共有 ' +
          incoming.books.length +
          ' 本书，其中书架 ' +
          incoming.books.filter((b) => b.shelf).length +
          ' 本、推荐 ' +
          incoming.books.filter((b) => b.rec).length +
          ' 本。'
        : '已有 library.json，但文件未通过检查，无法直接使用。';
    modal(
      data.isDefault ? '恢复默认位置' : '更换书库位置',
      '<div id="locationPreview"><p class="storagePath">' +
        esc(data.path) +
        '</p>' +
        '<p class="softNote">' +
        note +
        '</p>' +
        options
          .map(
            ([mode, label, desc]) =>
              '<button class="locationChoice" type="button" data-switch="' +
              mode +
              '"><strong>' +
              label +
              '</strong><span>' +
              desc +
              '</span></button>',
          )
          .join('') +
        (options.length
          ? '<p class="smallHint">自动备份、计时和未保存的草稿留在本机，按书库分别保存。更换前会暂停计时。</p>'
          : '<p class="smallHint">当前书库不可读。请先连接原目录，或选择一个已有可用书库的文件夹。</p>') +
        '<div class="foot"><button type="button" class="plain" data-leaf="settings">返回设置</button></div></div>',
    );
    const change = (mode) => {
      if (!options.some(([k]) => k === mode)) return;
      try {
        const current = mode === 'new' ? api.initial() : pack();
        const result = desktop.SwitchLocation(
          data.id,
          mode,
          saved() ?? 'missing',
          mode === 'use' ? '' : JSON.stringify(current),
        );
        if (result === 'RevisionConflict') return conflict();
        const revision = Interaction.savedRevision(result);
        if (!revision) return toast(result || '切换失败，原书库已保留。');
        api.pause();
        scope = info().scope;
        notice('');
        adopt(mode === 'use' ? incoming : current, revision, true);
        toast(
          mode === 'use'
            ? '已切换到目标书库'
            : mode === 'new'
              ? '已新建默认书库'
              : '书库已复制并切换',
        );
        host.postMessage('yejian-disk|check');
      } catch {
        toast('未能确认书库位置，请在设置中核对。');
      }
    };
    for (const el of dialog.querySelectorAll('[data-switch]'))
      el.onclick = () => {
        const mode = el.dataset.switch;
        if (mode === 'replace')
          ask(
            '备份后覆盖目标书库？',
            '两份书库不会自动合并。目标原文件会先保存在本机自动备份中。',
            '备份并覆盖',
            () => change(mode),
            true,
            '取消',
          );
        else if (mode === 'new')
          ask(
            '在默认位置新建书库？',
            '原目录的书库仍然保留。恢复连接后，可在设置中重新选择该目录。',
            '新建书库',
            () => change(mode),
            false,
            '取消',
          );
        else change(mode);
      };
  }
  host.addEventListener('message', ({ data }) => {
    if (data?.type === 'yejian-location') showPreview(data);
    if (data?.type === 'yejian-disk' && data.scope === scope) {
      if (data.revision === (saved() ?? 'missing')) notice('');
      else
        notice(
          data.revision === 'unavailable'
            ? '暂时无法读取书库，请检查同步状态'
            : '检测到书库在外部更新',
        );
    }
  });
  return {
    info,
    key,
    conflict,
    choose: (reset) => host.postMessage('yejian-location|' + (reset ? 'default' : 'choose')),
  };
}
