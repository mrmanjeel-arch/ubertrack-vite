// BankImport.jsx — Import bank CSV, auto-categorise transactions
import { useState, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { EXPENSE_CATS, PLATFORMS, today } from '../lib/constants'

// ── Auto-categorisation rules ─────────────────────────────────────────────
const INCOME_KEYWORDS  = ['uber', 'didi', 'ola', 'bolt', 'doordash', 'menulog', 'rideshare']
const CAT_RULES = [
  { keywords: ['7-eleven','bp ','caltex','shell','ampol','petrol','fuel','puma energy'], cat: 'fuel' },
  { keywords: ['optus','telstra','vodafone','amaysim','boost mobile','data','phone'], cat: 'phone' },
  { keywords: ['hi trans','splend','carlane','rideshare rentals','car rental','weekly rent'], cat: 'carRent' },
  { keywords: ['linkt','eastlink','citylink','etoll','toll','e-tag'], cat: 'tolls' },
  { keywords: ['car wash','detail','cleaning','valet'], cat: 'cleaning' },
  { keywords: ['nrma','racv','gio','aami','suncorp','insurance'], cat: 'insurance' },
  { keywords: ['vicroads','transport for nsw','qld transport','rego','registration'], cat: 'rego' },
  { keywords: ['supercheap','autobarn','repco','mechanic','service','tyres','bridgestone'], cat: 'servicing' },
  { keywords: ['parking','wilson parking','secure parking'], cat: 'parking' },
  { keywords: ['amazon','officeworks','jb hi-fi','phone holder','dashcam','fragrance'], cat: 'accessories' },
]

function guessCategory(desc) {
  const d = desc.toLowerCase()
  for (const rule of CAT_RULES) {
    if (rule.keywords.some(k => d.includes(k))) return rule.cat
  }
  return 'other'
}

function guessPlatform(desc) {
  const d = desc.toLowerCase()
  if (d.includes('uber')) return 'uber'
  if (d.includes('didi')) return 'didi'
  if (d.includes('ola')) return 'ola'
  if (d.includes('bolt')) return 'bolt'
  if (d.includes('doordash')) return 'doordash'
  if (d.includes('menulog')) return 'menulog'
  return 'other'
}

function parseAmount(str) {
  if (!str) return 0
  return parseFloat(str.replace(/[^0-9.-]/g, '')) || 0
}

// Try to parse date from various bank formats
function parseDate(str) {
  if (!str) return today()
  // DD/MM/YYYY
  const dmy = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/)
  if (dmy) return `${dmy[3].length === 2 ? '20' + dmy[3] : dmy[3]}-${dmy[2].padStart(2,'0')}-${dmy[1].padStart(2,'0')}`
  // YYYY-MM-DD
  const ymd = str.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (ymd) return str.slice(0, 10)
  return today()
}

