import fs from 'node:fs'
import { build, transform } from 'esbuild'
import { createHash } from 'node:crypto'
const read = (p) => fs.readFileSync(p, 'utf8')
const write = (p, s) => fs.writeFileSync(p, s)
const font = (name) =>
  fs
    .readFileSync(`node_modules/@fontsource-variable/${name}/files/${name}-latin-wght-normal.woff2`)
    .toString('base64')
const icon = read('src/icon.svg')
const worker = (
  await transform(read('node_modules/pdfjs-dist/build/pdf.worker.min.mjs'), {
    format: 'iife',
    target: 'es2022',
    minify: true,
    define: { 'import.meta.url': 'location.href' },
    legalComments: 'inline',
  })
).code
const res = await build({
  entryPoints: ['src/app.js'],
  bundle: true,
  format: 'iife',
  target: 'es2022',
  minify: true,
  write: false,
  metafile: true,
  legalComments: 'inline',
  define: { 'import.meta.url': 'location.href', PDF_WORKER: JSON.stringify(worker) },
})
let licenses = []
const libs = new Set(
  Object.keys(res.metafile.inputs)
    .filter((k) => k.startsWith('node_modules'))
    .map(
      (k) => k.slice(0, k.lastIndexOf('node_modules/') + 13) + k.split('node_modules/').pop().split('/')[0],
    ),
)
for (let n of ['dm-sans', 'source-serif-4']) libs.add('node_modules/@fontsource-variable/' + n)
for (let dir of libs) {
  let lib = JSON.parse(read(dir + '/package.json')),
    file = fs.readdirSync(dir).find((n) => /^licen[cs]e(\..+)?$/i.test(n))
  if (!file) throw Error(dir)
  let s = read(dir + '/' + file).replace(/[ \t]+$/gm, '')
  if (lib.name === 'pdfjs-dist') {
    const notice = read(dir + '/build/pdf.mjs').split('*/')[0] + '*/'
    s = notice + '\n\nLesesteg bündelt PDF.js und bettet den Worker als klassisches Skript ein.\n\n' + s
  }
  write('licenses/' + lib.name.replaceAll('/', '-') + '-' + lib.version + '.txt', s)
  licenses.push(lib.name + ' ' + lib.version + '\n\n' + s)
}
let js = res.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '\\x3c!--')
let css = read('src/style.css')
  .replace('SERIF_DATA', font('source-serif-4'))
  .replace('SANS_DATA', font('dm-sans'))
let html = read('src/shell.html')
  .replace('ICON_DATA', encodeURIComponent(icon))
  .replace('ICON_SVG', icon)
  .replace('STYLE_DATA', () => css)
  .replace('LICENSES', () => licenses.join('\n\n').replaceAll('&', '&amp;').replaceAll('<', '&lt;'))
  .replace('SCRIPT_DATA', () => js)
write('index.html', html)
write(
  'sw.js',
  read('src/offline.js').replace('VERSION', createHash('sha256').update(html).digest('hex').slice(0, 16)),
)
