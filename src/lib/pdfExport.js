// pdfExport.js — Generate professional P&L + BAS PDF report
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { fmt, calcTax, QUARTERS, EXPENSE_CATS, MEDICARE_LEVY } from './constants'

export function generatePDF({ user, vehicleProfile, fyInc, fyExp, fyLog, licences, selectedYear, logbookPct, totalDeductions }) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const W = 210, margin = 18
  let y = margin

  // ── Colours ──────────────────────────────────────────────────────────────
  const TEAL    = [0, 200, 170]
  const DARK    = [7, 8, 9]
  const GREY    = [120, 130, 145]
  const LGREY   = [240, 242, 245]
  const RED     = [220, 60, 60]
  const GREEN   = [46, 180, 115]
  const ORANGE  = [230, 150, 30]

  // ── Header ───────────────────────────────────────────────────────────────
  doc.setFillColor(...DARK)
  doc.rect(0, 0, W, 36, 'F')
  doc.setFillColor(...TEAL)
  doc.rect(0, 36, W, 2, 'F')

  doc.setFontSize(20); doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold')
  doc.text('UberTrack AU', margin, 16)
  doc.setFontSize(10); doc.setFont('helvetica', 'normal'); doc.setTextColor(...TEAL)
  doc.text('Tax & BAS Report', margin, 24)
  doc.setTextColor(160, 170, 185); doc.setFontSize(9)
  doc.text(`FY ${selectedYear - 1}–${selectedYear}`, margin, 30)
  doc.text(`Generated: ${new Date().toLocaleDateString('en-AU')}`, W - margin, 30, { align: 'right' })
  doc.text(`Driver: ${user.user_metadata?.full_name || user.email}`, W - margin, 24, { align: 'right' })
  y = 46

  // ── Summary boxes ─────────────────────────────────────────────────────────
  const totalInc  = fyInc.reduce((s, i) => s + Number(i.amount), 0)
  const netProfit = totalInc - totalDeductions
  const tax       = calcTax(Math.max(netProfit, 0))
  const medicare  = Math.max(netProfit, 0) * MEDICARE_LEVY
  const gstOwed   = totalInc / 11 - fyExp.filter(e => EXPENSE_CATS.find(c => c.key === e.category)?.gst).reduce((s, e) => s + Number(e.amount) / 11, 0)

  const boxes = [
    { label: 'Gross Income (incl. GST)', val: fmt(totalInc),         color: TEAL    },
    { label: 'Total Deductions',         val: fmt(totalDeductions),  color: ORANGE  },
    { label: 'Taxable Income',           val: fmt(Math.max(netProfit, 0)), color: GREEN },
    { label: 'Est. Tax + Medicare',      val: fmt(tax + medicare),   color: RED     },
  ]
  const bw = (W - margin * 2 - 9) / 4
  boxes.forEach((b, i) => {
    const bx = margin + i * (bw + 3)
    doc.setFillColor(...LGREY); doc.roundedRect(bx, y, bw, 22, 2, 2, 'F')
    doc.setFillColor(...b.color); doc.rect(bx, y, 2.5, 22, 'F')
    doc.setFontSize(7); doc.setTextColor(...GREY); doc.setFont('helvetica', 'normal')
    doc.text(b.label.toUpperCase(), bx + 6, y + 7)
    doc.setFontSize(11); doc.setTextColor(...DARK); doc.setFont('helvetica', 'bold')
    doc.text(b.val, bx + 6, y + 16)
  })
  y += 30

  // ── Vehicle info ─────────────────────────────────────────────────────────
  doc.setFontSize(11); doc.setTextColor(...DARK); doc.setFont('helvetica', 'bold')
  doc.text('Vehicle & Method', margin, y); y += 6
  const vRows = vehicleProfile?.vehicle_type === 'rented'
    ? [['Type', 'Rented'], ['Weekly Rent', fmt(vehicleProfile?.weekly_rent || 0)], ['Logbook Required', 'No — Direct expense claim'], ['Claim Method', 'Direct (100% of rent, fuel, tolls, cleaning)']]
    : [['Type', 'Owned'], ['Make / Model', `${vehicleProfile?.make || ''} ${vehicleProfile?.model || ''} ${vehicleProfile?.year || ''}`], ['Claim Method', vehicleProfile?.claim_method === 'cents_per_km' ? 'Cents per km (88¢)' : 'Logbook method'], ['Business Use %', `${logbookPct.toFixed(1)}%`]]
  autoTable(doc, { startY: y, margin: { left: margin, right: margin }, head: [], body: vRows, theme: 'plain', styles: { fontSize: 9, cellPadding: 2 }, columnStyles: { 0: { fontStyle: 'bold', textColor: GREY, cellWidth: 50 }, 1: { textColor: DARK } } })
  y = doc.lastAutoTable.finalY + 8

  // ── Income table ─────────────────────────────────────────────────────────
  doc.setFontSize(11); doc.setFont('helvetica', 'bold'); doc.setTextColor(...DARK)
  doc.text('Income', margin, y); y += 4
  autoTable(doc, {
    startY: y, margin: { left: margin, right: margin },
    head: [['Date', 'Platform', 'Description', 'Amount (incl. GST)', 'GST (1/11)']],
    body: [
      ...fyInc.map(i => [i.date, i.platform || 'uber', i.description || '', fmt(Number(i.amount)), fmt(Number(i.amount) / 11)]),
      ['', '', 'TOTAL', fmt(totalInc), fmt(totalInc / 11)],
    ],
    headStyles: { fillColor: DARK, textColor: [255, 255, 255], fontSize: 8, fontStyle: 'bold' },
    bodyStyles: { fontSize: 8 },
    alternateRowStyles: { fillColor: LGREY },
    styles: { cellPadding: 2.5 },
    didParseCell: (data) => { if (data.row.index === fyInc.length && data.section === 'body') { data.cell.styles.fontStyle = 'bold'; data.cell.styles.fillColor = [220, 245, 238] } }
  })
  y = doc.lastAutoTable.finalY + 8

  // ── Expenses table ────────────────────────────────────────────────────────
  if (y > 230) { doc.addPage(); y = margin }
  doc.setFontSize(11); doc.setFont('helvetica', 'bold'); doc.setTextColor(...DARK)
  doc.text('Expenses & Deductions', margin, y); y += 4
  const totalPaid = fyExp.reduce((s, e) => s + Number(e.amount), 0)
  autoTable(doc, {
    startY: y, margin: { left: margin, right: margin },
    head: [['Date', 'Category', 'Description', 'Amount Paid', 'GST Credit', 'Deductible']],
    body: [
      ...fyExp.map(e => {
        const cat = EXPENSE_CATS.find(c => c.key === e.category)
        const ded = Number(e.amount) * (cat?.pct === 'logbook' ? logbookPct / 100 : 1)
        return [e.date, cat?.label || e.category, e.description || '', fmt(Number(e.amount)), cat?.gst ? fmt(Number(e.amount) / 11) : '—', fmt(ded)]
      }),
      ['', '', 'TOTAL', fmt(totalPaid), fmt(fyExp.filter(e => EXPENSE_CATS.find(c => c.key === e.category)?.gst).reduce((s, e) => s + Number(e.amount) / 11, 0)), fmt(totalDeductions)],
    ],
    headStyles: { fillColor: DARK, textColor: [255, 255, 255], fontSize: 8, fontStyle: 'bold' },
    bodyStyles: { fontSize: 8 },
    alternateRowStyles: { fillColor: LGREY },
    styles: { cellPadding: 2.5 },
    didParseCell: (data) => { if (data.row.index === fyExp.length && data.section === 'body') { data.cell.styles.fontStyle = 'bold'; data.cell.styles.fillColor = [255, 245, 220] } }
  })
  y = doc.lastAutoTable.finalY + 8

  // ── BAS quarters ─────────────────────────────────────────────────────────
  if (y > 220) { doc.addPage(); y = margin }
  doc.setFontSize(11); doc.setFont('helvetica', 'bold'); doc.setTextColor(...DARK)
  doc.text('BAS Report — Quarterly GST', margin, y); y += 4
  const basRows = QUARTERS.map(q => {
    const qi    = fyInc.filter(i => q.months.includes(new Date(i.date).getMonth()))
    const qe    = fyExp.filter(e => q.months.includes(new Date(e.date).getMonth()))
    const gross = qi.reduce((s, i) => s + Number(i.amount), 0)
    const gstC  = gross / 11
    const gstCr = qe.filter(e => EXPENSE_CATS.find(c => c.key === e.category)?.gst).reduce((s, e) => s + Number(e.amount) / 11, 0)
    const owed  = gstC - gstCr
    return [q.label, q.period, q.due, fmt(gross), fmt(gstC), fmt(gstCr), owed >= 0 ? `PAY ${fmt(owed)}` : `REFUND ${fmt(Math.abs(owed))}`]
  })
  autoTable(doc, {
    startY: y, margin: { left: margin, right: margin },
    head: [['Quarter', 'Period', 'Due Date', 'G1 Sales', '1A GST on Sales', '1B GST Credits', 'Net GST']],
    body: basRows,
    headStyles: { fillColor: DARK, textColor: [255, 255, 255], fontSize: 8, fontStyle: 'bold' },
    bodyStyles: { fontSize: 8 }, alternateRowStyles: { fillColor: LGREY },
    styles: { cellPadding: 2.5 },
  })
  y = doc.lastAutoTable.finalY + 8

  // ── Logbook summary ───────────────────────────────────────────────────────
  if (fyLog.length > 0) {
    if (y > 220) { doc.addPage(); y = margin }
    doc.setFontSize(11); doc.setFont('helvetica', 'bold'); doc.setTextColor(...DARK)
    doc.text('Logbook Summary', margin, y); y += 4
    const totalKm    = fyLog.reduce((s, l) => s + Number(l.km || 0), 0)
    const businessKm = fyLog.filter(l => l.is_business).reduce((s, l) => s + Number(l.km || 0), 0)
    autoTable(doc, {
      startY: y, margin: { left: margin, right: margin },
      head: [['Metric', 'Value']],
      body: [
        ['Total KM Logged', `${totalKm.toFixed(1)} km`],
        ['Business KM', `${businessKm.toFixed(1)} km`],
        ['Private KM', `${(totalKm - businessKm).toFixed(1)} km`],
        ['Business Use %', `${logbookPct.toFixed(1)}%`],
        ['Trips Recorded', fyLog.length],
      ],
      headStyles: { fillColor: DARK, textColor: [255, 255, 255], fontSize: 8, fontStyle: 'bold' },
      bodyStyles: { fontSize: 9 }, alternateRowStyles: { fillColor: LGREY },
      columnStyles: { 0: { fontStyle: 'bold', textColor: GREY, cellWidth: 70 } },
      styles: { cellPadding: 2.5 },
    })
    y = doc.lastAutoTable.finalY + 8
  }

  // ── CPV / Licences ────────────────────────────────────────────────────────
  if (licences.length > 0) {
    if (y > 220) { doc.addPage(); y = margin }
    doc.setFontSize(11); doc.setFont('helvetica', 'bold'); doc.setTextColor(...DARK)
    doc.text('CPV & Driver Licences', margin, y); y += 4
    autoTable(doc, {
      startY: y, margin: { left: margin, right: margin },
      head: [['Licence Type', 'State', 'Expires', 'Cost', 'Deductible']],
      body: licences.map(l => [l.licence_type, l.state || '—', l.expiry_date || '—', l.cost ? fmt(Number(l.cost)) : '—', '100% (no GST)']),
      headStyles: { fillColor: DARK, textColor: [255, 255, 255], fontSize: 8, fontStyle: 'bold' },
      bodyStyles: { fontSize: 8 }, alternateRowStyles: { fillColor: LGREY },
      styles: { cellPadding: 2.5 },
    })
    y = doc.lastAutoTable.finalY + 8
  }

  // ── Tax summary ───────────────────────────────────────────────────────────
  if (y > 220) { doc.addPage(); y = margin }
  doc.setFontSize(11); doc.setFont('helvetica', 'bold'); doc.setTextColor(...DARK)
  doc.text('Tax Estimate Summary', margin, y); y += 4
  autoTable(doc, {
    startY: y, margin: { left: margin, right: margin },
    head: [['Item', 'Amount']],
    body: [
      ['Gross Income (incl. GST)',  fmt(totalInc)],
      ['Less: GST Collected (1/11)', `(${fmt(totalInc / 11)})`],
      ['Income ex-GST',             fmt(totalInc - totalInc / 11)],
      ['Less: Total Deductions',    `(${fmt(totalDeductions)})`],
      ['Taxable Income',            fmt(Math.max(netProfit, 0))],
      ['Income Tax (est.)',         fmt(tax)],
      ['Medicare Levy (2%)',        fmt(medicare)],
      ['TOTAL ESTIMATED TAX',       fmt(tax + medicare)],
      ['GST Net Payable (full year)', fmt(gstOwed)],
    ],
    headStyles: { fillColor: DARK, textColor: [255, 255, 255], fontSize: 8, fontStyle: 'bold' },
    bodyStyles: { fontSize: 9 }, alternateRowStyles: { fillColor: LGREY },
    columnStyles: { 0: { fontStyle: 'normal', cellWidth: 90 }, 1: { fontStyle: 'bold', textColor: DARK } },
    styles: { cellPadding: 2.5 },
    didParseCell: (data) => {
      if (data.row.index === 7 && data.section === 'body') { data.cell.styles.fontStyle = 'bold'; data.cell.styles.fillColor = [255, 235, 235]; data.cell.styles.textColor = RED }
    }
  })
  y = doc.lastAutoTable.finalY + 10

  // ── Footer ────────────────────────────────────────────────────────────────
  const pageCount = doc.internal.getNumberOfPages()
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i)
    doc.setFillColor(...DARK); doc.rect(0, 287, W, 10, 'F')
    doc.setFontSize(7); doc.setTextColor(...GREY); doc.setFont('helvetica', 'normal')
    doc.text('UberTrack AU — For Australian Uber drivers | Generated by UberTrack AU', margin, 293)
    doc.text(`Page ${i} of ${pageCount} | This is an estimate only. Consult a registered tax agent.`, W - margin, 293, { align: 'right' })
  }

  doc.save(`UberTrack_AU_FY${selectedYear - 1}-${selectedYear}_Report.pdf`)
}
