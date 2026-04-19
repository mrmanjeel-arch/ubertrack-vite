// ScanPage.jsx — scan a receipt first, auto-fill a new expense entry
import { useState, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { EXPENSE_CATS, fmt, today } from '../lib/constants'

async function scanReceiptWithAI(base64Image, mediaType) {
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 1000,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64Image } },
          { type: 'text', text: `Analyse this receipt. Respond ONLY with valid JSON, no markdown:
{
  "merchant": "store name",
  "date": "YYYY-MM-DD or null",
  "total_amount": number,
  "gst_amount": number or null,
  "gst_included": true or false,
  "subtotal": number or null,
  "category_hint": "fuel|phone|carRent|tolls|cleaning|servicing|insurance|rego|parking|accessories|cpv|other",
  "confidence": "high|medium|low",
  "notes": "brief description of what was purchased"
}
Rules: total_amount = final amount paid. For Australian receipts from registered businesses, gst_included is usually true. Government fees (rego, tolls, CPV) have no GST. Always return valid JSON.` }
        ]
      }]
    })
  })
  if (!response.ok) throw new Error('AI scan failed — please enter details manually')
  const data = await response.json()
  const text = data.content?.[0]?.text || ''
  try { return JSON.parse(text.replace(/```json|```/g, '').trim()) }
  catch { throw new Error('Could not read receipt — please enter details manually') }
}

function fileToBase64(file) {
  return new Promise((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(r.result.split(',')[1])
    r.onerror = rej
    r.readAsDataURL(file)
  })
}

