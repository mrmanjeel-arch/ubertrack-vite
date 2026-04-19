import { useState, useEffect, useMemo, useCallback } from 'react'
import { supabase } from '../lib/supabase'

const C = { bg:'#0a0c10', surface:'#111318', border:'#1a2030', accent:'#00d4aa', accent2:'#00a884', warn:'#f0a500', danger:'#f04747', success:'#4ade80', purple:'#a78bfa', text:'#e8e4dc', muted:'#8892a4', dim:'#445566' }

const QUARTERS = [
  { label:'Q1', months:[6,7,8],   period:'Jul – Sep' },
  { label:'Q2', months:[9,10,11], period:'Oct – Dec' },
  { label:'Q3', months:[0,1,2],   period:'Jan – Mar' },
  { label:'Q4', months:[3,4,5],   period:'Apr – Jun' },
]
const TAX_BRACKETS = [
  { min:0,      max:18200,    base:0,     rate:0     },
  { min:18201,  max:45000,    base:0,     rate:0.19  },
  { min:45001,  max:120000,   base:5092,  rate:0.325 },
  { min:120001, max:180000,   base:29467, rate:0.37  },
  { min:180001, max:Infinity, base:51667, rate:0.45  },
]
const CATS = [
  { key:'fuel',        label:'Fuel',                                          gst:true  },
  { key:'phone',       label:'Phone / Data',                                  gst:true  },
  { key:'carRent',     label:'Car Rent / Lease',                              gst:true  },
  { key:'tolls',       label:'Tolls',                                         gst:true  },
  { key:'cleaning',    label:'Cleaning',                                      gst:true  },
  { key:'depreciation',label:'Car Depreciation',                              gst:false },
  { key:'phoneDep',    label:'Phone Depreciation',                            gst:false },
  { key:'accessories', label:'Accessories (fragrance, holder, cables, dashcam…)', gst:true },
  { key:'other',       label:'Other',                                         gst:true  },
]
const TABS = ['Dashboard','Income','Expenses','BAS Report','Tax Summary']
const calcTax = n => { if(n<=0)return 0; const b=TAX_BRACKETS.find(b=>n>=b.min&&n<=b.max); return b?b.base+(n-(b.min-1))*b.rate:0 }
const fmt = n => new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD',minimumFractionDigits:2}).format(n||0)

