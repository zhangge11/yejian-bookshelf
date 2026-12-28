'use strict';

// Appearance has its own storage. Switching scenes never reads or writes the bookshelf.
function createLandscape() {
  const seasons = ['spring', 'summer', 'autumn', 'winter'];
  const seasonNames = ['春樱', '夏荷', '秋枫', '冬雪'];
  const hours = ['morning', 'day', 'night'];
  const hourNames = ['清晨', '白天', '夜晚'];
  const pictures = {
    original: 'assets/landscape.webp',
    spring: 'assets/scenery/spring.webp',
    'spring-morning': 'assets/scenery/spring-morning.webp',
    'spring-day': 'assets/scenery/spring-day.webp',
    'spring-night': 'assets/scenery/spring-night.webp',
    summer: 'assets/scenery/summer.webp',
    'summer-morning': 'assets/scenery/summer-morning.webp',
    'summer-day': 'assets/scenery/summer-day.webp',
    'summer-night': 'assets/scenery/summer-night.webp',
    autumn: 'assets/scenery/autumn.webp',
    'autumn-morning': 'assets/scenery/autumn-morning.webp',
    'autumn-day': 'assets/scenery/autumn-day.webp',
    'autumn-night': 'assets/scenery/autumn-night.webp',
    winter: 'assets/scenery/winter.webp',
    'winter-morning': 'assets/scenery/winter-morning.webp',
    'winter-day': 'assets/scenery/winter-day.webp',
    'winter-night': 'assets/scenery/winter-night.webp',
  };
  const labels = new Map([['original', '树下读书']]);
  seasons.forEach((s, i) =>
    hours.forEach((h, j) => labels.set(s + '-' + h, seasonNames[i] + ' · ' + hourNames[j])),
  );

  // Use local wall-clock time, including when waking up after a time zone change.
  function sceneAt(date) {
    const month = date.getMonth(),
      hour = date.getHours();
    const season = seasons[Math.floor(((month + 10) % 12) / 3)];
    return season + '-' + (hour < 5 || hour >= 18 ? 'night' : hour < 11 ? 'morning' : 'day');
  }
  function nextChange(date) {
    const change = new Date(date);
    const h = date.getHours();
    // Midnight may also be the first day of a new season.
    change.setHours(h < 5 ? 5 : h < 11 ? 11 : h < 18 ? 18 : 24, 0, 0, 0);
    return Math.max(1000, change - date + 100);
  }
  const preference = 'yejian.landscape.v1';
  function readPreference(load) {
    try {
      const val = JSON.parse(load(preference));
      return { fixed: labels.has(val?.fixed) ? val.fixed : '', edges: val?.edges !== false };
    } catch {
      return { fixed: '', edges: true };
    }
  }
  // Only opaque theme colors cross the boundary to the native frame.
  function captionMessage(period, caption, ink) {
    const color = /^#[0-9a-f]{6}$/i;
    if (!color.test(caption) || !color.test(ink)) return null;
    return ['yejian-theme', period === 'night' ? 'dark' : 'light', caption, ink].join('|');
  }
  function mount({ $, $$, dialog, modal, toast }) {
    const load = (key) => localStorage.getItem(key);
    let pref = readPreference(load);
    let showing, wakeUp;
    const root = document.documentElement;
    const button = $('#changeScene');
    const sky = $('#sky');
    const iconPath = {
      morning: 'M2 18h20M5 21h14M5 15a7 7 0 0 1 14 0M12 2v3M4 6l2 2M20 6l-2 2M2 12h1M22 12h-1',
      day: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 1v3M12 20v3M1 12h3M20 12h3M4 4l2 2M18 18l2 2M4 20l2-2M18 6l2-2',
      night: 'M20.5 14.2A8.7 8.7 0 0 1 9.8 3.5 9 9 0 1 0 20.5 14.2ZM18 2v6M15 5h6M13 9v2M12 10h2',
      auto: 'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2',
      tick: 'M5 12l5 5 9-10',
      down: 'M5 9l7 7 7-7',
    };
    function mark(type, size = 16) {
      return (
        '<svg width="' +
        size +
        '" height="' +
        size +
        '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
        iconPath[type] +
        '"/></svg>'
      );
    }
    function sync() {
      const now = new Date();
      const current = pref.fixed || sceneAt(now);
      const [season, period] = current === 'original' ? ['summer', 'day'] : current.split('-');
      root.dataset.edges = pref.edges ? 'on' : 'off';
      if (current !== showing) {
        root.dataset.season = season;
        root.dataset.period = period;
        root.dataset.scene = current;
        const sprig = new URL(pictures[season], document.baseURI).href;
        $('#foliage').style.setProperty('--sprig', 'url("' + sprig + '")');
        sky.src = pictures[current];
        $('.horizon img').src = pictures[current];
        showing = current;
        button.innerHTML = mark(period) + labels.get(current) + mark('down', 13);
        const theme = getComputedStyle(root);
        const caption = theme.getPropertyValue('--caption-color').trim();
        const message = captionMessage(
          period,
          caption,
          theme.getPropertyValue('--caption-text').trim(),
        );
        $('meta[name=theme-color]').content = caption;
        if (message && window.yejianDesktop && window.chrome?.webview) {
          // Older hosts must not interfere with artwork or the next clock tick.
          try {
            window.chrome.webview.postMessage(message);
          } catch {}
        }
      }
      const description =
        '切换风景，' + labels.get(current) + (pref.fixed ? '，已固定' : '，跟随时间');
      button.setAttribute('aria-label', description);
      button.title = description;
      if (dialog.open && $('#landscapes')) {
        $('#localScene').textContent = '此刻为' + labels.get(sceneAt(now));
        for (const item of $$('#landscapes [data-pick]')) {
          item.setAttribute('aria-pressed', String(item.dataset.pick === pref.fixed));
        }
        $('#edgeToggle').checked = pref.edges;
      }
      clearTimeout(wakeUp);
      wakeUp = setTimeout(sync, nextChange(now));
    }
    function savePref(next) {
      pref = next;
      try {
        localStorage.setItem(preference, JSON.stringify(next));
      } catch {
        toast('当前浏览器无法保存外观设置，本次选择仍然有效');
      }
      sync();
    }
    function option(key) {
      return (
        '<button type="button" class="landOption" data-pick="' +
        key +
        '">' +
        '<img alt="" src="' +
        pictures[key] +
        '"><span>' +
        labels.get(key) +
        '</span><i>' +
        mark('tick', 15) +
        '</i></button>'
      );
    }
    button.onclick = () => {
      const fromSettings = dialog.open && !!$('#compactSetting');
      modal(
        '切换风景',
        '<div id="landscapes"><button type="button" class="follow" data-pick="">' +
          mark('auto', 21) +
          '<b>跟随时间</b><span id="localScene"></span><i>' +
          mark('tick', 15) +
          '</i></button>' +
          '<p class="muted">按设备所在时区，清晨 05:00、白天 11:00、夜晚 18:00 换景。每年 3、6、9、12 月更换季节。</p>' +
          '<div class="pickTitle"><h3>固定一幅风景</h3><label><input type="checkbox" id="edgeToggle">页边装饰</label></div>' +
          '<div class="collection">' +
          Array.from(labels.keys()).slice(1).map(option).join('') +
          option('original') +
          '</div></div>',
      );
      $('#landscapes').onclick = (e) => {
        const el = e.target.closest('[data-pick]');
        if (!el) return;
        savePref({ ...pref, fixed: el.dataset.pick });
        if (fromSettings) $('#settings').click();
        else dialog.close();
      };
      $('#edgeToggle').onchange = (e) => savePref({ ...pref, edges: e.target.checked });
      sync();
    };
    window.addEventListener('storage', (e) => {
      if (e.key === preference || e.key === null) {
        pref = readPreference(load);
        sync();
      }
    });
    window.addEventListener('pageshow', sync);
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) sync();
    });
    sync();
  }
  return { mount, sceneAt, nextChange, readPreference, captionMessage };
}

if (typeof module !== 'undefined') module.exports = createLandscape;