export default function BankImport({ user, onImportDone }) {
  const [rows,     setRows]     = useState([])
  const [step,     setStep]     = useState('upload') // upload | review | done
  const [saving,   setSaving]   = useState(false)
  const [error,    setError]    = useState('')
  const [summary,  setSummary]  = useState(null)
  const fileRef = useRef()

  const handleFile = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setError('')
    const reader = new FileReader()
    reader.onload = (ev) => {
      try {
        const text = ev.target.result
        const lines = text.split('\n').filter(l => l.trim())
        if (lines.length < 2) throw new Error('CSV appears empty or has no data rows')

        // Detect header row
        const headers = lines[0].split(',').map(h => h.replace(/"/g, '').trim().toLowerCase())
        const dateCol  = headers.findIndex(h => h.includes('date'))
        const descCol  = headers.findIndex(h => h.includes('descr') || h.includes('narr') || h.includes('detail') || h.includes('ref'))
        const debitCol = headers.findIndex(h => h.includes('debit') || h.includes('withdrawl'))
        const creditCol= headers.findIndex(h => h.includes('credit') || h.includes('deposit'))
        const amtCol   = headers.findIndex(h => h === 'amount')

        const parsed = []
        for (let i = 1; i < lines.length; i++) {
          const cols = lines[i].split(',').map(c => c.replace(/"/g, '').trim())
          if (cols.length < 2) continue
          const desc   = cols[descCol] || cols[1] || ''
          const rawAmt = amtCol >= 0 ? cols[amtCol] : null
          const debit  = debitCol  >= 0 ? parseAmount(cols[debitCol])  : 0
          const credit = creditCol >= 0 ? parseAmount(cols[creditCol]) : 0
          let amount   = rawAmt ? parseAmount(rawAmt) : (credit > 0 ? credit : -debit)
          const date   = parseDate(cols[dateCol] || cols[0])

          if (!desc || amount === 0) continue

          const isIncome = amount > 0 && INCOME_KEYWORDS.some(k => desc.toLowerCase().includes(k))
          const isExpense = amount < 0

          parsed.push({
            id: i, date, desc, amount,
            type: isIncome ? 'income' : isExpense ? 'expense' : 'skip',
            category: isIncome ? guessPlatform(desc) : guessCategory(desc),
            include: isIncome || isExpense,
          })
        }

        if (parsed.length === 0) throw new Error('No valid transactions found. Make sure your CSV has Date, Description, and Amount columns.')
        setRows(parsed)
        setStep('review')
      } catch (err) { setError(err.message) }
    }
    reader.readAsText(file)
  }

  const toggleRow  = (id) => setRows(p => p.map(r => r.id === id ? { ...r, include: !r.include } : r))
  const changeType = (id, type) => setRows(p => p.map(r => r.id === id ? { ...r, type } : r))
  const changeCat  = (id, cat) => setRows(p => p.map(r => r.id === id ? { ...r, category: cat } : r))

  const importAll = async () => {
    setSaving(true)
    const toImport = rows.filter(r => r.include && r.type !== 'skip')
    const incomeRows  = toImport.filter(r => r.type === 'income')
    const expenseRows = toImport.filter(r => r.type === 'expense')

    const incPayloads = incomeRows.map(r => ({ user_id: user.id, date: r.date, amount: Math.abs(r.amount), description: r.desc, platform: r.category }))
    const expPayloads = expenseRows.map(r => ({ user_id: user.id, date: r.date, amount: Math.abs(r.amount), description: r.desc, category: r.category }))

    await Promise.all([
      incPayloads.length  ? supabase.from('income').insert(incPayloads)   : Promise.resolve(),
      expPayloads.length  ? supabase.from('expenses').insert(expPayloads) : Promise.resolve(),
    ])

    setSummary({ income: incomeRows.length, expenses: expenseRows.length, skipped: rows.length - toImport.length })
    setStep('done')
    setSaving(false)
    onImportDone()
  }

  const incRows = rows.filter(r => r.type === 'income' && r.include)
  const expRows = rows.filter(r => r.type === 'expense' && r.include)
  const skipRows = rows.filter(r => !r.include || r.type === 'skip')

  return (
    <div>
      {step === 'upload' && <>
        <div className="card fade-up">
          <div className="section-title">📥 Import Bank Statement (CSV)</div>
          <p style={{ color: 'var(--text3)', fontSize: 13, lineHeight: 1.7, marginBottom: 20 }}>
            Download your bank statement as CSV from your banking app or website, then upload it here.
            UberTrack will automatically detect income and expenses and categorise them for you.
          </p>

          <div style={{ border: '2px dashed var(--border)', borderRadius: 'var(--radius)', padding: '40px 24px', textAlign: 'center', cursor: 'pointer', transition: 'all 0.2s', marginBottom: 20 }}
            onClick={() => fileRef.current?.click()}
            onDragOver={e => { e.preventDefault(); e.currentTarget.style.borderColor = 'var(--accent)' }}
            onDragLeave={e => { e.currentTarget.style.borderColor = 'var(--border)' }}
            onDrop={e => { e.preventDefault(); e.currentTarget.style.borderColor = 'var(--border)'; const f = e.dataTransfer.files[0]; if (f) { const inp = fileRef.current; inp.files = e.dataTransfer.files; handleFile({ target: inp }) } }}
          >
            <div style={{ fontSize: 40, marginBottom: 12 }}>📄</div>
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)', marginBottom: 6 }}>Drop CSV file here or click to upload</div>
            <div style={{ fontSize: 12, color: 'var(--text3)' }}>Supports Commonwealth Bank, NAB, ANZ, Westpac, and most Australian banks</div>
            <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={handleFile} style={{ display: 'none' }} />
          </div>

          {error && <div style={{ background: 'var(--danger-glow)', border: '1px solid rgba(255,71,87,0.3)', borderRadius: 8, padding: '10px 14px', color: 'var(--danger)', fontSize: 13, marginBottom: 16 }}>⚠️ {error}</div>}

          <div style={{ background: 'var(--bg2)', borderRadius: 'var(--radius-sm)', padding: 16, border: '1px solid var(--border)' }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)', marginBottom: 8 }}>How to export CSV from your bank:</div>
            <div style={{ fontSize: 12, color: 'var(--text3)', lineHeight: 2 }}>
              🏦 <strong style={{ color: 'var(--text)' }}>CommBank:</strong> NetBank → Statements → Export → CSV<br />
              🏦 <strong style={{ color: 'var(--text)' }}>NAB:</strong> Internet Banking → Transaction History → Export → CSV<br />
              🏦 <strong style={{ color: 'var(--text)' }}>ANZ:</strong> ANZ Internet Banking → History → Export → CSV<br />
              🏦 <strong style={{ color: 'var(--text)' }}>Westpac:</strong> Online Banking → Statements → Download → CSV
            </div>
          </div>
        </div>
      </>}

      {step === 'review' && <>
        <div className="card fade-up">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
            <div className="section-title" style={{ marginBottom: 0 }}>Review Transactions ({rows.length} found)</div>
            <div style={{ display: 'flex', gap: 10 }}>
              <div style={{ background: 'var(--success-glow)', border: '1px solid rgba(46,213,115,0.3)', borderRadius: 8, padding: '6px 14px', fontSize: 12, color: 'var(--success)', fontWeight: 700 }}>{incRows.length} Income</div>
              <div style={{ background: 'var(--warn-glow)', border: '1px solid rgba(245,166,35,0.3)', borderRadius: 8, padding: '6px 14px', fontSize: 12, color: 'var(--warn)', fontWeight: 700 }}>{expRows.length} Expenses</div>
              <div style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '6px 14px', fontSize: 12, color: 'var(--text3)', fontWeight: 700 }}>{skipRows.length} Skipped</div>
            </div>
          </div>
          <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 16 }}>Review and adjust the auto-detected categories. Uncheck rows you don't want to import.</p>

          <div className="table-wrap" style={{ maxHeight: 400, overflowY: 'auto' }}>
            <table className="data-table">
              <thead><tr><th style={{ width: 36 }}>✓</th><th>Date</th><th>Description</th><th>Amount</th><th>Type</th><th>Category</th></tr></thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id} style={{ opacity: r.include ? 1 : 0.4 }}>
                    <td><input type="checkbox" checked={r.include} onChange={() => toggleRow(r.id)} style={{ accentColor: 'var(--accent)', width: 16, height: 16 }} /></td>
                    <td style={{ fontSize: 12 }}>{r.date}</td>
                    <td style={{ fontSize: 12, maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.desc}</td>
                    <td style={{ color: r.amount > 0 ? 'var(--success)' : 'var(--danger)', fontWeight: 700, fontFamily: 'var(--font-display)', fontSize: 13 }}>
                      {r.amount > 0 ? '+' : ''}{r.amount.toFixed(2)}
                    </td>
                    <td>
                      <select value={r.type} onChange={e => changeType(r.id, e.target.value)} style={{ fontSize: 11, padding: '3px 8px', background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text)', fontFamily: 'var(--font-body)', width: 90 }}>
                        <option value="income">Income</option>
                        <option value="expense">Expense</option>
                        <option value="skip">Skip</option>
                      </select>
                    </td>
                    <td>
                      {r.type === 'income'
                        ? <select value={r.category} onChange={e => changeCat(r.id, e.target.value)} style={{ fontSize: 11, padding: '3px 8px', background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text)', fontFamily: 'var(--font-body)' }}>
                            {PLATFORMS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
                          </select>
                        : r.type === 'expense'
                          ? <select value={r.category} onChange={e => changeCat(r.id, e.target.value)} style={{ fontSize: 11, padding: '3px 8px', background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text)', fontFamily: 'var(--font-body)' }}>
                              {EXPENSE_CATS.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
                            </select>
                          : <span style={{ color: 'var(--text3)', fontSize: 11 }}>—</span>
                      }
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
            <button className="btn-ghost" onClick={() => { setStep('upload'); setRows([]) }}>← Start Over</button>
            <button className="btn-primary" onClick={importAll} disabled={saving || (incRows.length + expRows.length === 0)} style={{ flex: 1 }}>
              {saving ? 'Importing…' : `Import ${incRows.length + expRows.length} Transactions`}
            </button>
          </div>
        </div>
      </>}

      {step === 'done' && summary && <>
        <div className="card fade-up" style={{ textAlign: 'center', padding: '48px 24px' }}>
          <div style={{ fontSize: 52, marginBottom: 16 }}>🎉</div>
          <div className="section-title">Import Complete!</div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 16, margin: '24px 0', flexWrap: 'wrap' }}>
            <div style={{ background: 'var(--success-glow)', border: '1px solid rgba(46,213,115,0.3)', borderRadius: 12, padding: '16px 24px' }}>
              <div style={{ fontSize: 28, fontWeight: 800, color: 'var(--success)', fontFamily: 'var(--font-display)' }}>{summary.income}</div>
              <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>Income entries added</div>
            </div>
            <div style={{ background: 'var(--warn-glow)', border: '1px solid rgba(245,166,35,0.3)', borderRadius: 12, padding: '16px 24px' }}>
              <div style={{ fontSize: 28, fontWeight: 800, color: 'var(--warn)', fontFamily: 'var(--font-display)' }}>{summary.expenses}</div>
              <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>Expense entries added</div>
            </div>
            <div style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 12, padding: '16px 24px' }}>
              <div style={{ fontSize: 28, fontWeight: 800, color: 'var(--text3)', fontFamily: 'var(--font-display)' }}>{summary.skipped}</div>
              <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>Skipped</div>
            </div>
          </div>
          <button className="btn-primary" style={{ padding: '12px 32px' }} onClick={() => { setStep('upload'); setRows([]) }}>Import Another File</button>
        </div>
      </>}
    </div>
  )
}
