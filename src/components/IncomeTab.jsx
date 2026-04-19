// IncomeTab.jsx
// Handles: manual cashout entry, earnings statement scan, multi-platform
// Correctly back-calculates gross fares from bank deposit and records GST

import { useState, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { fmt, today, lastSunday, PLATFORMS, getPlatform, calcIncomeGST, GST_DIVISOR } from '../lib/constants'

// ── AI statement scanner ───────────────────────────────────────────────────
async function scanStatementWithAI(base64Data, mediaType, platform) {
  const platformLabel = getPlatform(platform)?.label || 'rideshare platform'
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 1000,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64Data } },
          { type: 'text', text: `This is a ${platformLabel} driver earnings statement or pay summary. Extract all earnings data. Respond ONLY with valid JSON, no markdown:
{
  "platform": "${platform}",
  "week_ending": "YYYY-MM-DD or null",
  "period_label": "e.g. Week of 14 Apr 2026 or null",
  "gross_fares": number (total fares/earnings before any deductions, incl GST),
  "service_fee": number (platform commission/service fee deducted, 0 if not shown),
  "other_deductions": number (any other deductions like tolls paid by platform, 0 if none),
  "net_payout": number (amount transferred to bank account),
  "trips_count": number or null (number of trips/deliveries),
  "gst_shown": number or null (GST amount if shown separately),
  "tips": number or null (tip amount if shown),
  "bonuses": number or null (bonus/incentive amount if shown),
  "confidence": "high|medium|low",
  "notes": "brief summary of what was found"
}
Rules:
- gross_fares = total before platform deducts its fee (including GST on fares)
- service_fee = what the platform keeps (their commission/service fee)
- net_payout = what goes to the driver's bank account
- If only net payout is visible, estimate gross using typical ${platformLabel} fee structure
- All amounts as decimal numbers (e.g. 523.45 not "$523.45")
- Always return valid JSON` }
        ]
      }]
    })
  })
  if (!response.ok) throw new Error('AI scan failed')
  const data = await response.json()
  const text = data.content?.[0]?.text || ''
  try { return JSON.parse(text.replace(/```json|```/g, '').trim()) }
  catch { throw new Error('Could not read statement — please enter manually') }
}

function fileToBase64(file) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result.split(',')[1]); r.onerror = rej; r.readAsDataURL(file) })
}

