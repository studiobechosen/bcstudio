// Decorative login scene: sun, drifting clouds, flying birds, layered hills and trees (pure SVG + CSS)
function tree(x, y, s, kind, d = 0) {
  const sh = `<ellipse cx="0" cy="2" rx="${34 * s}" ry="${7 * s}" fill="#0b3b30" opacity=".18"/>`;
  const trunk = `<rect x="${-5 * s}" y="${-34 * s}" width="${10 * s}" height="${36 * s}" rx="${3 * s}" fill="url(#bc-trunk)"/>`;
  let crown;
  if (kind === 'pine') {
    crown = [0, 1, 2].map((i) => `<path d="M0 ${-118 * s + i * 30 * s} L${-(24 + i * 11) * s} ${-62 * s + i * 30 * s} Q0 ${-50 * s + i * 30 * s} ${(24 + i * 11) * s} ${-62 * s + i * 30 * s} Z" fill="url(#bc-pine)"/>`).join('');
  } else {
    crown = `<circle cx="${-16 * s}" cy="${-62 * s}" r="${26 * s}" fill="url(#bc-leaf2)"/><circle cx="${17 * s}" cy="${-64 * s}" r="${25 * s}" fill="url(#bc-leaf2)"/><circle cx="0" cy="${-84 * s}" r="${31 * s}" fill="url(#bc-leaf)"/><circle cx="${-6 * s}" cy="${-92 * s}" r="${12 * s}" fill="#fff" opacity=".14"/>`;
  }
  return `<g transform="translate(${x} ${y})"><g class="tree" style="animation-delay:${d}s">${sh}${trunk}${crown}</g></g>`;
}
const bird = (cls, y, dur, delay, sc) => `<g class="bird ${cls}" style="--y:${y}px;--dur:${dur}s;animation-delay:${delay}s"><g transform="scale(${sc})"><path class="wing" d="M-22 0 Q-11 -13 0 0 Q11 -13 22 0" fill="none" stroke="#1f5a4b" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></g></g>`;
const cloud = (x, y, s, dur, delay) => `<g class="cloud" style="--dur:${dur}s;animation-delay:${delay}s" transform="translate(${x} ${y}) scale(${s})"><g><ellipse cx="0" cy="0" rx="70" ry="22" fill="#fff" opacity=".85"/><ellipse cx="-34" cy="-14" rx="34" ry="24" fill="#fff" opacity=".9"/><ellipse cx="14" cy="-24" rx="40" ry="30" fill="#fff" opacity=".92"/></g></g>`;

export function sceneHtml() {
  const rays = Array.from({ length: 14 }, (_, i) => `<rect x="-3.5" y="-128" width="7" height="34" rx="3.5" fill="#ffd86b" opacity=".75" transform="rotate(${i * (360 / 14)})"/>`).join('');
  return `<div class="scene" aria-hidden="true"><svg viewBox="0 0 1440 900" preserveAspectRatio="xMinYMax slice">
    <defs>
      <linearGradient id="bc-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfeadf"/><stop offset=".5" stop-color="#eaf5e8"/><stop offset="1" stop-color="#fbf5de"/></linearGradient>
      <radialGradient id="bc-glow"><stop offset="0" stop-color="#fff3b0" stop-opacity=".95"/><stop offset=".45" stop-color="#ffe58a" stop-opacity=".35"/><stop offset="1" stop-color="#ffe58a" stop-opacity="0"/></radialGradient>
      <radialGradient id="bc-sun" cx=".38" cy=".34" r=".8"><stop offset="0" stop-color="#fffbe0"/><stop offset=".55" stop-color="#ffd24d"/><stop offset="1" stop-color="#f4a62a"/></radialGradient>
      <linearGradient id="bc-h1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c3e2d2"/><stop offset="1" stop-color="#a8d3bd"/></linearGradient>
      <linearGradient id="bc-h2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8ccaa7"/><stop offset="1" stop-color="#6fb590"/></linearGradient>
      <linearGradient id="bc-h3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4f9c78"/><stop offset="1" stop-color="#2f7a5d"/></linearGradient>
      <linearGradient id="bc-h4" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2d7357"/><stop offset="1" stop-color="#054f4b"/></linearGradient>
      <linearGradient id="bc-trunk" x1="0" x2="1"><stop offset="0" stop-color="#9a6b43"/><stop offset=".6" stop-color="#6e4628"/><stop offset="1" stop-color="#4c2f19"/></linearGradient>
      <linearGradient id="bc-pine" x1="0" x2="1"><stop offset="0" stop-color="#4fae82"/><stop offset=".55" stop-color="#2c8160"/><stop offset="1" stop-color="#14573f"/></linearGradient>
      <radialGradient id="bc-leaf" cx=".35" cy=".3" r=".85"><stop offset="0" stop-color="#8fd6a8"/><stop offset=".55" stop-color="#46a577"/><stop offset="1" stop-color="#1f6f50"/></radialGradient>
      <radialGradient id="bc-leaf2" cx=".35" cy=".3" r=".85"><stop offset="0" stop-color="#6cc093"/><stop offset=".6" stop-color="#2f8a63"/><stop offset="1" stop-color="#175c43"/></radialGradient>
    </defs>
    <rect width="1440" height="900" fill="url(#bc-sky)"/>
    <g transform="translate(200 160)"><circle r="230" fill="url(#bc-glow)" class="pulse"/><g class="rays">${rays}</g><circle r="64" fill="url(#bc-sun)"/><ellipse cx="-20" cy="-24" rx="22" ry="12" fill="#fff" opacity=".35" transform="rotate(-25 -20 -24)"/></g>
    ${cloud(620, 130, 1, 70, -10)}${cloud(1080, 210, .8, 90, -40)}${cloud(380, 300, .6, 80, -25)}
    ${bird('b1', 0, 34, 0, 1)}${bird('b2', 40, 40, -9, .78)}${bird('b3', -30, 46, -21, .62)}${bird('b4', 70, 52, -30, .5)}
    <path d="M0 560 C180 470 330 500 520 540 C720 585 900 470 1100 500 C1250 520 1360 560 1440 540 V900 H0 Z" fill="url(#bc-h1)"/>
    <path d="M0 640 C160 570 340 600 560 640 C760 676 940 590 1160 612 C1290 625 1380 660 1440 640 V900 H0 Z" fill="url(#bc-h2)"/>
    ${tree(120, 650, .8, 'pine', 0)}${tree(210, 660, .6, 'pine', .6)}${tree(1250, 640, .75, 'round', .3)}${tree(1340, 650, .6, 'pine', .9)}${tree(700, 668, .5, 'round', 1.2)}
    <path d="M0 740 C200 690 380 720 620 752 C860 784 1060 700 1260 722 C1350 732 1410 750 1440 746 V900 H0 Z" fill="url(#bc-h3)"/>
    ${tree(70, 770, 1.15, 'round', .2)}${tree(190, 790, .9, 'pine', .8)}${tree(1170, 770, 1.1, 'pine', .4)}${tree(1290, 785, 1.25, 'round', 1)}${tree(1400, 790, .85, 'pine', .5)}
    <path d="M0 820 C240 790 460 812 720 836 C960 858 1180 804 1440 826 V900 H0 Z" fill="url(#bc-h4)"/>
    ${tree(40, 880, 1.5, 'pine', .1)}${tree(1400, 884, 1.6, 'round', .7)}
  </svg></div>`;
}
