// LogbookTab.jsx — Full logbook with Google Maps km estimation hint
import { useState, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { fmt, fmtNum, today, CENTS_PER_KM, CENTS_PER_KM_CAP } from '../lib/constants'

export default function LogbookTab({ user, vehicleProfile, setVehicleProfile, logbook, setLogbook, fyLog, selectedYear }) {
  const isRenter = vehicleProfile?.vehicle_type === 'rented'
  const useCentsPerKm = vehicleProfile?.claim_method === 'cents_per_km'
  const [saving, setSaving] = useState(false)
  const [newLog, setNewLog] = useState({ date: today(), start_odo: '', end_odo: '', purpose: 'Uber driving', is_business: true, notes: '' })
  const [inputMode, setInputMode] = useState('odometer') // 'odometer' | 'manual_km'
  const [manualKm, setManualKm] = useState('')

  const totalKm    = fyLog.reduce((s, l) => s + Number(l.km || 0), 0)
  const businessKm = fyLog.filter(l => l.is_business).reduce((s, l) => s + Number(l.km || 0), 0)
  const privateKm  = totalKm - businessKm
  const logbookPct = totalKm > 0 ? (businessKm / totalKm * 100) : (vehicleProfile?.logbook_business_pct || 0)

  const centsKm    = Math.min(businessKm, CENTS_PER_KM_CAP)
  const centsClaim = centsKm * CENTS_PER_KM

  // 12-week logbook progress
  const uniqueWeeks = useMemo(() => {
    const weeks = new Set()
    fyLog.forEach(l => {
      const d = new Date(l.date)
      const week = `${d.getFullYear()}-W${Math.ceil(d.getDate() / 7)}-${d.getMonth()}`
      weeks.add(week)
    })
    return weeks.size
  }, [fyLog])
  const logbookComplete = uniqueWeeks >= 12

  const addTrip = async () => {
    const km = inputMode === 'odometer'
      ? Math.abs(Number(newLog.end_odo) - Number(newLog.start_odo))
      : Number(manualKm)
    if (!km || km <= 0 || !newLog.date) return
    setSaving(true)
    const payload = {
      user_id: user.id, date: newLog.date, km, purpose: newLog.purpose,
      is_business: newLog.is_business, notes: newLog.notes,
      start_odo: inputMode === 'odometer' ? Number(newLog.start_odo) : null,
      end_odo: inputMode === 'odometer' ? Number(newLog.end_odo) : null,
    }
    const { data, error } = await supabase.from('logbook').insert([payload]).select()
    if (!error && data) {
      setLogbook(p => [data[0], ...p])
      setNewLog({ date: today(), start_odo: '', end_odo: '', purpose: 'Uber driving', is_business: true, notes: '' })
      setManualKm('')
      // Update business pct on profile
      const newBiz   = businessKm + (data[0].is_business ? km : 0)
      const newTotal = totalKm + km
      const newPct   = newTotal > 0 ? (newBiz / newTotal * 100) : 0
      await supabase.from('vehicle_profile').update({ logbook_business_pct: newPct }).eq('id', vehicleProfile.id)
      setVehicleProfile(p => ({ ...p, logbook_business_pct: newPct }))
    }
    setSaving(false)
  }

  const delTrip = async id => {
    await supabase.from('logbook').delete().eq('id', id)
    setLogbook(p => p.filter(l => l.id !== id))
  }

  if (isRenter) return (
    <div className="card fade-up" style={{ textAlign: 'center', padding: '56px 24px' }}>
      <div style={{ fontSize: 56, marginBottom: 16 }}>🎉</div>
      <div className="section-title">No Logbook Required!</div>
      <p style={{ color: 'var(--text3)', fontSize: 14, lineHeight: 1.8, maxWidth: 440, margin: '0 auto 24px' }}>
        Because you <strong style={{ color: 'var(--text)' }}>rent your vehicle</strong>, the ATO does not require a logbook.
        Your rental payments are 100% directly deductible — no business-use percentage calculation needed.
      </p>
      <div style={{ background: 'var(--success-glow)', border: '1px solid rgba(46,213,115,0.3)', borderRadius: 12, padding: '16px 24px', display: 'inline-block' }}>
        <span style={{ color: 'var(--success)', fontSize: 13, fontWeight: 700 }}>✓ Saving you hours of record-keeping every year</span>
      </div>
    </div>
  )

  return (<>
    {/* Summary cards */}
    <div className="metric-grid fade-up">
      {[
        { label: 'Total KM Logged',     val: `${fmtNum(totalKm)} km`,         color: 'var(--text)'    },
        { label: 'Business KM',         val: `${fmtNum(businessKm)} km`,      color: 'var(--accent)'  },
        { label: 'Business Use %',      val: `${logbookPct.toFixed(1)}%`,     color: 'var(--purple)'  },
        useCentsPerKm
          ? { label: `Cents/km Claim (${fmtNum(centsKm)}/5,000km)`, val: fmt(centsClaim), color: 'var(--warn)' }
          : { label: '12-Week Progress', val: `${Math.min(uniqueWeeks, 12)}/12 weeks`, color: logbookComplete ? 'var(--success)' : 'var(--warn)' },
      ].map(m => (
        <div key={m.label} className="metric-card" style={{ '--accent-color': m.color }}>
          <div className="metric-label">{m.label}</div>
          <div className="metric-value">{m.val}</div>
        </div>
      ))}
    </div>

    {/* Logbook completion banner */}
    {!useCentsPerKm && (
      <div className="fade-up" style={{ background: logbookComplete ? 'var(--success-glow)' : 'var(--warn-glow)', border: `1px solid ${logbookComplete ? 'rgba(46,213,115,0.3)' : 'rgba(245,166,35,0.3)'}`, borderRadius: 12, padding: '14px 20px', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 14 }}>
        <span style={{ fontSize: 24 }}>{logbookComplete ? '✅' : '📋'}</span>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, color: logbookComplete ? 'var(--success)' : 'var(--warn)', fontSize: 14, marginBottom: 3 }}>
            {logbookComplete ? 'Logbook Complete! Valid for 5 years.' : `Logbook Progress: ${uniqueWeeks}/12 weeks recorded`}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text3)' }}>
            {logbookComplete
              ? 'Your business-use % is established. Keep recording trips if your usage pattern changes.'
              : `Record ${12 - uniqueWeeks} more week(s) of consecutive trips to complete your ATO-required logbook.`}
          </div>
        </div>
        {!logbookComplete && (
          <div style={{ background: 'rgba(245,166,35,0.15)', borderRadius: 20, padding: '6px 14px', fontWeight: 800, color: 'var(--warn)', fontSize: 13, flexShrink: 0 }}>
            {Math.round((uniqueWeeks / 12) * 100)}%
          </div>
        )}
      </div>
    )}

    {useCentsPerKm && centsKm >= CENTS_PER_KM_CAP * 0.85 && (
      <div className="fade-up" style={{ background: 'var(--danger-glow)', border: '1px solid rgba(255,71,87,0.3)', borderRadius: 12, padding: '12px 18px', marginBottom: 14, fontSize: 13, color: 'var(--danger)' }}>
        ⚠️ You've used <strong>{fmtNum(centsKm)}</strong> of your 5,000km annual cap. Maximum claim: {fmt(CENTS_PER_KM_CAP * CENTS_PER_KM)}.
        Consider switching to the logbook method for higher deductions.
      </div>
    )}

    {/* Add trip */}
    <div className="card fade-up-1">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
        <div className="section-title" style={{ marginBottom: 0 }}>Add Trip Entry</div>
        <div style={{ display: 'flex', gap: 6 }}>
          {['odometer', 'manual_km'].map(m => (
            <button key={m} onClick={() => setInputMode(m)} className={inputMode === m ? 'btn-primary' : 'btn-ghost'} style={{ padding: '6px 14px', fontSize: 12 }}>
              {m === 'odometer' ? '🔢 Odometer' : '✏️ Enter KM'}
            </button>
          ))}
        </div>
      </div>

      <div className="form-row">
        <input type="date" value={newLog.date} onChange={e => setNewLog(p => ({ ...p, date: e.target.value }))} style={{ flex: '0 1 150px' }} />
        {inputMode === 'odometer' ? <>
          <input type="number" placeholder="Start odometer (km)" value={newLog.start_odo} onChange={e => setNewLog(p => ({ ...p, start_odo: e.target.value }))} style={{ minWidth: 170 }} />
          <input type="number" placeholder="End odometer (km)" value={newLog.end_odo} onChange={e => setNewLog(p => ({ ...p, end_odo: e.target.value }))} style={{ minWidth: 170 }} />
        </> : (
          <input type="number" placeholder="Distance (km)" value={manualKm} onChange={e => setManualKm(e.target.value)} style={{ minWidth: 160 }} />
        )}
        <input placeholder="Purpose (e.g. Uber driving)" value={newLog.purpose} onChange={e => setNewLog(p => ({ ...p, purpose: e.target.value }))} />
        <select value={newLog.is_business} onChange={e => setNewLog(p => ({ ...p, is_business: e.target.value === 'true' }))} style={{ flex: '0 1 130px' }}>
          <option value="true">🟢 Business</option>
          <option value="false">⚪ Private</option>
        </select>
        <button className="btn-primary" onClick={addTrip} disabled={saving}>{saving ? 'Saving…' : '+ Add Trip'}</button>
      </div>

      {/* Live km preview */}
      {inputMode === 'odometer' && newLog.start_odo && newLog.end_odo && (
        <div style={{ background: 'var(--accent-glow)', border: '1px solid rgba(0,229,184,0.2)', borderRadius: 8, padding: '10px 14px', fontSize: 13, color: 'var(--accent)', marginTop: 8 }}>
          🛣️ Distance: <strong>{fmtNum(Math.abs(Number(newLog.end_odo) - Number(newLog.start_odo)))} km</strong>
          {useCentsPerKm && newLog.is_business && (
            <span style={{ color: 'var(--warn)', marginLeft: 12 }}>
              Claim: <strong>{fmt(Math.min(businessKm + Math.abs(Number(newLog.end_odo) - Number(newLog.start_odo)), CENTS_PER_KM_CAP) * CENTS_PER_KM - centsClaim)}</strong>
            </span>
          )}
        </div>
      )}

      <p className="hint">💡 Tip: You can also enter km directly without odometer readings. The ATO accepts either method as long as records are consistent.</p>
    </div>

    {/* Trip list */}
    <div className="card fade-up-2">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
        <div className="section-title" style={{ marginBottom: 0 }}>Trip Log — FY {selectedYear - 1}–{selectedYear}</div>
        <div style={{ display: 'flex', gap: 14 }}>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 10, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '1px', fontWeight: 600 }}>Business</div>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 16, fontWeight: 600, color: 'var(--accent)' }}>{fmtNum(businessKm)} km</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 10, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '1px', fontWeight: 600 }}>Private</div>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 16, fontWeight: 600, color: 'var(--text3)' }}>{fmtNum(privateKm)} km</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 10, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '1px', fontWeight: 600 }}>Business %</div>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 16, fontWeight: 600, color: 'var(--purple)' }}>{logbookPct.toFixed(1)}%</div>
          </div>
        </div>
      </div>
      {fyLog.length === 0
        ? <div className="empty-state"><div className="empty-icon">🛣️</div><p>No trips logged yet</p></div>
        : <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Date</th><th>Start Odo</th><th>End Odo</th><th>KM</th><th>Purpose</th><th>Type</th><th></th></tr></thead>
            <tbody>
              {fyLog.map(l => (
                <tr key={l.id}>
                  <td>{l.date}</td>
                  <td style={{ color: 'var(--text3)' }}>{l.start_odo ? fmtNum(l.start_odo) : '—'}</td>
                  <td style={{ color: 'var(--text3)' }}>{l.end_odo ? fmtNum(l.end_odo) : '—'}</td>
                  <td style={{ color: 'var(--accent)', fontWeight: 700 }}>{fmtNum(l.km)} km</td>
                  <td>{l.purpose}</td>
                  <td>
                    <span className="badge" style={{ background: l.is_business ? 'var(--success-glow)' : 'var(--surface2)', color: l.is_business ? 'var(--success)' : 'var(--text3)', border: `1px solid ${l.is_business ? 'rgba(46,213,115,0.3)' : 'var(--border)'}` }}>
                      {l.is_business ? '🟢 Business' : '⚪ Private'}
                    </span>
                  </td>
                  <td><button className="btn-danger" onClick={() => delTrip(l.id)}>Delete</button></td>
                </tr>
              ))}
              <tr className="total-row">
                <td colSpan={3}>Total</td>
                <td style={{ color: 'var(--accent)', fontFamily: 'var(--font-display)' }}>{fmtNum(totalKm)} km</td>
                <td colSpan={3} style={{ color: 'var(--purple)' }}>{logbookPct.toFixed(1)}% business use</td>
              </tr>
            </tbody>
          </table>
        </div>
      }
    </div>
  </>)
}
