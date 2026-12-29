'use strict';

function createTrail(api) {
  const {
    $,
    all,
    books,
    localDay,
    esc,
    button,
    mark,
    actions,
    modal,
    dialog,
    detail,
    cover,
    commit,
    meta,
    notify,
    toast,
    render,
    selectBox,
    download,
    logBook,
    readClock,
    go,
  } = api;
  const R = Reading;
  const root = $('#footprints');
  let section = 'month',
    date = localDay(),
    kind = 'all',
    bookId = '',
    text = '',
    shown = 24;
  let focusYear = date.slice(0, 4),
    items = [],
    days = new Map(),
    pick = -1;
  const kinds = { all: '全部', quote: '金句', review: '书评', notes: '笔记', session: '随手记' };
  const openBook = (b) => button('detail', b, esc(b.title), 'openBook');
  function switcher(map, key, attr, label) {
    return (
      '<div class="seg" role="group" aria-label="' +
      label +
      '">' +
      Object.entries(map)
        .map(
          ([id, v]) =>
            '<button type="button" ' +
            attr +
            '="' +
            id +
            '" aria-pressed="' +
            (key === id) +
            '">' +
            v +
            '</button>',
        )
        .join('') +
      '</div>'
    );
  }
  function metric(n, label) {
    return '<div class="metric"><strong>' + n + '</strong><span>' + label + '</span></div>';
  }
  function metrics(period, year) {
    const info = R.summary(days, period);
    return (
      '<div class="metrics' +
      (year ? ' yearly' : '') +
      '">' +
      metric(info.days + ' 天', '有阅读记录') +
      metric(R.minutesText(info.seconds), '阅读时长') +
      metric(info.count + ' 本', '读完的书') +
      metric(info.sessions + ' 次', '进度记录') +
      (year
        ? metric(year.streak + ' 天', '当前连续阅读') +
          metric(year.longest + ' 天', '当年最长连续阅读')
        : '') +
      '</div>'
    );
  }
  function renderDay() {
    const entries = days.get(date) || [];
    const dateText = Number(date.slice(5, 7)) + ' 月 ' + Number(date.slice(8)) + ' 日';
    const today = localDay(),
      future = date > today;
    const plans = books().filter(
      (b) => b.plan && b.plan.start <= date && b.plan.end >= date && b.status !== 2,
    );
    const labels = entries
      .slice()
      .reverse()
      .map(({ book: b, session: s, at, round }) => {
        const line = s
          ? [
              s.seconds ? R.minutesText(s.seconds) : '',
              R.positionText(s),
              R.roundOf(b) > 1 ? '第 ' + s.round + ' 轮' : '',
            ]
              .filter(Boolean)
              .join(' · ') || '随手记'
          : [at.slice(11), round > 1 ? '第 ' + round + ' 次读完' : '读完']
              .filter(Boolean)
              .join(' · ');
        return (
          '<div class="dayRow"><div class="row space"><div>' +
          openBook(b) +
          '<div class="subtle">' +
          line +
          '</div></div>' +
          (s ? button('editLog', b, '编辑', 'textBtn', s.id) : mark('checked', 22)) +
          '</div>' +
          (s?.note ? '<p>' + esc(s.note) + '</p>' : '') +
          '</div>'
        );
      })
      .join('');
    return (
      '<div class="dayDetails"><div class="row space"><h3>' +
      dateText +
      (date === today ? ' · 今天' : '') +
      '</h3>' +
      (future
        ? ''
        : button(
            'addDay',
            null,
            mark('plus', 16) + (date === today ? '记一次' : '补记'),
            'textBtn',
            date,
          )) +
      '</div>' +
      (labels ||
        '<p class="smallHint">' + (future ? '这一天还没到。' : '这一天还没有阅读记录。') + '</p>') +
      (plans.length
        ? '<h4>计划中的书</h4>' +
          plans
            .map(
              (b) =>
                '<div class="row space dayPlan">' +
                openBook(b) +
                (date === today ? button('log', b, '记进度', 'textBtn') : '') +
                '</div>',
            )
            .join('')
        : '') +
      '</div>'
    );
  }
  function monthView() {
    const period = date.slice(0, 7),
      today = localDay();
    const { blank, dates } = R.calendar(period);
    const head =
      '<div class="row space calHeader"><div class="row"><label class="monthPick"><input type="month" min="0001-01" max="9999-12" value="' +
      period +
      '" id="pickMonth" aria-label="选择月份"></label>' +
      button('today', null, '今天', 'textBtn') +
      '</div>' +
      '<div class="row monthBtns">' +
      button('monthShift', null, '上月', 'lineBtn', '-1') +
      button('monthShift', null, '下月', 'lineBtn', '1') +
      '</div></div>';
    const weekday = [...'一二三四五六日'].map((s) => '<span>' + s + '</span>').join('');
    const grid = dates
      .map((day, i) => {
        const records = days.get(day) || [];
        const done = records.filter((r) => r.at).length;
        const seconds = records.reduce((n, r) => n + (r.session?.seconds || 0), 0);
        const level = !records.length ? 0 : seconds >= 3600 ? 3 : seconds >= 1200 ? 2 : 1;
        const description =
          day +
          (records.length
            ? ' · ' + records.length + ' 条 · ' + R.minutesText(seconds)
            : ' 暂无记录') +
          (done ? ' · 读完 ' + done + ' 次' : '');
        return (
          '<button type="button" class="calCell level' +
          level +
          (day === today ? ' today' : '') +
          '" data-day="' +
          day +
          '" aria-label="' +
          description +
          '" title="' +
          description +
          '" aria-pressed="' +
          (day === date) +
          '">' +
          (i + 1) +
          (done ? '<span class="readDot"></span>' : '') +
          '</button>'
        );
      })
      .join('');
    return (
      metrics(period) +
      '<div class="trailPair"><section class="panel">' +
      head +
      '<div class="calendarGrid">' +
      weekday +
      '<i></i>'.repeat(blank) +
      grid +
      '</div>' +
      '<div class="calLegend"><span><i class="readDot"></i>读完</span><span>有记录<i class="level1"></i><i class="level2"></i><i class="level3"></i>1 小时以上</span></div></section>' +
      '<section class="panel dayPanel">' +
      renderDay() +
      '</section></div>'
    );
  }
  function setPeriod(p) {
    if (!R.validDate(p + '-01')) return;
    const today = localDay();
    date = today.startsWith(p) ? today : R.summary(days, p).dates[0] || p + '-01';
    focusYear = p.slice(0, 4);
    section = 'month';
    display();
  }
  actions.addDay = (_, day) => logBook(day);
  actions.today = () => {
    date = localDay();
    focusYear = date.slice(0, 4);
    display();
  };
  actions.monthShift = (_, step) => {
    const d = new Date(date.slice(0, 7) + '-01T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() + Number(step));
    if (d.getUTCFullYear() >= 1 && d.getUTCFullYear() <= 9999)
      setPeriod(d.toISOString().slice(0, 7));
  };
  actions.seeMonth = (_, p) => setPeriod(p);
  function yearGrid(year) {
    const selected =
      year.cells.find((cell) => cell.day === localDay()) ||
      year.cells.find((cell) => cell.level) ||
      year.cells[0];
    const axis =
      '<div class="heatAxis" aria-hidden="true">' +
      ['一', '', '三', '', '五', '', '日'].map((n) => '<span>' + n + '</span>').join('') +
      '</div>';
    function half(start, end) {
      const months = [],
        buttons = [];
      for (const { day, seconds, finished, level, week, weekday } of year.cells) {
        if (week < start || week >= end) continue;
        const col = week - start + 1;
        if (day.endsWith('-01'))
          months.push(
            '<small style="grid-column:' +
              col +
              ';grid-row:1">' +
              Number(day.slice(5, 7)) +
              ' 月</small>',
          );
        const label = day + ' · ' + R.minutesText(seconds) + ' · 读完 ' + finished + ' 本';
        buttons.push(
          '<button type="button" style="grid-column:' +
            col +
            ';grid-row:' +
            (weekday + 2) +
            '" data-level="' +
            level +
            '" data-heat="' +
            day +
            '" aria-label="' +
            label +
            '" title="' +
            label +
            '" tabindex="' +
            (day === selected.day ? '0' : '-1') +
            '">' +
            (finished ? '<i></i>' : '') +
            '</button>',
        );
      }
      return (
        '<div class="heatHalf" style="--weeks:' +
        (end - start) +
        '">' +
        axis +
        '<div class="heatDays">' +
        months.join('') +
        buttons.join('') +
        '</div></div>'
      );
    }
    return (
      '<section class="panel heatPanel"><div class="row space"><h3>全年阅读</h3>' +
      '<span class="heatKey"><i class="readDot"></i>读完<span>少</span>' +
      [0, 1, 2, 3, 4].map((n) => '<i data-level="' + n + '"></i>').join('') +
      '多</span></div>' +
      '<div class="heatGrid" role="group" aria-label="全年阅读热力图，按方向键选择日期">' +
      half(0, 26) +
      half(26, year.weeks) +
      '</div>' +
      '<p class="smallHint" id="heatHint">选择一天查看记录。颜色越浓，阅读越久。圆点代表读完。</p></section>'
    );
  }
  function heatHint(e) {
    const cell = e.target.closest('[data-heat]');
    if (cell) $('#heatHint').textContent = cell.title + ' · 查看这一天';
  }
  root.addEventListener('pointerover', heatHint);
  root.addEventListener('focusin', heatHint);
  root.addEventListener('keydown', (e) => {
    if (!e.target.matches('[data-heat]')) return;
    const cells = all('[data-heat]');
    const i = cells.indexOf(e.target);
    const delta = {
      ArrowRight: 7,
      ArrowLeft: -7,
      ArrowUp: -1,
      ArrowDown: 1,
      Home: -i,
      End: cells.length - i - 1,
    }[e.key];
    if (delta === undefined) return;
    e.preventDefault();
    const to = cells[i + delta];
    if (to) {
      e.target.tabIndex = -1;
      to.tabIndex = 0;
      to.focus();
    }
  });
  function yearView() {
    const stats = R.summary(days, focusYear);
    const year = R.heatmap(days, focusYear, localDay());
    const rate = meta().goals[focusYear] || 0;
    const fraction = rate ? Math.min(100, (100 * stats.count) / rate) : 0;
    const current = Number(localDay().slice(0, 4));
    const years = new Set([
      focusYear,
      ...[...days.keys()].map((s) => s.slice(0, 4)),
      ...Object.keys(meta().goals),
      ...Array.from({ length: 12 }, (_, i) => String(current + 1 - i)),
    ]);
    const months = Array.from({ length: 12 }, (_, i) =>
      R.summary(days, focusYear + '-' + R.pad(i + 1)),
    );
    const max = Math.max(1, ...months.map((s) => s.days));
    const bars = months
      .map((s, i) => {
        const m = i + 1;
        return (
          '<button data-leaf="seeMonth" data-value="' +
          focusYear +
          '-' +
          R.pad(m) +
          '" title="' +
          m +
          ' 月 · 阅读 ' +
          s.days +
          ' 天 · 读完 ' +
          s.count +
          ' 本" aria-label="查看 ' +
          m +
          ' 月，阅读 ' +
          s.days +
          ' 天"><small>' +
          (s.days || '') +
          '</small><span style="height:' +
          (s.days ? Math.max(4, (s.days * 106) / max) : 3) +
          'px"></span>' +
          m +
          '</button>'
        );
      })
      .join('');
    const breakdown = stats.categories
      .map(
        ([name, n]) =>
          '<div class="barCategory"><span>' +
          esc(name) +
          '</span><i><b style="width:' +
          Math.max(1, (n / stats.count) * 100) +
          '%"></b></i><strong>' +
          n +
          ' 本</strong></div>',
      )
      .join('');
    const finished = stats.finishes
      .map(
        ({ book: b, at, round }) =>
          '<button class="finishItem" data-leaf="detail" data-b="' +
          b.id +
          '">' +
          cover(b) +
          '<span><strong>' +
          esc(b.title) +
          '</strong><small>' +
          at.slice(5, 10).replace('-', ' 月 ') +
          ' 日' +
          (round > 1 ? ' · 第 ' + round + ' 次' : '') +
          (b.rating ? ' · ' + b.rating + ' 星' : '') +
          '</small></span></button>',
      )
      .join('');
    const undated = books().filter((b) => b.status === 2 && !b.finishedAt);
    return (
      '<section class="panel yearLine"><div class="row space">' +
      selectBox(
        'yearPicker',
        '选择年份',
        [...years]
          .sort()
          .reverse()
          .map((y) => [y, y + ' 年']),
        focusYear,
      ) +
      '<div class="row yearBtns">' +
      button('goal', null, rate ? '调整目标' : '设置目标', 'lineBtn') +
      button('yearCard', null, mark('photo', 16) + '年度卡片', 'lineBtn') +
      '</div></div>' +
      (rate
        ? '<div class="goalBox"><div class="row space"><strong>年度目标 · ' +
          stats.count +
          ' / ' +
          rate +
          ' 本</strong><span>' +
          (stats.count >= rate ? '已经达成' : Math.round(fraction) + '%') +
          '</span></div><div class="meter"><i style="width:' +
          fraction +
          '%"></i></div></div>'
        : '') +
      '</section>' +
      metrics(focusYear, year) +
      yearGrid(year) +
      '<div class="trailPair yearPair"><section class="panel"><h3>每月阅读天数</h3><div class="bars">' +
      bars +
      '</div><p class="smallHint">点月份查看当天的阅读记录。</p></section>' +
      '<section class="panel"><h3>读完的书来自哪些领域</h3><div class="categoriesChart">' +
      (breakdown || '<p class="smallHint">记下第一本书的读完日期后，这里会按分类汇总。</p>') +
      '</div></section></div>' +
      '<section class="panel yearShelf"><div class="row space"><h3>这一年读完的书</h3><span class="subtle">' +
      stats.count +
      ' 本 · 共读完 ' +
      stats.finishes.length +
      ' 次</span></div>' +
      (finished
        ? '<div class="finishGrid">' + finished + '</div>'
        : '<p class="smallHint">这一年还没有记下读完的日期。</p>') +
      (undated.length
        ? '<details class="undated"><summary>还有 ' +
          undated.length +
          ' 本已读书未记日期，点此补记</summary><div class="tagCloud">' +
          undated.map((b) => button('finished', b, esc(b.title), 'lineBtn')).join('') +
          '</div></details>'
        : '') +
      '<p class="smallHint">按记录日期统计，重读同一本书只计一本。未填日期的已读书不会计入年度目标。</p></section>'
    );
  }
  actions.goal = () => {
    const before = meta().goals[focusYear];
    modal(
      '年度阅读目标',
      '<form id="goalForm"><label class="group topField">' +
        focusYear +
        ' 年想读完多少本书<input class="field" type="number" min="1" max="9999" inputmode="numeric" required placeholder="填写本数" value="' +
        (before || '') +
        '" id="goalCount"></label><p class="smallHint">随时可以调整或取消，阅读记录都会保留。</p><div class="foot">' +
        (before
          ? '<button type="button" class="textBtn red startSide" id="unsetGoal">取消目标</button>'
          : '') +
        button('close', null, '返回', 'plain') +
        '<button class="primary">保存目标</button></div></form>',
    );
    function change(n) {
      const m = meta(),
        goals = { ...m.goals };
      if (n) goals[focusYear] = n;
      else delete goals[focusYear];
      if (commit(books(), { ...m, goals })) {
        dialog.close();
        render();
        toast(n ? '年度目标已更新' : '已取消年度目标');
      }
    }
    if (before) $('#unsetGoal').onclick = () => change(null);
    $('#goalForm').onsubmit = (e) => {
      e.preventDefault();
      change(Number($('#goalCount').value));
    };
  };
  function entryCard(item, index) {
    const { book: b, kind: k, text: value, location } = item;
    const title = esc(b.title);
    const edit =
      k === 'session'
        ? button('editLog', b, '编辑', 'textBtn', item.idx)
        : k === 'notes'
          ? button('edit', b, '编辑', 'textBtn')
          : button('editEntry', b, '编辑', 'textBtn', index);
    return (
      '<article class="panel snippet"><div class="row space"><span class="kind">' +
      mark(k === 'quote' ? 'quote' : 'edit', 16) +
      kinds[k] +
      '</span><span class="subtle">' +
      esc(location) +
      '</span></div>' +
      '<div class="snippetText' +
      (k === 'quote' ? ' quoted' : '') +
      '">' +
      esc(value) +
      '</div>' +
      (item.note ? '<div class="quoteNote"><b>我的批注</b>' + esc(item.note) + '</div>' : '') +
      '<div class="where">' +
      button('detail', b, '《' + title + '》', 'openBook') +
      (b.author ? '<span>' + esc(b.author) + '</span>' : '') +
      '</div>' +
      '<div class="row snippetActions">' +
      (k === 'quote'
        ? button('quoteCard', b, mark('photo', 16) + '制卡', 'textBtn', item.idx)
        : '') +
      button('copyEntry', b, '复制', 'textBtn', index) +
      edit +
      '</div></article>'
    );
  }
  function renderEntries() {
    items = R.entries(books(), kind, text, bookId);
    if (pick >= items.length) pick = -1;
    const count = items.length;
    const html =
      pick >= 0 ? entryCard(items[pick], pick) : items.slice(0, shown).map(entryCard).join('');
    $('#extracts').innerHTML =
      '<div class="row space entryTools"><span class="subtle" role="status">' +
      (pick >= 0 ? '随机回顾 · ' : '') +
      '共 ' +
      count +
      ' 条</span><div class="row">' +
      (pick >= 0 ? button('allEntries', null, '看全部', 'textBtn') : '') +
      (count > 1
        ? button('shuffle', null, mark('dice', 17) + (pick >= 0 ? '换一条' : '随便翻翻'), 'lineBtn')
        : '') +
      '</div></div>' +
      (html
        ? '<div class="entryGrid' + (pick >= 0 ? ' chosen' : '') + '">' + html + '</div>'
        : '<div class="panel noTrail">' +
          mark('quote', 32) +
          '<h3>' +
          (text || bookId ? '没有找到匹配的记录' : '留住读到的好句子') +
          '</h3><p>' +
          (text || bookId
            ? '换个关键词或切换类型看看。'
            : '点开书名，写一篇书评、记下想法或摘录金句，就能在这里重温。') +
          '</p>' +
          button(
            text || bookId ? 'clearEntries' : 'shelf',
            null,
            text || bookId ? '清空筛选' : '回到书架',
            'plain',
          ) +
          '</div>') +
      (count > shown && pick < 0
        ? '<div class="center">' + button('moreEntries', null, '再看一些', 'plain') + '</div>'
        : '');
    Interaction.highlight(
      $('#extracts'),
      '.snippetText, .quoteNote, .snippet .subtle, .where span, .where .openBook',
      text,
    );
  }
  actions.clearEntries = () => {
    text = '';
    bookId = '';
    kind = 'all';
    pick = -1;
    display();
  };
  actions.moreEntries = () => {
    shown += 24;
    renderEntries();
  };
  actions.allEntries = () => {
    pick = -1;
    renderEntries();
  };
  actions.shuffle = () => {
    if (items.length < 2) return;
    const next = Math.floor(Math.random() * (pick < 0 ? items.length : items.length - 1));
    pick = pick >= 0 && next >= pick ? next + 1 : next;
    renderEntries();
  };
  actions.editEntry = (b, index) => {
    const info = items[Number(index)];
    if (info && info.book.id === b.id) api.journalEditor(b, info.kind, info.idx);
  };
  actions.copyEntry = async (b, index) => {
    const row = items[Number(index)];
    const value =
      row.text +
      '\n\n' +
      [b.author, '《' + b.title + '》', row.location].filter(Boolean).join(' · ');
    try {
      await navigator.clipboard.writeText(value);
      toast('已复制文字和出处');
    } catch {
      modal(
        '复制内容',
        '<textarea class="field" readonly rows="9" aria-label="可复制的文字" id="copyBox">' +
          esc(value) +
          '</textarea><p class="smallHint">请复制选中的文字。</p>',
      );
      $('#copyBox').select();
    }
  };
  function display() {
    days = R.timeline(books());
    const info = R.summary(days, '');
    const quotes = books().reduce((n, b) => n + (b.quotes?.length || 0), 0);
    $('.stats').innerHTML = [
      [info.days, '天阅读'],
      [info.count, '本已读'],
      [quotes, '条金句'],
    ]
      .map(([n, s]) => '<span><b>' + n + '</b>' + s + '</span>')
      .join('');
    const journal = section === 'shelf';
    const sources = journal
      ? books()
          .filter((b) => b.review || b.notes || b.quotes?.length || b.sessions?.some((s) => s.note))
          .sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'))
      : [];
    if (journal && !sources.some((b) => b.id === bookId)) bookId = '';
    root.innerHTML =
      '<div class="row trailTabs">' +
      switcher(
        { month: '阅读日历', year: '年度回顾', shelf: '摘录本' },
        section,
        'data-part',
        '足迹视图',
      ) +
      (journal ? button('notebook', null, mark('export', 17) + '导出手记', 'lineBtn') : '') +
      '</div>' +
      (section === 'month'
        ? monthView()
        : section === 'year'
          ? yearView()
          : '<div class="row entryFilter">' +
            switcher(kinds, kind, 'data-kind', '内容类型') +
            selectBox(
              'entryBookFilter',
              '按书籍筛选',
              [['', '全部书籍'], ...sources.map((b) => [b.id, b.title])],
              bookId,
            ) +
            '<label class="search">' +
            mark('search') +
            '<input id="entrySearch" type="search" placeholder="搜索摘录、书名或出处  ·  Ctrl+K" aria-keyshortcuts="Control+k /" aria-label="搜索摘录本" value="' +
            esc(text) +
            '"></label></div><div id="extracts"></div>');
    if (journal) {
      $('#entryBookFilter').onchange = (e) => {
        bookId = e.target.value;
        shown = 24;
        pick = -1;
        renderEntries();
      };
      renderEntries();
      Interaction.bindSearch($('#entrySearch'), (value) => {
        text = value;
        shown = 24;
        pick = -1;
        renderEntries();
      });
    }
    if ($('#pickMonth')) $('#pickMonth').onchange = (e) => setPeriod(e.target.value);
    if ($('#yearPicker'))
      $('#yearPicker').onchange = (e) => {
        focusYear = e.target.value;
        display();
      };
  }
  root.addEventListener('click', (e) => {
    const el = e.target.closest('button');
    if (!el) return;
    const data = el.dataset;
    if (data.heat) {
      date = data.heat;
      section = 'month';
      display();
      const cell = $('.calCell[aria-pressed="true"]');
      cell.focus({ preventScroll: true });
      cell.scrollIntoView({ block: 'nearest' });
    } else if (data.part) {
      section = data.part;
      display();
      $('#footprints [data-part="' + section + '"]').focus({ preventScroll: true });
    } else if (data.kind) {
      kind = data.kind;
      pick = -1;
      shown = 24;
      display();
      $('#footprints [data-kind="' + kind + '"]').focus({ preventScroll: true });
    } else if (data.day) {
      date = data.day;
      for (const cell of all('[data-day]')) cell.setAttribute('aria-pressed', String(cell === el));
      $('.dayPanel').innerHTML = renderDay();
    }
  });
  function showCard(data, name, back) {
    const theme = localStorageTheme();
    modal(
      data.year ? '年度卡片' : '金句卡片',
      '<section class="poster"><canvas aria-label="保存前预览"></canvas><div class="row pageSteps" hidden><button id="lastCard" class="textBtn">上一张</button><span></span><button id="nextCard" class="textBtn">下一张</button></div>' +
        switcher(
          { pine: '松风', moon: '星夜', rose: '晚霞', season: '跟随四季' },
          theme,
          'data-palette',
          '卡片配色',
        ) +
        (data.book
          ? '<label class="check" id="cardCoverChoice" hidden><input type="checkbox" id="showCardCover">显示书封</label>'
          : '') +
        '<div class="foot"><button class="plain" id="cardBack">返回</button><button id="copyCard" class="plain">复制图片</button><button class="primary" id="saveCard">' +
        mark('export', 17) +
        '保存图片</button></div></section>',
    );
    let palette = theme,
      number = 0,
      pages = 1;
    const canvas = $('.poster canvas');
    const save = $('#saveCard');
    const copy = $('#copyCard');
    let image = null;
    let revision = 0;
    function draw() {
      pages = paintReadingCard(canvas, data, palette, number);
      const generation = ++revision;
      image = null;
      copy.disabled = save.disabled = true;
      canvas.toBlob((blob) => {
        if (revision !== generation || !save.isConnected) return;
        image = blob;
        copy.disabled = save.disabled = !blob;
        if (!blob) toast('图片生成失败，请重试。');
      }, 'image/png');
      $('.pageSteps').hidden = pages <= 1;
      $('.pageSteps span').textContent = number + 1 + ' / ' + pages;
      $('#lastCard').disabled = number <= 0;
      $('#nextCard').disabled = number + 1 >= pages;
      for (const t of all('[data-palette]'))
        t.setAttribute('aria-pressed', String(t.dataset.palette === palette));
    }
    $('#lastCard').onclick = () => {
      number--;
      draw();
    };
    $('#nextCard').onclick = () => {
      number++;
      draw();
    };
    for (const t of all('[data-palette]'))
      t.onclick = () => {
        palette = t.dataset.palette;
        try {
          localStorage.setItem('yejian.card', palette);
        } catch {}
        draw();
      };
    $('#cardBack').onclick = () => (back ? back() : dialog.close());
    copy.onclick = async () => {
      if (!image) return;
      try {
        if (api.desktop) {
          const png = canvas.toDataURL('image/png').split(',')[1];
          if (!api.desktop.CopyPng(png)) throw Error();
        } else {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': image })]);
        }
        toast('已复制图片');
      } catch {
        toast('无法使用剪贴板，可选择保存图片。');
      }
    };
    if (data.book)
      cardCover(cover(data.book))
        .then((art) => {
          if (!art || !canvas.isConnected || !dialog.open) return;
          $('#cardCoverChoice').hidden = false;
          $('#showCardCover').onchange = (e) => {
            data.art = e.target.checked ? art : null;
            draw();
          };
        })
        .catch(() => {
          /* Missing or undecodable covers leave the text card available. */
        });
    const sceneObserver = new MutationObserver((changes) => {
      if (!canvas.isConnected || !dialog.open) sceneObserver.disconnect();
      else if (
        palette === 'season' &&
        changes.some((change) => change.attributeName === 'data-scene')
      )
        draw();
    });
    sceneObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-scene'],
    });
    sceneObserver.observe(dialog, { childList: true, attributes: true, attributeFilter: ['open'] });
    $('#saveCard').onclick = () => {
      const file = '页间-' + name + (pages > 1 ? '-' + (number + 1) : '') + '.png';
      if (image) download(image, file);
      else toast('图片生成失败，请重试。');
    };
    draw();
  }
  function localStorageTheme() {
    try {
      const saved = localStorage.getItem('yejian.card');
      if (['pine', 'moon', 'rose', 'season'].includes(saved)) return saved;
    } catch {}
    return document.documentElement.dataset.period === 'night' ? 'moon' : 'pine';
  }
  actions.quoteCard = (b, index) => {
    const q = b.quotes?.[Number(index)];
    if (!q) return;
    showCard(
      { quote: q.text, location: q.location, title: b.title, author: b.author, book: b },
      '金句-' + b.title,
      dialog.open ? () => detail(b) : null,
    );
  };
  actions.yearCard = () => {
    const stats = R.summary(days, focusYear);
    const titles = Array.from(
      new Map(stats.finishes.map((e) => [e.book.id, e.book.title])).values(),
    );
    const time =
      stats.seconds >= 3600
        ? Math.round(stats.seconds / 360) / 10 + ' 小时'
        : R.minutesText(stats.seconds);
    showCard(
      { year: focusYear, count: stats.count, days: stats.days, time, titles },
      focusYear + ' 年阅读回顾',
    );
  };
  return {
    display,
    reset: () => {
      section = 'month';
      date = localDay();
      focusYear = date.slice(0, 4);
      pick = -1;
    },
  };
}
