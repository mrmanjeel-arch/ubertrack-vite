import { useState } from 'react'
import { supabase } from '../lib/supabase'

const STATES = ['VIC','NSW','QLD','WA','SA','TAS','ACT','NT']

export default function Onboarding({ user, onComplete }) {
  const [step, setStep] = useState(1)
  const [vehicleType, setVehicleType] = useState('')
  const [form, setForm] = useState({
    make:'', model:'', year: new Date().getFullYear(), purchase_price:'',
    purchase_date:'', fuel_type:'petrol', weekly_rent:'', claim_method:'logbook',
    state:'VIC'
  })
  const [saving, setSaving] = useState(false)

  const set = (k,v) => setForm(p => ({...p,[k]:v}))

  const save = async () => {
    setSaving(true)
    const payload = {
      user_id: user.id,
      vehicle_type: vehicleType,
      claim_method: vehicleType === 'rented' ? 'direct' : form.claim_method,
      fuel_type: form.fuel_type,
      state: form.state,
      ...(vehicleType === 'owned' ? {
        make: form.make, model: form.model, year: Number(form.year),
        purchase_price: Number(form.purchase_price) || null,
        purchase_date: form.purchase_date || null,
      } : {
        weekly_rent: Number(form.weekly_rent) || null,
      })
    }
    const { data, error } = await supabase.from('vehicle_profile').insert([payload]).select().single()
    if (!error && data) onComplete(data)
    setSaving(false)
  }

  const s = {
    page: { minHeight:'100vh', background:'radial-gradient(ellipse 80% 60% at 50% -20%, rgba(0,229,184,0.07) 0%, transparent 70%), #070809', display:'flex', alignItems:'center', justifyContent:'center', padding:20, fontFamily:"'Cabinet Grotesk', sans-serif" },
    card: { width:'100%', maxWidth:520, background:'#13151a', border:'1px solid #1f232e', borderRadius:24, padding:'40px 36px', boxShadow:'0 24px 80px rgba(0,0,0,0.6)' },
    logo: { display:'flex', alignItems:'center', gap:10, marginBottom:32 },
    logoMark: { width:40, height:40, background:'linear-gradient(135deg,#00e5b8,#00b893)', borderRadius:11, display:'flex', alignItems:'center', justifyContent:'center', fontSize:20, fontWeight:800, color:'#070809', fontFamily:"'Clash Display',sans-serif" },
    logoText: { fontSize:18, fontWeight:700, color:'#f0ece4', fontFamily:"'Clash Display',sans-serif" },
    step: { fontSize:11, color:'#4a5168', textTransform:'uppercase', letterSpacing:'1.5px', marginBottom:8, fontWeight:600 },
    title: { fontSize:26, fontWeight:700, color:'#f0ece4', marginBottom:8, fontFamily:"'Clash Display',sans-serif", letterSpacing:'-0.3px' },
    sub: { fontSize:14, color:'#9ba3b8', marginBottom:28, lineHeight:1.6 },
    typeBtn: (active) => ({
      width:'100%', padding:'18px 20px', borderRadius:14, border:`2px solid ${active?'#00e5b8':'#1f232e'}`,
      background: active ? 'rgba(0,229,184,0.08)' : '#0e1014',
      cursor:'pointer', marginBottom:12, textAlign:'left', transition:'all 0.15s',
      display:'flex', alignItems:'center', gap:16,
    }),
    typeIcon: { fontSize:28, flexShrink:0 },
    typeTitle: { fontSize:15, fontWeight:700, color:'#f0ece4', marginBottom:3 },
    typeSub: { fontSize:12, color:'#9ba3b8', lineHeight:1.5 },
    label: { fontSize:11, color:'#9ba3b8', textTransform:'uppercase', letterSpacing:'1px', fontWeight:700, marginBottom:7, display:'block' },
    input: { width:'100%', background:'#0e1014', border:'1px solid #1f232e', borderRadius:8, color:'#f0ece4', padding:'12px 14px', fontSize:14, outline:'none', marginBottom:14, fontFamily:"'Cabinet Grotesk',sans-serif", boxSizing:'border-box', transition:'border-color 0.15s' },
    select: { width:'100%', background:'#0e1014', border:'1px solid #1f232e', borderRadius:8, color:'#f0ece4', padding:'12px 14px', fontSize:14, outline:'none', marginBottom:14, fontFamily:"'Cabinet Grotesk',sans-serif", boxSizing:'border-box', appearance:'none', backgroundImage:"url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' stroke='%239ba3b8' stroke-width='1.5' fill='none' stroke-linecap='round'/%3E%3C/svg%3E\")", backgroundRepeat:'no-repeat', backgroundPosition:'right 12px center', paddingRight:36 },
    grid2: { display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 },
    btnRow: { display:'flex', gap:10, marginTop:8 },
    btnPrimary: { flex:1, background:'linear-gradient(135deg,#00e5b8,#00b893)', color:'#070809', border:'none', borderRadius:10, padding:'14px', fontWeight:800, fontSize:15, cursor:'pointer', fontFamily:"'Cabinet Grotesk',sans-serif", opacity:saving?0.6:1 },
    btnBack: { background:'transparent', border:'1px solid #1f232e', borderRadius:10, padding:'14px 20px', color:'#9ba3b8', cursor:'pointer', fontFamily:"'Cabinet Grotesk',sans-serif', fontSize:14" },
    progress: { display:'flex', gap:6, marginBottom:28 },
    dot: (active,done) => ({ height:3, flex:1, borderRadius:3, background: done?'#00e5b8':active?'rgba(0,229,184,0.5)':'#1f232e', transition:'all 0.3s' }),
  }

  return (
    <div style={s.page}>
      <link href="https://fonts.googleapis.com/css2?family=Clash+Display:wght@500;600;700&family=Cabinet+Grotesk:wght@400;500;700;800&display=swap" rel="stylesheet"/>
      <div style={s.card}>
        <div style={s.logo}>
          <div style={s.logoMark}>U</div>
          <span style={s.logoText}>UberTrack AU</span>
        </div>

        <div style={s.progress}>
          {[1,2,3].map(n => <div key={n} style={s.dot(step===n, step>n)} />)}
        </div>

        {/* Step 1 — Vehicle Type */}
        {step === 1 && <>
          <div style={s.step}>Step 1 of 3</div>
          <div style={s.title}>How do you drive for Uber?</div>
          <div style={s.sub}>This determines which expenses you can claim and how we calculate your deductions.</div>
          {[
            { key:'rented', icon:'🔑', title:'I rent a vehicle', sub:'Weekly/fortnightly rental. No logbook needed. Claim rent, fuel, tolls, cleaning directly.' },
            { key:'owned', icon:'🚗', title:'I own my vehicle', sub:'Need a 12-week logbook. Claim business % of all running costs + depreciation.' },
          ].map(opt => (
            <button key={opt.key} style={s.typeBtn(vehicleType===opt.key)} onClick={() => setVehicleType(opt.key)}>
              <span style={s.typeIcon}>{opt.icon}</span>
              <div>
                <div style={s.typeTitle}>{opt.title}</div>
                <div style={s.typeSub}>{opt.sub}</div>
              </div>
              {vehicleType===opt.key && <span style={{marginLeft:'auto',color:'#00e5b8',fontSize:20,flexShrink:0}}>✓</span>}
            </button>
          ))}
          <button style={{...s.btnPrimary, marginTop:8}} onClick={() => vehicleType && setStep(2)} disabled={!vehicleType}>Continue →</button>
        </>}

        {/* Step 2 — Vehicle Details */}
        {step === 2 && <>
          <div style={s.step}>Step 2 of 3</div>
          <div style={s.title}>{vehicleType==='rented' ? 'Rental Details' : 'Vehicle Details'}</div>
          <div style={s.sub}>{vehicleType==='rented' ? 'Tell us about your rental so we can auto-calculate your weekly deductions.' : 'This lets us calculate depreciation and track your deductible costs.'}</div>

          {vehicleType === 'rented' ? <>
            <label style={s.label}>Weekly Rent Amount (incl. GST)</label>
            <input style={s.input} type="number" placeholder="e.g. 290" value={form.weekly_rent} onChange={e=>set('weekly_rent',e.target.value)} />
            <label style={s.label}>Fuel Type</label>
            <select style={s.select} value={form.fuel_type} onChange={e=>set('fuel_type',e.target.value)}>
              <option value="petrol">Petrol</option>
              <option value="diesel">Diesel</option>
              <option value="electric">Electric / EV</option>
              <option value="hybrid">Hybrid</option>
            </select>
          </> : <>
            <div style={s.grid2}>
              <div>
                <label style={s.label}>Make</label>
                <input style={s.input} placeholder="e.g. Toyota" value={form.make} onChange={e=>set('make',e.target.value)} />
              </div>
              <div>
                <label style={s.label}>Model</label>
                <input style={s.input} placeholder="e.g. Camry" value={form.model} onChange={e=>set('model',e.target.value)} />
              </div>
            </div>
            <div style={s.grid2}>
              <div>
                <label style={s.label}>Year</label>
                <input style={s.input} type="number" placeholder="2022" value={form.year} onChange={e=>set('year',e.target.value)} />
              </div>
              <div>
                <label style={s.label}>Fuel Type</label>
                <select style={s.select} value={form.fuel_type} onChange={e=>set('fuel_type',e.target.value)}>
                  <option value="petrol">Petrol</option>
                  <option value="diesel">Diesel</option>
                  <option value="electric">Electric / EV</option>
                  <option value="hybrid">Hybrid</option>
                </select>
              </div>
            </div>
            <label style={s.label}>Purchase Price ($)</label>
            <input style={s.input} type="number" placeholder="e.g. 35000" value={form.purchase_price} onChange={e=>set('purchase_price',e.target.value)} />
            <label style={s.label}>Purchase Date</label>
            <input style={s.input} type="date" value={form.purchase_date} onChange={e=>set('purchase_date',e.target.value)} />
            <label style={s.label}>Claim Method</label>
            <select style={s.select} value={form.claim_method} onChange={e=>set('claim_method',e.target.value)}>
              <option value="logbook">Logbook Method (recommended for full-time drivers)</option>
              <option value="cents_per_km">Cents Per Km (88¢/km, max 5,000 km/year)</option>
            </select>
          </>}

          <div style={s.btnRow}>
            <button style={s.btnBack} onClick={() => setStep(1)}>← Back</button>
            <button style={s.btnPrimary} onClick={() => setStep(3)}>Continue →</button>
          </div>
        </>}

        {/* Step 3 — State & CPV */}
        {step === 3 && <>
          <div style={s.step}>Step 3 of 3</div>
          <div style={s.title}>Almost done!</div>
          <div style={s.sub}>Your state determines CPV licence requirements and helps us track accreditation renewal dates.</div>

          <label style={s.label}>Your State / Territory</label>
          <select style={s.select} value={form.state} onChange={e=>set('state',e.target.value)}>
            {STATES.map(st => <option key={st} value={st}>{st}</option>)}
          </select>

          <div style={{background:'rgba(0,229,184,0.06)',border:'1px solid rgba(0,229,184,0.2)',borderRadius:10,padding:'14px 16px',marginBottom:20}}>
            <div style={{fontSize:13,fontWeight:700,color:'#00e5b8',marginBottom:6}}>📋 What you can claim in {form.state}</div>
            <div style={{fontSize:12,color:'#9ba3b8',lineHeight:1.8}}>
              {vehicleType==='rented' ? <>
                ✅ Car rental (100% — incl. GST credit)<br/>
                ✅ Fuel (100% — incl. GST credit)<br/>
                ✅ Tolls (100% — incl. GST credit)<br/>
                ✅ Car cleaning (100% — incl. GST credit)<br/>
                ✅ CPV / Driver accreditation (100% — no GST)<br/>
                ✅ Phone & accessories (work % only)
              </> : <>
                ✅ All running costs × logbook business %<br/>
                ✅ Car depreciation (cost base capped at $69,674)<br/>
                ✅ Insurance × business % (no GST credit)<br/>
                ✅ Rego × business % (no GST credit)<br/>
                ✅ CPV / Driver accreditation (100% — no GST)<br/>
                ✅ Phone & accessories (work % only)
              </>}
            </div>
          </div>

          <div style={s.btnRow}>
            <button style={s.btnBack} onClick={() => setStep(2)}>← Back</button>
            <button style={s.btnPrimary} onClick={save} disabled={saving}>{saving ? 'Setting up…' : "Let's go! 🚀"}</button>
          </div>
        </>}
      </div>
    </div>
  )
}
