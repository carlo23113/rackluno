import ExcelJS from 'exceljs'
import type { ExportReport } from './export'

export async function excelFile(report: ExportReport) {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'RackLuno'
  workbook.title = report.title
  for (const section of report.sections) {
    const sheet = workbook.addWorksheet(section.title, {
      views: [{ state: 'frozen', ySplit: 3 }],
      pageSetup: {
        orientation: 'landscape',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        printTitlesRow: '1:3',
      },
    })
    const count = section.columns.length
    for (const [index, text] of [
      report.title + ' · ' + section.title,
      report.caption,
    ].entries()) {
      const row = sheet.addRow([text])
      sheet.mergeCells(row.number, 1, row.number, count)
      row.height = index ? 44 : 24
      const cell = row.getCell(1)
      cell.font = {
        bold: !index,
        size: index ? 11 : 14,
        color: { argb: 'FF13493F' },
      }
      cell.alignment = { vertical: 'middle', wrapText: true }
    }
    const header = sheet.addRow(section.columns)
    header.height = 21
    header.eachCell((cell) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF065F50' },
      }
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    })
    for (const values of section.rows) {
      const row = sheet.addRow([])
      values.forEach((entry, i) => {
        const cell = row.getCell(i + 1)
        if (entry !== null && typeof entry === 'object') {
          cell.value = entry.value
          cell.numFmt =
            entry.format === 'percent'
              ? '0.00%'
              : '#,##0.00;[Red](#,##0.00);0.00'
        } else {
          // ExcelJS treats primitive strings as text, including names starting with "=".
          cell.value = entry
          if (typeof entry === 'string') cell.alignment = { wrapText: true }
        }
      })
    }
    sheet.columns.forEach((column, i) => {
      column.width =
        count === 2 ? 44 : Math.max(18, section.columns[i]!.length + 4)
      if (count > 2 && section.rows.some((row) => typeof row[i] === 'string'))
        column.width = 30
    })
    if (section.rows.length)
      sheet.autoFilter = {
        from: { row: 3, column: 1 },
        to: { row: 3 + section.rows.length, column: count },
      }
  }
  return new Blob([await workbook.xlsx.writeBuffer()], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}