export default function ScanPage({ user, vehicleProfile, onExpenseAdded }) {
  const [step, setStep]       = useState('capture') // capture | scanning | review | saved
  const [previewUrl, setPreviewUrl] = useState(null)
  const [pendingFile, setPendingFile] = useState(null)
  const [scanning, setScanning] = useState(false)
  const [saving, setSaving]   = useState(false)
  const [error, setError]     = useState('')
  const [scanned, setScanned] = useState(null)

  const visibleCats = EXPENSE_CATS.filter(c => c.types.includes(vehicleProfile?.vehicle_type || 'rented'))

  // Editable form state
  const [form, setForm] = useState({
    amount: '', gst: '', date: today(), merchant: '',
    category: vehicleProfile?.vehicle_type === 'rented' ? 'carRent' : 'fuel',
    description: '', gst_included: true,
  })
  const set = (k, v) => setForm(p => ({ ...p, [k]: v }))

  const handleCapture = async (file) => {
    if (!file) return
    if (file.size > 10 * 1024 * 1024) { setError('File too large (max 10MB)'); return }
    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif']
    if (!allowedTypes.includes(file.type)) { setError('Please use JPG, PNG or WebP image'); return }

    setError('')
    setPreviewUrl(URL.createObjectURL(file))
    setPendingFile(file)
    setStep('scanning')
    setScanning(true)

    try {
      const base64 = await fileToBase64(file)
      const result = await scanReceiptWithAI(base64, file.type)
      setScanned(result)
      setForm({
        amount: result.total_amount > 0 ? result.total_amount.toFixed(2) : '',
        gst: result.gst_amount ? result.gst_amount.toFixed(2) : result.gst_included && result.total_amount > 0 ? (result.total_amount / 11).toFixed(2) : '',
        date: result.date || today(),
        merchant: result.merchant || '',
        category: result.category_hint || (vehicleProfile?.vehicle_type === 'rented' ? 'fuel' : 'fuel'),
        description: result.notes || result.merchant || '',
        gst_included: result.gst_included !== false,
      })
    } catch (err) {
      setError(err.message)
      setScanned(null)
    } finally {
      setScanning(false)
      setStep('review')
    }
  }

  const saveExpense = async () => {
    if (!form.amount) return
    setSaving(true)
    try {
      // Insert expense
      const { data: exp, error: expErr } = await supabase.from('expenses').insert([{
        user_id: user.id,
        date: form.date,
        amount: parseFloat(form.amount),
        category: form.category,
        description: form.description || form.merchant,
      }]).select().single()
      if (expErr) throw expErr

      // Upload receipt image if we have one
      if (pendingFile && exp) {
        const ext  = pendingFile.name.split('.').pop() || 'jpg'
        const path = `${user.id}/${exp.id}_${Date.now()}.${ext}`
        const { error: upErr } = await supabase.storage.from('receipts').upload(path, pendingFile, { upsert: true })
        if (!upErr) {
          await supabase.from('expenses').update({ receipt_path: path }).eq('id', exp.id)
          exp.receipt_path = path
        }
      }

      onExpenseAdded(exp)
      setStep('saved')
    } catch (err) { setError(err.message) }
    finally { setSaving(false) }
  }

  const reset = () => {
    setStep('capture'); setPreviewUrl(null); setPendingFile(null)
    setScanned(null); setError('')
    setForm({ amount:'', gst:'', date:today(), merchant:'', category: vehicleProfile?.vehicle_type==='rented'?'carRent':'fuel', description:'', gst_included:true })
  }

  const confBadge = scanned ? ({
    high:   { bg:'var(--success-glow)', color:'var(--success)', label:'✓ High confidence' },
    medium: { bg:'var(--warn-glow)',    color:'var(--warn)',    label:'~ Medium — please verify' },
    low:    { bg:'var(--danger-glow)', color:'var(--danger)',  label:'⚠ Low — check carefully' },
  }[scanned.confidence || 'medium']) : null

  const s = {
    label: { fontSize:10, color:'var(--text3)', textTransform:'uppercase', letterSpacing:'1px', fontWeight:700, marginBottom:7, display:'block' },
    input: { width:'100%', boxSizing:'border-box', background:'var(--bg2)', border:'1px solid var(--border)', borderRadius:8, color:'var(--text)', padding:'11px 14px', fontSize:14, outline:'none', fontFamily:'var(--font-body)', marginBottom:14 },
    select: { width:'100%', boxSizing:'border-box', background:'var(--bg2)', border:'1px solid var(--border)', borderRadius:8, color:'var(--text)', padding:'11px 14px', fontSize:14, outline:'none', fontFamily:'var(--font-body)', marginBottom:14, appearance:'none' },
  }

  // ── Step: capture ──────────────────────────────────────────────────────
  if (step === 'capture') return (
    <div>
      <div className="card fade-up">
        <div className="section-title">📷 Scan a Receipt</div>
        <p style={{ fontSize:13, color:'var(--text3)', marginBottom:24, lineHeight:1.7 }}>
          Take a photo of your receipt or upload a screenshot. Our AI will automatically extract the amount, GST, date and merchant — then you can confirm and save it as an expense.
        </p>

        {error && <div style={{ background:'var(--danger-glow)', border:'1px solid rgba(255,71,87,0.3)', borderRadius:8, padding:'10px 14px', color:'var(--danger)', fontSize:13, marginBottom:16 }}>⚠️ {error}</div>}

        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:14, marginBottom:20 }}>
          {/* Camera capture */}
          <label style={{ background:'linear-gradient(135deg, var(--accent), var(--accent2))', borderRadius:16, padding:'28px 20px', textAlign:'center', cursor:'pointer', display:'flex', flexDirection:'column', alignItems:'center', gap:10, transition:'transform 0.15s' }}
            onMouseOver={e=>e.currentTarget.style.transform='translateY(-2px)'}
            onMouseOut={e=>e.currentTarget.style.transform='none'}
          >
            <span style={{ fontSize:40 }}>📷</span>
            <span style={{ color:'var(--bg)', fontWeight:800, fontSize:14, fontFamily:'var(--font-body)' }}>Take Photo</span>
            <span style={{ color:'rgba(7,8,9,0.65)', fontSize:11 }}>Use your camera</span>
            <input type="file" accept="image/*" capture="environment" onChange={e=>handleCapture(e.target.files?.[0])} style={{ display:'none' }} />
          </label>

          {/* Gallery / screenshot */}
          <label style={{ background:'var(--surface)', border:'2px dashed var(--border)', borderRadius:16, padding:'28px 20px', textAlign:'center', cursor:'pointer', display:'flex', flexDirection:'column', alignItems:'center', gap:10, transition:'all 0.15s' }}
            onMouseOver={e=>{ e.currentTarget.style.borderColor='var(--accent)'; e.currentTarget.style.transform='translateY(-2px)' }}
            onMouseOut={e=>{ e.currentTarget.style.borderColor='var(--border)'; e.currentTarget.style.transform='none' }}
          >
            <span style={{ fontSize:40 }}>🖼️</span>
            <span style={{ color:'var(--text)', fontWeight:800, fontSize:14, fontFamily:'var(--font-body)' }}>Upload Screenshot</span>
            <span style={{ color:'var(--text3)', fontSize:11 }}>From gallery or files</span>
            <input type="file" accept="image/*" onChange={e=>handleCapture(e.target.files?.[0])} style={{ display:'none' }} />
          </label>
        </div>

        <div style={{ background:'var(--bg2)', borderRadius:'var(--radius-sm)', padding:'14px 16px', border:'1px solid var(--border)' }}>
          <div style={{ fontSize:12, fontWeight:700, color:'var(--text)', marginBottom:8 }}>💡 For best results:</div>
          <ul style={{ fontSize:12, color:'var(--text3)', lineHeight:2, paddingLeft:16, margin:0 }}>
            <li>Make sure the receipt is flat and well-lit</li>
            <li>Include the total amount and any GST line clearly in frame</li>
            <li>Screenshots of email/digital receipts work great too</li>
            <li>You can always correct any extracted values before saving</li>
          </ul>
        </div>
      </div>
    </div>
  )

  // ── Step: scanning ─────────────────────────────────────────────────────
  if (step === 'scanning') return (
    <div className="card fade-up" style={{ textAlign:'center', padding:'48px 24px' }}>
      {previewUrl && <img src={previewUrl} alt="receipt" style={{ maxWidth:280, maxHeight:240, borderRadius:12, objectFit:'contain', marginBottom:24, opacity:0.7 }} />}
      <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:14 }}>
        <div style={{ width:44, height:44, border:'3px solid var(--border)', borderTopColor:'var(--accent)', borderRadius:'50%', animation:'spin 0.8s linear infinite' }} />
        <div style={{ fontFamily:'var(--font-display)', fontSize:18, fontWeight:600, color:'var(--text)' }}>Reading receipt…</div>
        <div style={{ fontSize:13, color:'var(--text3)' }}>AI is detecting amount, GST, date and merchant</div>
      </div>
      <style>{`@keyframes spin { to { transform:rotate(360deg); }}`}</style>
    </div>
  )

  // ── Step: review ───────────────────────────────────────────────────────
  if (step === 'review') return (
    <div>
      <div className="card fade-up">
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:16, flexWrap:'wrap', gap:10 }}>
          <div>
            <div className="section-title" style={{ marginBottom:4 }}>{scanned ? '🤖 AI Extracted — Review & Confirm' : '✏️ Enter Receipt Details'}</div>
            <div style={{ fontSize:12, color:'var(--text3)' }}>Correct anything that looks wrong before saving</div>
          </div>
          <label style={{ background:'var(--surface2)', border:'1px solid var(--border)', borderRadius:8, color:'var(--text2)', padding:'7px 14px', cursor:'pointer', fontFamily:'var(--font-body)', fontSize:12, fontWeight:600 }}>
            🔄 Rescan
            <input type="file" accept="image/*" onChange={e=>handleCapture(e.target.files?.[0])} style={{ display:'none' }} />
          </label>
        </div>

        {confBadge && (
          <div style={{ background:confBadge.bg, border:`1px solid ${confBadge.color}44`, borderRadius:8, padding:'8px 14px', fontSize:12, color:confBadge.color, fontWeight:600, marginBottom:16, display:'flex', alignItems:'center', gap:8 }}>
            {confBadge.label}
            {scanned?.notes && <span style={{ fontWeight:400, color:'var(--text3)' }}>· {scanned.notes}</span>}
          </div>
        )}

        {error && <div style={{ background:'var(--danger-glow)', border:'1px solid rgba(255,71,87,0.3)', borderRadius:8, padding:'10px 14px', color:'var(--danger)', fontSize:12, marginBottom:16 }}>⚠️ {error}</div>}

        {/* Receipt preview + form side by side on desktop */}
        <div style={{ display:'grid', gridTemplateColumns: previewUrl ? 'minmax(160px,220px) 1fr' : '1fr', gap:20, alignItems:'start' }}>
          {previewUrl && (
            <img src={previewUrl} alt="receipt" style={{ width:'100%', borderRadius:10, objectFit:'contain', background:'var(--bg2)', padding:8, maxHeight:320 }} />
          )}

          <div>
            {/* Total amount - highlighted */}
            <div style={{ background:'rgba(0,229,184,0.06)', border:'1px solid rgba(0,229,184,0.2)', borderRadius:12, padding:16, marginBottom:14 }}>
              <label style={s.label}>Total Amount Paid ($) <span style={{ color:'var(--danger)' }}>*</span></label>
              <input type="number" step="0.01" placeholder="0.00" value={form.amount}
                onChange={e => {
                  set('amount', e.target.value)
                  if (form.gst_included && e.target.value) set('gst', (parseFloat(e.target.value)/11).toFixed(2))
                }}
                style={{ ...s.input, fontSize:24, fontWeight:800, color:'var(--accent)', fontFamily:'var(--font-display)', marginBottom:0 }}
                autoFocus
              />
            </div>

            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10 }}>
              <div>
                <label style={s.label}>GST ($)</label>
                <input type="number" step="0.01" placeholder="auto" value={form.gst} onChange={e=>set('gst',e.target.value)} style={s.input} />
              </div>
              <div>
                <label style={s.label}>GST Status</label>
                <select value={form.gst_included?'yes':'no'} onChange={e=>{
                  const inc = e.target.value==='yes'
                  set('gst_included',inc)
                  if(inc&&form.amount) set('gst',(parseFloat(form.amount)/11).toFixed(2))
                  else set('gst','0')
                }} style={s.select}>
                  <option value="yes">GST Included (1/11)</option>
                  <option value="no">No GST (govt fee)</option>
                </select>
              </div>
            </div>

            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10 }}>
              <div>
                <label style={s.label}>Date</label>
                <input type="date" value={form.date} onChange={e=>set('date',e.target.value)} style={s.input} />
              </div>
              <div>
                <label style={s.label}>Merchant</label>
                <input type="text" placeholder="e.g. 7-Eleven" value={form.merchant} onChange={e=>set('merchant',e.target.value)} style={s.input} />
              </div>
            </div>

            <label style={s.label}>Category</label>
            <select value={form.category} onChange={e=>set('category',e.target.value)} style={s.select}>
              {visibleCats.map(c=><option key={c.key} value={c.key}>{c.icon} {c.label}</option>)}
            </select>

            <label style={s.label}>Description (optional)</label>
            <input type="text" placeholder="Add a note" value={form.description} onChange={e=>set('description',e.target.value)} style={s.input} />
          </div>
        </div>

        {/* Summary */}
        {form.amount && (
          <div style={{ background:'var(--bg2)', borderRadius:10, padding:'12px 16px', border:'1px solid var(--border)', display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:8, marginTop:4 }}>
            {[
              { label:'Total Paid',  val:fmt(parseFloat(form.amount)||0),                                          color:'var(--accent)' },
              { label:'GST Amount',  val:fmt(parseFloat(form.gst)||0),                                             color:'var(--warn)'   },
              { label:'Ex-GST',      val:fmt((parseFloat(form.amount)||0)-(parseFloat(form.gst)||0)),              color:'var(--text2)'  },
            ].map(s=>(
              <div key={s.label} style={{ textAlign:'center' }}>
                <div style={{ fontSize:9, color:'var(--text3)', textTransform:'uppercase', letterSpacing:'1px', fontWeight:600, marginBottom:4 }}>{s.label}</div>
                <div style={{ fontFamily:'var(--font-display)', fontSize:15, fontWeight:700, color:s.color }}>{s.val}</div>
              </div>
            ))}
          </div>
        )}

        <div style={{ display:'flex', gap:10, marginTop:18 }}>
          <button onClick={reset} className="btn-ghost" style={{ flex:'0 0 auto' }}>← Back</button>
          <button onClick={saveExpense} disabled={saving||!form.amount}
            style={{ flex:1, background:'linear-gradient(135deg,var(--accent),var(--accent2))', color:'var(--bg)', border:'none', borderRadius:10, padding:'13px', fontWeight:800, fontSize:14, cursor:saving||!form.amount?'not-allowed':'pointer', opacity:saving||!form.amount?0.6:1, fontFamily:'var(--font-body)' }}
          >
            {saving ? '⏳ Saving…' : `✓ Save Expense — ${form.amount?fmt(parseFloat(form.amount)):''}`}
          </button>
        </div>
      </div>
    </div>
  )

  // ── Step: saved ────────────────────────────────────────────────────────
  if (step === 'saved') return (
    <div className="card fade-up" style={{ textAlign:'center', padding:'48px 24px' }}>
      <div style={{ fontSize:52, marginBottom:16 }}>✅</div>
      <div className="section-title">Expense Saved!</div>
      <p style={{ color:'var(--text3)', fontSize:13, marginBottom:24 }}>Receipt scanned and expense recorded successfully.</p>
      <div style={{ display:'flex', gap:10, justifyContent:'center', flexWrap:'wrap' }}>
        <button onClick={reset} className="btn-primary" style={{ padding:'11px 28px' }}>📷 Scan Another</button>
        <button onClick={()=>onExpenseAdded(null)} className="btn-ghost">View Expenses →</button>
      </div>
    </div>
  )

  return null
}
