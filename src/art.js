const icons = {
  all: 'M3 4v16M7 4v16M11 4v16M15 5l5 14',
  inbox: 'M3 13l3-9h12l3 9v6H3zM3 13h5l2 3h4l2-3h5',
  later: 'M6 4q0-1 1-1h10q1 0 1 1v17l-6-4-6 4z',
  archive: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4',
  quote: 'M5 15h5V6H3v7q0 5 5 6M16 15h5V6h-7v7q0 5 5 6',
  tag: 'M3 4h9l9 9-8 8-10-10zM8 8h.1',
  folder: 'M2 6q0-2 2-2h5l2 3h9q2 0 2 2v10H2z',
  search: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M16 16l5 5',
  plus: 'M12 4v16M4 12h16',
  close: 'M5 5l14 14M19 5L5 19',
  back: 'M19 12H4l7-7M4 12l7 7',
  menu: 'M3 6h18M3 12h18M3 18h18',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3l-1 2M12 17h.1',
  settings:
    'M3 6h5m5 0h8M3 17h10m5 0h3M8 6a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M13 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
  file: 'M14 3H5v18h14V8zM14 3v6h5M9 13h6m-6 4h4',
  edit: 'M3 21l5-1L21 7l-4-4L4 16zM14 6l4 4',
  save: 'M12 2v13m-5-5 5 5 5-5M4 15v5h16v-5',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3',
  link: 'M8 11l-3 3a4 4 0 0 0 6 6l3-3M16 13l3-3a4 4 0 0 0-6-6l-3 3M8 16l8-8',
  listen: 'M3 14v-2a9 9 0 1 1 18 0v2M3 13h4v7H3zM21 13h-4v7h4z',
  prev: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  more: 'M5 12h.2M12 12h.2M19 12h.2',
  pause: 'M8 5v14m8-14v14',
  play: 'M6 4v16l13-8z',
  stop: 'M5 5h14v14H5z',
  check: 'M4 12l5 5L20 6',
  book: 'M12 7Q8 4 2 5v14q5-1 10 2 5-3 10-2V5q-5-1-10 2v14',
}
export function icon(name) {
  if (name === 'github')
    return '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 1C6 1 1 6 1 12c0 5 3 9 8 10.5.6.1.8-.2.8-.6v-2C6 21 6 18 5 18c-2-2 0-1.6 1-1 1 1 1 2 4 1 0-.8.4-1.2.7-1.4C6.5 16 5 14 5 11c0-1.1.5-2.2 1.2-3C6 7.3 6 6 6.4 5c1-.2 3 1 3 1 2-.5 3.5-.5 5.2 0 0 0 2-1.2 3-1 .4 1 .4 2.3.2 3 .7.8 1.2 1.9 1.2 3 0 3-1.5 5-5.5 5.6.5.4.8 1 .8 2V22c0 .4.3.7.8.5C20 21 23 17 23 12 23 6 18 1 12 1Z"/></svg>'
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name === 'more' ? 3.3 : 1.75}" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name]}"/></svg>`
}
const sets = [
  ['#ffe6c4', '#ff934c', '#d4b895', '#719d95', '#245953', '#123e39'],
  ['#d9eff0', '#ffedb9', '#9cc3c9', '#658da4', '#2e536f', '#173855'],
  ['#f8ddd6', '#fefece', '#d79d96', '#b17274', '#804657', '#482e45'],
  ['#fcf2c7', '#f9b544', '#b9bc80', '#7e985f', '#455b42', '#263f33'],
  ['#e5e2ff', '#ffbf9d', '#acafd3', '#8d88ba', '#4b4778', '#353154'],
]
export function art(i = 0, large = false) {
  const [sky, sun, far, mid, near, ink] = sets[i % 5]
  const waves = Array.from(
    { length: 44 },
    (_, n) =>
      `<path d="M${(n * 129) % 480} ${161 + ((n * 11) % 93)}h${8 + ((n * 23) % 74)}" stroke="${n % 3 ? sky : near}" opacity=".45" stroke-width="${1 + (n % 3)}"/>`,
  ).join('')
  function tree(x, y, h) {
    return `<path transform="translate(${x} ${y}) scale(${h / 100})" d="M0 -100L-12 -61L-6 -65L-18 -35L-9 -39L-24 -6H-2V1H2V-6H24L9 -39L18 -35L6 -65L12 -61Z" fill="${ink}"/>`
  }
  return `<svg class="scape" viewBox="${large ? '0 0 480 252' : '112 0 256 252'}" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
 <path fill="${sky}" d="M0 0h480v252H0z"/><circle fill="${sun}" cx="${277 - (i % 3) * 44}" cy="92" r="52"/>
 <path fill="${far}" d="M0 81L62 47L143 111L231 61L341 127L409 70L480 86V180H0Z"/>
 <path fill="${mid}" d="M0 83Q70 97 113 82T266 151L405 91L480 108V252H0Z"/>
 <path fill="${near}" d="M0 75Q102 147 200 155H0M480 65Q381 122 313 139L277 151H480Z"/>
 <path fill="${sky}" d="M0 155H480V252H0Z" opacity=".34"/>${waves}
 <path d="M184 55q8-2 13 5 2-8 10-10M219 39q6-2 10 5 2-7 9-8M151 62q6-2 10 5 2-7 9-8" stroke="${ink}" stroke-width="2" fill="none"/>
 ${Array.from({ length: 11 }, (_, n) => tree(n * 14, 154, 118 - ((n * 31) % 79) - n * 3) + tree(480 - n * 11, 151, 108 - ((n * 27) % 60) - n * 4)).join('')}
 <path fill="${ink}" d="M0 139L95 148L173 162L68 168L0 167M480 127L362 147L323 153L480 162"/>
 ${
   i % 2
     ? `<path fill="${ink}" d="M210 186h75l-11 13h-53Z"/><path fill="${sky}" d="M248 181v-65l-35 65zM252 135v47h24Z"/>`
     : `<path fill="${ink}" d="M147 252L221 182H263L337 252Z"/><path stroke="${near}" stroke-width="2" d="M210 190h61m-73 12h87m-102 15h119m-141 21h162"/>
 <path stroke="${ink}" stroke-width="7" d="M211 165v39m61-39v39m-94-18v55m127-55v55"/>`
 }
 </svg>`
}
