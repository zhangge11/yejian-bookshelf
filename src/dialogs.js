'use strict';

function createDialogs({ dialog, icon, esc, notice }) {
  let watched, original, timer;
  const choice = () => document.querySelector('#question');
  const state = (form) =>
    JSON.stringify([
      ...Array.from(form.elements, (el) => {
        if (el.type === 'file' || el.tagName === 'BUTTON') return null;
        return el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value;
      }),
      ...Array.from(form.querySelectorAll('[data-score],[data-unit]'), (el) =>
        el.getAttribute('aria-pressed'),
      ),
      form.dataset.coverChanged,
      form.dataset.loadingCover,
    ]);
  function dirty() {
    return dialog.open && watched?.isConnected && state(watched) !== original;
  }

  // A press that starts in a field and ends outside is text selection, not dismissal.
  function backdrop(panel, close) {
    let startedOutside = false;
    function outside(e) {
      if (e.target !== panel) return false;
      const rect = panel.getBoundingClientRect();
      return (
        e.clientX < rect.left ||
        e.clientX >= rect.right ||
        e.clientY < rect.top ||
        e.clientY >= rect.bottom
      );
    }
    panel.addEventListener('pointerdown', (e) => {
      startedOutside = e.button === 0 && outside(e);
    });
    panel.addEventListener('click', (e) => {
      if (startedOutside && outside(e)) close();
      startedOutside = false;
    });
  }

  // Keep the original form mounted so declining or pressing Escape restores
  // its focus, values, draft and current scroll position.
  function ask(title, message, label, proceed, destructive = false, stayLabel) {
    if (choice()) return;
    const box = document.createElement('dialog');
    box.id = 'question';
    box.setAttribute('aria-labelledby', 'questionTitle');
    box.setAttribute('aria-describedby', 'questionText');
    box.innerHTML =
      '<div class="inner"><h2 id="questionTitle">' +
      esc(title) +
      '</h2><p id="questionText">' +
      esc(message) +
      '</p><div class="foot"><button type="button" class="plain" id="stay" autofocus>' +
      esc(stayLabel ?? (destructive ? '继续编辑' : '返回编辑')) +
      '</button><button type="button" id="proceed" class="' +
      (destructive ? 'danger' : 'primary') +
      '">' +
      esc(label) +
      '</button></div></div>';
    const done = (yes) => {
      box.close();
      box.remove();
      if (yes) proceed();
    };
    box.querySelector('#stay').onclick = () => done(false);
    box.querySelector('#proceed').onclick = () => done(true);
    box.addEventListener('cancel', (e) => {
      e.preventDefault();
      done(false);
    });
    backdrop(box, () => done(false));
    document.body.append(box);
    box.showModal();
  }
  function leave(proceed) {
    if (!dirty()) return proceed();
    ask('放弃未保存的修改？', '当前表单的改动还没有保存到书单。', '放弃修改', proceed, true);
  }
  // The host never waits synchronously for a human decision or a COM callback.
  // An existing prompt stays on top even after a second Alt+F4.
  if (window.yejianDesktop) {
    window.yejianMayClose = () => {
      if (!dirty()) return true;
      if (!choice())
        ask(
          '放弃未保存的修改并退出？',
          '表单里的修改还没有写入书库。',
          '放弃并退出',
          () => window.chrome.webview.postMessage('yejian-exit|discard'),
          true,
        );
      return false;
    };
  }
  const dismiss = () => leave(() => dialog.close());
  backdrop(dialog, dismiss);
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    dismiss();
  });
  dialog.addEventListener(
    'click',
    (e) => {
      const button = e.target.closest(
        '#cancel,#backLog,[data-leaf="manage"],[data-leaf="history"],[data-leaf="detail"],[data-leaf="close"],#removeEntry,#removeLog,#unsetGoal',
      );
      if (!button || !dirty()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      leave(() => {
        original = state(watched);
        button.click();
      });
    },
    true,
  );

  function hideNotice() {
    clearTimeout(timer);
    if (notice.popover && notice.matches(':popover-open')) notice.hidePopover();
    notice.hidden = true;
    notice.replaceChildren();
    if (notice.parentNode !== document.body) document.body.append(notice);
    notice.removeAttribute('popover');
  }
  dialog.addEventListener('close', () => {
    if (!dialog.open) {
      watched = original = null;
      if (dialog.contains(notice)) hideNotice();
    }
  });
  function notify(message, buttons) {
    hideNotice();
    if (dialog.open) {
      dialog.append(notice);
      if (notice.showPopover) notice.popover = 'manual';
    }
    notice.hidden = false;
    const text = document.createElement('span');
    text.textContent = message;
    notice.append(text);
    for (const { label, run } of buttons) {
      const el = document.createElement('button');
      el.type = 'button';
      el.textContent = label;
      el.onclick = run;
      notice.append(el);
    }
    if (notice.popover) notice.showPopover();
    function expire() {
      if (notice.matches(':focus-within,:hover')) timer = setTimeout(expire, 1000);
      else hideNotice();
    }
    timer = setTimeout(expire, buttons.length ? 8500 : 3600);
  }

  function modal(title, content) {
    hideNotice();
    dialog.innerHTML =
      '<div class="mhead"><h2 id="modalTitle">' +
      title +
      '</h2><button type="button" class="icon" aria-label="关闭" id="close">' +
      icon('close', 21) +
      '</button></div><div class="inner">' +
      content +
      '</div>';
    dialog.querySelector('#close').onclick = dismiss;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    const form = (watched = dialog.querySelector(Interaction.forms));
    if (form) {
      original = state(form);
      // Callers finish wiring dates, rating controls and plan rows synchronously.
      queueMicrotask(() => {
        if (form === watched) original = state(form);
      });
    }
  }

  return { modal, ask, dirty, notify, hideNotice };
}
