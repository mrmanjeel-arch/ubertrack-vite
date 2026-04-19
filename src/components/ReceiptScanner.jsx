// ReceiptScanner.jsx
// Scan receipts via camera or screenshot → Claude AI extracts amount, GST, date, merchant
// User can review and correct before saving to the expense

import { useState, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { fmt } from '../lib/constants'

// ── Scan receipt using Claude vision ─────────────────────────────────────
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
          {
            type: 'image',
            source: { type: 'base64', media_type: mediaType, data: base64Image }
          },
          {
            type: 'text',
            text: `You are a receipt scanner for Australian Uber drivers. Analyse this receipt image and extract the following information. Respond ONLY with a valid JSON object, no markdown, no explanation.

Required JSON format:
{
  "merchant": "store or business name",
  "date": "YYYY-MM-DD or null if not found",
  "total_amount": number (the final total paid, as a decimal number),
  "gst_amount": number (GST amount if shown separately, or null),
  "gst_included": true or false (true if GST is included in the total, false if not applicable or not shown),
  "subtotal": number or null (amount before GST if shown),
  "category_hint": one of: "fuel" | "phone" | "carRent" | "tolls" | "cleaning" | "servicing" | "insurance" | "rego" | "parking" | "accessories" | "other",
  "confidence": "high" | "medium" | "low",
  "notes": "any relevant notes about the receipt e.g. fuel litres, items purchased"
}

Rules:
- total_amount must be the final amount actually paid (the largest amount on the receipt, or the one labelled Total/Amount Due/Grand Total)
- If GST is shown as a separate line (e.g. "GST $X.XX"), put it in gst_amount and set gst_included to true
- If receipt shows "GST inclusive" or is from a standard Australian retailer, set gst_included to true and calculate gst_amount as total/11 if not shown
- If it's a government fee (rego, tolls, CPV), gst_included may be false
- For fuel receipts, note litres in notes field
- category_hint should be your best guess at the expense category
- If you cannot read the receipt clearly, set confidence to "low" and use your best estimates
- Always return valid JSON, never null for total_amount (use 0 if completely unreadable)`
          }
        ]
      }]
    })
  })

  if (!response.ok) {
    const err = await response.json()
    throw new Error(err.error?.message || 'AI scan failed')
  }

  const data = await response.json()
  const text = data.content?.[0]?.text || ''

  try {
    // Strip any accidental markdown
    const clean = text.replace(/```json|```/g, '').trim()
    return JSON.parse(clean)
  } catch {
    throw new Error('Could not parse AI response. Please enter amount manually.')
  }
}

// ── Convert file to base64 ────────────────────────────────────────────────
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result.split(',')[1])
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

// ── Allowed image types ───────────────────────────────────────────────────
const ALLOWED_TYPES = {
  'image/jpeg': true, 'image/jpg': true, 'image/png': true,
  'image/gif': true, 'image/webp': true
}

