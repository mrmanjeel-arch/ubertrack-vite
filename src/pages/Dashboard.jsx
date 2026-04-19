import { useState, useEffect, useMemo, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { Icons } from '../lib/Icons'
import {
  fmt, fmtNum, today, calcTax, calcDeprYear, getEffectiveDeduction,
  QUARTERS, EXPENSE_CATS, PLATFORMS, LICENCE_TYPES,
  CENTS_PER_KM, CENTS_PER_KM_CAP, MEDICARE_LEVY, isIOS, isStandalone
} from '../lib/constants'

const TABS = ['Dashboard','Income','Expenses','Logbook','BAS Report','Tax & CPV','Vehicle']
const TAB_ICONS = {
  Dashboard: Icons.Dashboard, Income: Icons.Income, Expenses: Icons.Expenses,
  Logbook: () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/></svg>,
  'BAS Report': Icons.BAS, 'Tax & CPV': Icons.Tax,
  Vehicle: () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="3" width="15" height="13" rx="2"/><path d="M16 8h4l3 5v3h-7V8z"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>,
}

export default function Dashboard({ user, vehicleProfile, setVehicleProfile, showInstall, onInstall, onDismissInstall }) {
  const [tab, setTab] = useState('Dashboard')
  const [incomes,  setIncomes]  = useState([])
  const [expenses, setExpenses] = useState([])
  const [logbook,  setLogbook]  = useState([])
  const [licences, setLicences] = useState([])
  const [taxSettings, setTaxSettings] = useState({ setaside_pct: 30, payg_quarterly: false, payg_amount: 0 })
  const [loading,  setLoading]  = useState(true)
  const [saving,   setSaving]   = useState(false)
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear())
  const [showIOSHint, setShowIOSHint] = useState(false)

  const isOwner  = vehicleProfile?.vehicle_type === 'owned'
  const isRenter = vehicleProfile?.vehicle_type === 'rented'
  const logbookPct = vehicleProfile?.logbook_business_pct || 0
  const useCentsPerKm = vehicleProfile?.claim_method === 'cents_per_km'

  // Form states
  const [newInc, setNewInc] = useState({ date:today(), amount:'', description:'Uber earnings', platform:'uber' })
  const [newExp, setNewExp] = useState({ date:today(), amount:'', category: isRenter ? 'carRent' : 'fuel', description:'' })
  const [newLog, setNewLog] = useState({ date:today(), start_odo:'', end_odo:'', purpose:'Uber driving', is_business:true })
  const [newLic, setNewLic] = useState({ licence_type:'CPV Driver Accreditation', state: vehicleProfile?.state||'VIC', issue_date:'', expiry_date:'', cost:'' })

  useEffect(() => {
    if (isIOS() && !isStandalone() && !localStorage.getItem('ios-hint')) {
      setShowIOSHint(true); localStorage.setItem('ios-hint','1')
    }
  }, [])

  const inFY = useCallback(d => {
    const date = new Date(d)
    return date >= new Date(`${selectedYear-1}-07-01`) && date <= new Date(`${selectedYear}-06-30`)
  }, [selectedYear])

  useEffect(() => {
    async function load() {
      setLoading(true)
      const [{ data:inc },{ data:exp },{ data:log },{ data:lic },{ data:tax }] = await Promise.all([
        supabase.from('income').select('*').eq('user_id',user.id).order('date',{ascending:false}),
        supabase.from('expenses').select('*').eq('user_id',user.id).order('date',{ascending:false}),
        supabase.from('logbook').select('*').eq('user_id',user.id).order('date',{ascending:false}),
        supabase.from('licences').select('*').eq('user_id',user.id).order('expiry_date',{ascending:true}),
        supabase.from('tax_settings').select('*').eq('user_id',user.id).single(),
      ])
      setIncomes(inc||[]); setExpenses(exp||[]); setLogbook(log||[]); setLicences(lic||[])
      if (tax) setTaxSettings(tax)
      setLoading(false)
    }
    load()
  }, [user.id])

  // ── Derived data ──────────────────────────────────────────────────────────
  const fyInc = useMemo(() => incomes.filter(i => inFY(i.date)),  [incomes,  inFY])
  const fyExp = useMemo(() => expenses.filter(e => inFY(e.date)), [expenses, inFY])
  const fyLog = useMemo(() => logbook.filter(l => inFY(l.date)),  [logbook,  inFY])

  const totalInc  = fyInc.reduce((s,i) => s + Number(i.amount), 0)
  const totalExp  = fyExp.reduce((s,e) => s + Number(e.amount), 0)

  // Logbook calculations
  const totalKm       = fyLog.reduce((s,l) => s + Number(l.km||0), 0)
  const businessKm    = fyLog.filter(l=>l.is_business).reduce((s,l) => s + Number(l.km||0), 0)
  const logbookPctCalc = totalKm > 0 ? (businessKm/totalKm*100) : logbookPct

  // Cents per km claim
  const centsPerKmKm    = Math.min(businessKm, CENTS_PER_KM_CAP)
  const centsPerKmClaim = centsPerKmKm * CENTS_PER_KM

  // Effective deductions
  const totalDeductions = useMemo(() => {
    if (useCentsPerKm) {
      const nonVehicleExp = fyExp.filter(e => !['fuel','servicing','insurance','rego','tyres','cleaning','carDepr'].includes(e.category))
      return nonVehicleExp.reduce((s,e) => s + getEffectiveDeduction(e, logbookPctCalc), 0) + centsPerKmClaim
    }
    return fyExp.reduce((s,e) => s + getEffectiveDeduction(e, logbookPctCalc), 0)
  }, [fyExp, logbookPctCalc, useCentsPerKm, centsPerKmClaim])

  // Car depreciation for owned vehicles
  const annualDepr = useMemo(() => {
    if (!isOwner || !vehicleProfile?.purchase_price || !vehicleProfile?.purchase_date) return 0
    return calcDeprYear(vehicleProfile.purchase_price, vehicleProfile.purchase_date, selectedYear)
  }, [isOwner, vehicleProfile, selectedYear])

  const netProfit = totalInc - totalDeductions
  const tax       = calcTax(Math.max(netProfit, 0))
  const medicare  = Math.max(netProfit, 0) * MEDICARE_LEVY
  const setAside  = totalInc * (taxSettings.setaside_pct / 100)

  // BAS quarters
  const basQ = useMemo(() => QUARTERS.map(q => {
    const qi   = fyInc.filter(i => q.months.includes(new Date(i.date).getMonth()))
    const qe   = fyExp.filter(e => q.months.includes(new Date(e.date).getMonth()))
    const gross   = qi.reduce((s,i) => s+Number(i.amount), 0)
    const gstColl = gross / 11
    const gstCred = qe.filter(e => EXPENSE_CATS.find(c=>c.key===e.category)?.gst).reduce((s,e) => s+Number(e.amount)/11, 0)
    return { ...q, gross, gstColl, gstCred, gstOwed: gstColl-gstCred }
  }), [fyInc, fyExp])

  // Expiring licences
  const expiringLicences = useMemo(() => {
    const in90days = new Date(); in90days.setDate(in90days.getDate()+90)
    return licences.filter(l => l.expiry_date && new Date(l.expiry_date) <= in90days)
  }, [licences])

  // ── Add handlers ──────────────────────────────────────────────────────────
  const addIncome = async () => {
    if (!newInc.amount||!newInc.date) return; setSaving(true)
    const { data,error } = await supabase.from('income').insert([{...newInc,user_id:user.id,amount:Number(newInc.amount)}]).select()
    if (!error&&data) { setIncomes(p=>[data[0],...p]); setNewInc({date:today(),amount:'',description:'Uber earnings',platform:'uber'}) }
    setSaving(false)
  }
  const addExpense = async () => {
    if (!newExp.amount||!newExp.date) return; setSaving(true)
    const { data,error } = await supabase.from('expenses').insert([{...newExp,user_id:user.id,amount:Number(newExp.amount)}]).select()
    if (!error&&data) { setExpenses(p=>[data[0],...p]); setNewExp({date:today(),amount:'',category:isRenter?'carRent':'fuel',description:''}) }
    setSaving(false)
  }
  const addLogEntry = async () => {
    if (!newLog.start_odo||!newLog.end_odo) return; setSaving(true)
    const km = Math.abs(Number(newLog.end_odo) - Number(newLog.start_odo))
    const { data,error } = await supabase.from('logbook').insert([{...newLog,user_id:user.id,km,start_odo:Number(newLog.start_odo),end_odo:Number(newLog.end_odo)}]).select()
    if (!error&&data) {
      setLogbook(p=>[data[0],...p])
      setNewLog({date:today(),start_odo:'',end_odo:'',purpose:'Uber driving',is_business:true})
      // Update logbook pct on profile
      const newBiz = businessKm + (data[0].is_business ? km : 0)
      const newTotal = totalKm + km
      const newPct = newTotal > 0 ? (newBiz/newTotal*100) : 0
      await supabase.from('vehicle_profile').update({logbook_business_pct: newPct}).eq('id', vehicleProfile.id)
      setVehicleProfile(p => ({...p, logbook_business_pct: newPct}))
    }
    setSaving(false)
  }
  const addLicence = async () => {
    if (!newLic.licence_type) return; setSaving(true)
    const { data,error } = await supabase.from('licences').insert([{...newLic,user_id:user.id,cost:Number(newLic.cost)||null}]).select()
    if (!error&&data) { setLicences(p=>[...p,data[0]].sort((a,b)=>a.expiry_date?.localeCompare(b.expiry_date))); setNewLic({licence_type:'CPV Driver Accreditation',state:vehicleProfile?.state||'VIC',issue_date:'',expiry_date:'',cost:''}) }
    setSaving(false)
  }
  const saveTaxSettings = async () => {
    setSaving(true)
    await supabase.from('tax_settings').upsert({...taxSettings, user_id:user.id, updated_at:new Date().toISOString()})
    setSaving(false)
  }
  const delInc = async id => { await supabase.from('income').delete().eq('id',id); setIncomes(p=>p.filter(i=>i.id!==id)) }
  const delExp = async id => { await supabase.from('expenses').delete().eq('id',id); setExpenses(p=>p.filter(e=>e.id!==id)) }
  const delLog = async id => { await supabase.from('logbook').delete().eq('id',id); setLogbook(p=>p.filter(l=>l.id!==id)) }
  const delLic = async id => { await supabase.from('licences').delete().eq('id',id); setLicences(p=>p.filter(l=>l.id!==id)) }

  const visibleCats = EXPENSE_CATS.filter(c => c.types.includes(vehicleProfile?.vehicle_type||'rented'))
  const userName    = user.user_metadata?.full_name?.split(' ')[0] || user.email?.split('@')[0] || 'Driver'

  if (loading) return <div className="loader"><div className="spinner"/><span style={{color:'var(--text3)',fontSize:13}}>Loading your data…</span></div>

  // ── Days until expiry helper ───────────────────────────────────────────
  const daysUntil = d => Math.ceil((new Date(d)-new Date())/(1000*60*60*24))

  return (
    <div style={{minHeight:'100vh',background:'var(--bg)'}}>
      {/* ── Top Nav ── */}
      <nav className="top-nav">
        <div className="top-nav-inner">
          <div className="logo-mark">U</div>
          <span className="logo-text">UberTrack AU</span>
          <div className="tab-bar">
            {TABS.map(t => <button key={t} className={`tab-btn ${tab===t?'active':''}`} onClick={()=>setTab(t)}>{t}</button>)}
          </div>
          <div className="nav-right">
            {expiringLicences.length > 0 && (
              <div title="Licences expiring soon" onClick={()=>setTab('Tax & CPV')}
                style={{background:'var(--danger-glow)',border:'1px solid rgba(255,71,87,0.3)',borderRadius:20,padding:'5px 12px',fontSize:12,color:'var(--danger)',cursor:'pointer',fontWeight:700}}>
                ⚠️ {expiringLicences.length} expiring
              </div>
            )}
            <select className="fy-select" value={selectedYear} onChange={e=>setSelectedYear(Number(e.target.value))}>
              {[2024,2025,2026,2027].map(y=><option key={y} value={y}>FY {y-1}–{y}</option>)}
            </select>
            <div className="user-pill">
              <div className="user-avatar">{userName[0].toUpperCase()}</div>
              <span className="user-name">{userName}</span>
            </div>
            <button className="btn-ghost" style={{padding:'7px 12px',fontSize:12}} onClick={()=>supabase.auth.signOut()}>Sign out</button>
          </div>
        </div>
      </nav>

      <main className="page-content">

        {/* iOS hint */}
        {showIOSHint && tab==='Dashboard' && (
          <div className="ios-install-hint fade-up">
            <div className="hint-icon">📲</div>
            <div className="hint-text">
              <strong>Add to Home Screen</strong>
              <p>In Safari tap <strong>⎋ Share</strong> → <strong>"Add to Home Screen"</strong> to use like a native app.</p>
            </div>
            <button className="btn-ghost" style={{padding:'6px 10px',fontSize:11}} onClick={()=>setShowIOSHint(false)}>Got it</button>
          </div>
        )}

        {/* Licence expiry warnings */}
        {expiringLicences.map(l => (
          <div key={l.id} className="fade-up" style={{background:'var(--danger-glow)',border:'1px solid rgba(255,71,87,0.3)',borderRadius:12,padding:'12px 18px',marginBottom:14,display:'flex',alignItems:'center',gap:12}}>
            <span style={{fontSize:20}}>⚠️</span>
            <div style={{flex:1}}>
              <strong style={{color:'var(--danger)',fontSize:13}}>{l.licence_type}</strong>
              <span style={{color:'var(--text3)',fontSize:12,marginLeft:8}}>expires {l.expiry_date} ({daysUntil(l.expiry_date)} days)</span>
            </div>
            <button className="btn-ghost" style={{fontSize:12,padding:'5px 12px'}} onClick={()=>setTab('Tax & CPV')}>Renew →</button>
          </div>
        ))}

        {/* ══ DASHBOARD ══ */}
        {tab==='Dashboard' && <>
          <div className="metric-grid fade-up">
            {[
              {label:'Total Income (incl. GST)', val:fmt(totalInc),       color:'var(--accent)',   sub:`FY ${selectedYear-1}–${selectedYear}`},
              {label:'Total Deductions',          val:fmt(totalDeductions),color:'var(--warn)',     sub: useCentsPerKm ? `incl. ${fmtNum(centsPerKmKm)}km @ 88¢` : `at ${logbookPctCalc.toFixed(0)}% business use`},
              {label:'Net Profit',                val:fmt(netProfit),      color:netProfit>=0?'var(--success)':'var(--danger)', sub:'Taxable income'},
              {label:'Set Aside for Tax',         val:fmt(setAside),       color:'var(--purple)',   sub:`${taxSettings.setaside_pct}% of income`},
            ].map(m=>(
              <div key={m.label} className="metric-card" style={{'--accent-color':m.color}}>
                <div className="metric-label">{m.label}</div>
                <div className="metric-value">{m.val}</div>
                <div className="metric-sub">{m.sub}</div>
              </div>
            ))}
          </div>

          {/* Vehicle summary */}
          <div className="card fade-up-1">
            <div className="section-title">
              {isOwner ? '🚗 Your Vehicle' : '🔑 Your Rental'} — {vehicleProfile?.make||''} {vehicleProfile?.model||''}
            </div>
            <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(160px,1fr))',gap:12}}>
              {isOwner && <>
                <div style={{background:'var(--bg2)',borderRadius:'var(--radius-sm)',padding:'14px'}}>
                  <div style={{fontSize:10,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',marginBottom:5,fontWeight:600}}>Claim Method</div>
                  <div style={{fontSize:14,fontWeight:700,color:'var(--text)'}}>{useCentsPerKm ? '88¢ / km' : 'Logbook'}</div>
                </div>
                <div style={{background:'var(--bg2)',borderRadius:'var(--radius-sm)',padding:'14px'}}>
                  <div style={{fontSize:10,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',marginBottom:5,fontWeight:600}}>Business Use %</div>
                  <div style={{fontSize:14,fontWeight:700,color:'var(--accent)'}}>{logbookPctCalc.toFixed(1)}%</div>
                </div>
                {useCentsPerKm && <div style={{background:'var(--bg2)',borderRadius:'var(--radius-sm)',padding:'14px'}}>
                  <div style={{fontSize:10,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',marginBottom:5,fontWeight:600}}>Km Claim ({fmtNum(centsPerKmKm)} / 5,000)</div>
                  <div style={{fontSize:14,fontWeight:700,color:'var(--warn)'}}>{fmt(centsPerKmClaim)}</div>
                </div>}
                {annualDepr > 0 && <div style={{background:'var(--bg2)',borderRadius:'var(--radius-sm)',padding:'14px'}}>
                  <div style={{fontSize:10,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',marginBottom:5,fontWeight:600}}>Annual Depreciation</div>
                  <div style={{fontSize:14,fontWeight:700,color:'var(--blue)'}}>{fmt(annualDepr * logbookPctCalc/100)}</div>
                </div>}
              </>}
              {isRenter && <>
                <div style={{background:'var(--bg2)',borderRadius:'var(--radius-sm)',padding:'14px'}}>
                  <div style={{fontSize:10,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',marginBottom:5,fontWeight:600}}>Weekly Rent</div>
                  <div style={{fontSize:14,fontWeight:700,color:'var(--text)'}}>{fmt(vehicleProfile?.weekly_rent||0)}</div>
                </div>
                <div style={{background:'var(--bg2)',borderRadius:'var(--radius-sm)',padding:'14px'}}>
                  <div style={{fontSize:10,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',marginBottom:5,fontWeight:600}}>Annual Rent</div>
                  <div style={{fontSize:14,fontWeight:700,color:'var(--warn)'}}>{fmt((vehicleProfile?.weekly_rent||0)*52)}</div>
                </div>
                <div style={{background:'var(--bg2)',borderRadius:'var(--radius-sm)',padding:'14px'}}>
                  <div style={{fontSize:10,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',marginBottom:5,fontWeight:600}}>GST on Rent (annual)</div>
                  <div style={{fontSize:14,fontWeight:700,color:'var(--accent)'}}>{fmt((vehicleProfile?.weekly_rent||0)*52/11)}</div>
                </div>
                <div style={{background:'var(--bg2)',borderRadius:'var(--radius-sm)',padding:'14px'}}>
                  <div style={{fontSize:10,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',marginBottom:5,fontWeight:600}}>No Logbook Needed</div>
                  <div style={{fontSize:14,fontWeight:700,color:'var(--success)'}}>✓ Direct claim</div>
                </div>
              </>}
            </div>
          </div>

          <div className="card fade-up-2">
            <div className="section-title">BAS Snapshot — FY {selectedYear-1}–{selectedYear}</div>
            <div className="bas-grid">
              {basQ.map(q=>(
                <div key={q.label} className="bas-qcard" style={{'--qcolor':q.gstOwed>=0?'var(--danger)':'var(--success)'}}>
                  <div style={{display:'flex',justifyContent:'space-between',marginBottom:8}}>
                    <span style={{fontFamily:'var(--font-display)',fontWeight:600,color:'var(--text)',fontSize:15}}>{q.label} <span style={{fontSize:11,color:'var(--text3)',fontWeight:400}}>{q.period}</span></span>
                    <span style={{fontSize:10,color:'var(--text3)',fontWeight:600}}>Due {q.due}</span>
                  </div>
                  <div style={{fontSize:10,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',fontWeight:600}}>GST to ATO</div>
                  <div style={{fontFamily:'var(--font-display)',fontSize:20,fontWeight:700,color:q.gstOwed>=0?'var(--danger)':'var(--success)',marginTop:4}}>{fmt(q.gstOwed)}</div>
                  <div style={{fontSize:11,color:'var(--text3)',marginTop:8,paddingTop:8,borderTop:'1px solid var(--border)'}}>Income {fmt(q.gross)}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Platform breakdown */}
          {fyInc.length > 0 && (
            <div className="card fade-up-3">
              <div className="section-title">Income by Platform</div>
              <div className="cat-chips">
                {PLATFORMS.map(p => {
                  const t = fyInc.filter(i=>i.platform===p.key).reduce((s,i)=>s+Number(i.amount),0)
                  return t ? <div key={p.key} className="cat-chip"><div className="cat-label">{p.label}</div><div className="cat-val" style={{color:'var(--accent)'}}>{fmt(t)}</div></div> : null
                })}
              </div>
            </div>
          )}
        </>}

        {/* ══ INCOME ══ */}
        {tab==='Income' && <>
          <div className="card fade-up">
            <div className="section-title">Add Income Entry</div>
            <div className="form-row">
              <input type="date" value={newInc.date} onChange={e=>setNewInc(p=>({...p,date:e.target.value}))} style={{flex:'0 1 150px'}}/>
              <select value={newInc.platform} onChange={e=>setNewInc(p=>({...p,platform:e.target.value}))} style={{flex:'0 1 140px'}}>
                {PLATFORMS.map(p=><option key={p.key} value={p.key}>{p.label}</option>)}
              </select>
              <input type="number" placeholder="Amount incl. GST ($)" value={newInc.amount} onChange={e=>setNewInc(p=>({...p,amount:e.target.value}))} style={{minWidth:160}}/>
              <input placeholder="Description" value={newInc.description} onChange={e=>setNewInc(p=>({...p,description:e.target.value}))}/>
              <button className="btn-primary" onClick={addIncome} disabled={saving}>{saving?'Saving…':'+ Add'}</button>
            </div>
            <p className="hint">💡 Enter total earnings including GST. 1/11 is automatically separated for BAS. Track multiple platforms (Uber, DiDi, Ola etc.)</p>
          </div>
          <div className="card fade-up-1">
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:16,flexWrap:'wrap',gap:10}}>
              <div className="section-title" style={{marginBottom:0}}>Income — FY {selectedYear-1}–{selectedYear}</div>
              <div style={{display:'flex',gap:16}}>
                <div style={{textAlign:'right'}}><div style={{fontSize:10,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',fontWeight:600}}>Total</div><div style={{fontFamily:'var(--font-display)',fontSize:17,fontWeight:600,color:'var(--accent)'}}>{fmt(totalInc)}</div></div>
                <div style={{textAlign:'right'}}><div style={{fontSize:10,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',fontWeight:600}}>GST</div><div style={{fontFamily:'var(--font-display)',fontSize:17,fontWeight:600,color:'var(--warn)'}}>{fmt(totalInc/11)}</div></div>
              </div>
            </div>
            {fyInc.length===0 ? <div className="empty-state"><div className="empty-icon">💰</div><p>No income recorded this financial year</p></div> :
              <div className="table-wrap"><table className="data-table">
                <thead><tr><th>Date</th><th>Platform</th><th>Description</th><th>Amount</th><th>GST (1/11)</th><th></th></tr></thead>
                <tbody>
                  {fyInc.map(i=><tr key={i.id}>
                    <td>{i.date}</td>
                    <td><span className="badge" style={{background:'var(--accent-glow)',color:'var(--accent)',border:'1px solid rgba(0,229,184,0.2)'}}>{PLATFORMS.find(p=>p.key===i.platform)?.label||i.platform}</span></td>
                    <td>{i.description}</td>
                    <td style={{color:'var(--accent)',fontWeight:700,fontFamily:'var(--font-display)'}}>{fmt(Number(i.amount))}</td>
                    <td style={{color:'var(--warn)'}}>{fmt(Number(i.amount)/11)}</td>
                    <td><button className="btn-danger" onClick={()=>delInc(i.id)}>Delete</button></td>
                  </tr>)}
                  <tr className="total-row"><td colSpan={3}>Total</td><td style={{color:'var(--accent)',fontFamily:'var(--font-display)'}}>{fmt(totalInc)}</td><td style={{color:'var(--warn)'}}>{fmt(totalInc/11)}</td><td></td></tr>
                </tbody>
              </table></div>
            }
          </div>
        </>}

        {/* ══ EXPENSES ══ */}
        {tab==='Expenses' && <>
          <div className="card fade-up">
            <div className="section-title">Add Expense</div>
            <div className="form-row">
              <input type="date" value={newExp.date} onChange={e=>setNewExp(p=>({...p,date:e.target.value}))} style={{flex:'0 1 150px'}}/>
              <select value={newExp.category} onChange={e=>setNewExp(p=>({...p,category:e.target.value}))} style={{flex:'0 1 220px'}}>
                {visibleCats.map(c=><option key={c.key} value={c.key}>{c.icon} {c.label}</option>)}
              </select>
              <input type="number" placeholder="Amount ($)" value={newExp.amount} onChange={e=>setNewExp(p=>({...p,amount:e.target.value}))} style={{flex:'0 1 140px'}}/>
              <input placeholder="Description" value={newExp.description} onChange={e=>setNewExp(p=>({...p,description:e.target.value}))}/>
              <button className="btn-primary" onClick={addExpense} disabled={saving}>{saving?'Saving…':'+ Add'}</button>
            </div>
            {isOwner && <div style={{background:'rgba(155,114,255,0.08)',border:'1px solid rgba(155,114,255,0.2)',borderRadius:8,padding:'10px 14px',fontSize:12,color:'#b8a0ff',marginTop:8}}>
              🔖 Logbook business use: <strong>{logbookPctCalc.toFixed(1)}%</strong> — logbook-based expenses will be automatically reduced to this percentage for your tax deduction.
            </div>}
          </div>
          <div className="card fade-up-1">
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:16,flexWrap:'wrap',gap:10}}>
              <div className="section-title" style={{marginBottom:0}}>Expenses — FY {selectedYear-1}–{selectedYear}</div>
              <div style={{display:'flex',gap:16}}>
                <div style={{textAlign:'right'}}><div style={{fontSize:10,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',fontWeight:600}}>Total Paid</div><div style={{fontFamily:'var(--font-display)',fontSize:17,fontWeight:600,color:'var(--warn)'}}>{fmt(totalExp)}</div></div>
                <div style={{textAlign:'right'}}><div style={{fontSize:10,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',fontWeight:600}}>Deductible</div><div style={{fontFamily:'var(--font-display)',fontSize:17,fontWeight:600,color:'var(--success)'}}>{fmt(totalDeductions)}</div></div>
              </div>
            </div>
            {fyExp.length===0 ? <div className="empty-state"><div className="empty-icon">🧾</div><p>No expenses recorded this financial year</p></div> :
              <div className="table-wrap"><table className="data-table">
                <thead><tr><th>Date</th><th>Category</th><th>Description</th><th>Amount</th><th>GST Credit</th><th>Deductible</th><th></th></tr></thead>
                <tbody>
                  {fyExp.map(e=>{
                    const cat = visibleCats.find(c=>c.key===e.category)||EXPENSE_CATS.find(c=>c.key===e.category)
                    const deductible = getEffectiveDeduction(e, logbookPctCalc)
                    return <tr key={e.id}>
                      <td>{e.date}</td>
                      <td><span className="badge" style={{background:'var(--surface2)',color:'var(--text2)',border:'1px solid var(--border)',fontSize:11}}>{cat?.icon} {cat?.label}</span></td>
                      <td style={{color:'var(--text3)'}}>{e.description}</td>
                      <td style={{color:'var(--warn)',fontWeight:700,fontFamily:'var(--font-display)'}}>{fmt(Number(e.amount))}</td>
                      <td style={{color:cat?.gst?'var(--success)':'var(--text3)'}}>{cat?.gst?fmt(Number(e.amount)/11):'—'}</td>
                      <td style={{color:'var(--blue)',fontWeight:600}}>{fmt(deductible)}</td>
                      <td><button className="btn-danger" onClick={()=>delExp(e.id)}>Delete</button></td>
                    </tr>
                  })}
                  <tr className="total-row"><td colSpan={3}>Total</td><td style={{color:'var(--warn)',fontFamily:'var(--font-display)'}}>{fmt(totalExp)}</td><td style={{color:'var(--success)'}}>{fmt(fyExp.filter(e=>EXPENSE_CATS.find(c=>c.key===e.category)?.gst).reduce((s,e)=>s+Number(e.amount)/11,0))}</td><td style={{color:'var(--blue)',fontFamily:'var(--font-display)'}}>{fmt(totalDeductions)}</td><td></td></tr>
                </tbody>
              </table></div>
            }
          </div>
        </>}

        {/* ══ LOGBOOK ══ */}
        {tab==='Logbook' && <>
          {isRenter ? (
            <div className="card fade-up" style={{textAlign:'center',padding:'48px 24px'}}>
              <div style={{fontSize:48,marginBottom:16}}>🎉</div>
              <div className="section-title">No Logbook Needed!</div>
              <p style={{color:'var(--text3)',fontSize:14,lineHeight:1.7,maxWidth:420,margin:'0 auto'}}>
                Since you <strong style={{color:'var(--text)'}}>rent your vehicle</strong>, the ATO does not require a logbook. Your rental payments are 100% directly deductible. Just keep your receipts and record expenses in the Expenses tab.
              </p>
              <div style={{marginTop:24,background:'var(--success-glow)',border:'1px solid rgba(46,213,115,0.3)',borderRadius:10,padding:'14px',display:'inline-block'}}>
                <span style={{color:'var(--success)',fontSize:13,fontWeight:700}}>✓ Saving you hours of record-keeping every year</span>
              </div>
            </div>
          ) : <>
            {/* Logbook summary */}
            <div className="metric-grid fade-up">
              {[
                {label:'Total KM Recorded',   val:`${fmtNum(totalKm)} km`,        color:'var(--text)'},
                {label:'Business KM',         val:`${fmtNum(businessKm)} km`,     color:'var(--accent)'},
                {label:'Business Use %',      val:`${logbookPctCalc.toFixed(1)}%`,color:'var(--purple)'},
                useCentsPerKm
                  ? {label:`Cents/km Claim (${fmtNum(centsPerKmKm)}/5,000km)`, val:fmt(centsPerKmClaim), color:'var(--warn)'}
                  : {label:'Logbook Trips',   val:`${fyLog.length} entries`,      color:'var(--blue)'},
              ].map(m=><div key={m.label} className="metric-card" style={{'--accent-color':m.color}}><div className="metric-label">{m.label}</div><div className="metric-value">{m.val}</div></div>)}
            </div>

            {useCentsPerKm && centsPerKmKm >= CENTS_PER_KM_CAP * 0.9 && (
              <div style={{background:'var(--warn-glow)',border:'1px solid rgba(245,166,35,0.3)',borderRadius:12,padding:'12px 18px',marginBottom:14,fontSize:13,color:'var(--warn)'}}>
                ⚠️ You're approaching the 5,000 km annual cap for cents-per-km method ({fmtNum(centsPerKmKm)} / {fmtNum(CENTS_PER_KM_CAP)} km). Consider switching to logbook method for higher claims.
              </div>
            )}

            <div className="card fade-up-1">
              <div className="section-title">Add Trip Entry</div>
              <div className="form-row">
                <input type="date" value={newLog.date} onChange={e=>setNewLog(p=>({...p,date:e.target.value}))} style={{flex:'0 1 150px'}}/>
                <input type="number" placeholder="Start odometer (km)" value={newLog.start_odo} onChange={e=>setNewLog(p=>({...p,start_odo:e.target.value}))} style={{minWidth:160}}/>
                <input type="number" placeholder="End odometer (km)" value={newLog.end_odo} onChange={e=>setNewLog(p=>({...p,end_odo:e.target.value}))} style={{minWidth:160}}/>
                <input placeholder="Purpose" value={newLog.purpose} onChange={e=>setNewLog(p=>({...p,purpose:e.target.value}))}/>
                <select value={newLog.is_business} onChange={e=>setNewLog(p=>({...p,is_business:e.target.value==='true'}))} style={{flex:'0 1 140px'}}>
                  <option value="true">Business</option>
                  <option value="false">Private</option>
                </select>
                <button className="btn-primary" onClick={addLogEntry} disabled={saving}>{saving?'Saving…':'+ Add Trip'}</button>
              </div>
              {newLog.start_odo && newLog.end_odo && <p className="hint">🛣️ Distance: <strong style={{color:'var(--accent)'}}>{fmtNum(Math.abs(Number(newLog.end_odo)-Number(newLog.start_odo)))} km</strong></p>}
            </div>

            <div className="card fade-up-2">
              <div className="section-title">Trip Log — FY {selectedYear-1}–{selectedYear}</div>
              {fyLog.length===0 ? <div className="empty-state"><div className="empty-icon">🛣️</div><p>No trips logged yet — add your first trip above</p></div> :
                <div className="table-wrap"><table className="data-table">
                  <thead><tr><th>Date</th><th>Start Odo</th><th>End Odo</th><th>KM</th><th>Purpose</th><th>Type</th><th></th></tr></thead>
                  <tbody>
                    {fyLog.map(l=><tr key={l.id}>
                      <td>{l.date}</td>
                      <td style={{color:'var(--text3)'}}>{fmtNum(l.start_odo)}</td>
                      <td style={{color:'var(--text3)'}}>{fmtNum(l.end_odo)}</td>
                      <td style={{color:'var(--accent)',fontWeight:700}}>{fmtNum(l.km)} km</td>
                      <td>{l.purpose}</td>
                      <td><span className="badge" style={{background:l.is_business?'var(--success-glow)':'var(--surface2)',color:l.is_business?'var(--success)':'var(--text3)',border:`1px solid ${l.is_business?'rgba(46,213,115,0.3)':'var(--border)'}`}}>{l.is_business?'Business':'Private'}</span></td>
                      <td><button className="btn-danger" onClick={()=>delLog(l.id)}>Delete</button></td>
                    </tr>)}
                    <tr className="total-row">
                      <td colSpan={3}>Total</td>
                      <td style={{color:'var(--accent)',fontFamily:'var(--font-display)'}}>{fmtNum(totalKm)} km</td>
                      <td colSpan={3} style={{color:'var(--purple)'}}>{logbookPctCalc.toFixed(1)}% business use</td>
                    </tr>
                  </tbody>
                </table></div>
              }
            </div>
          </>}
        </>}

        {/* ══ BAS REPORT ══ */}
        {tab==='BAS Report' && <>
          <div className="fade-up" style={{marginBottom:20}}>
            <div className="section-title">BAS Report — FY {selectedYear-1}–{selectedYear}</div>
            <p style={{fontSize:13,color:'var(--text3)'}}>Australian GST 10% · Quarterly lodgement · Uber drivers must be GST registered</p>
          </div>
          {basQ.map(q=>(
            <div key={q.label} className="bas-detail-card fade-up">
              <div className="bas-detail-header">
                <div><span style={{fontFamily:'var(--font-display)',fontWeight:700,fontSize:16,color:'var(--text)'}}>{q.label} — {q.period}</span><span style={{fontSize:11,color:'var(--text3)',marginLeft:10,fontWeight:600}}>Due {q.due}</span></div>
                <div className="bas-amount-pill" style={{background:q.gstOwed>=0?'var(--danger-glow)':'var(--success-glow)',color:q.gstOwed>=0?'var(--danger)':'var(--success)',border:`1px solid ${q.gstOwed>=0?'rgba(255,71,87,0.3)':'rgba(46,213,115,0.3)'}`}}>
                  {q.gstOwed>=0?`Pay ATO: ${fmt(q.gstOwed)}`:`Refund: ${fmt(Math.abs(q.gstOwed))}`}
                </div>
              </div>
              <div className="bas-values-grid">
                {[
                  {label:'G1 — Total Sales (incl. GST)', val:fmt(q.gross),    color:'var(--accent)'},
                  {label:'1A — GST on Sales (1/11)',      val:fmt(q.gstColl), color:'var(--warn)'},
                  {label:'1B — GST Credits on Purchases', val:fmt(q.gstCred), color:'var(--success)'},
                  {label:'Net GST Payable / Refundable',  val:fmt(q.gstOwed), color:q.gstOwed>=0?'var(--danger)':'var(--success)'},
                ].map(item=><div key={item.label} className="bas-val-box"><div className="bas-val-label">{item.label}</div><div className="bas-val-num" style={{color:item.color}}>{item.val}</div></div>)}
              </div>
            </div>
          ))}
          <div className="warn-box card fade-up-4">
            <div className="section-title" style={{marginBottom:12}}>⚠️ BAS Reminders</div>
            <ul>
              <li>Uber fares include GST — 1/11 of gross earnings must go to the ATO.</li>
              <li><strong>CPV, rego, insurance</strong> — no GST credit (government fees).</li>
              <li>Depreciation (car & phone) — <strong>no GST credit</strong>, income tax deduction only.</li>
              {isOwner && <li>Only the <strong>business-use %</strong> of GST credits can be claimed for logbook expenses.</li>}
              <li>Uber drivers must be GST registered from day one, regardless of income.</li>
            </ul>
          </div>
        </>}

        {/* ══ TAX & CPV ══ */}
        {tab==='Tax & CPV' && <>
          <div className="section-title fade-up">Tax Summary — FY {selectedYear-1}–{selectedYear}</div>
          <div className="metric-grid fade-up">
            {[
              {label:'Gross Income (incl. GST)', val:fmt(totalInc),                  color:'var(--accent)'},
              {label:'GST Collected',            val:fmt(totalInc/11),               color:'var(--warn)'},
              {label:'Income ex-GST',           val:fmt(totalInc-totalInc/11),      color:'var(--blue)'},
              {label:'Total Deductions',         val:fmt(totalDeductions),           color:'var(--warn)'},
              {label:'Taxable Income',          val:fmt(Math.max(netProfit,0)),      color:'var(--success)'},
              {label:'Income Tax',              val:fmt(tax),                        color:'var(--purple)'},
              {label:'Medicare Levy (2%)',       val:fmt(medicare),                  color:'var(--purple)'},
              {label:'Total Tax Owing',         val:fmt(tax+medicare),              color:'var(--danger)'},
            ].map(m=><div key={m.label} className="metric-card" style={{'--accent-color':m.color}}><div className="metric-label">{m.label}</div><div className="metric-value">{m.val}</div></div>)}
          </div>

          {/* Tax set-aside calculator */}
          <div className="card fade-up-1">
            <div className="section-title">💰 Tax Set-Aside Calculator</div>
            <p style={{fontSize:13,color:'var(--text3)',marginBottom:16}}>How much should you set aside from every payment to cover tax at year end?</p>
            <div style={{display:'flex',alignItems:'center',gap:16,flexWrap:'wrap',marginBottom:16}}>
              <div style={{flex:1,minWidth:200}}>
                <label style={{fontSize:11,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',fontWeight:700,marginBottom:8,display:'block'}}>Set-aside percentage</label>
                <input type="range" min="10" max="50" step="1" value={taxSettings.setaside_pct} onChange={e=>setTaxSettings(p=>({...p,setaside_pct:Number(e.target.value)}))} style={{width:'100%',accentColor:'var(--accent)'}}/>
                <div style={{display:'flex',justifyContent:'space-between',fontSize:11,color:'var(--text3)',marginTop:4}}><span>10%</span><strong style={{color:'var(--accent)',fontSize:15}}>{taxSettings.setaside_pct}%</strong><span>50%</span></div>
              </div>
              <div style={{background:'var(--bg2)',borderRadius:'var(--radius)',padding:'16px 24px',textAlign:'center',border:'1px solid var(--border)'}}>
                <div style={{fontSize:11,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',fontWeight:600,marginBottom:4}}>Set aside from every $100</div>
                <div style={{fontFamily:'var(--font-display)',fontSize:28,fontWeight:700,color:'var(--accent)'}}>${taxSettings.setaside_pct}</div>
              </div>
              <div style={{background:'var(--bg2)',borderRadius:'var(--radius)',padding:'16px 24px',textAlign:'center',border:'1px solid var(--border)'}}>
                <div style={{fontSize:11,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',fontWeight:600,marginBottom:4}}>Total set aside so far (FY)</div>
                <div style={{fontFamily:'var(--font-display)',fontSize:28,fontWeight:700,color:'var(--purple)'}}>{fmt(setAside)}</div>
              </div>
            </div>
            <button className="btn-primary" onClick={saveTaxSettings} disabled={saving} style={{padding:'10px 24px'}}>{saving?'Saving…':'Save Setting'}</button>
          </div>

          {/* Tax brackets */}
          <div className="card fade-up-2">
            <div className="section-title">2024–25 Tax Brackets</div>
            <div className="table-wrap"><table className="data-table">
              <thead><tr><th>Income Range</th><th>Rate</th><th>Your Status</th></tr></thead>
              <tbody>
                {[
                  {label:'$0 – $18,200',min:0,max:18200,rateLabel:'0%'},
                  {label:'$18,201 – $45,000',min:18201,max:45000,rateLabel:'19%'},
                  {label:'$45,001 – $120,000',min:45001,max:120000,rateLabel:'32.5%'},
                  {label:'$120,001 – $180,000',min:120001,max:180000,rateLabel:'37%'},
                  {label:'$180,001+',min:180001,max:Infinity,rateLabel:'45%'},
                ].map(b=>{
                  const ni=Math.max(netProfit,0); const active=ni>=b.min&&ni<=b.max
                  return <tr key={b.label} className={active?'bracket-row active':'bracket-row'}>
                    <td style={{fontWeight:active?700:400,color:active?'var(--text)':'var(--text2)'}}>{b.label}</td>
                    <td style={{color:active?'var(--accent)':'var(--text2)',fontWeight:active?700:400}}>{b.rateLabel}</td>
                    <td>{active&&<span className="badge" style={{background:'var(--accent-glow)',color:'var(--accent)',border:'1px solid rgba(0,229,184,0.3)'}}>← You are here</span>}</td>
                  </tr>
                })}
              </tbody>
            </table></div>
          </div>

          {/* CPV / Licences */}
          <div className="card fade-up-3">
            <div className="section-title">🪪 CPV & Driver Licences</div>
            <div className="form-row" style={{marginBottom:16}}>
              <select value={newLic.licence_type} onChange={e=>setNewLic(p=>({...p,licence_type:e.target.value}))} style={{flex:'0 1 260px'}}>
                {LICENCE_TYPES.map(t=><option key={t} value={t}>{t}</option>)}
              </select>
              <select value={newLic.state} onChange={e=>setNewLic(p=>({...p,state:e.target.value}))} style={{flex:'0 1 80px'}}>
                {['VIC','NSW','QLD','WA','SA','TAS','ACT','NT'].map(s=><option key={s} value={s}>{s}</option>)}
              </select>
              <input type="date" placeholder="Issue date" value={newLic.issue_date} onChange={e=>setNewLic(p=>({...p,issue_date:e.target.value}))} style={{flex:'0 1 150px'}}/>
              <input type="date" placeholder="Expiry date" value={newLic.expiry_date} onChange={e=>setNewLic(p=>({...p,expiry_date:e.target.value}))} style={{flex:'0 1 150px'}}/>
              <input type="number" placeholder="Cost ($)" value={newLic.cost} onChange={e=>setNewLic(p=>({...p,cost:e.target.value}))} style={{flex:'0 1 100px'}}/>
              <button className="btn-primary" onClick={addLicence} disabled={saving}>{saving?'Saving…':'+ Add'}</button>
            </div>
            <div style={{background:'rgba(0,229,184,0.06)',border:'1px solid rgba(0,229,184,0.2)',borderRadius:8,padding:'10px 14px',fontSize:12,color:'#80d4c4',marginBottom:16}}>
              ✅ CPV, accreditation, police checks and background checks are <strong>100% tax deductible</strong> with no GST — claim in full in the year paid.
            </div>
            {licences.length===0 ? <div className="empty-state"><div className="empty-icon">🪪</div><p>No licences added yet</p></div> :
              <div className="table-wrap"><table className="data-table">
                <thead><tr><th>Licence Type</th><th>State</th><th>Issued</th><th>Expires</th><th>Cost</th><th>Status</th><th></th></tr></thead>
                <tbody>
                  {licences.map(l=>{
                    const days = l.expiry_date ? daysUntil(l.expiry_date) : null
                    const statusColor = days===null?'var(--text3)':days<30?'var(--danger)':days<90?'var(--warn)':'var(--success)'
                    const statusText = days===null?'No expiry':days<0?'Expired':days<30?`${days}d left`:days<90?`${days}d left`:'Valid'
                    return <tr key={l.id}>
                      <td style={{fontWeight:600,color:'var(--text)'}}>{l.licence_type}</td>
                      <td>{l.state}</td>
                      <td style={{color:'var(--text3)'}}>{l.issue_date||'—'}</td>
                      <td style={{color:'var(--text3)'}}>{l.expiry_date||'—'}</td>
                      <td style={{color:'var(--success)'}}>{l.cost?fmt(Number(l.cost)):'—'}</td>
                      <td><span className="badge" style={{background:statusColor+'22',color:statusColor,border:`1px solid ${statusColor}44`}}>{statusText}</span></td>
                      <td><button className="btn-danger" onClick={()=>delLic(l.id)}>Delete</button></td>
                    </tr>
                  })}
                </tbody>
              </table></div>
            }
          </div>
        </>}

        {/* ══ VEHICLE ══ */}
        {tab==='Vehicle' && <>
          <div className="card fade-up">
            <div className="section-title">🚗 Vehicle Profile</div>
            <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(200px,1fr))',gap:14}}>
              {[
                {label:'Vehicle Type',   val: isOwner?'Owned':'Rented'},
                {label:'Make & Model',   val:`${vehicleProfile?.make||'—'} ${vehicleProfile?.model||''}`},
                {label:'Year',          val: vehicleProfile?.year||'—'},
                {label:'Fuel Type',     val: vehicleProfile?.fuel_type||'—'},
                {label:'State',         val: vehicleProfile?.state||'—'},
                {label:'Claim Method',  val: vehicleProfile?.claim_method==='cents_per_km'?'Cents per km (88¢)':'Logbook method'},
                ...(isRenter?[{label:'Weekly Rent', val:fmt(vehicleProfile?.weekly_rent||0)}]:[]),
                ...(isOwner&&vehicleProfile?.purchase_price?[
                  {label:'Purchase Price', val:fmt(vehicleProfile.purchase_price)},
                  {label:'Purchase Date', val:vehicleProfile.purchase_date||'—'},
                  {label:'Annual Depreciation (business)', val:fmt(annualDepr * logbookPctCalc/100)},
                ]:[]),
              ].map(item=>(
                <div key={item.label} style={{background:'var(--bg2)',borderRadius:'var(--radius-sm)',padding:'14px 16px',border:'1px solid var(--border)'}}>
                  <div style={{fontSize:10,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',fontWeight:600,marginBottom:6}}>{item.label}</div>
                  <div style={{fontSize:15,fontWeight:700,color:'var(--text)'}}>{item.val}</div>
                </div>
              ))}
            </div>
            <button className="btn-ghost" style={{marginTop:16}} onClick={async()=>{await supabase.from('vehicle_profile').delete().eq('id',vehicleProfile.id);setVehicleProfile(null)}}>
              Reset vehicle profile (re-run onboarding)
            </button>
          </div>

          {isOwner && <div className="card fade-up-1">
            <div className="section-title">📉 Depreciation Calculator</div>
            <div style={{background:'var(--bg2)',borderRadius:'var(--radius)',padding:20,border:'1px solid var(--border)'}}>
              {vehicleProfile?.purchase_price ? <>
                <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))',gap:12}}>
                  {[
                    {label:'Purchase price',          val:fmt(vehicleProfile.purchase_price)},
                    {label:'ATO cost base (capped)',  val:fmt(Math.min(vehicleProfile.purchase_price,69674))},
                    {label:'ATO effective life',      val:'8 years (cars)'},
                    {label:'Method',                  val:'Diminishing value'},
                    {label:`FY ${selectedYear-1}–${selectedYear} depreciation`, val:fmt(annualDepr), highlight:true},
                    {label:`At ${logbookPctCalc.toFixed(0)}% business use`, val:fmt(annualDepr*logbookPctCalc/100), highlight:true},
                  ].map(r=><div key={r.label} style={{background:r.highlight?'rgba(0,229,184,0.06)':'var(--surface)',borderRadius:8,padding:'12px 14px',border:`1px solid ${r.highlight?'rgba(0,229,184,0.2)':'var(--border)'}`}}>
                    <div style={{fontSize:10,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',fontWeight:600,marginBottom:4}}>{r.label}</div>
                    <div style={{fontSize:15,fontWeight:700,color:r.highlight?'var(--accent)':'var(--text)'}}>{r.val}</div>
                  </div>)}
                </div>
                {vehicleProfile.purchase_price > 69674 && (
                  <div style={{marginTop:14,background:'var(--warn-glow)',border:'1px solid rgba(245,166,35,0.3)',borderRadius:8,padding:'10px 14px',fontSize:12,color:'var(--warn)'}}>
                    ⚠️ Your purchase price exceeds the ATO luxury car limit of $69,674. Depreciation is calculated on the capped amount only.
                  </div>
                )}
              </> : <p style={{color:'var(--text3)',fontSize:13}}>Add your purchase price in vehicle profile to see depreciation calculations.</p>}
            </div>
          </div>}

          <div className="card fade-up-2">
            <div className="section-title">📋 ATO Rules for Your Setup</div>
            <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(240px,1fr))',gap:12}}>
              {(isRenter ? [
                {icon:'✅',title:'No Logbook Required',body:'Rental payments are 100% direct operating expenses. No business-use percentage needed.'},
                {icon:'✅',title:'Car Rent 100% Deductible',body:`Weekly rent of ${fmt(vehicleProfile?.weekly_rent||0)} is fully deductible. GST credit (1/11) claimable on BAS.`},
                {icon:'✅',title:'Fuel, Tolls, Cleaning',body:'All 100% deductible as direct operating costs. Keep all receipts.'},
                {icon:'🪪',title:'CPV 100% Deductible',body:'Driver accreditation and CPV licence fees are fully deductible — no logbook % applies.'},
                {icon:'📱',title:'Phone — Work % Only',body:'Estimate your Uber work-use % (e.g. 80%) and only claim that portion.'},
                {icon:'❌',title:'No Car Depreciation',body:'Depreciation belongs to the rental company. No luxury car cap applies to you.'},
              ] : [
                {icon:'📋',title:'Logbook Required',body:'Keep 12 consecutive weeks of records. Valid for 5 years unless use changes significantly.'},
                {icon:'📉',title:'Depreciation Cap',body:`Cost base capped at $69,674 (FY 2024-25). Only ${logbookPctCalc.toFixed(0)}% of depreciation is claimable.`},
                {icon:'🛡️',title:'Insurance (No GST)',body:'Government-exempt from GST. Deduct at your business-use %.'},
                {icon:'📋',title:'Rego (No GST)',body:'Government fee, no GST. Deduct at your business-use %.'},
                {icon:'🔧',title:'Servicing & Repairs',body:'GST credit claimable. Deduct at your business-use %.'},
                {icon:'🪪',title:'CPV 100% Deductible',body:'CPV licence and accreditation fees are 100% deductible, no logbook % applies.'},
              ]).map(tip=>(
                <div key={tip.title} style={{background:'var(--bg2)',borderRadius:'var(--radius-sm)',padding:'14px 16px',border:'1px solid var(--border)'}}>
                  <div style={{fontSize:18,marginBottom:8}}>{tip.icon}</div>
                  <div style={{fontSize:13,fontWeight:700,color:'var(--text)',marginBottom:5}}>{tip.title}</div>
                  <div style={{fontSize:12,color:'var(--text3)',lineHeight:1.6}}>{tip.body}</div>
                </div>
              ))}
            </div>
          </div>
        </>}

      </main>

      {/* ── Bottom Nav (mobile) ── */}
      <nav className="bottom-nav">
        {TABS.map(t=>{
          const Icon = TAB_ICONS[t]
          const shortLabel = {Dashboard:'Home',Income:'Income',Expenses:'Expenses',Logbook:'Logbook','BAS Report':'BAS','Tax & CPV':'Tax',Vehicle:'Vehicle'}[t]
          return <button key={t} className={`bottom-nav-item ${tab===t?'active':''}`} onClick={()=>setTab(t)}><Icon />{shortLabel}</button>
        })}
      </nav>

      {/* ── Android Install Banner ── */}
      {showInstall && (
        <div className="install-banner">
          <div className="icon">U</div>
          <div className="text"><strong>Add UberTrack to Home Screen</strong><span>Works like a native app · Access anytime offline</span></div>
          <button className="btn-primary" style={{padding:'9px 16px',fontSize:13}} onClick={onInstall}>Install</button>
          <button className="btn-ghost" style={{padding:'9px 12px',fontSize:12}} onClick={onDismissInstall}>✕</button>
        </div>
      )}
    </div>
  )
}
