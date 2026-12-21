import fs from 'node:fs'
import { zipSync, strToU8 } from 'fflate'
import { PDFDocument, StandardFonts } from 'pdf-lib'
export async function fixtures(path, origin) {
  fs.mkdirSync(path, { recursive: true })
  const out = (name, v) => fs.writeFileSync(path + '/' + name, v)
  const pdf = await PDFDocument.create()
  pdf.setTitle('Forschung im Watt')
  pdf.setAuthor('Arbeitskreis Watt')
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  for (let n = 1; n < 4; n++) {
    const p = pdf.addPage([445, 620])
    p.drawText('Messpunkt ' + n, { x: 40, y: 545, size: 23, font })
    p.drawText('Dieselbe Stelle im Watt', { x: 40, y: 490, size: 16, font })
    p.drawText('Tidenhub und Schlick', { x: 40, y: 425, size: 16, font })
    p.drawText('Dieselbe Stelle im Watt', { x: 40, y: 360, size: 16, font })
  }
  out('Watt.pdf', await pdf.save())
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  )
  const attack = `<img src="${origin}/tracker" onerror="window.pwn=1"><script>window.pwn=1;fetch('${origin}/tracker')</script><link rel="stylesheet" href="${origin}/pixel"><iframe src="${origin}/embed"></iframe><style>body{background:url(${origin}/pixel)}</style>`
  const epub = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(
      '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="Book/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    ),
    'Book/book.opf': strToU8(
      '<package version="3.0" unique-identifier="id" xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Die flache Küste</dc:title><dc:language>de</dc:language><dc:creator>Atelier Wind</dc:creator><dc:identifier id="id">urn:uuid:9998d09a-a538-4d24-8edd-fa800f502fc1</dc:identifier></metadata><manifest><item id="a" href="one.xhtml" media-type="application/xhtml+xml"/><item id="b" href="two.xhtml" media-type="application/xhtml+xml"/><item id="i" href="bild.png" media-type="image/png"/></manifest><spine><itemref idref="b"/><itemref idref="a"/></spine></package>',
    ),
    'Book/bild.png': png,
  }
  for (let [name, s] of [
    ['one', 'Dünen'],
    ['two', 'Felsen'],
  ])
    epub['Book/' + name + '.xhtml'] = strToU8(
      `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${s}</title></head><body><h1>${s}</h1><p>Auf dem Kamm</p><img src="bild.png" alt="Bild" /><p>Strandgut und Treibholz</p><p>Auf dem Kamm</p></body></html>`,
    )
  out('Buch.epub', zipSync(epub))
  out('Gross.epub', zipSync({ 't.txt': new Uint8Array(13 * 1024 ** 2) }))
  out(
    'Probe.txt',
    Array.from(
      { length: 68 },
      (_, i) => 'Zeile ' + i + '. Die blaue Stunde ist kurz. Zwischen Sand und Wasser liegen Muscheln.',
    ).join('\n\n'),
  )
  out('Strand.md', '# Ein feiner Sand\n\n**Strandhafer** auf der Düne\n\n' + attack)
  out('bild.png', png)
  out(
    'Artikel.html',
    `<!doctype html><html><head><title>Beobachtungen</title><meta name="author" content="Heft Grün"></head><body><nav>Menü</nav><article><h1>Südhang</h1><p>Ein Kuckuck ruft</p><img src="bild.png">${attack}</article></body></html>`,
  )
  out(
    'Post.eml',
    `From: Uferpost <brief@example.invalid>
Subject: Flaschenpost
To: leser@example.invalid
MIME-Version: 1.0
Content-Type: multipart/alternative; boundary="teil"

--teil
Content-Type: text/plain; charset=utf-8

Seeigel
--teil
Content-Type: text/html; charset=utf-8
Content-Transfer-Encoding: quoted-printable

<p>Seestern oder Seeigel?</p>${attack.replaceAll('=', '=3D')}
--teil--
`.replaceAll('\n', '\r\n'),
  )
  out('kaputt.json', '{"format":"lesesteg/1","items":[{"x":true}]}')
  return ['Watt.pdf', 'Buch.epub', 'Artikel.html', 'bild.png', 'Strand.md', 'Post.eml', 'Probe.txt'].map(
    (n) => path + '/' + n,
  )
}