export default function ReceiptScanner({ expense, userId, onUpdate, onApplyToExpense }) {
  const [mode, setMode]         = useState('idle') // idle | scanning | review | viewing | error
  const [scanning, setScanning] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [scanned, setScanned]   = useState(null)  // AI result
  const [viewUrl, setViewUrl]   = useState(null)
  const [error, setError]       = useState('')
  const [previewUrl, setPreviewUrl] = useState(null)
  const [pendingFile, setPendingFile] = useState(null)

  // Editable fields after scan
  const [editAmount, setEditAmount]   = useState('')
  const [editGST, setEditGST]         = useState('')
  const [editDate, setEditDate]       = useState('')
  const [editMerchant, setEditMerchant] = useState('')
  const [editGSTIncluded, setEditGSTIncluded] = useState(true)

  const fileRef  = useRef()
  const cameraRef = useRef()

  const handleFile = async (file) => {
    if (!file) return
    if (file.size > 10 * 1024 * 1024) { setError('File must be under 10MB'); return }

    if (!ALLOWED_TYPES[file.type]) {
      setError('Please upload an image (JPG, PNG, WebP). PDFs are not supported for AI scanning.')
      return
    }

    setError('')
    // Show preview immediately
    const preview = URL.createObjectURL(file)
    setPreviewUrl(preview)
    setPendingFile(file)
    setMode('scanning')
    setScanning(true)

    try {
      const base64 = await fileToBase64(file)
      const result = await scanReceiptWithAI(base64, file.type)

      // Pre-fill edit fields
      setScanned(result)
      setEditAmount(result.total_amount > 0 ? result.total_amount.toFixed(2) : '')
      setEditGST(result.gst_amount ? result.gst_amount.toFixed(2) : result.gst_included && result.total_amount > 0 ? (result.total_amount / 11).toFixed(2) : '')
      setEditDate(result.date || new Date().toISOString().slice(0, 10))
      setEditMerchant(result.merchant || '')
      setEditGSTIncluded(result.gst_included !== false)
      setMode('review')
    } catch (err) {
      setError(err.message)
      // Still allow manual entry
      setScanned(null)
      setEditAmount('')
      setEditGST('')
      setEditDate(new Date().toISOString().slice(0, 10))
      setEditMerchant('')
      setEditGSTIncluded(true)
      setMode('review')
    } finally {
      setScanning(false)
    }
  }

  const saveAndApply = async () => {
    if (!pendingFile) return
    setUploading(true)
    try {
      // Upload image to Supabase storage
      const ext  = pendingFile.name.split('.').pop() || 'jpg'
      const path = `${userId}/${expense.id}_${Date.now()}.${ext}`
      const { error: upErr } = await supabase.storage.from('receipts').upload(path, pendingFile, { upsert: true })
      if (upErr) throw upErr

      // Update expense with receipt path
      const { error: dbErr } = await supabase.from('expenses').update({ receipt_path: path }).eq('id', expense.id)
      if (dbErr) throw dbErr

      onUpdate(expense.id, path)

      // Apply extracted data back to the expense form if callback provided
      if (onApplyToExpense && editAmount) {
        onApplyToExpense({
          amount: parseFloat(editAmount),
          date: editDate,
          description: editMerchant || expense.description,
          category_hint: scanned?.category_hint,
          gst_included: editGSTIncluded,
        })
      }

      setMode('idle')
      setPreviewUrl(null)
      setPendingFile(null)
    } catch (err) {
      setError(err.message)
    } finally {
      setUploading(false)
    }
  }

  const viewReceipt = async () => {
    if (!expense.receipt_path) return
    const { data } = await supabase.storage.from('receipts').createSignedUrl(expense.receipt_path, 120)
    if (data?.signedUrl) { setViewUrl(data.signedUrl); setMode('viewing') }
  }

  const removeReceipt = async () => {
    if (!expense.receipt_path) return
    await supabase.storage.from('receipts').remove([expense.receipt_path])
    await supabase.from('expenses').update({ receipt_path: null }).eq('id', expense.id)
    onUpdate(expense.id, null)
    setMode('idle')
  }

  const cancel = () => {
    setMode('idle'); setPreviewUrl(null); setPendingFile(null)
    setScanned(null); setError('')
  }

  // ── Confidence badge ────────────────────────────────────────────────────
  const confBadge = {
    high:   { bg: 'var(--success-glow)', color: 'var(--success)',  border: 'rgba(46,213,115,0.3)',  label: '✓ High confidence' },
    medium: { bg: 'var(--warn-glow)',    color: 'var(--warn)',     border: 'rgba(245,166,35,0.3)',  label: '~ Medium confidence' },
    low:    { bg: 'var(--danger-glow)', color: 'var(--danger)',   border: 'rgba(255,71,87,0.3)',   label: '⚠ Low confidence — please verify' },
  }[scanned?.confidence || 'medium']

  // ── Render: has receipt already ────────────────────────────────────────
  if (expense.receipt_path && mode === 'idle') return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <button onClick={viewReceipt} style={btnStyle('var(--success-glow)', 'var(--success)', 'rgba(46,213,115,0.3)')}>📎 View</button>
      <button onClick={removeReceipt} style={btnStyle('transparent', 'var(--danger)', 'rgba(255,71,87,0.2)')}>✕</button>
    </div>
  )

  // ── Render: idle, no receipt ────────────────────────────────────────────
  if (mode === 'idle') return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <label style={{ ...btnStyle('var(--surface2)', 'var(--accent)', 'rgba(0,229,184,0.2)'), cursor: 'pointer', whiteSpace: 'nowrap' }}>
        📷 Scan Receipt
        <input ref={fileRef} type="file" accept="image/*" capture="environment" onChange={e => handleFile(e.target.files?.[0])} style={{ display: 'none' }} />
      </label>
      <label style={{ ...btnStyle('var(--surface2)', 'var(--text3)', 'var(--border)'), cursor: 'pointer', fontSize: 10 }}>
        🖼
        <input type="file" accept="image/*" onChange={e => handleFile(e.target.files?.[0])} style={{ display: 'none' }} />
      </label>
    </div>
  )

  // ── Render: scanning ────────────────────────────────────────────────────
  if (mode === 'scanning') return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.92)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 20, padding: 24 }}>
      {previewUrl && <img src={previewUrl} alt="receipt" style={{ maxWidth: 320, maxHeight: 300, borderRadius: 12, objectFit: 'contain', opacity: 0.6 }} />}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
        <div style={{ width: 40, height: 40, border: '3px solid #1f232e', borderTopColor: 'var(--accent)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
        <div style={{ color: 'var(--accent)', fontSize: 15, fontWeight: 700, fontFamily: 'var(--font-body)' }}>Reading receipt with AI…</div>
        <div style={{ color: 'var(--text3)', fontSize: 12 }}>Detecting amount, GST, date and merchant</div>
      </div>
      <style>{`@keyframes spin { to { transform: rotate(360deg); }}`}</style>
    </div>
  )

  // ── Render: review extracted data ───────────────────────────────────────
  if (mode === 'review') return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.92)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, overflowY: 'auto' }}>
      <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 20, padding: 24, width: '100%', maxWidth: 520, maxHeight: '95vh', overflowY: 'auto' }}>

        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <div>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 18, fontWeight: 600, color: 'var(--text)', marginBottom: 4 }}>
              {scanned ? '🤖 AI Receipt Scan' : '✏️ Enter Receipt Details'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text3)' }}>
              {scanned ? 'Review and correct the extracted data before saving' : 'Enter details manually or try scanning again'}
            </div>
          </div>
          <button onClick={cancel} style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text2)', padding: '6px 12px', cursor: 'pointer', fontSize: 12, fontFamily: 'var(--font-body)' }}>Cancel</button>
        </div>

        {/* Confidence badge */}
        {scanned && (
          <div style={{ background: confBadge.bg, border: `1px solid ${confBadge.border}`, borderRadius: 8, padding: '8px 14px', fontSize: 12, color: confBadge.color, fontWeight: 600, marginBottom: 18, display: 'flex', alignItems: 'center', gap: 8 }}>
            {confBadge.label}
            {scanned.notes && <span style={{ fontWeight: 400, color: 'var(--text3)', marginLeft: 4 }}>· {scanned.notes}</span>}
          </div>
        )}

        {/* Receipt preview */}
        {previewUrl && (
          <div style={{ marginBottom: 18 }}>
            <img src={previewUrl} alt="receipt" style={{ width: '100%', maxHeight: 200, objectFit: 'contain', borderRadius: 10, background: 'var(--bg2)', padding: 8 }} />
          </div>
        )}

        {/* Error banner */}
        {error && (
          <div style={{ background: 'var(--danger-glow)', border: '1px solid rgba(255,71,87,0.3)', borderRadius: 8, padding: '10px 14px', color: 'var(--danger)', fontSize: 12, marginBottom: 16 }}>
            ⚠️ {error} — please enter the amount manually below.
          </div>
        )}

        {/* Editable fields */}
        <div style={{ display: 'grid', gap: 14 }}>

          {/* Total amount — most important */}
          <div style={{ background: 'rgba(0,229,184,0.06)', border: '1px solid rgba(0,229,184,0.2)', borderRadius: 12, padding: 16 }}>
            <label style={labelStyle}>Total Amount Paid ($) <span style={{ color: 'var(--danger)', fontSize: 11 }}>*</span></label>
            <input
              type="number" step="0.01" placeholder="0.00"
              value={editAmount}
              onChange={e => {
                setEditAmount(e.target.value)
                if (editGSTIncluded && e.target.value) setEditGST((parseFloat(e.target.value) / 11).toFixed(2))
              }}
              style={{ ...inputStyle, fontSize: 22, fontWeight: 700, color: 'var(--accent)', fontFamily: 'var(--font-display)' }}
              autoFocus
            />
          </div>

          {/* GST */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={labelStyle}>GST Amount ($)</label>
              <input
                type="number" step="0.01" placeholder="auto"
                value={editGST}
                onChange={e => setEditGST(e.target.value)}
                style={inputStyle}
              />
            </div>
            <div>
              <label style={labelStyle}>GST Status</label>
              <select value={editGSTIncluded ? 'included' : 'not_included'} onChange={e => {
                const inc = e.target.value === 'included'
                setEditGSTIncluded(inc)
                if (inc && editAmount) setEditGST((parseFloat(editAmount) / 11).toFixed(2))
                else if (!inc) setEditGST('0')
              }} style={{ ...inputStyle, appearance: 'none' }}>
                <option value="included">GST Included (1/11)</option>
                <option value="not_included">No GST (govt fee)</option>
              </select>
            </div>
          </div>

          {/* Date + Merchant */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={labelStyle}>Receipt Date</label>
              <input type="date" value={editDate} onChange={e => setEditDate(e.target.value)} style={inputStyle} />
            </div>
            <div>
              <label style={labelStyle}>Merchant / Store</label>
              <input type="text" placeholder="e.g. 7-Eleven" value={editMerchant} onChange={e => setEditMerchant(e.target.value)} style={inputStyle} />
            </div>
          </div>

          {/* GST summary */}
          {editAmount && (
            <div style={{ background: 'var(--bg2)', borderRadius: 10, padding: '12px 16px', border: '1px solid var(--border)', display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
              {[
                { label: 'Total Paid', val: fmt(parseFloat(editAmount) || 0), color: 'var(--accent)' },
                { label: 'GST Amount', val: fmt(parseFloat(editGST) || 0), color: 'var(--warn)' },
                { label: 'Ex-GST', val: fmt((parseFloat(editAmount) || 0) - (parseFloat(editGST) || 0)), color: 'var(--text2)' },
              ].map(s => (
                <div key={s.label} style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: 9, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '1px', fontWeight: 600, marginBottom: 4 }}>{s.label}</div>
                  <div style={{ fontFamily: 'var(--font-display)', fontSize: 15, fontWeight: 700, color: s.color }}>{s.val}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Action buttons */}
        <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
          <button onClick={cancel} style={{ flex: '0 0 auto', background: 'transparent', border: '1px solid var(--border)', borderRadius: 10, color: 'var(--text3)', padding: '12px 20px', cursor: 'pointer', fontFamily: 'var(--font-body)', fontSize: 13 }}>
            Cancel
          </button>
          <label style={{ flex: '0 0 auto', background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 10, color: 'var(--text2)', padding: '12px 16px', cursor: 'pointer', fontFamily: 'var(--font-body)', fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
            🔄 Rescan
            <input type="file" accept="image/*" onChange={e => handleFile(e.target.files?.[0])} style={{ display: 'none' }} />
          </label>
          <button
            onClick={saveAndApply}
            disabled={uploading || !editAmount}
            style={{ flex: 1, background: 'linear-gradient(135deg, var(--accent), var(--accent2))', color: 'var(--bg)', border: 'none', borderRadius: 10, padding: '12px', fontWeight: 800, fontSize: 14, cursor: uploading || !editAmount ? 'not-allowed' : 'pointer', opacity: uploading || !editAmount ? 0.6 : 1, fontFamily: 'var(--font-body)' }}
          >
            {uploading ? '⏳ Saving…' : `✓ Save — ${editAmount ? fmt(parseFloat(editAmount)) : 'enter amount'}`}
          </button>
        </div>

        <p style={{ fontSize: 11, color: 'var(--text3)', marginTop: 12, textAlign: 'center', lineHeight: 1.5 }}>
          Receipt image saved securely. AI extraction is for convenience — always verify against the original.
        </p>
      </div>
    </div>
  )

  // ── Render: viewing saved receipt ───────────────────────────────────────
  if (mode === 'viewing' && viewUrl) return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <button onClick={() => setMode('viewing')} style={btnStyle('var(--success-glow)', 'var(--success)', 'rgba(46,213,115,0.3)')}>📎 View</button>
        <button onClick={removeReceipt} style={btnStyle('transparent', 'var(--danger)', 'rgba(255,71,87,0.2)')}>✕</button>
      </div>
      <div onClick={() => setMode('idle')} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.88)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
        <div onClick={e => e.stopPropagation()} style={{ background: 'var(--surface)', borderRadius: 16, padding: 20, maxWidth: 600, width: '100%', maxHeight: '90vh', overflowY: 'auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <span style={{ fontWeight: 700, color: 'var(--text)', fontSize: 14 }}>📎 Receipt — {expense.description}</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <a href={viewUrl} target="_blank" rel="noreferrer" style={{ background: 'var(--accent)', color: 'var(--bg)', padding: '6px 14px', borderRadius: 7, fontSize: 12, fontWeight: 700, textDecoration: 'none' }}>Open Full</a>
              <button onClick={() => setMode('idle')} style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 7, color: 'var(--text2)', padding: '6px 12px', cursor: 'pointer', fontSize: 12, fontFamily: 'var(--font-body)' }}>Close</button>
            </div>
          </div>
          <img src={viewUrl} alt="receipt" style={{ width: '100%', borderRadius: 8 }} />
        </div>
      </div>
    </div>
  )

  return null
}

// ── Shared styles ────────────────────────────────────────────────────────
const btnStyle = (bg, color, border) => ({
  background: bg, color, border: `1px solid ${border}`,
  borderRadius: 6, padding: '4px 10px', fontSize: 11,
  cursor: 'pointer', fontFamily: 'var(--font-body)', fontWeight: 600,
  whiteSpace: 'nowrap',
})
const labelStyle = {
  fontSize: 10, color: 'var(--text3)', textTransform: 'uppercase',
  letterSpacing: '1px', fontWeight: 700, marginBottom: 7, display: 'block',
}
const inputStyle = {
  width: '100%', boxSizing: 'border-box',
  background: 'var(--bg2)', border: '1px solid var(--border)',
  borderRadius: 8, color: 'var(--text)', padding: '11px 14px',
  fontSize: 14, outline: 'none', fontFamily: 'var(--font-body)',
  transition: 'border-color 0.15s',
}
