import pdfMake from 'pdfmake/build/pdfmake'
import fonts from 'pdfmake/build/vfs_fonts'
import type {
  Content,
  TDocumentDefinitions,
  TableCell,
} from 'pdfmake/interfaces'
import type { Cell, ExportReport, Section } from './export'

const decimals = new Intl.NumberFormat('en-PH', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const percent = new Intl.NumberFormat('en-PH', {
  style: 'percent',
  minimumFractionDigits: 2,
})
function render(entry: Cell): TableCell {
  if (entry === null) return { text: '—', alignment: 'right' }
  if (typeof entry === 'string') return { text: entry }
  const text =
    typeof entry === 'number'
      ? String(entry)
      : entry.format === 'percent'
        ? percent.format(entry.value)
        : decimals.format(entry.value)
  return { text, alignment: 'right' }
}

function table(section: Section): Content {
  const { columns, rows, title } = section
  const label = {
    text: title,
    bold: true,
    color: '#075d50',
    fontSize: 12,
    margin: [0, 3, 0, 3] as [number, number, number, number],
  }
  if (!rows.length)
    return {
      stack: [label, { text: 'No records in this period.' }],
      margin: [0, 10, 0, 6],
      unbreakable: true,
    }
  const width = columns.length
  return {
    margin: [0, 10, 0, 4],
    table: {
      headerRows: 2,
      keepWithHeaderRows: 1,
      dontBreakRows: true,
      widths: columns.map((_, i) => (width > 4 && i === 0 ? '20%' : '*')),
      body: [
        [{ ...label, colSpan: width }, ...columns.slice(1).map(() => '')],
        columns.map((text, i) => ({
          text,
          bold: true,
          color: '#ffffff',
          fillColor: '#065f50',
          alignment: typeof rows[0]?.[i] === 'string' ? 'left' : 'right',
        })),
        ...rows.map((row) => row.map(render)),
      ],
    },
    layout: {
      hLineWidth: () => 0,
      vLineWidth: () => 0,
      fillColor: (i) => (i >= 2 && i % 2 === 0 ? '#eef5f4' : null),
      paddingTop: () => 3,
      paddingBottom: () => 3,
    },
  }
}

export function pdfFile(report: ExportReport) {
  const document: TDocumentDefinitions = {
    info: { title: report.title, author: 'RackLuno' },
    pageSize: 'A4',
    pageOrientation: 'landscape',
    pageMargins: [30, 40, 30, 34],
    defaultStyle: { fontSize: 9, color: '#142f37' },
    header: {
      text: 'RackLuno    /    ' + report.title,
      bold: true,
      fontSize: 14,
      color: '#075d50',
      margin: [30, 16, 30, 0],
    },
    footer: (page, total) => ({
      text: 'PHP   ·   Manila time      /      ' + page + ' of ' + total,
      alignment: 'right',
      margin: [30, 8, 30, 0],
    }),
    content: [
      { text: report.caption, fontSize: 11, bold: true },
      ...report.sections.map(table),
      {
        text: 'Estimated profit excludes unrecorded costs. Verify electronic payments against provider records.',
        margin: [0, 12, 0, 0],
        italics: true,
      },
    ],
  }
  return new Promise<Blob>((resolve, reject) => {
    const stream = pdfMake
      .createPdf(
        document,
        undefined,
        undefined,
        fonts as unknown as Record<string, string>,
      )
      .getStream()
    const chunks: BlobPart[] = []
    stream.on('data', (chunk: Uint8Array) => chunks.push(new Uint8Array(chunk)))
    stream.on('error', reject)
    stream.on('end', () =>
      resolve(new Blob(chunks, { type: 'application/pdf' })),
    )
    stream.end()
  })
}