const S = {
  app:{ minHeight:'100vh', background:C.bg, color:C.text, fontFamily:"'Syne',sans-serif", paddingBottom:60 },
  header:{ background:'#0d1017', borderBottom:`1px solid ${C.border}`, padding:'18px 20px 0', position:'sticky', top:0, zIndex:100 },
  headerTop:{ display:'flex', alignItems:'center', gap:10, marginBottom:14, flexWrap:'wrap' },
  logoWrap:{ display:'flex', alignItems:'center', gap:10 },
  logoIcon:{ width:36, height:36, background:`linear-gradient(135deg,${C.accent},${C.accent2})`, borderRadius:9, display:'flex', alignItems:'center', justifyContent:'center', fontSize:17, fontWeight:900, color:C.bg },
  logoText:{ fontSize:17, fontWeight:800, color:'#fff', letterSpacing:'-0.5px' },
  tabs:{ display:'flex', gap:2, overflowX:'auto', paddingBottom:0 },
  tab:a=>({ padding:'9px 16px', borderRadius:'7px 7px 0 0', border:'none', cursor:'pointer', fontSize:12, fontWeight:600, whiteSpace:'nowrap', background:a?C.accent:'transparent', color:a?C.bg:C.muted, fontFamily:"'Syne',sans-serif" }),
  content:{ padding:'24px 16px', maxWidth:960, margin:'0 auto' },
  card:{ background:C.surface, border:`1px solid ${C.border}`, borderRadius:16, padding:20, marginBottom:16 },
  title:{ fontSize:16, fontWeight:800, color:'#fff', marginBottom:14, letterSpacing:'-0.3px' },
  grid:{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))', gap:12, marginBottom:20 },
  metric:c=>({ background:C.surface, border:`1px solid ${c}30`, borderRadius:12, padding:'16px 18px', borderLeft:`3px solid ${c}` }),
  mLabel:{ fontSize:10, color:C.muted, textTransform:'uppercase', letterSpacing:1.2, marginBottom:5 },
  mVal:c=>({ fontSize:22, fontWeight:800, color:c }),
  row:{ display:'flex', gap:8, marginBottom:10, flexWrap:'wrap' },
  input:{ flex:1, minWidth:100, background:C.bg, border:`1px solid ${C.border}`, borderRadius:8, color:C.text, padding:'10px 12px', fontSize:13, outline:'none', fontFamily:"'Syne',sans-serif" },
  select:{ flex:1, minWidth:140, background:C.bg, border:`1px solid ${C.border}`, borderRadius:8, color:C.text, padding:'10px 12px', fontSize:13, outline:'none', fontFamily:"'Syne',sans-serif" },
  btnP:{ background:`linear-gradient(135deg,${C.accent},${C.accent2})`, color:C.bg, border:'none', borderRadius:8, padding:'10px 18px', fontWeight:800, fontSize:13, cursor:'pointer', fontFamily:"'Syne',sans-serif", whiteSpace:'nowrap' },
  btnD:{ background:'transparent', color:C.danger, border:`1px solid ${C.danger}30`, borderRadius:6, padding:'4px 9px', fontSize:11, cursor:'pointer', fontFamily:"'Syne',sans-serif" },
  table:{ width:'100%', borderCollapse:'collapse', fontSize:13 },
  th:{ textAlign:'left', padding:'9px 10px', color:C.muted, fontSize:10, textTransform:'uppercase', letterSpacing:1.2, borderBottom:`1px solid ${C.border}` },
  td:{ padding:'9px 10px', borderBottom:'1px solid #0d0f14', color:'#c8c4bc', verticalAlign:'middle' },
  fyRow:{ display:'flex', alignItems:'center', gap:8, marginLeft:'auto', flexWrap:'wrap' },
  fySelect:{ background:C.bg, border:`1px solid ${C.border}`, borderRadius:8, color:C.text, padding:'6px 10px', fontSize:12, cursor:'pointer', fontFamily:"'Syne',sans-serif" },
  signOut:{ background:'transparent', border:`1px solid ${C.border}`, borderRadius:8, color:C.muted, padding:'6px 12px', fontSize:12, cursor:'pointer', fontFamily:"'Syne',sans-serif" },
  empty:{ textAlign:'center', padding:'40px 0', color:C.dim, fontSize:14 },
  hint:{ fontSize:12, color:C.dim, marginTop:8, lineHeight:1.6 },
}

