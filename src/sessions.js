'use strict';

function createSessions(api) {
  const {
    $,
    all,
    books,
    find,
    dialog,
    detail,
    modal,
    confirmAction,
    localDay,
    uid,
    esc,
    toast,
    render,
    commit,
    button,
    mark,
    actions,
    bookLine,
    notify,
    selectBox,
    go,
  } = api;
  const R = Reading;
  const timerKey = () => api.storage.key('yejian.timer.v1');
  let running = null;
  let pulse = 0;
  let timerBook = null;
  const pill = $('#timerPill'),
    panel = $('#timerPanel'),
    toggle = $('#timerToggle');
  let previousTitle;
  function syncTitle(text, state) {
    if (!api.desktop || !window.chrome?.webview) return;
    const message = Interaction.timerMessage(
      !!running?.start || !!state?.done,
      text,
      running &&
        (state?.countdown ? (state.done ? '倒计时结束 · ' : '倒计时 · ') : '') +
          (find(running.book)?.title || '阅读计时'),
    );
    if (message === previousTitle) return;
    try {
      window.chrome.webview.postMessage(message);
      previousTitle = message;
    } catch {}
  }

  function readTimer() {
    try {
      const saved = JSON.parse(localStorage.getItem(timerKey()));
      if (
        saved &&
        R.validId(saved.book) &&
        R.validId(saved.id) &&
        R.validDate(saved.day) &&
        [saved.ms, saved.start].every((n) => Number.isSafeInteger(n) && n >= 0) &&
        (saved.target === undefined ||
          (Number.isSafeInteger(saved.target) &&
            saved.target > 0 &&
            Number.isInteger(saved.minutes) &&
            saved.minutes >= 1 &&
            saved.minutes <= 1440))
      )
        return saved;
    } catch {}
    return null;
  }
  const timerElapsed = (t) => R.timerView(t).duration;
  function completed() {
    if (!running || !R.timerView(running).done) return;
    if (dialog.open) {
      if ($('#liveClock') && !$('#question')) showClock();
      else toast('倒计时结束，完成当前操作后可记录阅读。');
      return;
    }
    const id = running.id;
    const ifDone = (fn) => () => {
      if (running?.id === id && R.timerView(running).done && !dialog.open) fn();
    };
    toast('这段阅读结束了', null, [
      { label: '继续阅读', run: ifDone(() => changeMode(0, false)) },
      { label: '结束并记录', run: ifDone(() => actions.stop()) },
    ]);
  }
  function tick() {
    if (!running) return;
    const state = R.timerView(running);
    if (state.done && running.start) {
      clearInterval(pulse);
      if (storeTimer(paused(running))) queueMicrotask(completed);
      return;
    }
    const text = state.display;
    syncTitle(text, state);
    for (const target of all('[data-elapsed]'))
      if (target.textContent !== text) target.textContent = text;
  }
  function refreshTimer() {
    const b = running && find(running.book);
    clearInterval(pulse);
    pill.hidden = !running;
    const active = running?.book || null;
    const state = running && R.timerView(running);
    if (timerBook !== active) {
      const previous = timerBook;
      timerBook = active;
      pill.dispatchEvent(new CustomEvent('timerchange', { detail: { previous, active } }));
    }
    panel.innerHTML = running
      ? mark('watch') +
        '<span class="ellipsis">' +
        (state.countdown ? (state.done ? '已到时间 · ' : '倒计时 · ') : '') +
        esc(b?.title || '阅读计时') +
        '</span><time data-elapsed></time>'
      : '';
    toggle.textContent = state?.done ? '继续阅读' : running?.start ? '暂停' : '继续';
    toggle.setAttribute(
      'aria-label',
      state?.done ? '继续阅读，转正计时' : toggle.textContent + '计时',
    );
    panel.title = state?.done
      ? '倒计时结束，打开面板'
      : running?.start
        ? '打开阅读计时'
        : '计时已暂停，打开面板';
    $('#timerFinish').hidden = !state?.done;
    if (running) {
      tick();
      if (running?.start) pulse = setInterval(tick, 500);
    } else syncTitle('');
  }
  function storeTimer(next) {
    if (JSON.stringify(readTimer()) !== JSON.stringify(running)) {
      running = readTimer();
      refreshTimer();
      toast('另一页已更改计时，请重新打开计时器。');
      return false;
    }
    try {
      if (next) localStorage.setItem(timerKey(), JSON.stringify(next));
      else localStorage.removeItem(timerKey());
    } catch {
      toast('浏览器无法保存计时，请使用手动记录。');
      return false;
    }
    running = next;
    refreshTimer();
    return true;
  }
  function paused(t) {
    const ms = t.ms + (t.start ? Math.max(0, Date.now() - t.start) : 0);
    return { ...t, ms: t.target ? Math.min(t.target * 1000, ms) : ms, start: 0 };
  }
  function pauseForSwitch() {
    if (running?.start) storeTimer(paused(running));
  }
  function reloadTimer() {
    running = readTimer();
    // If the browser closed between committing a session and clearing the timer, do not log it twice.
    if (running && find(running.book)?.sessions?.some((s) => s.id === running.id)) storeTimer(null);
    refreshTimer();
  }
  reloadTimer();
  window.addEventListener('storage', (e) => {
    if (e.key !== timerKey() && e.key !== null) return;
    running = readTimer();
    refreshTimer();
    if (dialog.open && $('#liveClock')) {
      if (running) showClock();
      else dialog.close();
    }
  });
  document.addEventListener('visibilitychange', tick);
  panel.onclick = () => showClock();
  toggle.onclick = () => togglePause();
  $('#timerFinish').onclick = () => actions.stop();

  function changeMode(minutes, open = true) {
    if (!running) return;
    try {
      if (storeTimer(R.timerMode(running, minutes))) {
        if (open) showClock();
        else toast('已继续正计时，保留刚才的阅读时长');
      }
    } catch (error) {
      toast(error.message);
    }
  }
  actions.timerMode = (_, value) => changeMode(Number(value));
  actions.timerSetup = (_, value) => {
    const n = $('#customMinutes');
    if (n.reportValidity()) changeMode(n.valueAsNumber);
  };

  function showClock(other = false) {
    if (!running) return;
    const book = find(running.book);
    const state = R.timerView(running);
    const option = (n, text, selected) =>
      button('timerMode', null, text, '', n, ' aria-pressed="' + selected + '"');
    const modes =
      '<div class="seg clockModes" role="group" aria-label="计时模式">' +
      option(0, '正计时', !state.countdown) +
      option(running.minutes || 25, '倒计时', state.countdown) +
      '</div>';
    const presets =
      '<div class="clockPresets">' +
      [25, 45].map((n) => option(n, n + ' 分钟', running.minutes === n)).join('') +
      '<label><input class="field" type="number" id="customMinutes" min="1" max="1440" step="1" required placeholder="自定" aria-label="自定义分钟数" value="' +
      (running.minutes && ![25, 45].includes(running.minutes) ? running.minutes : '') +
      '">分钟</label>' +
      button('timerSetup', null, '设定', 'textBtn') +
      '</div>';
    modal(
      '阅读计时',
      '<section id="liveClock">' +
        (other
          ? '<p class="softNote">另一本书还在计时。先保存或结束这次阅读，再为新书计时。</p>'
          : '') +
        (book
          ? bookLine(book)
          : '<p class="softNote">这本书已移除，结束时可把时长记到其他书上。</p>') +
        (!state.done ? modes + (state.countdown ? presets : '') : '') +
        '<div class="watchFace">' +
        mark('watch', 35) +
        '<time data-elapsed></time><span>' +
        (state.done
          ? '倒计时结束 · 已读 ' + R.minutesText(state.duration)
          : (running.start ? '正在阅读' : '已暂停') + (state.countdown ? ' · 倒计时' : '')) +
        '</span></div>' +
        '<div class="row clockBtns">' +
        (state.done
          ? button('timerMode', null, '继续阅读', 'plain', 0)
          : button('pause', null, running.start ? '暂停' : '继续', 'plain')) +
        button('stop', null, '结束并记录', 'primary') +
        '</div>' +
        '<p class="smallHint">' +
        (state.done
          ? '计时已自动暂停。继续阅读会转为正计时，保留本次时长。'
          : state.countdown
            ? '从设定时刻开始倒计时，到时自动暂停。切换模式会保留已读时长。'
            : '收起面板后仍会计时。暂停后可随时继续，保存时可以调整时长。') +
        '</p>' +
        '<div class="row space">' +
        button('discardTimer', null, '放弃本次', 'textBtn red') +
        button('minimize', null, '收起计时', 'textBtn') +
        '</div></section>',
    );
    if ($('#customMinutes'))
      $('#customMinutes').onkeydown = (e) => {
        if (e.key === 'Enter' && !e.isComposing) {
          e.preventDefault();
          actions.timerSetup();
        }
      };
    tick();
  }
  actions.minimize = () => dialog.close();
  actions.watch = (b) => {
    if (running) return showClock(running.book !== b.id);
    if (!storeTimer({ book: b.id, id: uid(), day: localDay(), ms: 0, start: Date.now() })) return;
    showClock();
  };
  function togglePause() {
    if (running && R.timerView(running).done) return changeMode(0, false);
    return (
      running && storeTimer(running.start ? paused(running) : { ...running, start: Date.now() })
    );
  }
  actions.pause = () => {
    if (togglePause()) showClock();
  };
  actions.stop = () => {
    if (!running || !storeTimer(paused(running))) return;
    const b = find(running.book);
    if (b) log(b, null, running.day, running);
    else choose(running.day, running);
  };
  actions.discardTimer = () => {
    const id = running?.id;
    confirmAction('放弃计时', '未保存的计时将丢失。已保存的阅读记录不受影响。', '放弃', () => {
      if (running?.id === id && storeTimer(null)) {
        dialog.close();
        toast('已放弃本次计时');
      }
    });
    $('#cancel').onclick = () => showClock();
  };
  function choose(day = localDay(), timer = null) {
    const list = books()
      .slice()
      .sort(
        (a, b) =>
          Number(b.shelf) - Number(a.shelf) ||
          Number(b.status === 1) - Number(a.status === 1) ||
          b.updated - a.updated,
      );
    modal(
      '选一本书',
      '<label class="group topField">搜索书架与推荐<input type="search" class="field" id="chooseSearch" placeholder="输入书名、作者或标签"></label><div class="choices" id="pickBook"></div>',
    );
    function show() {
      const q = $('#chooseSearch').value.trim().toLowerCase();
      const shown = list.filter((b) =>
        [b.title, b.author, ...(b.tags || [])].join(' ').toLowerCase().includes(q),
      );
      $('#pickBook').innerHTML =
        shown
          .map(
            (b) =>
              '<button type="button" data-choice="' +
              b.id +
              '"><span>' +
              esc(b.title) +
              '<small>' +
              esc(b.author) +
              '</small></span><em>' +
              (b.shelf ? ['想读', '在读', '已读'][b.status] : '推荐') +
              '</em></button>',
          )
          .join('') ||
        '<p class="smallHint">没找到这本书，可以先在书架添加。</p>' +
          button('shelf', null, '我的书架', 'plain');
    }
    $('#chooseSearch').oninput = show;
    $('#pickBook').onclick = (e) => {
      const b = find(e.target.closest('[data-choice]')?.dataset.choice);
      if (b) log(b, null, day, timer);
    };
    show();
    $('#chooseSearch').focus();
  }
  actions.shelf = () => {
    dialog.close();
    go('all');
  };
  function save(b, patch, message, back = 'detail') {
    const latest = { ...b, ...patch, updated: Date.now() };
    if (!commit(books().map((item) => (item.id === b.id ? latest : item)))) return false;
    render();
    if (back === 'history') history(latest);
    else detail(latest);
    notify(message);
    return true;
  }
  function log(book, entry = null, day = localDay(), timer = null) {
    const prog = R.progress(book);
    const round = entry?.round || prog.round;
    const seconds = timer ? timerElapsed(timer) : entry?.seconds || 0;
    const unit = entry?.unit || prog.unit;
    const inputDay = entry?.day || day;
    const historical = round !== prog.round;
    const allowComplete = !historical && !entry && !book.finishedAt;
    const back = () => {
      if (timer) showClock();
      else if (entry) history(book);
      else detail(book);
    };
    modal(
      entry ? '编辑阅读记录' : '记一次阅读',
      '<form id="readLog">' +
        bookLine(book) +
        (seconds > 86400
          ? '<p class="softNote">这次计时超过了 24 小时，请核对实际阅读时长。</p>'
          : '') +
        '<div class="fieldGrid"><label class="group">阅读日期<input class="field" type="date" id="logDay" min="0001-01-01" max="' +
        localDay() +
        '" value="' +
        esc(inputDay) +
        '" required></label>' +
        '<label class="group">时长（分钟）<input type="number" inputmode="decimal" id="logMinutes" class="field" placeholder="可不填" step="any" min="0" max="1440" value="' +
        (seconds ? Math.round((seconds / 60) * 100) / 100 : '') +
        '"></label></div>' +
        '<div class="row space unitBox"><span>阅读进度</span><div class="seg"><button type="button" data-unit="page">按页码</button><button type="button" data-unit="percent">按百分比</button></div></div>' +
        '<div class="fieldGrid"><label class="group topField"><span id="posLabel">读到第几页</span><input type="number" inputmode="numeric" id="logPosition" class="field" min="0" step="1"></label>' +
        '<label class="group topField" id="totalLabel">全书页数<input id="logTotal" type="number" inputmode="numeric" min="1" max="999999" step="1" class="field" placeholder="可后补" value="' +
        (prog.total || '') +
        '"></label></div>' +
        '<p id="pace" class="smallHint"></p>' +
        '<label class="group">随手记<textarea id="logNote" rows="3" placeholder="读到哪里了，有什么想法？" class="field">' +
        esc(entry?.note) +
        '</textarea></label>' +
        (allowComplete
          ? '<label class="check logDone"><input id="logFinish" type="checkbox">同时标为已读，记下当天的读完日期</label>'
          : '') +
        (!book.shelf ? '<p class="smallHint">保存后会自动加入书架。</p>' : '') +
        '<p class="formError" role="alert" hidden></p><div class="foot">' +
        (entry
          ? '<button class="textBtn red startSide" type="button" id="removeLog">删除</button>'
          : '') +
        '<button type="button" class="plain" id="backLog">取消</button><button type="submit" class="primary">保存记录</button></div></form>',
    );
    const form = $('#readLog'),
      pos = $('#logPosition'),
      total = $('#logTotal'),
      note = $('#logNote');
    const inputs = { page: '', percent: '' };
    let active = unit;
    inputs[unit] = entry?.position ?? '';
    function feedback(text) {
      const area = form.querySelector('.formError');
      area.textContent = text;
      area.hidden = !text;
    }
    function hint() {
      const value = pos.valueAsNumber,
        amount = total.valueAsNumber;
      const last = historical
        ? '第 ' + round + ' 次阅读'
        : prog.label
          ? '上次读到 ' + prog.label
          : '';
      const percent = active === 'percent' ? value : (value / amount) * 100;
      const current =
        Number.isFinite(percent) && percent >= 0 && percent <= 100
          ? '本次进度 ' + Number(percent.toFixed(1)) + '%'
          : '';
      const pace = !historical && book.plan ? R.planPace(book, localDay()) : '';
      $('#pace').textContent =
        [last, current || pace].filter(Boolean).join(' · ') || '进度、时长和随手记任选一项即可。';
    }
    function switchUnit(next) {
      active = next;
      const pages = next === 'page';
      for (const el of all('[data-unit]'))
        el.setAttribute('aria-pressed', String(el.dataset.unit === active));
      $('#posLabel').textContent = pages ? '读到第几页' : '已读百分比（%）';
      total.disabled = $('#totalLabel').hidden = !pages || historical;
      pos.parentElement.parentElement.classList.toggle('single', total.disabled);
      pos.max = pages ? 999999 : 100;
      pos.placeholder = pages ? '当前页码' : '0 至 100';
      pos.value = inputs[next];
      hint();
    }
    for (const el of all('[data-unit]'))
      el.onclick = () => {
        inputs[active] = pos.value;
        switchUnit(el.dataset.unit);
      };
    switchUnit(active);
    form.oninput = () => {
      feedback('');
      hint();
    };
    $('#backLog').onclick = back;
    if (entry)
      $('#removeLog').onclick = () => {
        confirmAction(
          '删除阅读记录',
          '删除 ' + entry.day + ' 这次阅读的进度、时长和随手记？书籍的读完时间会保留。',
          '删除记录',
          () => {
            save(
              book,
              { sessions: book.sessions.filter((s) => s.id !== entry.id) },
              '已删除这次记录',
              'history',
            );
          },
        );
        $('#cancel').onclick = () => log(book, entry);
      };
    form.onsubmit = (e) => {
      e.preventDefault();
      if (
        timer &&
        (!running ||
          JSON.stringify(running) !== JSON.stringify(timer) ||
          JSON.stringify(readTimer()) !== JSON.stringify(timer))
      ) {
        feedback('计时已在别处更改，请重新打开计时器。');
        return;
      }
      const session = {
        id: entry?.id || timer?.id || uid(),
        day: $('#logDay').value,
        seconds: Math.round(+$('#logMinutes').value * 60),
        position: pos.value === '' ? null : pos.valueAsNumber,
        unit: active,
        note: note.value.trim(),
        round,
      };
      const amount = total.disabled ? prog.total : Number(total.value);
      const complete = !!$('#logFinish')?.checked;
      let patch;
      try {
        if (session.position === null && !session.seconds && !session.note && complete) {
          Object.assign(session, {
            position: amount && active === 'page' ? amount : 100,
            unit: amount && active === 'page' ? 'page' : 'percent',
          });
        }
        patch = R.record(book, session, { total: amount, complete });
      } catch (err) {
        feedback(err.message);
        return;
      }
      if (
        save(
          book,
          patch,
          complete ? '已记录并标为已读' : '已保存这次阅读',
          entry ? 'history' : 'detail',
        ) &&
        timer
      )
        storeTimer(null);
    };
  }
  actions.log = (b) => log(b);
  actions.editLog = (b, id) => {
    const row = b.sessions?.find((s) => s.id === id);
    if (row) log(b, row);
  };
  actions.readAgain = (b) => {
    confirmAction(
      '开始重读',
      '将保留《' + b.title + '》的往次时间、阅读记录、笔记和书评，新一轮从空白进度开始。',
      '开始重读',
      () => {
        save(
          b,
          { ...R.startAgain(b), added: b.shelf ? b.added : Date.now() },
          '已开始第 ' + (R.roundOf(b) + 1) + ' 次阅读',
        );
      },
    );
    $('#cancel').onclick = () => detail(b);
    $('#ok').className = 'primary';
  };
  function history(b) {
    const sessions = R.sessionList(b),
      finishes = [...(b.priorReads || []), b.finishedAt];
    let html =
      '<section id="logHistory">' +
      bookLine(b) +
      '<div class="row space historyCount"><span>' +
      sessions.length +
      ' 次记录 · ' +
      R.minutesText(sessions.reduce((n, s) => n + s.seconds, 0)) +
      '</span>' +
      button('log', b, '记进度', 'textBtn') +
      '</div>';
    for (let i = finishes.length - 1; i >= 0; i--) {
      const list = sessions.filter((s) => s.round === i + 1);
      html +=
        '<div class="row space historyTitle"><h3>第 ' +
        (i + 1) +
        ' 次阅读</h3>' +
        (i < finishes.length - 1
          ? button(
              'pastDate',
              b,
              finishes[i] ? finishes[i].replace('T', ' ') + ' 读完' : '补记往次日期',
              'textBtn',
              i,
            )
          : button(
              'finished',
              b,
              finishes[i] ? finishes[i].replace('T', ' ') + ' 读完' : '记录读完时间',
              'textBtn',
            )) +
        '</div>';
      if (!list.length) html += '<p class="smallHint">这一轮还没有进度记录。</p>';
      html += list
        .map(
          (s) =>
            '<div class="historyItem"><div class="row space"><span>' +
            [s.day, R.positionText(s), s.seconds ? R.clock(s.seconds) : '']
              .filter(Boolean)
              .join(' · ') +
            '</span>' +
            button('editLog', b, '编辑', 'textBtn', s.id) +
            '</div>' +
            (s.note ? '<p>' + esc(s.note) + '</p>' : '') +
            '</div>',
        )
        .join('');
    }
    modal(
      '阅读历程',
      html +
        '<div class="foot">' +
        button('detail', b, '回到书籍', 'plain') +
        (b.status === 2 || b.finishedAt ? button('readAgain', b, '开始重读', 'primary') : '') +
        '</div></section>',
    );
  }
  actions.history = history;
  actions.pastDate = (b, id) => {
    const [day, time = ''] = b.priorReads[Number(id)].split('T');
    modal(
      '第 ' + (Number(id) + 1) + ' 次读完',
      '<form id="pastRead">' +
        bookLine(b) +
        '<div class="finishedFields"><label class="group">读完日期<input class="field" type="date" id="pastDay" value="' +
        day +
        '" min="0001-01-01" max="9999-12-31"></label><label class="group">时间（选填）<input class="field" type="time" id="pastTime" value="' +
        time +
        '"></label></div><p class="smallHint">清空日期和时间可移除本轮的时间标记。</p><div class="foot">' +
        button('history', b, '取消', 'plain') +
        '<button class="primary">保存时间</button></div></form>',
    );
    $('#pastRead').onsubmit = (e) => {
      e.preventDefault();
      const d = $('#pastDay').value,
        t = $('#pastTime').value;
      if (!d && t) {
        $('#pastDay').required = true;
        $('#pastDay').reportValidity();
        $('#pastTime').oninput = () => ($('#pastDay').required = !!$('#pastTime').value);
        return;
      }
      const next = [...b.priorReads];
      next[Number(id)] = d + (t ? 'T' + t : '');
      save(b, { priorReads: next }, '已保存往次时间', 'history');
    };
  };
  return { choose, log, refreshTimer, pauseForSwitch, reloadTimer, getTimer: () => running };
}
