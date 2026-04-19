// ReceiptUpload.jsx — upload & view receipts per expense
import { useState } from 'react'
import { supabase } from '../lib/supabase'

export default function ReceiptUpload({ expense, userId, onUpdate }) {
  const [uploading, setUploading] = useState(false)
  const [viewUrl, setViewUrl]     = useState(null)
  const [error, setError]         = useState('')

  const upload = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    // Max 5MB
    if (file.size > 5 * 1024 * 1024) { setError('File must be under 5MB'); return }
    setError(''); setUploading(true)
    try {
      const ext  = file.name.split('.').pop()
      const path = `${userId}/${expense.id}_${Date.now()}.${ext}`
      const { error: upErr } = await supabase.storage.from('receipts').upload(path, file, { upsert: true })
      if (upErr) throw upErr
      // Save path to expense record
      const { error: dbErr } = await supabase.from('expenses').update({ receipt_path: path }).eq('id', expense.id)
      if (dbErr) throw dbErr
      onUpdate(expense.id, path)
    } catch (err) { setError(err.message) }
    finally { setUploading(false) }
  }

  const view = async () => {
    if (!expense.receipt_path) return
    const { data } = await supabase.storage.from('receipts').createSignedUrl(expense.receipt_path, 60)
    if (data?.signedUrl) setViewUrl(data.signedUrl)
  }

  const remove = async () => {
    if (!expense.receipt_path) return
    await supabase.storage.from('receipts').remove([expense.receipt_path])
    await supabase.from('expenses').update({ receipt_path: null }).eq('id', expense.id)
    onUpdate(expense.id, null)
    setViewUrl(null)
  }

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      {expense.receipt_path ? (
        <>
          <button onClick={view} style={{ background: 'var(--success-glow)', color: 'var(--success)', border: '1px solid rgba(46,213,115,0.3)', borderRadius: 6, padding: '4px 10px', fontSize: 11, cursor: 'pointer', fontFamily: 'var(--font-body)', fontWeight: 600 }}>
            📎 View
          </button>
          <button onClick={remove} style={{ background: 'transparent', color: 'var(--danger)', border: '1px solid rgba(255,71,87,0.2)', borderRadius: 6, padding: '4px 8px', fontSize: 11, cursor: 'pointer', fontFamily: 'var(--font-body)' }}>
            ✕
          </button>
        </>
      ) : (
        <label style={{ background: 'var(--surface2)', color: 'var(--text3)', border: '1px solid var(--border)', borderRadius: 6, padding: '4px 10px', fontSize: 11, cursor: 'pointer', fontWeight: 600, whiteSpace: 'nowrap' }}>
          {uploading ? '⏳' : '📷 Receipt'}
          <input type="file" accept="image/*,.pdf" onChange={upload} style={{ display: 'none' }} />
        </label>
      )}
      {error && <span style={{ fontSize: 10, color: 'var(--danger)' }}>{error}</span>}

      {/* Lightbox */}
      {viewUrl && (
        <div onClick={() => setViewUrl(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--surface)', borderRadius: 16, padding: 20, maxWidth: 600, width: '100%', maxHeight: '90vh', overflow: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <span style={{ fontWeight: 700, color: 'var(--text)', fontSize: 14 }}>📎 Receipt</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <a href={viewUrl} target="_blank" rel="noreferrer" style={{ background: 'var(--accent)', color: 'var(--bg)', padding: '6px 14px', borderRadius: 7, fontSize: 12, fontWeight: 700, textDecoration: 'none' }}>Open Full</a>
                <button onClick={() => setViewUrl(null)} style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 7, color: 'var(--text2)', padding: '6px 12px', cursor: 'pointer', fontSize: 12, fontFamily: 'var(--font-body)' }}>Close</button>
              </div>
            </div>
            {expense.receipt_path?.endsWith('.pdf')
              ? <iframe src={viewUrl} style={{ width: '100%', height: 500, border: 'none', borderRadius: 8 }} title="receipt" />
              : <img src={viewUrl} alt="receipt" style={{ width: '100%', borderRadius: 8 }} />
            }
          </div>
        </div>
      )}
    </div>
  )
}