export default function Dashboard({ user }) {
  const [tab, setTab] = useState('Dashboard')
  const [incomes, setIncomes] = useState([])
  const [expenses, setExpenses] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear())
  const [newInc, setNewInc] = useState({ date:new Date().toISOString().slice(0,10), amount:'', description:'Uber earnings' })
  const [newExp, setNewExp] = useState({ date:new Date().toISOString().slice(0,10), amount:'', category:'fuel', description:'' })

  const inFY = useCallback(d => {
    const date = new Date(d)
    return date >= new Date(`${selectedYear-1}-07-01`) && date <= new Date(`${selectedYear}-06-30`)
  }, [selectedYear])

  useEffect(() => {
    async function load() {
      setLoading(true)
      const [{ data:inc },{ data:exp }] = await Promise.all([
        supabase.from('income').select('*').eq('user_id',user.id).order('date',{ascending:false}),
        supabase.from('expenses').select('*').eq('user_id',user.id).order('date',{ascending:false}),
      ])
      setIncomes(inc||[]); setExpenses(exp||[]); setLoading(false)
    }
    load()
  }, [user.id])

  const fyInc = useMemo(()=>incomes.filter(i=>inFY(i.date)),[incomes,inFY])
  const fyExp = useMemo(()=>expenses.filter(e=>inFY(e.date)),[expenses,inFY])
  const totalInc = fyInc.reduce((s,i)=>s+Number(i.amount),0)
  const totalExp = fyExp.reduce((s,e)=>s+Number(e.amount),0)
  const netProfit = totalInc - totalExp
  const tax = calcTax(Math.max(netProfit,0))
  const medicare = Math.max(netProfit,0)*0.02

  const basQ = useMemo(()=>QUARTERS.map(q=>{
    const qi = fyInc.filter(i=>q.months.includes(new Date(i.date).getMonth()))
    const qe = fyExp.filter(e=>q.months.includes(new Date(e.date).getMonth()))
    const gross = qi.reduce((s,i)=>s+Number(i.amount),0)
    const gstC = gross/11
    const gstCr = qe.filter(e=>CATS.find(c=>c.key===e.category)?.gst).reduce((s,e)=>s+Number(e.amount)/11,0)
    return {...q,gross,gstC,gstCr,gstOwed:gstC-gstCr,totalExp:qe.reduce((s,e)=>s+Number(e.amount),0)}
  }),[fyInc,fyExp])

  const addIncome = async()=>{
    if(!newInc.amount||!newInc.date)return; setSaving(true)
    const{data,error}=await supabase.from('income').insert([{...newInc,user_id:user.id,amount:Number(newInc.amount)}]).select()
    if(!error&&data){setIncomes(p=>[data[0],...p]);setNewInc({date:new Date().toISOString().slice(0,10),amount:'',description:'Uber earnings'})}
    setSaving(false)
  }
  const addExpense = async()=>{
    if(!newExp.amount||!newExp.date)return; setSaving(true)
    const{data,error}=await supabase.from('expenses').insert([{...newExp,user_id:user.id,amount:Number(newExp.amount)}]).select()
    if(!error&&data){setExpenses(p=>[data[0],...p]);setNewExp({date:new Date().toISOString().slice(0,10),amount:'',category:'fuel',description:''})}
    setSaving(false)
  }
  const delInc = async id=>{await supabase.from('income').delete().eq('id',id);setIncomes(p=>p.filter(i=>i.id!==id))}
  const delExp = async id=>{await supabase.from('expenses').delete().eq('id',id);setExpenses(p=>p.filter(e=>e.id!==id))}

  const userName = user.user_metadata?.full_name?.split(' ')[0]||user.email?.split('@')[0]

  if(loading) return <div style={{minHeight:'100vh',background:C.bg,display:'flex',alignItems:'center',justifyContent:'center',color:C.muted,fontFamily:'sans-serif'}}>Loading your data…</div>

  return (
    <div style={S.app}>
      <link href="https://fonts.googleapis.com/css2?family=Syne:wght@400;600;700;800&display=swap" rel="stylesheet"/>
      <div style={S.header}>
        <div style={S.headerTop}>
          <div style={S.logoWrap}>
            <div style={S.logoIcon}>U</div>
            <div style={S.logoText}>UberTrack AU</div>
          </div>
          <div style={S.fyRow}>
            <span style={{fontSize:12,color:C.muted}}>Hi {userName}</span>
            <select style={S.fySelect} value={selectedYear} onChange={e=>setSelectedYear(Number(e.target.value))}>
              {[2024,2025,2026,2027].map(y=><option key={y} value={y}>FY {y-1}–{y}</option>)}
            </select>
            <button style={S.signOut} onClick={()=>supabase.auth.signOut()}>Sign out</button>
          </div>
        </div>
        <div style={S.tabs}>{TABS.map(t=><button key={t} style={S.tab(tab===t)} onClick={()=>setTab(t)}>{t}</button>)}</div>
      </div>

      <div style={S.content}>

        {/* DASHBOARD */}
        {tab==='Dashboard'&&<>
          <div style={S.grid}>
            {[
              {label:'Total Income (incl. GST)',val:fmt(totalInc),   color:C.accent},
              {label:'Total Expenses',          val:fmt(totalExp),   color:C.warn},
              {label:'Net Profit',              val:fmt(netProfit),  color:netProfit>=0?C.success:C.danger},
              {label:'Est. Tax + Medicare',     val:fmt(tax+medicare),color:C.purple},
            ].map(m=><div key={m.label} style={S.metric(m.color)}><div style={S.mLabel}>{m.label}</div><div style={S.mVal(m.color)}>{m.val}</div></div>)}
          </div>
          <div style={S.card}>
            <div style={S.title}>BAS Snapshot — FY {selectedYear-1}–{selectedYear}</div>
            <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(160px,1fr))',gap:10}}>
              {basQ.map(q=>(
                <div key={q.label} style={{background:C.bg,borderRadius:12,padding:14,border:`1px solid ${q.gstOwed>=0?C.danger:C.success}33`,borderTop:`3px solid ${q.gstOwed>=0?C.danger:C.success}`}}>
                  <div style={{fontWeight:700,color:'#fff',marginBottom:4}}>{q.label} <span style={{color:C.muted,fontWeight:400,fontSize:11}}>{q.period}</span></div>
                  <div style={{fontSize:10,color:C.muted,textTransform:'uppercase',letterSpacing:1}}>GST to ATO</div>
                  <div style={{fontSize:18,fontWeight:800,color:q.gstOwed>=0?C.danger:C.success,marginTop:2}}>{fmt(q.gstOwed)}</div>
                  <div style={{fontSize:11,color:C.dim,marginTop:4}}>Income: {fmt(q.gross)}</div>
                </div>
              ))}
            </div>
          </div>
          <div style={S.card}>
            <div style={S.title}>Expenses by Category</div>
            {fyExp.length===0?<div style={S.empty}>No expenses yet</div>:
              <div style={{display:'flex',flexWrap:'wrap',gap:10}}>
                {CATS.map(cat=>{
                  const t=fyExp.filter(e=>e.category===cat.key).reduce((s,e)=>s+Number(e.amount),0)
                  return t?<div key={cat.key} style={{background:C.bg,borderRadius:10,padding:'12px 14px',border:`1px solid ${C.border}`}}>
                    <div style={{fontSize:10,color:C.muted,marginBottom:4}}>{cat.label}</div>
                    <div style={{fontSize:15,fontWeight:800,color:C.warn}}>{fmt(t)}</div>
                  </div>:null
                })}
              </div>
            }
          </div>
        </>}

        {/* INCOME */}
        {tab==='Income'&&<>
          <div style={S.card}>
            <div style={S.title}>Add Income</div>
            <div style={S.row}>
              <input style={S.input} type="date" value={newInc.date} onChange={e=>setNewInc(p=>({...p,date:e.target.value}))}/>
              <input style={S.input} type="number" placeholder="Amount incl. GST ($)" value={newInc.amount} onChange={e=>setNewInc(p=>({...p,amount:e.target.value}))}/>
              <input style={S.input} placeholder="Description" value={newInc.description} onChange={e=>setNewInc(p=>({...p,description:e.target.value}))}/>
              <button style={{...S.btnP,opacity:saving?0.6:1}} onClick={addIncome} disabled={saving}>{saving?'Saving…':'+ Add'}</button>
            </div>
            <div style={S.hint}>💡 Enter total Uber payout including GST. 1/11 is auto-calculated for BAS.</div>
          </div>
          <div style={S.card}>
            <div style={S.title}>Income — FY {selectedYear-1}–{selectedYear}</div>
            {fyInc.length===0?<div style={S.empty}>No income recorded yet</div>:
              <table style={S.table}>
                <thead><tr><th style={S.th}>Date</th><th style={S.th}>Description</th><th style={S.th}>Amount</th><th style={S.th}>GST (1/11)</th><th style={S.th}></th></tr></thead>
                <tbody>
                  {fyInc.map(i=><tr key={i.id}>
                    <td style={S.td}>{i.date}</td>
                    <td style={S.td}>{i.description}</td>
                    <td style={{...S.td,color:C.accent,fontWeight:700}}>{fmt(Number(i.amount))}</td>
                    <td style={{...S.td,color:C.warn}}>{fmt(Number(i.amount)/11)}</td>
                    <td style={S.td}><button style={S.btnD} onClick={()=>delInc(i.id)}>Delete</button></td>
                  </tr>)}
                  <tr style={{background:'#ffffff08'}}>
                    <td colSpan={2} style={{...S.td,fontWeight:800,color:'#fff'}}>Total</td>
                    <td style={{...S.td,fontWeight:800,color:C.accent}}>{fmt(totalInc)}</td>
                    <td style={{...S.td,fontWeight:800,color:C.warn}}>{fmt(totalInc/11)}</td>
                    <td style={S.td}></td>
                  </tr>
                </tbody>
              </table>
            }
          </div>
        </>}

        {/* EXPENSES */}
        {tab==='Expenses'&&<>
          <div style={S.card}>
            <div style={S.title}>Add Expense</div>
            <div style={S.row}>
              <input style={S.input} type="date" value={newExp.date} onChange={e=>setNewExp(p=>({...p,date:e.target.value}))}/>
              <select style={S.select} value={newExp.category} onChange={e=>setNewExp(p=>({...p,category:e.target.value}))}>
                {CATS.map(c=><option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
              <input style={S.input} type="number" placeholder="Amount ($)" value={newExp.amount} onChange={e=>setNewExp(p=>({...p,amount:e.target.value}))}/>
              <input style={S.input} placeholder="Description" value={newExp.description} onChange={e=>setNewExp(p=>({...p,description:e.target.value}))}/>
              <button style={{...S.btnP,opacity:saving?0.6:1}} onClick={addExpense} disabled={saving}>{saving?'Saving…':'+ Add'}</button>
            </div>
            <div style={S.hint}>💡 Depreciation has no GST credit — it's a tax deduction only. Phone $2,200 → ~$733/year over 3 years.</div>
          </div>
          <div style={S.card}>
            <div style={S.title}>Expenses — FY {selectedYear-1}–{selectedYear}</div>
            {fyExp.length===0?<div style={S.empty}>No expenses recorded yet</div>:
              <table style={S.table}>
                <thead><tr><th style={S.th}>Date</th><th style={S.th}>Category</th><th style={S.th}>Description</th><th style={S.th}>Amount</th><th style={S.th}>GST Credit</th><th style={S.th}></th></tr></thead>
                <tbody>
                  {fyExp.map(e=>{
                    const cat=CATS.find(c=>c.key===e.category)
                    return <tr key={e.id}>
                      <td style={S.td}>{e.date}</td>
                      <td style={S.td}><span style={{background:'#1e253588',borderRadius:6,padding:'2px 7px',fontSize:11}}>{cat?.label}</span></td>
                      <td style={S.td}>{e.description}</td>
                      <td style={{...S.td,color:C.warn,fontWeight:700}}>{fmt(Number(e.amount))}</td>
                      <td style={{...S.td,color:cat?.gst?C.accent:C.dim}}>{cat?.gst?fmt(Number(e.amount)/11):'—'}</td>
                      <td style={S.td}><button style={S.btnD} onClick={()=>delExp(e.id)}>Delete</button></td>
                    </tr>
                  })}
                  <tr style={{background:'#ffffff08'}}>
                    <td colSpan={3} style={{...S.td,fontWeight:800,color:'#fff'}}>Total</td>
                    <td style={{...S.td,fontWeight:800,color:C.warn}}>{fmt(totalExp)}</td>
                    <td style={{...S.td,fontWeight:800,color:C.accent}}>{fmt(fyExp.filter(e=>CATS.find(c=>c.key===e.category)?.gst).reduce((s,e)=>s+Number(e.amount)/11,0))}</td>
                    <td style={S.td}></td>
                  </tr>
                </tbody>
              </table>
            }
          </div>
        </>}

        {/* BAS REPORT */}
        {tab==='BAS Report'&&<>
          <div style={{marginBottom:16}}>
            <div style={S.title}>BAS Report — FY {selectedYear-1}–{selectedYear}</div>
            <div style={{fontSize:13,color:C.muted}}>GST 10% · Quarterly lodgement · ATO due dates shown</div>
          </div>
          {basQ.map((q,i)=>{
            const dues=['28 October','28 February','28 April','28 July']
            return <div key={q.label} style={S.card}>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:14,flexWrap:'wrap',gap:8}}>
                <div>
                  <span style={{fontWeight:800,fontSize:15,color:'#fff'}}>{q.label} — {q.period}</span>
                  <span style={{fontSize:11,color:C.dim,marginLeft:8}}>Due: {dues[i]}</span>
                </div>
                <div style={{background:q.gstOwed>=0?C.danger+'22':C.success+'22',border:`1px solid ${q.gstOwed>=0?C.danger:C.success}55`,borderRadius:8,padding:'5px 14px',color:q.gstOwed>=0?C.danger:C.success,fontWeight:800,fontSize:13}}>
                  {q.gstOwed>=0?`Pay ATO: ${fmt(q.gstOwed)}`:`Refund: ${fmt(Math.abs(q.gstOwed))}`}
                </div>
              </div>
              <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(130px,1fr))',gap:10}}>
                {[
                  {label:'G1 — Total Sales (incl. GST)',val:fmt(q.gross),   color:C.accent},
                  {label:'1A — GST on Sales',           val:fmt(q.gstC),   color:C.warn},
                  {label:'1B — GST Credits',            val:fmt(q.gstCr),  color:C.success},
                  {label:'Net GST Payable',             val:fmt(q.gstOwed),color:q.gstOwed>=0?C.danger:C.success},
                ].map(item=><div key={item.label} style={{background:C.bg,borderRadius:10,padding:12}}>
                  <div style={{fontSize:10,color:C.muted,marginBottom:5,lineHeight:1.5,textTransform:'uppercase',letterSpacing:0.8}}>{item.label}</div>
                  <div style={{fontSize:16,fontWeight:800,color:item.color}}>{item.val}</div>
                </div>)}
              </div>
            </div>
          })}
          <div style={{...S.card,borderColor:C.warn+'44'}}>
            <div style={S.title}>⚠️ BAS Reminders</div>
            <ul style={{fontSize:13,color:C.muted,lineHeight:2.1,paddingLeft:18,margin:0}}>
              <li>Uber fares include GST — 1/11 must be remitted to the ATO.</li>
              <li>Depreciation has <strong style={{color:C.text}}>no GST credit</strong> — income tax deduction only.</li>
              <li>All accessories & cleaning must be work-related to claim.</li>
              <li>Uber drivers must register for GST regardless of income.</li>
              <li>Consider a registered BAS agent to lodge on your behalf.</li>
            </ul>
          </div>
        </>}

        {/* TAX SUMMARY */}
        {tab==='Tax Summary'&&<>
          <div style={S.title}>Annual Tax Summary — FY {selectedYear-1}–{selectedYear}</div>
          <div style={S.grid}>
            {[
              {label:'Gross Income (incl. GST)', val:fmt(totalInc),                        color:C.accent},
              {label:'GST Collected (1/11)',      val:fmt(totalInc/11),                     color:C.warn},
              {label:'Income ex-GST',            val:fmt(totalInc-totalInc/11),            color:'#60a5fa'},
              {label:'Total Deductions',          val:fmt(totalExp),                        color:C.warn},
              {label:'Taxable Income',           val:fmt(Math.max(netProfit,0)),            color:C.success},
              {label:'Income Tax',               val:fmt(tax),                             color:C.purple},
              {label:'Medicare Levy (2%)',        val:fmt(medicare),                        color:C.purple},
              {label:'Total Tax + Medicare',     val:fmt(tax+medicare),                    color:C.danger},
            ].map(m=><div key={m.label} style={S.metric(m.color)}><div style={S.mLabel}>{m.label}</div><div style={S.mVal(m.color)}>{m.val}</div></div>)}
          </div>
          <div style={S.card}>
            <div style={S.title}>2024–25 Tax Brackets</div>
            <table style={S.table}>
              <thead><tr><th style={S.th}>Income Range</th><th style={S.th}>Rate</th><th style={S.th}>Status</th></tr></thead>
              <tbody>
                {[
                  {range:'$0 – $18,200',       rate:'0%',    min:0,      max:18200},
                  {range:'$18,201 – $45,000',  rate:'19%',   min:18201,  max:45000},
                  {range:'$45,001 – $120,000', rate:'32.5%', min:45001,  max:120000},
                  {range:'$120,001 – $180,000',rate:'37%',   min:120001, max:180000},
                  {range:'$180,001+',          rate:'45%',   min:180001, max:Infinity},
                ].map(b=>{
                  const ni=Math.max(netProfit,0); const active=ni>=b.min&&ni<=b.max
                  return <tr key={b.range} style={{background:active?C.accent+'11':'transparent'}}>
                    <td style={S.td}>{b.range}</td>
                    <td style={S.td}>{b.rate}</td>
                    <td style={{...S.td,color:active?C.accent:C.dim,fontWeight:active?700:400}}>{active?'← You are here':''}</td>
                  </tr>
                })}
              </tbody>
            </table>
          </div>
          <div style={{...S.card,borderColor:C.purple+'44'}}>
            <div style={S.title}>💡 Tax Tips for Uber Drivers</div>
            <ul style={{fontSize:13,color:C.muted,lineHeight:2.2,paddingLeft:18,margin:0}}>
              <li><span style={{color:C.text}}>Phone ($2,200)</span> — Depreciate over 3 years (~$733/year). Claim work-use % only.</li>
              <li><span style={{color:C.text}}>Car depreciation</span> — Keep a 12-week ATO logbook to prove business-use %.</li>
              <li><span style={{color:C.text}}>PAYG Instalments</span> — ATO may require quarterly payments if tax bill exceeds ~$1,000.</li>
              <li><span style={{color:C.text}}>Medicare Levy</span> — 2% on taxable income, included in estimate above.</li>
              <li>Always consult a registered tax agent for your actual return.</li>
            </ul>
          </div>
        </>}

      </div>
    </div>
  )
}
