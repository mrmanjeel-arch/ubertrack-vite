import { useState, useEffect, useMemo, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { Icons } from '../lib/Icons'
import IncomeTab from '../components/IncomeTab'
import LogbookTab from '../components/LogbookTab'
import BankImport from '../components/BankImport'
import ScanPage from '../components/ScanPage'
import ReceiptScanner from '../components/ReceiptScanner'
import { generatePDF } from '../lib/pdfExport'
import {
  fmt, fmtNum, today, calcTax, calcDeprYear, getEffectiveDeduction, calcIncomeGST,
  QUARTERS, EXPENSE_CATS, PLATFORMS, getPlatform, LICENCE_TYPES,
  CENTS_PER_KM, CENTS_PER_KM_CAP, MEDICARE_LEVY, GST_DIVISOR, isIOS, isStandalone
} from '../lib/constants'

const TABS = ['Dashboard','Income','Expenses','Scan Receipt','Logbook','BAS','Tax & CPV','Import','Vehicle']

const TAB_ICONS = {
  Dashboard: Icons.Dashboard, Income: Icons.Income, Expenses: Icons.Expenses,
  'Scan Receipt': ()=><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>,
  Logbook: ()=><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/></svg>,
  BAS: Icons.BAS, 'Tax & CPV': Icons.Tax,
  Import: ()=><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>,
  Vehicle: ()=><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="3" width="15" height="13" rx="2"/><path d="M16 8h4l3 5v3h-7V8z"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>,
}

export default function Dashboard({ user, vehicleProfile, setVehicleProfile, showInstall, onInstall, onDismissInstall }) {
  const [tab, setTab]       = useState('Dashboard')
  const [incomes, setIncomes]   = useState([])
  const [expenses, setExpenses] = useState([])
  const [logbook, setLogbook]   = useState([])
  const [licences, setLicences] = useState([])
  const [taxSettings, setTaxSettings] = useState({ setaside_pct: 30 })
  const [loading, setLoading]   = useState(true)
  const [saving, setSaving]     = useState(false)
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear())
  const [showIOSHint, setShowIOSHint] = useState(false)
  const [exportingPDF, setExportingPDF] = useState(false)

  const isOwner  = vehicleProfile?.vehicle_type === 'owned'
  const isRenter = vehicleProfile?.vehicle_type === 'rented'
  const useCentsPerKm = vehicleProfile?.claim_method === 'cents_per_km'
  const visibleCats = EXPENSE_CATS.filter(c => c.types.includes(vehicleProfile?.vehicle_type || 'rented'))

  const [newExp, setNewExp] = useState({ date: today(), amount: '', category: isRenter ? 'carRent' : 'fuel', description: '' })
  const [newLic, setNewLic] = useState({ licence_type:'CPV Driver Accreditation', state: vehicleProfile?.state||'VIC', issue_date:'', expiry_date:'', cost:'' })

  useEffect(() => {
    if (isIOS() && !isStandalone() && !localStorage.getItem('ios-hint')) { setShowIOSHint(true); localStorage.setItem('ios-hint','1') }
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

  const fyInc = useMemo(() => incomes.filter(i => inFY(i.date)),  [incomes,  inFY])
  const fyExp = useMemo(() => expenses.filter(e => inFY(e.date)), [expenses, inFY])
  const fyLog = useMemo(() => logbook.filter(l => inFY(l.date)),  [logbook,  inFY])

  // Income totals — use gross_fares for BAS, net_payout for cash flow
  const totalGross  = fyInc.reduce((s,i) => s + Number(i.gross_fares || i.amount || 0), 0)
  const totalGSTOwed = fyInc.reduce((s,i) => s + Number(i.gst_on_fares || (Number(i.gross_fares || i.amount || 0)/GST_DIVISOR)), 0)
  const totalFeeGST  = fyInc.reduce((s,i) => s + Number(i.service_fee_gst || 0), 0)
  const netGSTIncome = totalGSTOwed - totalFeeGST

  // Logbook
  const businessKm  = fyLog.filter(l=>l.is_business).reduce((s,l)=>s+Number(l.km||0),0)
  const totalKm     = fyLog.reduce((s,l)=>s+Number(l.km||0),0)
  const logbookPct  = totalKm > 0 ? (businessKm/totalKm*100) : (vehicleProfile?.logbook_business_pct||0)
  const centsKm     = Math.min(businessKm, CENTS_PER_KM_CAP)
  const centsClaim  = centsKm * CENTS_PER_KM

  const totalDeductions = useMemo(() => {
    if (useCentsPerKm) {
      const nonV = fyExp.filter(e => !['fuel','servicing','insurance','rego','tyres','cleaning','carDepr'].includes(e.category))
      return nonV.reduce((s,e)=>s+getEffectiveDeduction(e,logbookPct),0) + centsClaim
    }
    return fyExp.reduce((s,e)=>s+getEffectiveDeduction(e,logbookPct),0)
  }, [fyExp, logbookPct, useCentsPerKm, centsClaim])

  const annualDepr = useMemo(() => {
    if (!isOwner||!vehicleProfile?.purchase_price||!vehicleProfile?.purchase_date) return 0
    return calcDeprYear(vehicleProfile.purchase_price, vehicleProfile.purchase_date, selectedYear)
  }, [isOwner, vehicleProfile, selectedYear])

  const netProfit  = totalGross - totalDeductions
  const tax        = calcTax(Math.max(netProfit,0))
  const medicare   = Math.max(netProfit,0) * MEDICARE_LEVY
  const setAside   = totalGross * (taxSettings.setaside_pct/100)

  const basQ = useMemo(() => QUARTERS.map(q => {
    const qi    = fyInc.filter(i => q.months.includes(new Date(i.date).getMonth()))
    const qe    = fyExp.filter(e => q.months.includes(new Date(e.date).getMonth()))
    const gross = qi.reduce((s,i)=>s+Number(i.gross_fares||i.amount||0),0)
    const gstC  = qi.reduce((s,i)=>s+Number(i.gst_on_fares||(Number(i.gross_fares||i.amount||0)/GST_DIVISOR)),0)
    const feeGST= qi.reduce((s,i)=>s+Number(i.service_fee_gst||0),0)
    const expGST= qe.filter(e=>EXPENSE_CATS.find(c=>c.key===e.category)?.gst).reduce((s,e)=>s+Number(e.amount)/GST_DIVISOR,0)
    const gstCr = feeGST + expGST  // total input tax credits
    const gstOwed = gstC - gstCr
    return { ...q, gross, gstC, gstCr, feeGST, expGST, gstOwed }
  }), [fyInc, fyExp])

  const expiringLicences = useMemo(() => {
    const in90 = new Date(); in90.setDate(in90.getDate()+90)
    return licences.filter(l => l.expiry_date && new Date(l.expiry_date) <= in90)
  }, [licences])

  // ── Handlers ──────────────────────────────────────────────────────────────
  const addExpense = async () => {
    if (!newExp.amount||!newExp.date) return; setSaving(true)
    const { data,error } = await supabase.from('expenses').insert([{...newExp,user_id:user.id,amount:Number(newExp.amount)}]).select()
    if (!error&&data) { setExpenses(p=>[data[0],...p]); setNewExp({date:today(),amount:'',category:isRenter?'carRent':'fuel',description:''}) }
    setSaving(false)
  }
  const addLicence = async () => {
    if (!newLic.licence_type) return; setSaving(true)
    const { data,error } = await supabase.from('licences').insert([{...newLic,user_id:user.id,cost:Number(newLic.cost)||null}]).select()
    if (!error&&data) { setLicences(p=>[...p,data[0]].sort((a,b)=>(a.expiry_date||'').localeCompare(b.expiry_date||''))) }
    setSaving(false)
  }
  const saveTaxSettings = async () => {
    setSaving(true)
    await supabase.from('tax_settings').upsert({...taxSettings,user_id:user.id,updated_at:new Date().toISOString()})
    setSaving(false)
  }
  const delExp = async id => { await supabase.from('expenses').delete().eq('id',id); setExpenses(p=>p.filter(e=>e.id!==id)) }
  const delLic = async id => { await supabase.from('licences').delete().eq('id',id); setLicences(p=>p.filter(l=>l.id!==id)) }
  const updateReceiptPath = (id, path) => setExpenses(p => p.map(e => e.id===id ? {...e,receipt_path:path} : e))
  const handleScannedExpense = (exp) => { if(exp) setExpenses(p=>[exp,...p]); setTab('Expenses') }
  const reloadAfterImport = async () => {
    const [{ data:inc },{ data:exp }] = await Promise.all([
      supabase.from('income').select('*').eq('user_id',user.id).order('date',{ascending:false}),
      supabase.from('expenses').select('*').eq('user_id',user.id).order('date',{ascending:false}),
    ])
    setIncomes(inc||[]); setExpenses(exp||[])
  }

  const handleExportPDF = async () => {
    setExportingPDF(true)
    try { generatePDF({ user, vehicleProfile, fyInc, fyExp, fyLog, licences, selectedYear, logbookPct, totalDeductions }) }
    catch(e) { console.error(e) }
    setExportingPDF(false)
  }

  const daysUntil = d => Math.ceil((new Date(d)-new Date())/(1000*60*60*24))
  const userName  = user.user_metadata?.full_name?.split(' ')[0] || user.email?.split('@')[0] || 'Driver'

  if (loading) return <div className="loader"><div className="spinner"/><span style={{color:'var(--text3)',fontSize:13}}>Loading your data…</span></div>

  return (
    <div style={{minHeight:'100vh',background:'var(--bg)'}}>
      {/* ── Top Nav ── */}
      <nav className="top-nav">
        <div className="top-nav-inner">
          <div className="logo-mark">U</div>
          <span className="logo-text">UberTrack AU</span>
          <div className="tab-bar">
            {TABS.map(t=><button key={t} className={`tab-btn ${tab===t?'active':''}`} onClick={()=>setTab(t)}>{t}</button>)}
          </div>
          <div className="nav-right">
            {expiringLicences.length > 0 && (
              <div onClick={()=>setTab('Tax & CPV')} style={{background:'var(--danger-glow)',border:'1px solid rgba(255,71,87,0.3)',borderRadius:20,padding:'5px 12px',fontSize:12,color:'var(--danger)',cursor:'pointer',fontWeight:700}}>
                ⚠️ {expiringLicences.length} expiring
              </div>
            )}
            <button className="btn-ghost" style={{padding:'7px 14px',fontSize:12,color:'var(--accent)',borderColor:'rgba(0,229,184,0.3)'}} onClick={handleExportPDF} disabled={exportingPDF}>
              {exportingPDF?'⏳ Generating…':'📄 Export PDF'}
            </button>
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
            <div className="hint-text"><strong>Add to Home Screen</strong><p>In Safari tap <strong>⎋ Share</strong> → <strong>"Add to Home Screen"</strong></p></div>
            <button className="btn-ghost" style={{padding:'6px 10px',fontSize:11}} onClick={()=>setShowIOSHint(false)}>Got it</button>
          </div>
        )}

        {/* Expiry warnings */}
        {expiringLicences.map(l=>(
          <div key={l.id} style={{background:'var(--danger-glow)',border:'1px solid rgba(255,71,87,0.3)',borderRadius:12,padding:'12px 18px',marginBottom:12,display:'flex',alignItems:'center',gap:12}}>
            <span style={{fontSize:20}}>⚠️</span>
            <div style={{flex:1}}><strong style={{color:'var(--danger)',fontSize:13}}>{l.licence_type}</strong><span style={{color:'var(--text3)',fontSize:12,marginLeft:8}}>expires {l.expiry_date} ({daysUntil(l.expiry_date)} days)</span></div>
            <button className="btn-ghost" style={{fontSize:12,padding:'5px 12px'}} onClick={()=>setTab('Tax & CPV')}>Renew →</button>
          </div>
        ))}

        {/* ══ DASHBOARD ══ */}
        {tab==='Dashboard' && <>
          <div className="metric-grid fade-up">
            {[
              {label:'Gross Fares (incl. GST)', val:fmt(totalGross),   color:'var(--accent)',  sub:`BAS reporting figure`},
              {label:'Total Deductions',         val:fmt(totalDeductions), color:'var(--warn)', sub:isOwner?`${logbookPct.toFixed(0)}% business use`:'Direct claim'},
              {label:'Net Profit / Taxable',    val:fmt(netProfit),    color:netProfit>=0?'var(--success)':'var(--danger)', sub:'Gross minus deductions'},
              {label:'Set Aside for Tax',        val:fmt(setAside),     color:'var(--purple)',  sub:`${taxSettings.setaside_pct}% of gross`},
            ].map(m=>(
              <div key={m.label} className="metric-card" style={{'--accent-color':m.color}}>
                <div className="metric-label">{m.label}</div>
                <div className="metric-value">{m.val}</div>
                <div className="metric-sub">{m.sub}</div>
              </div>
            ))}
          </div>

          <div className="card fade-up-1">
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:16,flexWrap:'wrap',gap:10}}>
              <div className="section-title" style={{marginBottom:0}}>BAS Snapshot — FY {selectedYear-1}–{selectedYear}</div>
              <button className="btn-ghost" style={{fontSize:12,padding:'7px 16px',color:'var(--accent)',borderColor:'rgba(0,229,184,0.3)'}} onClick={handleExportPDF} disabled={exportingPDF}>📄 Export PDF</button>
            </div>
            <div className="bas-grid">
              {basQ.map(q=>(
                <div key={q.label} className="bas-qcard" style={{'--qcolor':q.gstOwed>=0?'var(--danger)':'var(--success)'}}>
                  <div style={{display:'flex',justifyContent:'space-between',marginBottom:8}}>
                    <span style={{fontFamily:'var(--font-display)',fontWeight:600,color:'var(--text)',fontSize:15}}>{q.label} <span style={{fontSize:11,color:'var(--text3)',fontWeight:400}}>{q.period}</span></span>
                    <span style={{fontSize:10,color:'var(--text3)',fontWeight:600}}>Due {q.due}</span>
                  </div>
                  <div style={{fontSize:10,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',fontWeight:600}}>Net GST to ATO</div>
                  <div style={{fontFamily:'var(--font-display)',fontSize:20,fontWeight:700,color:q.gstOwed>=0?'var(--danger)':'var(--success)',marginTop:4}}>{fmt(q.gstOwed)}</div>
                  <div style={{fontSize:11,color:'var(--text3)',marginTop:8,paddingTop:8,borderTop:'1px solid var(--border)'}}>Gross: {fmt(q.gross)}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Platform breakdown */}
          {fyInc.length > 0 && (
            <div className="card fade-up-2">
              <div className="section-title">Earnings by Platform</div>
              <div className="cat-chips">
                {PLATFORMS.map(p=>{
                  const rows = fyInc.filter(i=>i.platform===p.key)
                  if(!rows.length) return null
                  const t = rows.reduce((s,i)=>s+Number(i.gross_fares||i.amount||0),0)
                  return <div key={p.key} className="cat-chip"><div className="cat-label">{p.icon} {p.label}</div><div className="cat-val" style={{color:p.color!=='#8892a4'?p.color:'var(--accent)'}}>{fmt(t)}</div><div style={{fontSize:10,color:'var(--text3)',marginTop:2}}>{rows.length} cashouts</div></div>
                })}
              </div>
            </div>
          )}

          {/* Quick actions */}
          <div className="card fade-up-3">
            <div className="section-title">Quick Actions</div>
            <div style={{display:'flex',flexWrap:'wrap',gap:10}}>
              {[
                {icon:'💸',label:'Log Cashout',    action:()=>setTab('Income')},
                {icon:'📄',label:'Scan Statement', action:()=>setTab('Income')},
                {icon:'📷',label:'Scan Receipt',   action:()=>setTab('Scan Receipt')},
                {icon:'🧾',label:'Add Expense',    action:()=>setTab('Expenses')},
                {icon:'🛣️',label:'Log Trip',       action:()=>setTab('Logbook')},
                {icon:'📥',label:'Import Bank CSV',action:()=>setTab('Import')},
                {icon:'📄',label:'Export PDF',     action:handleExportPDF},
              ].map(a=>(
                <button key={a.label} onClick={a.action} style={{background:'var(--bg2)',border:'1px solid var(--border)',borderRadius:'var(--radius-sm)',padding:'12px 18px',cursor:'pointer',display:'flex',alignItems:'center',gap:8,color:'var(--text)',fontFamily:'var(--font-body)',fontSize:13,fontWeight:600,transition:'all 0.15s'}}
                  onMouseOver={e=>e.currentTarget.style.borderColor='var(--border2)'}
                  onMouseOut={e=>e.currentTarget.style.borderColor='var(--border)'}>
                  <span style={{fontSize:18}}>{a.icon}</span>{a.label}
                </button>
              ))}
            </div>
          </div>
        </>}

        {/* ══ INCOME ══ */}
        {tab==='Income' && (
          <IncomeTab user={user} incomes={incomes} setIncomes={setIncomes} fyInc={fyInc} selectedYear={selectedYear} />
        )}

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
            <p className="hint">📷 Or use <strong>"Scan Receipt"</strong> tab to photo a receipt and auto-fill the expense. You can also attach receipts to existing expenses below.</p>
          </div>

          <div className="card fade-up-1">
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:16,flexWrap:'wrap',gap:10}}>
              <div className="section-title" style={{marginBottom:0}}>Expenses — FY {selectedYear-1}–{selectedYear}</div>
              <div style={{display:'flex',gap:14}}>
                <div style={{textAlign:'right'}}><div style={{fontSize:10,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',fontWeight:600}}>Deductible</div><div style={{fontFamily:'var(--font-display)',fontSize:17,fontWeight:600,color:'var(--success)'}}>{fmt(totalDeductions)}</div></div>
                <div style={{textAlign:'right'}}><div style={{fontSize:10,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',fontWeight:600}}>Receipts</div><div style={{fontFamily:'var(--font-display)',fontSize:17,fontWeight:600,color:'var(--blue)'}}>{fyExp.filter(e=>e.receipt_path).length}/{fyExp.length}</div></div>
              </div>
            </div>
            {fyExp.length===0 ? <div className="empty-state"><div className="empty-icon">🧾</div><p>No expenses yet — add above or scan a receipt</p></div> :
              <div className="table-wrap"><table className="data-table">
                <thead><tr><th>Date</th><th>Category</th><th>Description</th><th>Amount</th><th>GST Credit</th><th>Deductible</th><th>Receipt</th><th></th></tr></thead>
                <tbody>
                  {fyExp.map(e=>{
                    const cat = EXPENSE_CATS.find(c=>c.key===e.category)
                    const ded = getEffectiveDeduction(e, logbookPct)
                    return <tr key={e.id}>
                      <td style={{color:'var(--text3)',fontSize:12}}>{e.date}</td>
                      <td><span className="badge" style={{background:'var(--surface2)',color:'var(--text2)',border:'1px solid var(--border)',fontSize:11}}>{cat?.icon} {cat?.label}</span></td>
                      <td style={{color:'var(--text3)'}}>{e.description}</td>
                      <td style={{color:'var(--warn)',fontWeight:700,fontFamily:'var(--font-display)'}}>{fmt(Number(e.amount))}</td>
                      <td style={{color:cat?.gst?'var(--success)':'var(--text3)'}}>{cat?.gst?fmt(Number(e.amount)/GST_DIVISOR):'—'}</td>
                      <td style={{color:'var(--blue)',fontWeight:600}}>{fmt(ded)}</td>
                      <td><ReceiptScanner expense={e} userId={user.id} onUpdate={updateReceiptPath} /></td>
                      <td><button className="btn-danger" onClick={()=>delExp(e.id)}>Delete</button></td>
                    </tr>
                  })}
                  <tr className="total-row">
                    <td colSpan={3}>Total</td>
                    <td style={{color:'var(--warn)',fontFamily:'var(--font-display)'}}>{fmt(fyExp.reduce((s,e)=>s+Number(e.amount),0))}</td>
                    <td style={{color:'var(--success)'}}>{fmt(fyExp.filter(e=>EXPENSE_CATS.find(c=>c.key===e.category)?.gst).reduce((s,e)=>s+Number(e.amount)/GST_DIVISOR,0))}</td>
                    <td style={{color:'var(--blue)',fontFamily:'var(--font-display)'}}>{fmt(totalDeductions)}</td>
                    <td colSpan={2} style={{color:'var(--text3)',fontSize:11}}>{fyExp.filter(e=>e.receipt_path).length} receipts</td>
                  </tr>
                </tbody>
              </table></div>
            }
          </div>
        </>}

        {/* ══ SCAN RECEIPT ══ */}
        {tab==='Scan Receipt' && (
          <ScanPage user={user} vehicleProfile={vehicleProfile} onExpenseAdded={handleScannedExpense} />
        )}

        {/* ══ LOGBOOK ══ */}
        {tab==='Logbook' && (
          <LogbookTab user={user} vehicleProfile={vehicleProfile} setVehicleProfile={setVehicleProfile}
            logbook={logbook} setLogbook={setLogbook} fyLog={fyLog} selectedYear={selectedYear} />
        )}

        {/* ══ BAS ══ */}
        {tab==='BAS' && <>
          <div className="fade-up" style={{marginBottom:20,display:'flex',justifyContent:'space-between',alignItems:'flex-start',flexWrap:'wrap',gap:12}}>
            <div>
              <div className="section-title" style={{marginBottom:4}}>BAS Report — FY {selectedYear-1}–{selectedYear}</div>
              <p style={{fontSize:13,color:'var(--text3)'}}>GST 10% · Quarterly · Includes platform fee credits</p>
            </div>
            <button className="btn-ghost" style={{color:'var(--accent)',borderColor:'rgba(0,229,184,0.3)',fontSize:13}} onClick={handleExportPDF} disabled={exportingPDF}>📄 Export PDF</button>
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
                  {label:'G1 — Gross Fares (incl. GST)', val:fmt(q.gross),   color:'var(--accent)'},
                  {label:'1A — GST on Gross Fares',      val:fmt(q.gstC),    color:'var(--danger)'},
                  {label:'1B — GST Credits (fee + expenses)', val:fmt(q.gstCr), color:'var(--success)'},
                  {label:'Net GST Payable to ATO',       val:fmt(q.gstOwed), color:q.gstOwed>=0?'var(--danger)':'var(--success)'},
                ].map(item=><div key={item.label} className="bas-val-box"><div className="bas-val-label">{item.label}</div><div className="bas-val-num" style={{color:item.color}}>{item.val}</div></div>)}
              </div>
              <div style={{marginTop:10,fontSize:11,color:'var(--text3)',display:'flex',gap:16,flexWrap:'wrap'}}>
                <span>Platform fee GST credits: {fmt(q.feeGST)}</span>
                <span>Expense GST credits: {fmt(q.expGST)}</span>
              </div>
            </div>
          ))}
          <div className="warn-box card fade-up-4">
            <div className="section-title" style={{marginBottom:12}}>⚠️ BAS Reminders</div>
            <ul>
              <li>Report <strong>gross fares</strong> (what passengers paid) — not just your bank deposit.</li>
              <li>Platform service fees are GST-inclusive → claim as <strong>1B input tax credits</strong>.</li>
              <li>Expense GST credits (fuel, cleaning etc.) also go in 1B.</li>
              <li>CPV, rego, insurance — no GST credit (government fees).</li>
              <li>Uber drivers must be GST registered from day one.</li>
            </ul>
          </div>
        </>}

        {/* ══ TAX & CPV ══ */}
        {tab==='Tax & CPV' && <>
          <div className="section-title fade-up">Tax Summary — FY {selectedYear-1}–{selectedYear}</div>
          <div className="metric-grid fade-up">
            {[
              {label:'Gross Fares (incl. GST)', val:fmt(totalGross),              color:'var(--accent)'},
              {label:'GST on Fares (1A)',        val:fmt(totalGSTOwed),            color:'var(--danger)'},
              {label:'Platform Fee Credits',     val:fmt(totalFeeGST),             color:'var(--success)'},
              {label:'Net GST to ATO',          val:fmt(netGSTIncome),            color:'var(--purple)'},
              {label:'Total Deductions',         val:fmt(totalDeductions),         color:'var(--warn)'},
              {label:'Taxable Income',          val:fmt(Math.max(netProfit,0)),   color:'var(--success)'},
              {label:'Income Tax',              val:fmt(tax),                     color:'var(--purple)'},
              {label:'Total Tax + Medicare',    val:fmt(tax+medicare),            color:'var(--danger)'},
            ].map(m=><div key={m.label} className="metric-card" style={{'--accent-color':m.color}}><div className="metric-label">{m.label}</div><div className="metric-value">{m.val}</div></div>)}
          </div>

          {/* Set-aside */}
          <div className="card fade-up-1">
            <div className="section-title">💰 Tax Set-Aside Calculator</div>
            <div style={{display:'flex',alignItems:'center',gap:16,flexWrap:'wrap',marginBottom:16}}>
              <div style={{flex:1,minWidth:200}}>
                <label style={{fontSize:11,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',fontWeight:700,marginBottom:8,display:'block'}}>Set-aside %</label>
                <input type="range" min="10" max="50" step="1" value={taxSettings.setaside_pct} onChange={e=>setTaxSettings(p=>({...p,setaside_pct:Number(e.target.value)}))} style={{width:'100%',accentColor:'var(--accent)'}}/>
                <div style={{display:'flex',justifyContent:'space-between',fontSize:11,color:'var(--text3)',marginTop:4}}><span>10%</span><strong style={{color:'var(--accent)',fontSize:16}}>{taxSettings.setaside_pct}%</strong><span>50%</span></div>
              </div>
              <div style={{background:'var(--bg2)',borderRadius:'var(--radius)',padding:'16px 24px',textAlign:'center',border:'1px solid var(--border)'}}>
                <div style={{fontSize:11,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',fontWeight:600,marginBottom:4}}>Set aside so far (FY)</div>
                <div style={{fontFamily:'var(--font-display)',fontSize:26,fontWeight:700,color:'var(--purple)'}}>{fmt(setAside)}</div>
              </div>
              <div style={{background:'var(--bg2)',borderRadius:'var(--radius)',padding:'16px 24px',textAlign:'center',border:`1px solid ${setAside>=tax+medicare?'rgba(46,213,115,0.3)':'rgba(255,71,87,0.3)'}`}}>
                <div style={{fontSize:11,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',fontWeight:600,marginBottom:4}}>vs Est. tax owing</div>
                <div style={{fontFamily:'var(--font-display)',fontSize:26,fontWeight:700,color:setAside>=tax+medicare?'var(--success)':'var(--danger)'}}>
                  {setAside>=tax+medicare?'+':''}{fmt(setAside-(tax+medicare))}
                </div>
              </div>
            </div>
            <button className="btn-primary" onClick={saveTaxSettings} disabled={saving} style={{padding:'10px 24px'}}>{saving?'Saving…':'Save Setting'}</button>
          </div>

          {/* CPV */}
          <div className="card fade-up-2">
            <div className="section-title">🪪 CPV & Driver Licences</div>
            <div className="form-row" style={{marginBottom:12}}>
              <select value={newLic.licence_type} onChange={e=>setNewLic(p=>({...p,licence_type:e.target.value}))} style={{flex:'0 1 240px'}}>
                {LICENCE_TYPES.map(t=><option key={t} value={t}>{t}</option>)}
              </select>
              <select value={newLic.state} onChange={e=>setNewLic(p=>({...p,state:e.target.value}))} style={{flex:'0 1 80px'}}>
                {['VIC','NSW','QLD','WA','SA','TAS','ACT','NT'].map(s=><option key={s} value={s}>{s}</option>)}
              </select>
              <input type="date" value={newLic.issue_date} onChange={e=>setNewLic(p=>({...p,issue_date:e.target.value}))} style={{flex:'0 1 150px'}}/>
              <input type="date" value={newLic.expiry_date} onChange={e=>setNewLic(p=>({...p,expiry_date:e.target.value}))} style={{flex:'0 1 150px'}}/>
              <input type="number" placeholder="Cost ($)" value={newLic.cost} onChange={e=>setNewLic(p=>({...p,cost:e.target.value}))} style={{flex:'0 1 100px'}}/>
              <button className="btn-primary" onClick={addLicence} disabled={saving}>{saving?'Saving…':'+ Add'}</button>
            </div>
            {licences.length===0 ? <div className="empty-state"><div className="empty-icon">🪪</div><p>No licences added yet</p></div> :
              <div className="table-wrap"><table className="data-table">
                <thead><tr><th>Licence</th><th>State</th><th>Issued</th><th>Expires</th><th>Cost</th><th>Status</th><th></th></tr></thead>
                <tbody>
                  {licences.map(l=>{
                    const days=l.expiry_date?daysUntil(l.expiry_date):null
                    const sc=days===null?'var(--text3)':days<30?'var(--danger)':days<90?'var(--warn)':'var(--success)'
                    const st=days===null?'No expiry':days<0?'Expired':`${days}d left`
                    return <tr key={l.id}>
                      <td style={{fontWeight:600,color:'var(--text)'}}>{l.licence_type}</td>
                      <td>{l.state}</td>
                      <td style={{color:'var(--text3)'}}>{l.issue_date||'—'}</td>
                      <td style={{color:'var(--text3)'}}>{l.expiry_date||'—'}</td>
                      <td style={{color:'var(--success)'}}>{l.cost?fmt(Number(l.cost)):'—'}</td>
                      <td><span className="badge" style={{background:sc+'22',color:sc,border:`1px solid ${sc}44`}}>{st}</span></td>
                      <td><button className="btn-danger" onClick={()=>delLic(l.id)}>Delete</button></td>
                    </tr>
                  })}
                </tbody>
              </table></div>
            }
          </div>
        </>}

        {/* ══ IMPORT ══ */}
        {tab==='Import' && <>
          <div className="fade-up" style={{marginBottom:20}}>
            <div className="section-title">📥 Bank CSV Import</div>
            <p style={{fontSize:13,color:'var(--text3)'}}>Auto-import income and expenses from your bank statement.</p>
          </div>
          <BankImport user={user} onImportDone={reloadAfterImport} />
        </>}

        {/* ══ VEHICLE ══ */}
        {tab==='Vehicle' && <>
          <div className="card fade-up">
            <div className="section-title">🚗 Vehicle Profile</div>
            <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(200px,1fr))',gap:12}}>
              {[
                {label:'Vehicle Type',   val:isOwner?'Owned':'Rented'},
                {label:'Make & Model',   val:`${vehicleProfile?.make||'—'} ${vehicleProfile?.model||''}`},
                {label:'Year',           val:vehicleProfile?.year||'—'},
                {label:'Fuel Type',      val:vehicleProfile?.fuel_type||'—'},
                {label:'State',          val:vehicleProfile?.state||'—'},
                {label:'Claim Method',   val:vehicleProfile?.claim_method==='cents_per_km'?'Cents per km (88¢)':isRenter?'Direct claim':'Logbook method'},
                ...(isRenter?[{label:'Weekly Rent',val:fmt(vehicleProfile?.weekly_rent||0)},{label:'Annual Rent',val:fmt((vehicleProfile?.weekly_rent||0)*52)}]:[]),
                ...(isOwner&&vehicleProfile?.purchase_price?[{label:'Purchase Price',val:fmt(vehicleProfile.purchase_price)},{label:'Annual Depr (business)',val:fmt(annualDepr*logbookPct/100)}]:[]),
              ].map(item=>(
                <div key={item.label} style={{background:'var(--bg2)',borderRadius:'var(--radius-sm)',padding:'14px 16px',border:'1px solid var(--border)'}}>
                  <div style={{fontSize:10,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'1px',fontWeight:600,marginBottom:6}}>{item.label}</div>
                  <div style={{fontSize:15,fontWeight:700,color:'var(--text)'}}>{item.val}</div>
                </div>
              ))}
            </div>
            <button className="btn-ghost" style={{marginTop:16}} onClick={async()=>{ await supabase.from('vehicle_profile').delete().eq('id',vehicleProfile.id); setVehicleProfile(null) }}>
              Reset vehicle profile
            </button>
          </div>
        </>}

      </main>

      {/* ── Bottom Nav (mobile) ── */}
      <nav className="bottom-nav">
        {TABS.map(t=>{
          const Icon = TAB_ICONS[t]
          const short = {Dashboard:'Home',Income:'Income',Expenses:'Expenses','Scan Receipt':'Scan',Logbook:'Logbook',BAS:'BAS','Tax & CPV':'Tax',Import:'Import',Vehicle:'Vehicle'}[t]
          return <button key={t} className={`bottom-nav-item ${tab===t?'active':''}`} onClick={()=>setTab(t)}><Icon/>{short}</button>
        })}
      </nav>

      {showInstall && (
        <div className="install-banner">
          <div className="icon">U</div>
          <div className="text"><strong>Add UberTrack to Home Screen</strong><span>Works offline · Access anytime</span></div>
          <button className="btn-primary" style={{padding:'9px 16px',fontSize:13}} onClick={onInstall}>Install</button>
          <button className="btn-ghost" style={{padding:'9px 12px',fontSize:12}} onClick={onDismissInstall}>✕</button>
        </div>
      )}
    </div>
  )
}
