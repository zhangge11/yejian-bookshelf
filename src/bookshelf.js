'use strict';

// Shared by the two desktop editions and the offline page. Only the independent
// banner preference is stored here. Reading records still go through the editor.
const Bookshelf = (() => {
  const layoutKey = 'yejian.banner.v1';
  const R = typeof module !== 'undefined' ? require('./reading.js') : Reading;
  function progressInfo(book, today) {
    const p = R.progress(book);
    const atPage = p.unit === 'page' && p.position !== null;
    const position = atPage ? '第 ' + p.position + (p.total ? '/' + p.total : '') + ' 页' : '';
    const caption = [p.percent !== null ? '已读 ' + p.percent + '%' : '', position]
      .filter(Boolean)
      .join(' · ');
    const day = p.last?.day;
    const total = (book.sessions || []).reduce((n, row) => n + row.seconds, 0);
    const recent = [
      day ? '最近阅读 ' + (day === today ? '今天' : day.replaceAll('-', '.')) : '',
      total > 0 ? '累计 ' + R.minutesText(total) : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return { percent: p.percent, caption, recent, day };
  }
  function inProgress(list) {
    return list
      .filter((b) => b.shelf && b.status === 1 && !b.paused)
      .sort((a, b) => b.updated - a.updated);
  }
  function mount(api) {
    const { $, esc, button, mark, cover, localDay, actions, page, selectState, toast, logger } =
      api;
    const root = document.documentElement;
    const stats = $('.stats'),
      tabs = $('.tabs'),
      toggle = $('#toggleBanner');
    let resumeIndex = 0,
      pinned = null,
      queue = [];
    const search = $('#query');
    const hint = search.placeholder;
    const hintSize = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      if (width > 0)
        search.placeholder = width < 104 ? 'Ctrl+K' : width < 186 ? '搜索  ·  Ctrl+K' : hint;
    });
    hintSize.observe(search);

    function readCompact() {
      try {
        return localStorage.getItem(layoutKey) === 'compact';
      } catch {
        return false;
      }
    }
    function setCompact(on, write = false) {
      root.dataset.banner = on ? 'compact' : 'full';
      toggle.setAttribute('aria-expanded', String(!on));
      toggle.setAttribute('aria-label', (toggle.title = on ? '展开横幅' : '精简横幅'));
      const check = $('#compactSetting');
      if (check) check.checked = on;
      if (write) {
        try {
          localStorage.setItem(layoutKey, root.dataset.banner);
        } catch {
          toast('本次切换已生效，无法保存横幅偏好');
        }
      }
    }
    toggle.onclick = () => setCompact(root.dataset.banner !== 'compact', true);
    document.addEventListener('change', (e) => {
      if (e.target.id === 'compactSetting') setCompact(e.target.checked, true);
    });
    window.addEventListener('storage', (e) => {
      if (e.key === layoutKey || e.key === null) setCompact(readCompact());
    });
    setCompact(readCompact());

    // Keep the actual buttons and indicator alive between renders. The slider
    // moves by one segment even if the toolbar is resized mid-transition.
    function controls(counts, labels, filter) {
      const rec = page() === 'rec';
      const kind = rec ? 'collection' : 'status';
      if (tabs.dataset.kind !== kind) {
        tabs.dataset.kind = kind;
        tabs.setAttribute('aria-label', rec ? '加入状态筛选' : '阅读状态筛选');
        tabs.style.setProperty('--segments', labels.length);
        tabs.innerHTML =
          '<span class="segmentIndicator" aria-hidden="true"></span>' +
          labels
            .map(
              (label, i) =>
                '<button type="button" data-filter="' + (i - 1) + '">' + esc(label) + '</button>',
            )
            .join('');
      }
      tabs.style.setProperty('--picked', filter + 1);
      for (const target of tabs.querySelectorAll('button')) {
        const selected = Number(target.dataset.filter) === filter;
        target.classList.toggle('active', selected);
        target.setAttribute('aria-pressed', String(selected));
        target.tabIndex = selected ? 0 : -1;
      }
      const linked = !rec;
      if (stats.dataset.kind !== page() || stats.children.length !== counts.length) {
        stats.dataset.kind = page();
        stats.innerHTML = counts
          .map(([, label], i) => {
            const text = '<b></b>' + esc(label);
            return linked
              ? '<button type="button" data-stat="' +
                  (i - 1) +
                  '" aria-controls="books">' +
                  text +
                  '</button>'
              : '<span>' + text + '</span>';
          })
          .join('');
      }
      counts.forEach(([n, label], i) => {
        const node = stats.children[i];
        node.querySelector('b').textContent = String(n);
        if (linked) {
          node.setAttribute('aria-pressed', String(filter === i - 1));
          node.title = '查看' + labels[i] + (i === 0 ? label.replace(/^本/, '') : '书籍');
        }
      });
    }
    tabs.onclick = (e) => {
      const target = e.target.closest('button[data-filter]');
      if (target) selectState(Number(target.dataset.filter));
    };
    stats.onclick = (e) => {
      const target = e.target.closest('button[data-stat]');
      if (target) selectState(Number(target.dataset.stat));
    };
    tabs.onkeydown = (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
      const items = [...tabs.querySelectorAll('button')];
      const i = items.indexOf(e.target);
      if (i < 0) return;
      const k = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: items.length - 1 }[e.key];
      if (k === undefined) return;
      e.preventDefault();
      const target = items[(k + items.length) % items.length];
      target.click();
      target.focus({ preventScroll: true });
    };

    const timerLabel = (id) => (logger.getTimer()?.book === id ? '查看计时' : '计时');
    function updateWatch(el, book) {
      if (!el || !book) return;
      const label = timerLabel(book.id);
      const text = el.querySelector('.timerLabel');
      if (text && text.textContent !== label) text.textContent = label;
      if (el.title !== label) el.title = label;
      const desc = label + '《' + book.title + '》';
      if (el.getAttribute('aria-label') !== desc) el.setAttribute('aria-label', desc);
    }
    function syncWatch(card, book) {
      updateWatch(card.querySelector('.jacketActions [data-leaf="watch"]'), book);
    }
    // Starting or discarding a timer does not re-render the library. Keep both
    // shortcuts current without rebuilding cards or doing any work per tick.
    $('#timerPill').addEventListener('timerchange', ({ detail }) => {
      for (const el of api.all(
        '.resumeActions [data-leaf="watch"], .jacketActions [data-leaf="watch"]',
      )) {
        if (el.dataset.b !== detail.previous && el.dataset.b !== detail.active) continue;
        updateWatch(el, api.find(el.dataset.b));
      }
    });
    function jacket(book, art, grid) {
      const caption = esc(book.title);
      const quick = (action, symbol, label) =>
        button(
          action,
          book,
          mark(symbol, 17) +
            (action === 'watch' ? '<span class="timerLabel" hidden>' + label + '</span>' : ''),
          'jacketAction',
          '',
          ' title="' + label + '" aria-label="' + label + '《' + caption + '》"',
        );
      const p = book.status === 1 && grid ? R.progress(book) : null;
      const badge =
        p && p.label
          ? '<span class="jacketBadge" aria-hidden="true">' +
            esc(p.percent !== null ? p.percent + '%' : p.label) +
            '</span>'
          : '';
      const line =
        p?.percent != null
          ? '<span role="progressbar" aria-label="阅读进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' +
            p.percent +
            '" class="jacketLine"><i style="width:' +
            p.percent +
            '%"></i></span>'
          : '';
      return (
        '<div class="jacket">' +
        art +
        (book.status === 1 && book.paused
          ? button(
              'holdBook',
              book,
              '暂缓',
              'pauseChip',
              '',
              ' title="恢复在读" aria-label="恢复在读《' + caption + '》"',
            )
          : '') +
        badge +
        line +
        '<div class="jacketActions" role="group" aria-label="快捷操作">' +
        quick('log', 'edit', '记进度') +
        quick('watch', 'watch', timerLabel(book.id)) +
        quick('detail', 's1', '查看详情') +
        '</div></div>'
      );
    }
    function switcher() {
      if (queue.length < 2) return '';
      return (
        '<div class="bookSwitch">' +
        button(
          'cycle',
          null,
          mark('prevBook', 16),
          'switchBook',
          '-1',
          ' title="上一本" aria-label="上一本在读书籍"',
        ) +
        '<span>' +
        (resumeIndex + 1) +
        ' / ' +
        queue.length +
        '</span>' +
        button(
          'cycle',
          null,
          mark('nextBook', 16),
          'switchBook',
          '1',
          ' title="下一本" aria-label="下一本在读书籍"',
        ) +
        '</div>'
      );
    }
    function resumeMarkup() {
      const b = queue[resumeIndex];
      const p = progressInfo(b, localDay());
      const estimate = R.speedText(b);
      const info = p.recent || R.planPace(b, localDay()) || '还没有阅读记录';
      const title = esc(b.title);
      const caption = esc(p.caption || '尚未记录进度');
      const action = '<span class="timerLabel">' + timerLabel(b.id) + '</span>';
      return (
        '<div class="resumeCopy" aria-live="polite" aria-atomic="true">' +
        '<button type="button" class="resumeBook" data-leaf="detail" data-b="' +
        esc(b.id) +
        '" title="' +
        title +
        '">' +
        cover(b) +
        '<span class="resumeTitle"><small>继续阅读</small>' +
        '<strong class="ellipsis">' +
        title +
        '</strong></span></button>' +
        '<div class="resumeProgress"><div class="resumeText"><strong title="' +
        caption +
        '">' +
        caption +
        '</strong><span class="ellipsis" title="' +
        esc(info) +
        '">' +
        esc(info) +
        '</span></div>' +
        '<div class="resumeTrack"' +
        (p.percent === null
          ? ' aria-hidden="true"'
          : ' role="progressbar" aria-label="阅读进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' +
            p.percent +
            '"') +
        '><i style="width:' +
        (p.percent ?? 0) +
        '%"></i></div>' +
        (estimate
          ? '<span class="speedHint ellipsis" title="' +
            esc(estimate) +
            '">' +
            esc(estimate) +
            '</span>'
          : '') +
        '</div></div>' +
        '<div class="resumeActions">' +
        button('log', b, mark('edit', 16) + '记进度', 'plain') +
        button('watch', b, mark('watch', 17) + action, 'primary') +
        '</div>' +
        switcher()
      );
    }
    function resume(list) {
      const host = $('#extraShelf');
      queue = inProgress(list);
      resumeIndex = queue.findIndex((b) => b.id === pinned);
      if (resumeIndex < 0) {
        pinned = null;
        resumeIndex = 0;
      }
      host.hidden = !queue.length;
      host.innerHTML = queue.length
        ? '<section class="resume" aria-label="继续阅读">' + resumeMarkup() + '</section>'
        : '';
    }
    actions.cycle = (_, direction, el) => {
      if (queue.length < 2) return;
      const focus = el.matches(':focus-visible');
      resumeIndex = (resumeIndex + Number(direction) + queue.length) % queue.length;
      pinned = queue[resumeIndex].id;
      $('.resume').innerHTML = resumeMarkup();
      if (focus) $('.bookSwitch [data-value="' + direction + '"]').focus({ preventScroll: true });
    };
    return { controls, jacket, resume, syncWatch };
  }
  return { mount, progressInfo, inProgress };
})();

if (typeof module !== 'undefined') module.exports = Bookshelf;
