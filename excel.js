'use strict';

// Kleiner Leser und Schreiber für .xlsx (ein ZIP mit XML-Dateien), ohne fremde Bibliothek.
const Xlsx = (() => {
  const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

  /* ZIP */
  const crcTable = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc32 = (bytes) => { let c = 0xFFFFFFFF; for (const b of bytes) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const zip = (files) => {
    const parts = [], central = [];
    let offset = 0;
    const header = (size, fields) => { const v = new DataView(new ArrayBuffer(size)); fields.forEach(([at, bytes, value]) => bytes === 2 ? v.setUint16(at, value, true) : v.setUint32(at, value, true)); return new Uint8Array(v.buffer); };
    for (const [name, text] of Object.entries(files)) {
      const path = new TextEncoder().encode(name), data = new TextEncoder().encode(text), crc = crc32(data);
      // 0x21 = 1. Januar 1980, das kleinste gültige ZIP-Datum
      parts.push(header(30, [[0, 4, 0x04034b50], [4, 2, 20], [6, 2, 0x800], [12, 2, 0x21], [14, 4, crc], [18, 4, data.length], [22, 4, data.length], [26, 2, path.length]]), path, data);
      central.push(header(46, [[0, 4, 0x02014b50], [4, 2, 20], [6, 2, 20], [8, 2, 0x800], [14, 2, 0x21], [16, 4, crc], [20, 4, data.length], [24, 4, data.length], [28, 2, path.length], [42, 4, offset]]), path);
      offset += 30 + path.length + data.length;
    }
    const size = central.reduce((n, p) => n + p.length, 0), count = Object.keys(files).length;
    return new Blob([...parts, ...central, header(22, [[0, 4, 0x06054b50], [8, 2, count], [10, 2, count], [12, 4, size], [16, 4, offset]])], { type: TYPE });
  };
  const unzip = (buffer) => {
    const view = new DataView(buffer), entries = new Map();
    let end = buffer.byteLength - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('kein ZIP');
    let at = view.getUint32(end + 16, true);
    for (let i = view.getUint16(end + 10, true); i > 0; i--) {
      const length = view.getUint16(at + 28, true);
      const name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, length));
      entries.set(name, { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), offset: view.getUint32(at + 42, true) });
      at += 46 + length + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
    return async (name) => {
      const e = entries.get(name);
      if (!e) return null;
      const start = e.offset + 30 + view.getUint16(e.offset + 26, true) + view.getUint16(e.offset + 28, true);
      const data = new Blob([new Uint8Array(buffer, start, e.size)]);
      if (e.method !== 0 && e.method !== 8) throw new Error('unbekannte Kompression');
      const text = await (e.method ? new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))) : data).text();
      const doc = new DOMParser().parseFromString(text, 'application/xml');
      if (doc.getElementsByTagName('parsererror').length) throw new Error('XML defekt');
      return doc;
    };
  };

  /* Schreiben: Zellen sind [Wert, Stil] oder null, Zahlen bleiben Zahlen */
  const escape = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const letter = (i) => String.fromCharCode(65 + i);
  const write = ({ name, columns, rows, styles, lists = [], link = null }) => {
    const cell = (c, x, y) => {
      if (!c) return '';
      const ref = `r="${letter(x)}${y + 1}" s="${c[1]}"`;
      return typeof c[0] === 'number' ? `<c ${ref}><v>${c[0]}</v></c>` : `<c ${ref} t="inlineStr"><is><t xml:space="preserve">${escape(c[0])}</t></is></c>`;
    };
    const sheet = `<worksheet xmlns="${MAIN}" xmlns:r="${RELS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>`
      + columns.map(([width, style], i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" style="${style}" customWidth="1"/>`).join('')
      + '</cols><sheetData>' + rows.map((r, y) => `<row r="${y + 1}">${r.map((c, x) => cell(c, x, y)).join('')}</row>`).join('') + '</sheetData>'
      + (lists.length ? `<dataValidations count="${lists.length}">` + lists.map(([range, options]) => `<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${range}"><formula1>"${escape(options.join(','))}"</formula1></dataValidation>`).join('') + '</dataValidations>' : '')
      + (link ? `<hyperlinks><hyperlink ref="${link[0]}" r:id="rId1"/></hyperlinks>` : '')
      + '</worksheet>';
    return zip({
      '[Content_Types].xml': HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
      '_rels/.rels': HEAD + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      'xl/workbook.xml': HEAD + `<workbook xmlns="${MAIN}" xmlns:r="${RELS}"><sheets><sheet name="${escape(name)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      'xl/_rels/workbook.xml.rels': HEAD + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELS}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${RELS}/styles" Target="styles.xml"/></Relationships>`,
      'xl/styles.xml': HEAD + `<styleSheet xmlns="${MAIN}">${styles}</styleSheet>`,
      ...(link ? { 'xl/worksheets/_rels/sheet1.xml.rels': HEAD + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELS}/hyperlink" Target="${escape(link[1])}" TargetMode="External"/></Relationships>` } : {}),
      'xl/worksheets/sheet1.xml': HEAD + sheet
    });
  };

  /* Lesen: je Blatt eine Liste { number, cells }, Zellen sind Zahl oder Text */
  const all = (node, tag) => [...node.getElementsByTagNameNS('*', tag)];
  const textOf = (node) => all(node, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('');
  const column = (ref) => [...ref.replace(/[^A-Z]/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  const read = async (file) => {
    const open = unzip(await file.arrayBuffer());
    const book = await open('xl/workbook.xml'), rels = await open('xl/_rels/workbook.xml.rels');
    if (!book || !rels) throw new Error('keine Excel-Datei');
    const targets = new Map(all(rels, 'Relationship').map((r) => [r.getAttribute('Id'), r]));
    const byType = (end) => [...targets.values()].find((r) => r.getAttribute('Type').endsWith('/' + end));
    const load = (rel) => { const t = rel.getAttribute('Target'); return open(t.startsWith('/') ? t.slice(1) : 'xl/' + t); };
    const stringsRel = byType('sharedStrings'), stringsDoc = stringsRel && await load(stringsRel);
    const strings = stringsDoc ? all(stringsDoc, 'si').map(textOf) : [];
    const props = all(book, 'workbookPr')[0];
    const sheets = [];
    for (const s of all(book, 'sheet')) {
      const id = [...s.attributes].find((a) => a.localName === 'id' && a.prefix);
      const rel = id && targets.get(id.value), doc = rel && rel.getAttribute('Type').endsWith('/worksheet') && await load(rel);
      if (!doc) continue;
      let number = 0;
      sheets.push(all(doc, 'row').map((row) => {
        number = Number(row.getAttribute('r')) || number + 1;
        const cells = [];
        let x = -1;
        for (const c of all(row, 'c')) {
          const ref = c.getAttribute('r'), type = c.getAttribute('t'), v = all(c, 'v')[0];
          x = ref ? column(ref) : x + 1;
          if (type === 'inlineStr') cells[x] = textOf(c);
          else if (!v || v.textContent === '') continue;
          else if (type === 's') cells[x] = strings[Number(v.textContent)] || '';
          else cells[x] = !type || type === 'n' ? Number(v.textContent) : v.textContent;
        }
        return { number, cells };
      }));
    }
    return { sheets, date1904: !!props && ['1', 'true'].includes(props.getAttribute('date1904')) };
  };
  return { TYPE, write, read };
})();
