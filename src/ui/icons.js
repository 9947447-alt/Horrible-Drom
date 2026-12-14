// 内联 SVG 图标与梦魇手绘徽记库：
// 惊悚手绘线稿 + 化学实验室器械风格，全部由程序化路径绘制，零外部依赖。
// 统一 24x24 viewBox / currentColor 描边，主副线宽对比（主轮廓 1.8 / 副细节排线 1.15），确保 16px–24px 清晰可辨。

const SVG_BASE = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';

const P = {
  // ---------- 通用操作 ----------
  play: '<path d="M7.2 4.6 19.4 12l-12.2 7.4-.3-7.3Z" fill="currentColor" stroke="none"/><path d="M8.5 6.4 17.6 12 8.5 17.6" stroke-width="1.15" opacity=".72"/>',
  pause: '<path d="M7.8 4.8l.4 14.4M15.8 5l-.3 14.2"/><path d="M9.6 7v10M17.4 7.2v9.6" stroke-width="1.1" opacity=".55"/>',
  close: '<path d="M5.6 6.2 18.4 18M17.8 5.6 6 18.4"/><path d="M8 6.4 16 17.6" stroke-width="1.05" opacity=".42"/>',
  check: '<path d="M4.2 12.6 9.4 17.8 19.8 6.2"/><path d="M6.4 13.8 9.5 16.5" stroke-width="1.1" opacity=".6"/>',
  x: '<path d="M6.6 7.1 17.4 17M17 6.6 7 17.4"/><path d="M9.5 7.5 14.5 16.5" stroke-width="1.05" opacity=".4"/>',
  plus: '<path d="M12 4.6l-.2 14.8M4.6 12.1l14.8-.2"/>',
  minus: '<path d="M4.8 12.2l14.4-.4"/><path d="M7 13.8h10" stroke-width="1.05" opacity=".45"/>',
  arrowLeft: '<path d="M20 12.2 4.4 11.8M10.6 5.4 4.2 11.9l6.6 6.6"/><path d="M13 10.2h5.2" stroke-width="1.1" opacity=".55"/>',
  arrowRight: '<path d="M4 11.8 19.6 12.2M13.4 5.4l6.4 6.5-6.6 6.6"/><path d="M5.8 10.2h5.2" stroke-width="1.1" opacity=".55"/>',
  arrowUp: '<path d="M11.8 20 12.2 4.4M5.4 10.8 12 4.2l6.6 6.6"/><path d="M10.2 13v5" stroke-width="1.1" opacity=".55"/>',
  chevronDown: '<path d="M5.4 8.8 12 15.6l6.6-6.9"/><path d="M8 9.2l4 4.1 4-4.1" stroke-width="1.05" opacity=".5"/>',
  chevronRight: '<path d="M8.8 5.4 15.6 12l-6.9 6.6"/><path d="M9.2 8l4.1 4-4.1 4" stroke-width="1.05" opacity=".5"/>',
  expand: '<path d="M9.2 3.8H4l.2 5.2M14.8 4H20l-.2 5.2M20.2 14.8 20 20l-5.2-.2M3.8 14.8 4 20l5.2-.2"/>',
  rotate: '<path d="M7.6 3.5h8.8l.4 17H7.2Z"/><path d="M3 8.2a9.2 9.2 0 0 0 .8 9.6M21 15.8a9.2 9.2 0 0 0-.8-9.6"/><path d="M9.6 7h4.8M10 17h4" stroke-width="1.15" opacity=".68"/>',
  home: '<path d="M3.8 11.2 12 3.8l8.2 7.4-.4 8.6-5.2.2v-5.8h-5.2V20l-5.2-.2Z"/><path d="M6.8 12.2v5.4M17.2 12.2v5.4" stroke-width="1.1" opacity=".55"/>',
  restart: '<path d="M20.2 12.2a8.2 8.2 0 1 1-2.7-6.1M20.2 4v4.6l-4.6-.2"/><path d="M9 12a3 3 0 0 0 3 3" stroke-width="1.1" opacity=".58"/>',
  settings: '<path d="M12 8.6a3.4 3.4 0 1 1-.2 6.8 3.4 3.4 0 0 1 .2-6.8Z"/><path d="M12 2.6v2.6M12 18.8v2.6M21.4 12h-2.6M5.2 12H2.6M18.6 5.4l-1.9 1.9M7.3 16.7l-1.9 1.9M18.6 18.6l-1.9-1.9M7.3 7.3 5.4 5.4"/>',
  book: '<path d="M4.2 5.4C4.2 4 5.2 3 6.6 3H20l-.2 15.2H6.6c-1.4 0-2.4 1-2.4 2.3Z"/><path d="M19.8 18.2V21H6.6a2.3 2.3 0 0 1-2.4-2.2"/><path d="M8.2 7.4h7.8M8.2 11h5.4M8.2 14.2h3.2" stroke-width="1.15" opacity=".72"/>',
  info: '<path d="M12 3.4a8.6 8.6 0 1 1-.3 17.2A8.6 8.6 0 0 1 12 3.4Z"/><path d="M12 10.6v5.6M12 7.6v.5"/>',
  question: '<path d="M12 3.4a8.6 8.6 0 1 1-.3 17.2A8.6 8.6 0 0 1 12 3.4Z"/><path d="M9.4 9.2a2.7 2.7 0 1 1 3.7 3c-.8.4-1.1.9-1.1 1.8M12 17.3v.3"/>',
  warning: '<path d="M12 3.2 21.2 20H2.8Z"/><path d="M12 9.1v5M12 16.9v.3"/><path d="M7 18.2h10" stroke-width="1.1" opacity=".52"/>',
  alert: '<path d="M12 3.4a8.6 8.6 0 1 1-.3 17.2A8.6 8.6 0 0 1 12 3.4Z"/><path d="M12 7.4v5.6M12 16.4v.4"/>',
  lock: '<path d="M5 10.6h14l-.4 10H5.4Z"/><path d="M8.1 10.6V7.5a3.9 3.9 0 0 1 7.8 0v3.1M12 14.3v2.4"/><path d="M7.5 18.2l2.4-2.4M14.5 18.2l2.2-2.2" stroke-width="1.1" opacity=".55"/>',
  eye: '<path d="M2.6 12S6.3 5.8 12 5.8 21.4 12 21.4 12 17.7 18.2 12 18.2 2.6 12 2.6 12Z"/><path d="M12 9.4a2.6 2.6 0 1 1-.1 5.2 2.6 2.6 0 0 1 .1-5.2Z"/><path d="M12 10.5v3" stroke-width="1.15"/>',
  target: '<path d="M12 3.5a8.5 8.5 0 1 1-.2 17 8.5 8.5 0 0 1 .2-17Z"/><path d="M12 8.2a3.8 3.8 0 1 1-.1 7.6 3.8 3.8 0 0 1 .1-7.6Z" stroke-width="1.25"/><path d="M12 1.8v3.4M12 18.8v3.4M1.8 12h3.4M18.8 12h3.4"/>',
  grid: '<path d="M3.6 3.8h6.8l-.2 6.8H3.8ZM13.6 3.6h6.8l-.2 6.8h-6.4ZM3.8 13.6h6.6l-.2 6.8H3.6ZM13.6 13.8h6.8l-.2 6.6h-6.4Z"/>',
  star: '<path d="m12 3.2 2.6 5.4 6 .9-4.4 4.2 1.1 6-5.3-2.9-5.3 2.9 1.1-6-4.4-4.2 6-.9Z"/><path d="M12 7v8.2" stroke-width="1.1" opacity=".52"/>',
  crown: '<path d="M3.8 8.4 8 12.2l4-6.4 4 6.4 4.2-3.8-1.8 10.4H5.6Z"/><path d="M5.6 21h12.8"/><path d="M8.5 16h7" stroke-width="1.15" opacity=".62"/>',
  trophy: '<path d="M8 4h8l-.4 5.2a3.6 3.6 0 0 1-7.2 0ZM8 5.6H4.4v1.8A3.7 3.7 0 0 0 8 11M16 5.6h3.6v1.8A3.7 3.7 0 0 1 16 11M12 13.2v4M8 20.5h8M9.5 17.2h5"/>',
  targetHit: '<path d="M12 2.4v4.2M12 17.4v4.2M2.4 12h4.2M17.4 12h4.2"/><path d="M12 7.8a4.2 4.2 0 1 1-.2 8.4 4.2 4.2 0 0 1 .2-8.4Z"/><path d="M6.2 6.2l2.6 2.6M17.8 17.8l-2.6-2.6" stroke-width="1.15" opacity=".7"/>',
  dice: '<path d="M3.8 4h16.4l-.3 16H4.1Z"/><circle cx="8.4" cy="8.4" r="1" fill="currentColor" stroke="none"/><circle cx="15.6" cy="8.4" r="1" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="8.4" cy="15.6" r="1" fill="currentColor" stroke="none"/><circle cx="15.6" cy="15.6" r="1" fill="currentColor" stroke="none"/>',
  level: '<path d="m5.8 15.8 6.2-8.2 6.2 8.2"/><path d="m5.8 20 6.2-8.2 6.2 8.2" stroke-width="1.25" opacity=".55"/>',
  infinity: '<path d="M7.6 8.4a3.6 3.6 0 1 0 0 7.2c2.7 0 4.8-7.2 8.8-7.2a3.6 3.6 0 1 1 0 7.2c-4 0-6.1-7.2-8.8-7.2Z"/>',
  trash: '<path d="M4.4 7h15.2M9.4 7V4.1h5.2V7M6.4 7l1.1 13.2h9L17.6 7"/><path d="M10 10.6v6M14 10.6v6" stroke-width="1.2"/>',
  wrench: '<path d="M14.8 6a4.2 4.2 0 0 1-5.6 5.6L4 17l3 3 5.4-5.2a4.2 4.2 0 0 1 5.6-5.6l-2.9 2.9-2.2-2.2Z"/>',
  sell: '<path d="M3.4 12.2 12 3.6h7.6v7.6l-8.6 8.6Z"/><circle cx="16.4" cy="7.6" r="1.2" fill="currentColor" stroke="none"/><path d="M7.2 12.2l3.4 3.4" stroke-width="1.1" opacity=".62"/>',
  upgrade: '<path d="M12 18.8V4.8M6.4 10.4 12 4.8l5.6 5.6M4.8 21h14.4"/><path d="M8.5 14.5h7" stroke-width="1.1" opacity=".55"/>',
  filter: '<path d="M3.6 4.8h16.8l-6.3 7.5v6.5l-4.2 2v-8.5Z"/><path d="M7 7.6h10" stroke-width="1.1" opacity=".6"/>',
  volume: '<path d="M4 9.5h3.5l4.6-4v13l-4.6-4H4Z"/><path d="M15.4 8.6a4.8 4.8 0 0 1 0 6.8M18 6a8.2 8.2 0 0 1 0 12"/>',
  mute: '<path d="M4 9.5h3.5l4.6-4v13l-4.6-4H4Z"/><path d="m15.8 9 5.2 6M21 9l-5.2 6"/>',
  motion: '<path d="M3.4 8.4h4.4l4.4 7.2h4.4M3.4 15.6h4.2M16.4 4.4l4.2 3-4.2 3"/>',
  shake: '<path d="M8 3.2h8l-.3 17.6H8.3Z"/><path d="M4.5 7.4 2.4 9l2.1 1.6M19.5 7.4l2.1 1.6-2.1 1.6M4.5 14.4 2.4 16l2.1 1.6M19.5 14.4l2.1 1.6-2.1 1.6"/>',
  keyboard: '<path d="M2.6 6h18.8l-.3 12H2.9Z"/><path d="M6 10h.3M9.5 10h.3M13 10h.3M16.5 10h.3M6 13h.3M9.5 13h.3M13 13h.3M16.5 13h.3M7 16h10" stroke-width="1.3"/>',
  dot: '<circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/>',
  slash: '<path d="M4.2 4.4 19.8 19.6"/>',

  // ---------- 时间 / 资源 / 状态 ----------
  clock: '<path d="M12 3.5a8.5 8.5 0 1 1-.3 17A8.5 8.5 0 0 1 12 3.5Z"/><path d="M12 6.4V12l3.9 2.5"/><path d="M12 4.8v1M19.2 12h-1M4.8 12h1" stroke-width="1.1" opacity=".55"/>',
  moon: '<path d="M20.1 14.6A8.6 8.6 0 0 1 9.4 3.9a8.6 8.6 0 1 0 10.7 10.7Z"/><path d="M16.5 5.2l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6Z" stroke-width="1.1" opacity=".75"/>',
  sun: '<path d="M12 7.8a4.2 4.2 0 1 1-.2 8.4 4.2 4.2 0 0 1 .2-8.4Z"/><path d="M12 2.4v2.5M12 19.1v2.5M21.6 12h-2.5M4.9 12H2.4M18.8 5.2l-1.8 1.8M7 17l-1.8 1.8M18.8 18.8 17 17M7 7 5.2 5.2"/>',
  dream: '<path d="M12 3.1s6.1 6.2 6.1 10.2a6.1 6.1 0 0 1-12.2 0c0-4 6.1-10.2 6.1-10.2Z"/><path d="M9.4 13.8a2.7 2.7 0 0 0 2.6 2.7M12 10.4v1.8" stroke-width="1.15" opacity=".78"/>',
  reagent: '<path d="M9.2 3h5.6M10.4 3v4.8L5.5 17.2a2 2 0 0 0 1.8 2.9h9.4a2 2 0 0 0 1.8-2.9l-4.9-9.4V3"/><path d="M8.1 14.5h7.8M10.5 17l2.2-1.8" stroke-width="1.15" opacity=".78"/>',
  pressure: '<path d="M4.4 18a8.6 8.6 0 1 1 15.2 0"/><path d="M12 12.6 16.1 8.8M12 18.2h.3"/><path d="M7.2 14.2l1.2.6M16.8 14.2l-1.2.6M12 9.4v1.4" stroke-width="1.1" opacity=".68"/>',
  heart: '<path d="M12 20.2s-7.7-4.7-7.7-10.1A4.4 4.4 0 0 1 12 6.9a4.4 4.4 0 0 1 7.7 3.2c0 5.4-7.7 10.1-7.7 10.1Z"/><path d="M8.4 9.5l1.8 1.8 2.2-2.2" stroke-width="1.1" opacity=".55"/>',
  shield: '<path d="M12 3.1 19.2 6v5.2c0 4.4-3 7.7-7.2 8.7-4.2-1-7.2-4.3-7.2-8.7V6Z"/><path d="M9 11.5l3 2.5 3-4" stroke-width="1.15" opacity=".65"/>',
  shieldHalf: '<path d="M12 3.1 19.2 6v5.2c0 4.4-3 7.7-7.2 8.7-4.2-1-7.2-4.3-7.2-8.7V6Z"/><path d="M12 5.4v12c2.8-.8 5-3.4 5-6.8V7.2Z" fill="currentColor" stroke="none" opacity=".55"/>',
  flame: '<path d="M12 3.1s4.4 4.8 4.4 8.2a4.4 4.4 0 0 1-8.8 0c0-1.6.8-3 1.8-3.9.7 2 1.5 2.6 2.2 2.8.6-2.4.4-5.4.4-7.1Z"/><path d="M12 12.5c1.3 1 2 2 2 3.3a2 2 0 0 1-4 0c0-1.3.7-2.3 2-3.3Z" stroke-width="1.2"/>',
  cold: '<path d="M12 2.8v18.4M4 7.4l16 9.2M20 7.4 4 16.6"/><path d="m9.6 4.8 2.4 2 2.4-2M9.6 19.2l2.4-2 2.4 2M4.9 10.9l2.9.8 1-2.9M19.1 13.1l-2.9-.8-1 2.9" stroke-width="1.2"/>',
  snow: '<path d="M12 2.8v18.4M4 7.4l16 9.2M20 7.4 4 16.6M9.8 4.6 12 6.4l2.2-1.8M9.8 19.4 12 17.6l2.2 1.8"/>',
  bolt: '<path d="M13.6 2.4 5.2 13.6h5l-1.3 8 8.7-11.5h-5.2Z"/><path d="M9.8 11.4l2.4-3.4" stroke-width="1.1" opacity=".6"/>',
  wind: '<path d="M3 8.5h11.5a3 3 0 1 0-2.6-4.5M3 12.5h15a3 3 0 1 1-2.6 4.5M3 16.5h7.5"/>',
  drop: '<path d="M12 3.1s6 6.2 6 10.2a6 6 0 0 1-12 0c0-4 6-10.2 6-10.2Z"/><path d="M9.5 14a2.6 2.6 0 0 0 2.1 2.4" stroke-width="1.15" opacity=".72"/>',
  corrosion: '<path d="M12 3.1s6 6.2 6 10.2a6 6 0 0 1-12 0c0-4 6-10.2 6-10.2Z"/><path d="M9.4 14.4l1.8 1.6M13 13.2l1.4 1.6M6 20h12" stroke-width="1.15" opacity=".72"/>',
  impact: '<path d="M12 3v4.2M12 16.8V21M3 12h4.2M16.8 12H21M5.8 5.8l2.9 2.9M15.3 15.3l2.9 2.9M18.2 5.8l-2.9 2.9M8.7 15.3l-2.9 2.9"/><path d="M12 9.5l2.5 2.5-2.5 2.5-2.5-2.5Z"/>',
  skull: '<path d="M12 3.1c-4.7 0-7.5 3.3-7.5 7.4 0 2.5 1 4.2 2.5 5.4v3.4l2.4-.5 1.3.7 1.3-.7 1.3.7 1.3-.7 2.4.5v-3.4c1.5-1.2 2.5-2.9 2.5-5.4 0-4.1-2.8-7.4-7.5-7.4Z"/><circle cx="9.1" cy="10.6" r="1.5" fill="currentColor" stroke="none"/><circle cx="14.9" cy="10.6" r="1.5" fill="currentColor" stroke="none"/><path d="M9.8 16.1h4.4M7.2 6.8l2.1 1.3" stroke-width="1.15"/>',
  ghost: '<path d="M5 20.2V10a7 7 0 0 1 14 0v10.2l-2.4-1.7-2.4 1.7-2.2-1.7-2.2 1.7-2.4-1.7Z"/><circle cx="9.4" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="14.6" cy="10" r="1" fill="currentColor" stroke="none"/><path d="M8.5 14.5l7-.2" stroke-width="1.1" opacity=".55"/>',
  spark: '<path d="M12 2.6 13.9 9l6.5 3-6.5 3L12 21.4 10.1 15 3.6 12l6.5-3Z"/><path d="M17.5 4.8l.9 1.7M6.5 17.5l-.9 1.7" stroke-width="1.1" opacity=".65"/>',
  burst: '<path d="m12 2.6 1.8 5.2 5.2-1.8-3.4 4.2 4.8 3-5.4 1 1 5.4-4-3.9-4 3.9 1-5.4-5.4-1 4.8-3-3.4-4.2 5.2 1.8Z"/>',
  ring: '<path d="M12 3.8 19.2 8v8L12 20.2 4.8 16V8Z"/><path d="M7.6 9.5 12 7l4.4 2.5M16.4 14.5 12 17l-4.4-2.5" stroke-width="1.15" opacity=".75"/><circle cx="12" cy="12" r="2.1" fill="currentColor" stroke="none"/>',

  // ---------- 化学器械 / 装置 / 设施 ----------
  tube: '<path d="M7.8 3h8.4M9.4 3v12.4a2.6 2.6 0 0 0 5.2 0V3"/><path d="M8.6 9.5h2M8.6 12.8h6.8M11.6 15.8v.2" stroke-width="1.15" opacity=".78"/>',
  bubbles: '<path d="M9 9.1a3.4 3.4 0 1 1-.2 6.8 3.4 3.4 0 0 1 .2-6.8ZM16 5.8a2.2 2.2 0 1 1-.1 4.4 2.2 2.2 0 0 1 .1-4.4ZM16.5 14.4a1.6 1.6 0 1 1-.1 3.2 1.6 1.6 0 0 1 .1-3.2Z"/>',
  flask: '<path d="M8.8 3h6.4M10.4 3v5L5.4 17.5a2 2 0 0 0 1.8 2.9h9.6a2 2 0 0 0 1.8-2.9L13.6 8V3"/><path d="M7.8 15.4h8.4M10 11.4h.3M13.5 13h.3" stroke-width="1.15" opacity=".78"/>',
  spray: '<path d="M7.4 4h7.2l1 4h-9.2ZM7.4 8v3.2a3 3 0 0 1-2.4 2.9l-1.2.3M17.2 8h.3M19.8 6l1.3-1.2M19.8 9l2.1.5M4.2 18 3 19.2M6.8 19l.2 2"/><path d="M9 11.2h4" stroke-width="1.1" opacity=".68"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5Z"/><path d="m3 12 9 5 9-5M3 16.6l9 4.8 9-4.8"/><path d="M9 8h6" stroke-width="1.1" opacity=".55"/>',
  pool: '<path d="M4.4 8.2c0-1.8 3.4-3.2 7.6-3.2s7.6 1.4 7.6 3.2-3.4 3.2-7.6 3.2-7.6-1.4-7.6-3.2Z"/><path d="M4.4 8.2v7.4c0 1.8 3.4 3.2 7.6 3.2s7.6-1.4 7.6-3.2V8.2M3 14.4c2-1.2 3.3 1.2 5.3 0s3.3 1.2 5.3 0 3.3 1.2 5.4 0" stroke-width="1.25" opacity=".82"/>',
  cash: '<path d="M3.2 6h17.6l-.3 12H3.5Z"/><path d="M12 9.2a2.8 2.8 0 1 1-.2 5.6 2.8 2.8 0 0 1 .2-5.6Z"/><path d="M6.4 9.2h1.2M16.4 14.8h1.2" stroke-width="1.2" opacity=".7"/>',
  acid: '<path d="M8.8 3h6.4M10.4 3v5L5.2 17.4a2 2 0 0 0 1.8 3h10a2 2 0 0 0 1.8-3L13.6 8V3"/><path d="M7.6 15.2h8.8" stroke-width="1.15" opacity=".78"/><circle cx="10" cy="17.2" r=".8" fill="currentColor" stroke="none"/><circle cx="14.1" cy="17.8" r=".7" fill="currentColor" stroke="none"/><circle cx="13.8" cy="13.8" r=".55" fill="currentColor" stroke="none"/>',
  oxid: '<path d="M12 2.6c2.6 3 4.8 5.2 4.8 8.3a4.8 4.8 0 0 1-9.6 0c0-3.1 2.2-5.3 4.8-8.3Z"/><path d="M5.5 18.8h13M8 15.6l-1.5 3.2M16 15.6l1.5 3.2"/><path d="M12 7.2v4.6M10 9.5h4" stroke-width="1.2" opacity=".82"/>',
  chelate: '<path d="M12 3.2 19.2 7.4v9.2L12 20.8l-7.2-4.2V7.4Z"/><circle cx="12" cy="12" r="2.6"/><path d="M12 3.2v6.2M19.2 7.4l-4.9 3.1M19.2 16.6l-4.9-3.1M12 20.8v-6.2M4.8 16.6l4.9-3.1M4.8 7.4l4.9 3.1" stroke-width="1.15" opacity=".78"/>',
  alkali: '<circle cx="12" cy="13.2" r="5.6"/><path d="M10.2 7.8V5.2h3.6v2.6M12 2.4v2.2M4.4 9l1.8 1.2M19.6 9l-1.8 1.2M4 17.5l2-1.1M20 17.5l-2-1.1" stroke-width="1.3"/><circle cx="12" cy="13.2" r="1.9" fill="currentColor" stroke="none"/>',
  analyzer: '<path d="M4 3.6h16l-.3 16.8H4.3Z"/><path d="M4 9h16M7.6 13h8.8M7.6 16.5h5.2"/><path d="M7.5 6.3h2M13.5 6.3h3" stroke-width="1.15" opacity=".72"/>',
  condenser: '<path d="M5 3.6h14l-.3 16.8H5.3Z"/><path d="M8.2 7.8c2 1.5 2 3 0 4.5s-2 3 0 4.5M12 7.8c2 1.5 2 3 0 4.5s-2 3 0 4.5M15.8 7.8c2 1.5 2 3 0 4.5s-2 3 0 4.5" stroke-width="1.25"/>',
  vent: '<path d="M3.5 5h17l-.3 14H3.8Z"/><path d="M6.8 9h10.4M6.8 12h10.4M6.8 15h6.5"/><path d="M15.5 15h1.8" stroke-width="1.2" opacity=".6"/>',
  catalyst: '<path d="M8.8 3h6.4M10.4 3v5L5.2 17.4a2 2 0 0 0 1.8 3h10a2 2 0 0 0 1.8-3L13.6 8V3"/><path d="M7.8 14.6h8.4M15.6 3.5h2.6M16.9 2.2v2.6" stroke-width="1.2"/>',
  neutralizer: '<path d="M5 20.2V9l7-5.2L19 9v11.2Z"/><path d="M9 20.2v-5h6v5M12 8.2v2.4M10.8 9.4h2.4"/>',
  accelerator: '<path d="M3.5 7h17l-.3 10H3.8Z"/><path d="M8 17v3.2M16 17v3.2M8.6 11.4h2.8M12.6 12.6h2.8"/>',
  atm: '<path d="M4 3.6h16l-.3 16.8H4.3Z"/><path d="M7.8 8h8.4M7.8 11.2h3.4M7.8 14.2h5.2M7.8 17.2h8.4"/>',
  bed: '<path d="M3 19V9.4h18V19M3 9.4V5.8h7.6v3.6M3 15h18M5.8 19v2.2M18.2 19v2.2"/><path d="M6 12.2h8" stroke-width="1.1" opacity=".55"/>',
  door: '<path d="M5 21V4.5A1.5 1.5 0 0 1 6.5 3h8.4L20 6.2V21Z"/><path d="M3 21h18M15.5 12h.3M9.5 7.5h4.2v3.2H9.5Z" stroke-width="1.2"/>',
  shower: '<path d="M5 9.2a7 7 0 0 1 14 0M12 9.2v2.8M9 14v1.1M12 15.5v1.1M15 14v1.1M9.5 18.5v1.1M12 19.5v1.1M14.5 18.5v1.1"/>',
  lamp: '<path d="M12 3v2.5M7.2 6.4 5.5 4.7M4.5 12H2M20 12h2.5M16.8 6.4l1.7-1.7"/><path d="M7.5 12a4.5 4.5 0 1 1 9 0c0 1.5-.7 2.4-1.8 3.2l-.7 2.3H10l-.7-2.3C8.2 14.4 7.5 13.5 7.5 12Z"/><path d="M10 20.5h4M10.8 12.2l1.2-1.8 1.2 1.8" stroke-width="1.15"/>',
  notebook: '<path d="M4.5 3.2h15l-.3 17.6H4.8Z"/><path d="M8 3.2v17.6M11.4 8h5M11.4 12h5M11.4 16h3.2"/>',
  beaker: '<path d="M4.8 4h14.4v11a5 5 0 0 1-5 5H9.8a5 5 0 0 1-5-5Z"/><path d="M5 9h14M8.8 13h.3M12 15h.3M15 12.5h.3M7.5 6.5h2" stroke-width="1.2"/>',
  testtube: '<path d="M8.4 3h7.2M10 3v13.5a2 2 0 0 0 4 0V3"/><path d="M8.6 13h6.8M10 8h1.5" stroke-width="1.15"/>',
  hazard: '<path d="M12 3.2 21.2 20H2.8Z"/><path d="M12 9v4.2M12 16.4v2.4M7.8 17.2h8.4" stroke-width="1.35"/>',
  tape: '<path d="M3 8h18l-.3 8H3.3Z"/><path d="M7 8v8M17 8v8M9.5 10.5l5 3" stroke-width="1.15" opacity=".62"/>',
  pin: '<path d="M12 21.2s6.2-5.5 6.2-10.2a6.2 6.2 0 0 0-12.4 0c0 4.7 6.2 10.2 6.2 10.2Z"/><path d="M12 8.8a2.2 2.2 0 1 1-.1 4.4 2.2 2.2 0 0 1 .1-4.4Z"/>',
  users: '<path d="M9 5.3a3.2 3.2 0 1 1-.1 6.4A3.2 3.2 0 0 1 9 5.3Z"/><path d="M3.5 20a5.5 5.5 0 0 1 11 0M16 5.7a3.2 3.2 0 0 1 0 5.6M16.5 14.2A5.5 5.5 0 0 1 21 19.4"/>',
  activity: '<path d="M2.8 12h4.2l2.6-7.2 4 14.4 2.6-7.2h5"/>',
  radiation: '<circle cx="12" cy="12" r="2.1"/><path d="M12 3.4a8.6 8.6 0 0 1 6 2.5L12 12M20.6 12a8.6 8.6 0 0 1-2.5 6L12 12M3.4 12a8.6 8.6 0 0 1 2.5-6L12 12" stroke-width="1.45"/>',
  fingerprint: '<path d="M12 3.5a8.5 8.5 0 0 0-8.5 8.5M12 6.5a5.5 5.5 0 0 1 5.5 5.5M9 9a3.5 3.5 0 0 1 5.4 3M9 20.5a12 12 0 0 0 3-8M15.5 20a16 16 0 0 0 1.5-5M6 18a8.5 8.5 0 0 0 1.8-6"/>',
  mortarboard: '<path d="M2.4 9 12 4.4 21.6 9 12 13.6Z"/><path d="M6 11.2V16c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5v-4.8M21.4 9v5"/>',
  flaskGroup: '<path d="M7 3h4M8.5 3v4L5.4 14.2A1.8 1.8 0 0 0 7 16.8h5.4a1.8 1.8 0 0 0 1.6-2.6L11 7V3"/><path d="M16 8h3M17.5 8v3.2l2 3.5a1.4 1.4 0 0 1-1.2 2.1h-2.6"/><path d="M7.2 13.6h5" stroke-width="1.1" opacity=".68"/>',
  log: '<path d="M4 3.6h16l-.3 16.8H4.3Z"/><path d="M8 8h8M8 11.5h8M8 15h5M8 18h3"/>',
  tap: '<path d="M4 14h10M4 10h10M4 18h10M18 8v8M15 12h6"/>',
  radio: '<path d="M3.5 9h13l-.3 10.5H3.8Z"/><path d="m14.5 9 3.2-5M6.2 12.5h5.2M6.2 15.5h3M19 12.5c1.1.7 1.1 2.6 0 3.3M21 10.5c2 1.5 2 5.4 0 7"/>',
  archive: '<path d="M3 4h18l-.3 4.6H3.3Z"/><path d="M5 8.6V19a1.4 1.4 0 0 0 1.4 1.4h11.2A1.4 1.4 0 0 0 19 19V8.6M10 12.5h4"/>',
  reaction: '<circle cx="12" cy="12" r="2.2"/><circle cx="6" cy="7" r="1.8"/><circle cx="18" cy="8" r="1.8"/><circle cx="8" cy="18" r="1.8"/><path d="M10.4 10.5 7.4 8.2M13.7 10.7l2.6-1.7M11 14.1l-1.6 2.2"/>',
  calendar: '<path d="M3.5 5h17l-.3 15H3.8Z"/><path d="M3.5 9.5h17M8 3v4M16 3v4M7.5 13h.3M12 13h.3M16.5 13h.3M7.5 16.5h.3M12 16.5h.3"/>',
  bond: '<path d="M12 20.2s-7.7-4.7-7.7-10.1A4.4 4.4 0 0 1 12 6.9a4.4 4.4 0 0 1 7.7 3.2c0 5.4-7.7 10.1-7.7 10.1Z"/><path d="M12 10.5v4M10 12.5h4" stroke-width="1.15" opacity=".7"/>',
  dream_mine: '<path d="M5 17.5 11.5 5.5l4.2 3.2 3.3 8.8Z"/><path d="M9.5 11.5 12 15l2.8-2.5M4 19.5h16" stroke-width="1.3"/><path d="M12 3.5v2M17.5 5.5l-1.4 1.4" stroke-width="1.15" opacity=".8"/>',
  cryo_turret: '<path d="M12 3.2v17.6M4.4 7.6l15.2 8.8M19.6 7.6 4.4 16.4"/><path d="M9.5 5.5 12 7.5l2.5-2M9.5 18.5 12 16.5l2.5 2M5.8 10.5l2.6-.2-.8-2.4M18.2 13.5l-2.6.2.8 2.4" stroke-width="1.2"/>',
  tesla_coil: '<path d="M12 18.8v-8M8 18.8h8M6.5 21h11"/><path d="M8.5 8.5a3.5 3.5 0 1 1 7 0c0 1.8-1.5 2.5-3.5 2.5s-3.5-.7-3.5-2.5Z"/><path d="M4.2 6.8 6.8 5.2M19.8 6.8 17.2 5.2M12 2.5v2.2" stroke-width="1.25"/>',
  repair_bot: '<rect x="5" y="7" width="14" height="10" rx="2.5"/><path d="M8.5 17v2.5M15.5 17v2.5M9.5 12h5M12 9.5v5"/><path d="M12 4.2V7M5 11.5H3.2M20.8 11.5H19" stroke-width="1.2"/>',
  thorns_grid: '<path d="M4 18.5h16M5.5 18.5 8 10l2.5 8.5L13 8.5l2.5 10L18 11l1.5 7.5"/><path d="M7.5 7.5 9 5.5M12.5 6 14 4M17 8l1.5-2" stroke-width="1.15" opacity=".8"/>',
  emp_beacon: '<circle cx="12" cy="12" r="2.6"/><path d="M7.5 16.5a6.4 6.4 0 0 1 0-9M16.5 7.5a6.4 6.4 0 0 1 0 9M4.8 19.2a10.2 10.2 0 0 1 0-14.4M19.2 4.8a10.2 10.2 0 0 1 0 14.4" stroke-width="1.25"/>',
  prism_relay: '<path d="M12 4 4.5 18.5h15Z"/><path d="M12 4v14.5M8.2 11.5h7.6M2.5 12h2M19.5 12h2" stroke-width="1.2"/>',
  blind_box: '<path d="M4 7.5 12 3.2l8 4.3v9l-8 4.3-8-4.3Z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v8.8" stroke-width="1.25"/><path d="M9.5 9.2a2.5 2.5 0 0 1 4.4 1.5c0 1.2-1.2 1.6-1.9 2.2M12 15.2v.2" stroke-width="1.35"/>',
  nmr_reactor: '<circle cx="12" cy="12" r="8.2"/><ellipse cx="12" cy="12" rx="8.2" ry="3.2" transform="rotate(35 12 12)"/><ellipse cx="12" cy="12" rx="8.2" ry="3.2" transform="rotate(-35 12 12)"/><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/>',
  aqua_regia_cannon: '<path d="M4 18h16M7 18l2-6h6l2 6M10 12l2-8 2 8"/><path d="M12 2.5v2M6 6.5l2 2M18 6.5l-2 2" stroke-width="1.2"/>',
  absolute_zero_spire: '<path d="M12 2.5 16 9l3.5 9.5H4.5L8 9Z"/><path d="M12 2.5v16M7.5 12.5h9M9 9l6 6M15 9l-6 6" stroke-width="1.15"/>',
  kekule_prism: '<path d="M12 3 19.5 7.5v9L12 21 4.5 16.5v-9Z"/><circle cx="12" cy="12" r="4.2"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
  titanium_seal_pump: '<rect x="5" y="4.5" width="14" height="15" rx="2"/><path d="M9 19.5v-8h6v8M8.5 8.5h7M12 2.5v2" stroke-width="1.3"/>',
  soxhlet_extractor: '<path d="M9 3h6v4l3 4-3 4v6H9v-6l-3-4 3-4Z"/><path d="M12 7v10M9 11h6" stroke-width="1.15"/>',
  blindbox_vending: '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M8 7h8v5H8ZM8 15h4M15.5 15h.5M8 18h8" stroke-width="1.25"/>',
  unstable_nitro_flask: '<path d="M9 3h6M10.5 3v4L5.5 17a2 2 0 0 0 1.8 3h9.4a2 2 0 0 0 1.8-3L13.5 7V3"/><path d="M12 10l-1.5 3.2h2.8L11.8 17" stroke-width="1.35"/>',
  dream_loan_terminal: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M8 10h8M8 14h5M15.5 14h.5" stroke-width="1.3"/>',
  leaky_thermos: '<path d="M8.5 5h7l-.8 13.5H9.3Z"/><path d="M10 3h4v2h-4ZM6 20c2-1 4 1 6 0s4 1 6 0" stroke-width="1.2"/>',
  leaking_batteries: '<rect x="6" y="6" width="12" height="13" rx="1.5"/><path d="M9.5 4h5v2h-5ZM12 9.5v5M9.5 12h5M5 20.5h14" stroke-width="1.2"/>',
  expired_litmus_box: '<rect x="5" y="6" width="14" height="12" rx="1.5"/><path d="M8 10h8M8 13.5h5M15 4l2 2" stroke-width="1.2"/>',
};