export default function IncomeTab({ user, incomes, setIncomes, fyInc, selectedYear }) {
  const [entryMode, setEntryMode] = useState('cashout') // cashout | statement | manual
  const [platform, setPlatform]   = useState('uber')
  const [scanning, setScanning]   = useState(false)
  const [scanned, setScanned]     = useState(null)
  const [previewUrl, setPreviewUrl] = useState(null)
  const [saving, setSaving]       = useState(false)
  const [error, setError]         = useState('')
  const [showHistory, setShowHistory] = useState(true)

  const fileRef = useRef()

  // ── Cashout form ──────────────────────────────────────────────────────────
  const [cashout, setCashout] = useState({
    date: lastSunday(),
    bank_amount: '',      // what hit the bank
    gross_fares: '',      // from Uber statement (optional)
    service_fee: '',      // platform fee (optional)
    platform: 'uber',
    description: '',
    week_ending: lastSunday(),
  })
  const setC = (k, v) => setCashout(p => ({ ...p, [k]: v }))

  // When bank amount changes, auto-estimate gross & fee based on platform
  const handleBankAmountChange = (val) => {
    setC('bank_amount', val)
    const p = getPlatform(cashout.platform)
    if (val && p && p.typical_fee_pct > 0) {
      // bank_amount = gross - service_fee = gross * (1 - fee%)
      const gross = parseFloat(val) / (1 - p.typical_fee_pct / 100)
      const fee   = gross - parseFloat(val)
      setC('gross_fares', gross.toFixed(2))
      setC('service_fee', fee.toFixed(2))
    } else if (val) {
      setC('gross_fares', val)
      setC('service_fee', '0')
    }
  }

  // ── Statement scan ────────────────────────────────────────────────────────
  const handleStatementFile = async (file) => {
    if (!file) return
    if (file.size > 15 * 1024 * 1024) { setError('File too large (max 15MB)'); return }
    setError(''); setScanning(true)
    setPreviewUrl(file.type.startsWith('image/') ? URL.createObjectURL(file) : null)
    try {
      const base64 = await fileToBase64(file)
      const mt     = file.type.startsWith('image/') ? file.type : 'image/jpeg'
      const result = await scanStatementWithAI(base64, mt, platform)
      setScanned(result)
      // Pre-fill cashout form
      setCashout(p => ({
        ...p,
        platform: result.platform || platform,
        bank_amount:  (result.net_payout  || '').toString(),
        gross_fares:  (result.gross_fares || '').toString(),
        service_fee:  (result.service_fee || '').toString(),
        week_ending:  result.week_ending  || lastSunday(),
        date:         result.week_ending  || lastSunday(),
        description:  result.period_label || `${getPlatform(platform)?.label} earnings`,
      }))
      setEntryMode('cashout') // move to review form
    } catch (err) { setError(err.message) }
    finally { setScanning(false) }
  }

  // ── Save income entry ──────────────────────────────────────────────────────
  const save = async () => {
    const gross    = parseFloat(cashout.gross_fares) || parseFloat(cashout.bank_amount) || 0
    const fee      = parseFloat(cashout.service_fee) || 0
    const net      = parseFloat(cashout.bank_amount) || (gross - fee)
    if (!gross || !cashout.date) { setError('Please enter at least the earnings amount and date'); return }
    setSaving(true)
    try {
      const gstCalc = calcIncomeGST({ gross_fares: gross, service_fee: fee })
      const payload = {
        user_id:         user.id,
        date:            cashout.date,
        amount:          gross,              // amount = gross fares (for BAS)
        gross_fares:     gross,
        service_fee:     fee,
        service_fee_gst: gstCalc.gstOnFee,
        gst_on_fares:    gstCalc.gstOnFares,
        net_payout:      net,
        platform:        cashout.platform,
        description:     cashout.description || `${getPlatform(cashout.platform)?.label} cashout`,
        week_ending:     cashout.week_ending || cashout.date,
        entry_type:      scanned ? 'statement_scan' : 'cashout',
      }
      const { data, error: dbErr } = await supabase.from('income').insert([payload]).select()
      if (dbErr) throw dbErr
      setIncomes(p => [data[0], ...p])
      // Reset
      setCashout({ date: lastSunday(), bank_amount: '', gross_fares: '', service_fee: '', platform: 'uber', description: '', week_ending: lastSunday() })
      setScanned(null); setPreviewUrl(null); setError('')
      setEntryMode('cashout')
    } catch (err) { setError(err.message) }
    finally { setSaving(false) }
  }

  // ── Derived totals ────────────────────────────────────────────────────────
  const totalGross   = fyInc.reduce((s, i) => s + Number(i.gross_fares || i.amount || 0), 0)
  const totalNet     = fyInc.reduce((s, i) => s + Number(i.net_payout  || i.amount || 0), 0)
  const totalFees    = fyInc.reduce((s, i) => s + Number(i.service_fee || 0), 0)
  const totalGSTOwed = fyInc.reduce((s, i) => s + Number(i.gst_on_fares || (Number(i.gross_fares || i.amount || 0) / GST_DIVISOR)), 0)
  const totalFeeGST  = fyInc.reduce((s, i) => s + Number(i.service_fee_gst || 0), 0)

  const previewGross  = parseFloat(cashout.gross_fares) || 0
  const previewFee    = parseFloat(cashout.service_fee)  || 0
  const previewGST    = previewGross / GST_DIVISOR
  const previewFeeGST = previewFee   / GST_DIVISOR
  const previewNet    = parseFloat(cashout.bank_amount) || (previewGross - previewFee)

  const pl = getPlatform(cashout.platform)

  return (<>
    {/* ── Summary metrics ── */}
    <div className="metric-grid fade-up">
      {[
        { label:`Gross Fares (incl. GST)`,   val: fmt(totalGross),   color:'var(--accent)',  sub:'What passengers paid — use for BAS' },
        { label:'Platform Fees',             val: fmt(totalFees),    color:'var(--warn)',    sub:'Deducted by platform' },
        { label:'Net Paid to Bank',          val: fmt(totalNet),     color:'var(--blue)',    sub:'What hit your account' },
        { label:'Net GST to ATO',           val: fmt(totalGSTOwed - totalFeeGST), color:'var(--danger)', sub:'After fee GST credits' },
      ].map(m => (
        <div key={m.label} className="metric-card" style={{ '--accent-color': m.color }}>
          <div className="metric-label">{m.label}</div>
          <div className="metric-value">{m.val}</div>
          <div className="metric-sub">{m.sub}</div>
        </div>
      ))}
    </div>

    {/* ── GST education banner ── */}
    <div className="fade-up" style={{ background:'rgba(0,229,184,0.06)', border:'1px solid rgba(0,229,184,0.2)', borderRadius:12, padding:'14px 18px', marginBottom:16 }}>
      <div style={{ fontWeight:700, color:'var(--accent)', fontSize:13, marginBottom:6 }}>💡 How Uber GST works for your BAS</div>
      <div style={{ fontSize:12, color:'var(--text3)', lineHeight:1.9 }}>
        The ATO requires you to report <strong style={{ color:'var(--text)' }}>gross fares</strong> (what passengers paid) — not just your bank deposit.
        Your service fee is a <strong style={{ color:'var(--text)' }}>deductible expense with GST credit</strong> (claim on 1B).
        Net GST to ATO = (Gross ÷ 11) − (Service Fee ÷ 11).
      </div>
    </div>

    {/* ── Mode selector ── */}
    <div className="card fade-up-1">
      <div style={{ display:'flex', gap:8, marginBottom:20, flexWrap:'wrap' }}>
        {[
          { key:'cashout',   label:'💸 Weekly Cashout',      sub:'Enter bank deposit amount' },
          { key:'statement', label:'📄 Scan Earnings Statement', sub:'Upload screenshot or PDF' },
          { key:'manual',    label:'✏️ Manual Entry',         sub:'Enter all fields yourself' },
        ].map(m => (
          <button key={m.key} onClick={() => setEntryMode(m.key)}
            style={{ flex:1, minWidth:140, padding:'12px 14px', borderRadius:10, border:`2px solid ${entryMode===m.key?'var(--accent)':'var(--border)'}`, background: entryMode===m.key?'rgba(0,229,184,0.08)':'var(--bg2)', cursor:'pointer', textAlign:'left', transition:'all 0.15s', fontFamily:'var(--font-body)' }}>
            <div style={{ fontSize:13, fontWeight:700, color: entryMode===m.key?'var(--accent)':'var(--text)', marginBottom:3 }}>{m.label}</div>
            <div style={{ fontSize:11, color:'var(--text3)' }}>{m.sub}</div>
          </button>
        ))}
      </div>

      {/* Platform selector — always visible */}
      <div style={{ marginBottom:16 }}>
        <label style={{ fontSize:10, color:'var(--text3)', textTransform:'uppercase', letterSpacing:'1px', fontWeight:700, marginBottom:8, display:'block' }}>Platform</label>
        <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
          {PLATFORMS.map(p => (
            <button key={p.key} onClick={() => { setPlatform(p.key); setC('platform', p.key) }}
              style={{ padding:'8px 14px', borderRadius:20, border:`1px solid ${cashout.platform===p.key?'var(--accent)':'var(--border)'}`, background: cashout.platform===p.key?'rgba(0,229,184,0.1)':'var(--bg2)', cursor:'pointer', color: cashout.platform===p.key?'var(--accent)':'var(--text3)', fontSize:12, fontWeight:600, fontFamily:'var(--font-body)', transition:'all 0.15s', display:'flex', alignItems:'center', gap:6 }}>
              <span>{p.icon}</span>{p.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── STATEMENT SCAN MODE ── */}
      {entryMode === 'statement' && !scanned && (
        <div>
          {scanning ? (
            <div style={{ textAlign:'center', padding:'32px 16px' }}>
              {previewUrl && <img src={previewUrl} alt="statement" style={{ maxWidth:240, maxHeight:200, borderRadius:10, marginBottom:16, opacity:0.7, objectFit:'contain' }} />}
              <div style={{ width:36, height:36, border:'3px solid var(--border)', borderTopColor:'var(--accent)', borderRadius:'50%', animation:'spin 0.8s linear infinite', margin:'0 auto 12px' }} />
              <div style={{ color:'var(--accent)', fontWeight:700, fontSize:14 }}>Reading {getPlatform(platform)?.label} statement…</div>
              <div style={{ color:'var(--text3)', fontSize:12, marginTop:4 }}>Extracting gross fares, fees, and GST</div>
              <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
            </div>
          ) : (
            <div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
                <label style={{ background:'linear-gradient(135deg,var(--accent),var(--accent2))', borderRadius:14, padding:'24px 16px', textAlign:'center', cursor:'pointer', display:'flex', flexDirection:'column', alignItems:'center', gap:10, transition:'transform 0.15s' }}
                  onMouseOver={e=>e.currentTarget.style.transform='translateY(-2px)'}
                  onMouseOut={e=>e.currentTarget.style.transform='none'}
                >
                  <span style={{ fontSize:36 }}>📷</span>
                  <span style={{ color:'var(--bg)', fontWeight:800, fontSize:13, fontFamily:'var(--font-body)' }}>Take Screenshot</span>
                  <span style={{ color:'rgba(7,8,9,0.6)', fontSize:11 }}>Camera or screen capture</span>
                  <input type="file" accept="image/*" capture="environment" onChange={e=>handleStatementFile(e.target.files?.[0])} style={{ display:'none' }} />
                </label>
                <label style={{ background:'var(--surface)', border:'2px dashed var(--border)', borderRadius:14, padding:'24px 16px', textAlign:'center', cursor:'pointer', display:'flex', flexDirection:'column', alignItems:'center', gap:10, transition:'all 0.15s' }}
                  onMouseOver={e=>{ e.currentTarget.style.borderColor='var(--accent)'; e.currentTarget.style.transform='translateY(-2px)' }}
                  onMouseOut={e=>{ e.currentTarget.style.borderColor='var(--border)'; e.currentTarget.style.transform='none' }}
                >
                  <span style={{ fontSize:36 }}>🖼️</span>
                  <span style={{ color:'var(--text)', fontWeight:800, fontSize:13, fontFamily:'var(--font-body)' }}>Upload Image / PDF</span>
                  <span style={{ color:'var(--text3)', fontSize:11 }}>From files or gallery</span>
                  <input type="file" accept="image/*,.pdf" onChange={e=>handleStatementFile(e.target.files?.[0])} style={{ display:'none' }} />
                </label>
              </div>
              <div style={{ background:'var(--bg2)', borderRadius:8, padding:'12px 16px', marginTop:14, border:'1px solid var(--border)', fontSize:12, color:'var(--text3)', lineHeight:1.8 }}>
                <strong style={{ color:'var(--text)' }}>💡 Works with:</strong><br/>
                📱 Uber Driver app → Earnings → Weekly summary screenshot<br/>
                📄 DiDi earnings PDF · DoorDash weekly pay summary<br/>
                📧 Email payment confirmation screenshots<br/>
                🖥️ Desktop screenshots of any earnings page
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── CASHOUT / MANUAL ENTRY FORM ── */}
      {(entryMode === 'cashout' || entryMode === 'manual' || scanned) && (
        <div>
          {scanned && (
            <div style={{ background: scanned.confidence==='high'?'var(--success-glow)':scanned.confidence==='low'?'var(--danger-glow)':'var(--warn-glow)', border:`1px solid ${scanned.confidence==='high'?'rgba(46,213,115,0.3)':scanned.confidence==='low'?'rgba(255,71,87,0.3)':'rgba(245,166,35,0.3)'}`, borderRadius:8, padding:'10px 14px', marginBottom:16, fontSize:12, fontWeight:600, color: scanned.confidence==='high'?'var(--success)':scanned.confidence==='low'?'var(--danger)':'var(--warn)', display:'flex', alignItems:'center', gap:8 }}>
              {scanned.confidence==='high'?'✓':scanned.confidence==='low'?'⚠':'~'} AI read your {getPlatform(platform)?.label} statement · {scanned.confidence} confidence
              {scanned.notes && <span style={{ fontWeight:400, color:'var(--text3)', marginLeft:4 }}>· {scanned.notes}</span>}
              <button onClick={()=>{ setScanned(null); setEntryMode('statement') }} style={{ marginLeft:'auto', background:'transparent', border:'1px solid currentColor', borderRadius:6, padding:'3px 8px', cursor:'pointer', fontSize:11, fontFamily:'var(--font-body)', color:'inherit', opacity:0.7 }}>Rescan</button>
            </div>
          )}

          {error && <div style={{ background:'var(--danger-glow)', border:'1px solid rgba(255,71,87,0.3)', borderRadius:8, padding:'10px 14px', color:'var(--danger)', fontSize:12, marginBottom:14 }}>⚠️ {error}</div>}

          {previewUrl && scanned && (
            <img src={previewUrl} alt="statement" style={{ width:'100%', maxHeight:160, objectFit:'contain', borderRadius:10, background:'var(--bg2)', padding:8, marginBottom:14 }} />
          )}

          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
            <div>
              <label style={lbl}>Date of Cashout</label>
              <input type="date" value={cashout.date} onChange={e=>setC('date',e.target.value)} style={inp} />
            </div>
            <div>
              <label style={lbl}>Week Ending</label>
              <input type="date" value={cashout.week_ending} onChange={e=>setC('week_ending',e.target.value)} style={inp} />
            </div>
          </div>

          {/* Bank deposit — highlighted as primary */}
          <div style={{ background:'rgba(96,165,250,0.06)', border:'1px solid rgba(96,165,250,0.25)', borderRadius:12, padding:16, marginBottom:14 }}>
            <label style={{ ...lbl, color:'#60a5fa' }}>💰 Amount Received in Bank Account ($) <span style={{ color:'var(--danger)' }}>*</span></label>
            <input type="number" step="0.01" placeholder="e.g. 750.00" value={cashout.bank_amount}
              onChange={e => handleBankAmountChange(e.target.value)}
              style={{ ...inp, fontSize:22, fontWeight:800, color:'#60a5fa', fontFamily:'var(--font-display)', marginBottom:0 }}
              autoFocus
            />
            <div style={{ fontSize:11, color:'var(--text3)', marginTop:6 }}>This is the net payout after {pl?.label} deducted their fee</div>
          </div>

          {/* Gross and fee — auto-calculated but editable */}
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12, marginBottom:14 }}>
            <div style={{ background:'rgba(0,229,184,0.04)', border:'1px solid rgba(0,229,184,0.15)', borderRadius:10, padding:14 }}>
              <label style={{ ...lbl, color:'var(--accent)' }}>Gross Fares (incl. GST) <span style={{ color:'var(--text3)', fontWeight:400 }}>— for BAS</span></label>
              <input type="number" step="0.01" placeholder="0.00" value={cashout.gross_fares}
                onChange={e => { setC('gross_fares', e.target.value); if(cashout.bank_amount && e.target.value) setC('service_fee', (parseFloat(e.target.value)-parseFloat(cashout.bank_amount)).toFixed(2)) }}
                style={{ ...inp, color:'var(--accent)', fontWeight:700, marginBottom:4 }} />
              <div style={{ fontSize:10, color:'var(--text3)' }}>GST on fares: <strong style={{ color:'var(--accent)' }}>{fmt(parseFloat(cashout.gross_fares||0)/11)}</strong></div>
            </div>
            <div style={{ background:'rgba(245,166,35,0.04)', border:'1px solid rgba(245,166,35,0.15)', borderRadius:10, padding:14 }}>
              <label style={{ ...lbl, color:'var(--warn)' }}>{pl?.label} Service Fee <span style={{ color:'var(--text3)', fontWeight:400 }}>— claimable expense</span></label>
              <input type="number" step="0.01" placeholder="0.00" value={cashout.service_fee}
                onChange={e => setC('service_fee', e.target.value)}
                style={{ ...inp, color:'var(--warn)', fontWeight:700, marginBottom:4 }} />
              <div style={{ fontSize:10, color:'var(--text3)' }}>GST credit: <strong style={{ color:'var(--success)' }}>{fmt(parseFloat(cashout.service_fee||0)/11)}</strong></div>
            </div>
          </div>

          <div>
            <label style={lbl}>Description (optional)</label>
            <input type="text" placeholder={`e.g. ${pl?.label} cashout week ending ${cashout.week_ending}`}
              value={cashout.description} onChange={e=>setC('description',e.target.value)} style={{ ...inp, marginBottom:14 }} />
          </div>

          {/* Live GST summary */}
          {previewGross > 0 && (
            <div style={{ background:'var(--bg2)', borderRadius:10, padding:'14px 16px', border:'1px solid var(--border)', marginBottom:16 }}>
              <div style={{ fontSize:11, fontWeight:700, color:'var(--text)', marginBottom:10, textTransform:'uppercase', letterSpacing:'0.8px' }}>GST Calculation Preview</div>
              <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(120px,1fr))', gap:10 }}>
                {[
                  { label:'Gross Fares',    val: fmt(previewGross),   color:'var(--accent)' },
                  { label:'Service Fee',    val: fmt(previewFee),     color:'var(--warn)'   },
                  { label:'Net to Bank',    val: fmt(previewNet),     color:'var(--blue)'   },
                  { label:'GST on Fares',   val: fmt(previewGST),     color:'var(--danger)' },
                  { label:'Fee GST Credit', val: fmt(previewFeeGST),  color:'var(--success)'},
                  { label:'Net GST to ATO', val: fmt(previewGST - previewFeeGST), color:'var(--purple)' },
                ].map(s => (
                  <div key={s.label} style={{ textAlign:'center' }}>
                    <div style={{ fontSize:9, color:'var(--text3)', textTransform:'uppercase', letterSpacing:'1px', fontWeight:600, marginBottom:4 }}>{s.label}</div>
                    <div style={{ fontFamily:'var(--font-display)', fontSize:14, fontWeight:700, color:s.color }}>{s.val}</div>
                  </div>
                ))}
              </div>
              <div style={{ marginTop:10, fontSize:11, color:'var(--text3)', paddingTop:10, borderTop:'1px solid var(--border)' }}>
                ✅ Gross fares will be recorded as income. Service fee will be auto-added to expenses as a claimable deduction.
              </div>
            </div>
          )}

          <div style={{ display:'flex', gap:10 }}>
            {scanned && <button onClick={()=>{setScanned(null);setEntryMode('statement')}} className="btn-ghost" style={{ flex:'0 0 auto' }}>← Rescan</button>}
            <button onClick={save} disabled={saving || !cashout.bank_amount && !cashout.gross_fares}
              style={{ flex:1, background:'linear-gradient(135deg,var(--accent),var(--accent2))', color:'var(--bg)', border:'none', borderRadius:10, padding:'13px', fontWeight:800, fontSize:14, cursor:'pointer', fontFamily:'var(--font-body)', opacity: saving?0.6:1 }}>
              {saving ? '⏳ Saving…' : `✓ Save ${pl?.icon} ${pl?.label} Income — ${fmt(previewGross || parseFloat(cashout.bank_amount||0))}`}
            </button>
          </div>
        </div>
      )}
    </div>

    {/* ── Income history ── */}
    <div className="card fade-up-2">
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:16, flexWrap:'wrap', gap:10 }}>
        <div className="section-title" style={{ marginBottom:0 }}>Income History — FY {selectedYear-1}–{selectedYear}</div>
        <button onClick={()=>setShowHistory(p=>!p)} className="btn-ghost" style={{ fontSize:12, padding:'6px 14px' }}>{showHistory?'Hide':'Show'} History</button>
      </div>

      {/* Platform breakdown chips */}
      {fyInc.length > 0 && (
        <div style={{ display:'flex', flexWrap:'wrap', gap:10, marginBottom:16 }}>
          {PLATFORMS.map(p => {
            const rows = fyInc.filter(i => i.platform === p.key)
            if (!rows.length) return null
            const total = rows.reduce((s,i) => s + Number(i.gross_fares || i.amount || 0), 0)
            const net   = rows.reduce((s,i) => s + Number(i.net_payout || i.amount || 0), 0)
            return (
              <div key={p.key} style={{ background:'var(--bg2)', borderRadius:10, padding:'12px 16px', border:'1px solid var(--border)', minWidth:130 }}>
                <div style={{ fontSize:12, fontWeight:700, color:'var(--text)', marginBottom:6, display:'flex', alignItems:'center', gap:6 }}><span>{p.icon}</span>{p.label}</div>
                <div style={{ fontSize:15, fontWeight:800, color:'var(--accent)', fontFamily:'var(--font-display)' }}>{fmt(total)}</div>
                <div style={{ fontSize:10, color:'var(--text3)', marginTop:2 }}>Net: {fmt(net)} · {rows.length} entries</div>
              </div>
            )
          })}
        </div>
      )}

      {showHistory && (
        fyInc.length === 0
          ? <div className="empty-state"><div className="empty-icon">💰</div><p>No income recorded this financial year</p></div>
          : <div className="table-wrap">
              <table className="data-table">
                <thead><tr>
                  <th>Date</th><th>Platform</th><th>Gross Fares</th><th>Service Fee</th>
                  <th>Net to Bank</th><th>GST on Fares</th><th>Fee GST Credit</th><th></th>
                </tr></thead>
                <tbody>
                  {fyInc.map(i => {
                    const p    = getPlatform(i.platform)
                    const gstCalc = calcIncomeGST(i)
                    return (
                      <tr key={i.id}>
                        <td style={{ color:'var(--text3)', fontSize:12 }}>{i.date}</td>
                        <td><span className="badge" style={{ background:p?.color+'22', color:p?.color, border:`1px solid ${p?.color}44`, fontSize:11 }}>{p?.icon} {p?.label}</span></td>
                        <td style={{ color:'var(--accent)', fontWeight:700, fontFamily:'var(--font-display)' }}>{fmt(Number(i.gross_fares || i.amount || 0))}</td>
                        <td style={{ color:'var(--warn)' }}>{i.service_fee ? fmt(Number(i.service_fee)) : '—'}</td>
                        <td style={{ color:'var(--blue)', fontWeight:600 }}>{fmt(Number(i.net_payout || i.amount || 0))}</td>
                        <td style={{ color:'var(--danger)' }}>{fmt(gstCalc.gstOnFares)}</td>
                        <td style={{ color:'var(--success)' }}>{i.service_fee ? fmt(gstCalc.gstOnFee) : '—'}</td>
                        <td><button className="btn-danger" onClick={async()=>{ await supabase.from('income').delete().eq('id',i.id); setIncomes(p=>p.filter(x=>x.id!==i.id)) }}>Delete</button></td>
                      </tr>
                    )
                  })}
                  <tr className="total-row">
                    <td colSpan={2}>Total</td>
                    <td style={{ color:'var(--accent)', fontFamily:'var(--font-display)' }}>{fmt(totalGross)}</td>
                    <td style={{ color:'var(--warn)' }}>{fmt(totalFees)}</td>
                    <td style={{ color:'var(--blue)', fontFamily:'var(--font-display)' }}>{fmt(totalNet)}</td>
                    <td style={{ color:'var(--danger)' }}>{fmt(totalGSTOwed)}</td>
                    <td style={{ color:'var(--success)' }}>{fmt(totalFeeGST)}</td>
                    <td></td>
                  </tr>
                </tbody>
              </table>
            </div>
      )}
    </div>
  </>)
}

// ── Shared mini styles ────────────────────────────────────────────────────
const lbl = { fontSize:10, color:'var(--text3)', textTransform:'uppercase', letterSpacing:'1px', fontWeight:700, marginBottom:7, display:'block' }
const inp = { width:'100%', boxSizing:'border-box', background:'var(--bg2)', border:'1px solid var(--border)', borderRadius:8, color:'var(--text)', padding:'11px 14px', fontSize:14, outline:'none', fontFamily:'var(--font-body)', transition:'border-color 0.15s' }
