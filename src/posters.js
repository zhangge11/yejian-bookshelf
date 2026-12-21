'use strict';

// The landscape is drawn locally so downloaded cards also work in file:// mode.
function paintReadingCard(canvas, model, theme = 'pine', number = 0) {
  const palettes = {
    pine: ['#f0ecdb', '#c3dad0', '#254e44', '#8b5735', '#f0bc75', '#86ad9c', '#567f71', '#265749'],
    moon: ['#152238', '#43617d', '#fff5d9', '#faD38f', '#ffdeb0', '#34556b', '#1d394c', '#102639'],
    rose: ['#fff3dd', '#f2c5ad', '#522f36', '#944c3c', '#e88652', '#d99484', '#a7605a', '#633f4a'],
  };
  const [top, bottom, ink, accent, sun, far, mid, near] = palettes[theme] || palettes.pine;
  const w = (canvas.width = 1080),
    h = (canvas.height = 1440);
  const ctx = canvas.getContext('2d');
  const serif = '"Noto Serif SC", "Songti SC", STSong, SimSun, serif';
  const sans = '"Microsoft YaHei","PingFang SC",sans-serif';
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, top);
  grad.addColorStop(0.94, bottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  let seed = 420;
  const rng = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  function circle(x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  function text(t, x, y, color = ink, align = 'left') {
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(t, x, y);
  }
  function set(size, family = serif, weight = '400') {
    ctx.font = weight + ' ' + size + 'px ' + family;
  }
  function fit(s, maxWidth) {
    if (ctx.measureText(s).width <= maxWidth) return s;
    let r = '';
    for (const letter of s) {
      if (ctx.measureText(r + letter + '…').width > maxWidth) break;
      r += letter;
    }
    return r + '…';
  }
  const glow = ctx.createRadialGradient(794, 1130, 15, 794, 1130, 300);
  glow.addColorStop(0, sun + '68');
  glow.addColorStop(1, sun + '00');
  circle(794, 1130, 300, glow);
  circle(794, 1130, 68, sun);
  if (theme === 'moon') {
    for (let n = 0; n < 110; n++) circle(rng() * 1080, rng() * 1120, 1 + rng() * 1.6, '#fff3d869');
    for (const [x, y] of [
      [933, 896],
      [137, 991],
      [658, 1090],
      [218, 158],
    ]) {
      ctx.fillStyle = sun;
      ctx.beginPath();
      ctx.moveTo(x, y - 13);
      ctx.lineTo(x + 3, y - 2);
      ctx.lineTo(x + 10, y);
      ctx.lineTo(x + 3, y + 2);
      ctx.lineTo(x, y + 13);
      ctx.lineTo(x - 3, y + 2);
      ctx.lineTo(x - 10, y);
      ctx.lineTo(x - 3, y - 2);
      ctx.fill();
    }
  }
  function ridge(color, base, amp, offset) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, h);
    let noise = 0;
    for (let x = 0; x <= w + 5; x += 5) {
      noise = noise * 0.85 + rng() * 6 - 3;
      ctx.lineTo(
        x,
        base +
          amp * Math.sin(x * 0.006 + offset) +
          amp * 0.33 * Math.sin(x * 0.014 + offset * 0.8) +
          12 * Math.sin(x * 0.032) +
          noise,
      );
    }
    ctx.lineTo(w, h);
    ctx.fill();
  }
  ridge(far, 1186, 62, 4.25);
  ridge(mid, 1251, 66, 3.25);
  ctx.fillStyle = bottom;
  ctx.fillRect(0, 1274, w, 166);
  for (let i = 0; i < 95; i++) {
    ctx.fillStyle = (i % 3 === 0 ? mid : top) + '66';
    ctx.fillRect(375 + rng() * 590, 1275 + rng() * 143, 12 + rng() * 100, 1 + rng() * 2);
  }
  for (let i = 0; i < 28; i++) {
    ctx.fillStyle = sun + 'a0';
    ctx.fillRect(757 + rng() * 72, 1274 + rng() * 110, 12 + rng() * 46, 2);
  }
  function bank(x) {
    return 1230 + 208 * Math.sin((x / 1080) * 2.95) + 22 * Math.cos(x * 0.017);
  }
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= w; x += 4) ctx.lineTo(x, bank(x));
  ctx.lineTo(w, h);
  ctx.fillStyle = near;
  ctx.fill();
  function tree(x, y, height) {
    ctx.fillStyle = near;
    ctx.fillRect(x - 2, y - height, 4, height + 7);
    for (let i = 0; i < 12; i++) {
      const a = y - height + i * height * 0.059;
      const r = (0.04 + i * 0.013) * height;
      ctx.beginPath();
      ctx.moveTo(x, a - 7);
      ctx.lineTo(x - r * (0.86 + rng() * 0.42), a + height * 0.21);
      ctx.lineTo(x, a + height * 0.18);
      ctx.lineTo(x + r * (0.86 + rng() * 0.42), a + height * 0.21);
      ctx.fill();
    }
  }
  for (let i = 0; i < 45; i++) {
    const x = i < 23 ? rng() * 375 : 910 + rng() * 180;
    tree(x, bank(x) + 9, 28 + rng() * (x < 215 ? 194 : 85));
  }
  // A small paper grain, kept off the type.
  for (let i = 0; i < 14500; i++)
    (ctx.fillStyle = i % 2 ? '#ffffff1e' : '#1919100c'),
      ctx.fillRect(rng() * w, rng() * h, 1.5, 1.5);
  ctx.strokeStyle = ink + '55';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(40, 40, 1000, 1360);
  set(32, serif, 700);
  text('页 间', 96, 133);
  set(25, sans);
  text(model.year ? '年 度 阅 读' : '金 句 摘 录', w - 96, 132, ink, 'right');
  ctx.fillStyle = accent;
  ctx.fillRect(96, 173, 888, 2);
  if (model.year) {
    set(93, serif, 700);
    text(model.year + ' 年的书架', 96, 332);
    const metrics = [
      [model.count + ' 本', '读完'],
      [model.days + ' 天', '阅读'],
      [model.time, '累计时长'],
    ];
    let x = 96;
    for (const [value, label] of metrics) {
      set(29, sans);
      text(label, x, 463, accent);
      set(54, serif, 700);
      text(value, x, 545);
      x += 270;
    }
    set(29, sans);
    text(model.titles.length ? '读过的书' : '留给下一本书', 96, 697, accent);
    set(46);
    model.titles.slice(0, 4).forEach((s, i) => text(fit('《' + s + '》', 880), 96, 779 + 74 * i));
    if (model.titles.length > 4) {
      set(26, sans);
      text('还有 ' + (model.titles.length - 4) + ' 本', 96, 1072);
    }
    return 1;
  }
  function lines(value) {
    const result = [];
    const segments =
      typeof Intl.Segmenter === 'function'
        ? new Intl.Segmenter('zh', { granularity: 'grapheme' })
        : null;
    for (const para of value.replace(/\r\n?/g, '\n').split('\n')) {
      let row = '',
        width = 0;
      for (const token of segments ? segments.segment(para) : para) {
        const letter = token.segment ?? token;
        const n = ctx.measureText(letter).width;
        if (
          row &&
          width + n > 840 &&
          !(/^[，。！？；、”’）】》…]$/.test(letter) && width + n <= 890)
        ) {
          result.push(row);
          row = '';
          width = 0;
        }
        row += letter;
        width += n;
      }
      result.push(row);
    }
    return result;
  }
  let rows, pts, spacing, capacity;
  for (const size of [64, 57, 50, 44, 38]) {
    set(size);
    pts = size;
    spacing = Math.round(size * 1.66);
    capacity = Math.floor(636 / spacing);
    rows = lines(model.quote);
    if (rows.length <= capacity) break;
  }
  const pages = Math.ceil(rows.length / capacity),
    page = Math.min(Math.max(number, 0), pages - 1);
  const group = rows.slice(page * capacity, (page + 1) * capacity);
  const start = 286 + (636 - spacing * group.length) / 2;
  set(142, serif, 700);
  text('“', 46, start + 49, accent);
  if (pages > 1) {
    set(24, sans);
    text(page + 1 + ' / ' + pages, 967, 239, accent, 'right');
  }
  set(pts);
  group.forEach((row, i) => text(row, 112, start + 75 + i * spacing));
  set(37, serif, 700);
  text(fit('《' + model.title + '》', 862), 977, 977, ink, 'right');
  set(28, sans);
  text(
    fit([model.author, model.location].filter(Boolean).join('  ·  '), 830),
    962,
    1034,
    ink,
    'right',
  );
  return pages;
}
