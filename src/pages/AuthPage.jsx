import { useState } from 'react'
import { supabase } from '../lib/supabase'

const C = { bg:'#0a0c10', surface:'#111318', border:'#1a2030', accent:'#00d4aa', accent2:'#00a884', danger:'#f04747', text:'#e8e4dc', muted:'#8892a4' }

export default function AuthPage() {
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const reset = () => { setError(''); setSuccess('') }

  const handleSubmit = async () => {
    reset(); setLoading(true)
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
      } else if (mode === 'signup') {
        if (!name.trim()) throw new Error('Please enter your name')
        if (password.length < 6) throw new Error('Password must be at least 6 characters')
        const { error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: name } } })
        if (error) throw error
        setSuccess('Account created! Check your email to confirm, then log in.')
        setMode('login')
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email)
        if (error) throw error
        setSuccess('Password reset email sent!')
      }
    } catch (err) { setError(err.message) }
    finally { setLoading(false) }
  }

  const s = {
    page: { minHeight:'100vh', background:C.bg, display:'flex', alignItems:'center', justifyContent:'center', fontFamily:"'Syne',sans-serif", padding:20 },
    glow: { position:'fixed', top:'-20%', left:'50%', transform:'translateX(-50%)', width:600, height:600, background:'radial-gradient(circle, #00d4aa15 0%, transparent 70%)', pointerEvents:'none' },
    card: { width:'100%', maxWidth:420, background:C.surface, border:`1px solid ${C.border}`, borderRadius:24, padding:'40px 36px', boxShadow:'0 24px 80px #00000060' },
    logoWrap: { display:'flex', alignItems:'center', gap:12, marginBottom:32 },
    logoIcon: { width:44, height:44, background:`linear-gradient(135deg,${C.accent},${C.accent2})`, borderRadius:12, display:'flex', alignItems:'center', justifyContent:'center', fontSize:22, fontWeight:900, color:C.bg },
    logoText: { fontSize:22, fontWeight:800, color:'#fff', letterSpacing:'-0.5px' },
    logoSub: { fontSize:11, color:'#556', marginTop:1, letterSpacing:1, textTransform:'uppercase' },
    title: { fontSize:26, fontWeight:800, color:'#fff', marginBottom:6, letterSpacing:'-0.5px' },
    sub: { fontSize:14, color:'#667', marginBottom:28 },
    label: { fontSize:12, color:C.muted, marginBottom:6, display:'block', letterSpacing:0.5, textTransform:'uppercase' },
    input: { width:'100%', boxSizing:'border-box', background:C.bg, border:`1px solid ${C.border}`, borderRadius:10, color:C.text, padding:'13px 16px', fontSize:14, outline:'none', marginBottom:16, fontFamily:"'Syne',sans-serif" },
    btn: { width:'100%', background:`linear-gradient(135deg,${C.accent},${C.accent2})`, color:C.bg, border:'none', borderRadius:10, padding:14, fontWeight:800, fontSize:15, cursor:'pointer', fontFamily:"'Syne',sans-serif" },
    error: { background:'#f0474715', border:'1px solid #f0474740', borderRadius:8, padding:'10px 14px', color:'#f47', fontSize:13, marginBottom:16 },
    success: { background:'#00d4aa15', border:'1px solid #00d4aa40', borderRadius:8, padding:'10px 14px', color:C.accent, fontSize:13, marginBottom:16 },
    toggle: { textAlign:'center', marginTop:20, fontSize:13, color:'#667' },
    link: { color:C.accent, cursor:'pointer', fontWeight:700, marginLeft:4 },
    footer: { marginTop:28, padding:14, background:C.bg, borderRadius:10, border:`1px solid ${C.border}`, fontSize:11, color:'#445', textAlign:'center', lineHeight:1.8 },
  }

  return (
    <div style={s.page}>
      <link href="https://fonts.googleapis.com/css2?family=Syne:wght@400;600;700;800&display=swap" rel="stylesheet" />
      <div style={s.glow} />
      <div style={s.card}>
        <div style={s.logoWrap}>
          <div style={s.logoIcon}>U</div>
          <div>
            <div style={s.logoText}>UberTrack AU</div>
            <div style={s.logoSub}>For Australian Drivers</div>
          </div>
        </div>
        <div style={s.title}>{mode==='login'?'Welcome back':mode==='signup'?'Create account':'Reset password'}</div>
        <div style={s.sub}>{mode==='login'?'Sign in to your income & BAS tracker':mode==='signup'?'Free forever · Your data is always saved':"We'll send a reset link to your email"}</div>

        {error && <div style={s.error}>⚠️ {error}</div>}
        {success && <div style={s.success}>✓ {success}</div>}

        {mode==='signup' && <><label style={s.label}>Full Name</label><input style={s.input} placeholder="e.g. John Smith" value={name} onChange={e=>setName(e.target.value)} /></>}
        <label style={s.label}>Email Address</label>
        <input style={s.input} type="email" placeholder="you@email.com" value={email} onChange={e=>setEmail(e.target.value)} />
        {mode!=='reset' && <><label style={s.label}>Password</label><input style={s.input} type="password" placeholder={mode==='signup'?'Min. 6 characters':'••••••••'} value={password} onChange={e=>setPassword(e.target.value)} onKeyDown={e=>e.key==='Enter'&&handleSubmit()} /></>}

        {mode==='login' && <div style={{textAlign:'right',marginTop:-8,marginBottom:16}}><span style={{...s.link,fontSize:12}} onClick={()=>{setMode('reset');reset()}}>Forgot password?</span></div>}

        <button style={{...s.btn,opacity:loading?0.7:1}} onClick={handleSubmit} disabled={loading}>
          {loading?'Please wait…':mode==='login'?'Sign In':mode==='signup'?'Create Free Account':'Send Reset Link'}
        </button>

        <div style={s.toggle}>
          {mode==='login'&&<>Don't have an account?<span style={s.link} onClick={()=>{setMode('signup');reset()}}>Sign up free</span></>}
          {mode==='signup'&&<>Already have an account?<span style={s.link} onClick={()=>{setMode('login');reset()}}>Sign in</span></>}
          {mode==='reset'&&<><span style={s.link} onClick={()=>{setMode('login');reset()}}>← Back to sign in</span></>}
        </div>
        <div style={s.footer}>🔒 Encrypted & stored securely · 🇦🇺 GST 10% · ATO BAS compliant</div>
      </div>
    </div>
  )
}
