import { useState } from 'react'
import { supabase } from '../lib/supabase'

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
        if (!name.trim()) throw new Error('Please enter your full name')
        if (password.length < 6) throw new Error('Password must be at least 6 characters')
        const { error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: name } } })
        if (error) throw error
        setSuccess('Account created! Check your email to confirm, then sign in.')
        setMode('login')
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email)
        if (error) throw error
        setSuccess('Reset link sent — check your email inbox.')
      }
    } catch (err) { setError(err.message) }
    finally { setLoading(false) }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-logo">
          <div className="auth-logo-mark">U</div>
          <div>
            <div className="auth-logo-text">UberTrack AU</div>
            <div className="auth-logo-sub">For Australian Drivers</div>
          </div>
        </div>

        <div className="auth-title">
          {mode === 'login' ? 'Welcome back' : mode === 'signup' ? 'Create account' : 'Reset password'}
        </div>
        <div className="auth-sub">
          {mode === 'login' && 'Sign in to track your income, BAS & tax'}
          {mode === 'signup' && 'Free to use · Your data saved securely forever'}
          {mode === 'reset' && "Enter your email and we'll send a reset link"}
        </div>

        {error && <div className="alert alert-error">⚠️ {error}</div>}
        {success && <div className="alert alert-success">✓ {success}</div>}

        {mode === 'signup' && (
          <div className="form-group">
            <label className="form-label">Full Name</label>
            <input placeholder="e.g. John Smith" value={name} onChange={e => setName(e.target.value)} />
          </div>
        )}
        <div className="form-group">
          <label className="form-label">Email Address</label>
          <input type="email" placeholder="you@email.com" value={email} onChange={e => setEmail(e.target.value)} />
        </div>
        {mode !== 'reset' && (
          <div className="form-group">
            <label className="form-label">Password</label>
            <input type="password" placeholder={mode === 'signup' ? 'Min. 6 characters' : '••••••••'} value={password} onChange={e => setPassword(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleSubmit()} />
          </div>
        )}
        {mode === 'login' && (
          <div className="forgot-link" onClick={() => { setMode('reset'); reset() }}>Forgot password?</div>
        )}

        <button className="btn-primary" style={{ width: '100%', marginTop: 4, padding: 15, fontSize: 15 }} onClick={handleSubmit} disabled={loading}>
          {loading ? 'Please wait…' : mode === 'login' ? 'Sign In' : mode === 'signup' ? 'Create Free Account' : 'Send Reset Link'}
        </button>

        <div className="auth-toggle">
          {mode === 'login' && <>Don't have an account? <span className="auth-link" onClick={() => { setMode('signup'); reset() }}>Sign up free</span></>}
          {mode === 'signup' && <>Already have an account? <span className="auth-link" onClick={() => { setMode('login'); reset() }}>Sign in</span></>}
          {mode === 'reset' && <span className="auth-link" onClick={() => { setMode('login'); reset() }}>← Back to sign in</span>}
        </div>

        <div className="auth-footer">
          🔒 End-to-end encrypted · 🇦🇺 ATO compliant BAS & GST<br />
          Built exclusively for Australian Uber drivers
        </div>
      </div>
    </div>
  )
}