const ALIASES = {
  flame: 'flame',
  snow: 'snow',
  bolt: 'bolt',
  wind: 'wind',
  drop: 'drop',
  impact: 'impact',
  tube: 'tube',
  bubbles: 'bubbles',
  droplet: 'drop',
  flask: 'flask',
  spray: 'spray',
  burst: 'burst',
  layers: 'layers',
  spark: 'spark',
  pool: 'pool',
  cash: 'cash',
  ring: 'ring',
  acid: 'acid',
  oxid: 'oxid',
  chelate: 'chelate',
  alkali: 'alkali',
  snowflake: 'snow',
  relic: 'archive',
  achievement: 'star',
  fog: 'wind',
};

// 6 种梦魇专属手绘肖像徽记（与场内 2D 俯视手绘造型一一对应）
const NIGHTMARE_PORTRAITS = {
  benzene:
    '<path d="M12 3.2 19.6 7.6v8.8L12 20.8 4.4 16.4V7.6Z"/><path d="M12 5.9 16.9 8.7M17.2 14.8 12.2 17.8M6.8 14.6V9.2" stroke-width="1.15" opacity=".78"/><circle cx="12" cy="3.4" r="1.2" fill="currentColor" stroke="none"/><circle cx="19.2" cy="7.8" r="1" fill="currentColor" stroke="none"/><circle cx="19.2" cy="16.2" r="1.15" fill="currentColor" stroke="none"/><circle cx="12" cy="20.6" r="1" fill="currentColor" stroke="none"/><circle cx="4.8" cy="16.2" r="1.1" fill="currentColor" stroke="none"/><circle cx="4.8" cy="7.8" r="1" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="2.7" stroke-width="1.25" stroke-dasharray="2.4 1.8"/><path d="M12 10.3v3.4" stroke-width="1.2"/>',
  phosphorus:
    '<path d="M12 2.4c1.4 3.1 4.9 4.5 5.4 8.2.4 2.9-1.2 5.4-3.1 6.7-.2-2-.9-3-1.8-3.8-.5 1.8-1.4 2.7-2.2 3.7-2.1-1.3-3.6-3.7-3.4-6.6.2-3.4 3.2-5 5.1-8.2Z"/><path d="M8.8 12.5a3.3 3.3 0 0 1 6.4 0c0 1.8-1.3 3.4-3.2 3.4s-3.2-1.6-3.2-3.4Z" stroke-width="1.25"/><circle cx="10.6" cy="12.1" r="1" fill="currentColor" stroke="none"/><circle cx="13.6" cy="12.5" r=".85" fill="currentColor" stroke="none"/><path d="M6.4 19.6h11.2M8.2 18l-1.5 2.4M15.8 18l1.5 2.4" stroke-width="1.15" opacity=".78"/>',
  mercury:
    '<path d="M12 3.2c3.2 4 6.2 6.8 6.2 10.6a6.2 6.2 0 1 1-12.4 0C5.8 10 8.8 7.2 12 3.2Z"/><path d="M12 8.2 10.6 12l2.6 2.1-1.4 3.9" stroke-width="1.35"/><path d="M8.6 12.2l1.9-2.8M8.3 14.8l1.7-2.2" stroke-width="1.1" opacity=".78"/><circle cx="17.8" cy="7.4" r="1.4" stroke-width="1.2"/><circle cx="6.1" cy="18.2" r="1.1" fill="currentColor" stroke="none"/>',
  hydrogen_sulfide:
    '<path d="M6.2 9.4a5.8 5.8 0 0 1 11.6 0v4.3a5.8 5.8 0 0 1-11.6 0Z"/><circle cx="9.4" cy="11.2" r="1.9"/><circle cx="14.6" cy="11.2" r="1.9"/><path d="M5.8 14.5 3.1 16.2v2.9l2.9 1.1M18.2 14.5l2.7 1.7v2.9l-2.9 1.1M10.4 16.5h3.2v3.6h-3.2Z"/><path d="M6.5 4.8c1.5-1.3 2.8.8 4.4-.5M13.2 4.4c1.6-1.2 2.9.9 4.3-.3" stroke-width="1.1" opacity=".74"/>',
  carbon_monoxide:
    '<path d="M4.2 16.6C4.2 8.4 7.8 4 12 4s7.8 4.4 7.8 12.6l-2.8-1.9-2.4 2.2-2.6-2-2.6 2-2.4-2.2Z" stroke-dasharray="3.2 2.1"/><path d="M8.6 10.3h2.4M13 10.3h2.4" stroke-width="1.9"/><path d="M9.8 9.2v2.2M14.2 9.2v2.2" stroke-width="1.1"/><path d="M5.4 7.4h4.2M14.6 13.8h5.1" stroke-width="1.1" opacity=".72"/>',
  formaldehyde:
    '<path d="M7.4 4.2h9.2M6.4 6.4h11.2v12.8a2 2 0 0 1-2 2H8.4a2 2 0 0 1-2-2Z"/><path d="M7.2 11.6h9.6" stroke-width="1.15" opacity=".76"/><path d="M9.6 15.2a2.4 2.4 0 0 1 4.8 0c0 1.4-1 2.7-2.4 2.7s-2.4-1.3-2.4-2.7Z" stroke-width="1.25"/><circle cx="11.1" cy="15" r=".75" fill="currentColor" stroke="none"/><circle cx="12.9" cy="15" r=".75" fill="currentColor" stroke="none"/><circle cx="14.5" cy="9.2" r=".95" stroke-width="1.1"/><path d="M8.5 9.2l1.8-1.8" stroke-width="1.05" opacity=".72"/>',
};

function renderSvg(body, baseClass, className = '', size = 18) {
  const cls = className ? ` class="${baseClass} ${className}"` : ` class="${baseClass}"`;
  const dim = Number.isFinite(size) ? ` width="${size}" height="${size}"` : '';
  return `<svg${cls}${dim} ${SVG_BASE}>${body}</svg>`;
}

export function icon(name, className = '', size = 18) {
  const key = ALIASES[name] || name;
  return renderSvg(P[key] || P.dot, 'ico', className, size);
}

export function hasIcon(name) {
  return Boolean(P[ALIASES[name] || name]);
}

export function nightmarePortrait(type, className = '', size = 20) {
  return renderSvg(NIGHTMARE_PORTRAITS[type] || P.skull, 'ico ico--nightmare', className, size);
}

export function hasNightmarePortrait(type) {
  return Boolean(NIGHTMARE_PORTRAITS[type]);
}
