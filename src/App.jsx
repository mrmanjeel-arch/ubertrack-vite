import { useState, useEffect } from 'react'
import { supabase } from './lib/supabase'
import AuthPage from './pages/AuthPage'
import Onboarding from './pages/Onboarding'
import Dashboard from './pages/Dashboard'

export default function App() {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [vehicleProfile, setVehicleProfile] = useState(null)
  const [profileLoading, setProfileLoading] = useState(false)
  const [deferredPrompt, setDeferredPrompt] = useState(null)
  const [showInstall, setShowInstall] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null)
      setLoading(false)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => {
      setUser(session?.user ?? null)
    })
    const handler = (e) => { e.preventDefault(); setDeferredPrompt(e); setShowInstall(true) }
    window.addEventListener('beforeinstallprompt', handler)
    return () => { subscription.unsubscribe(); window.removeEventListener('beforeinstallprompt', handler) }
  }, [])

  useEffect(() => {
    if (!user) { setVehicleProfile(null); return }
    setProfileLoading(true)
    supabase.from('vehicle_profile').select('*').eq('user_id', user.id).single()
      .then(({ data }) => { setVehicleProfile(data); setProfileLoading(false) })
  }, [user])

  const handleInstall = async () => {
    if (!deferredPrompt) return
    deferredPrompt.prompt()
    await deferredPrompt.userChoice
    setShowInstall(false); setDeferredPrompt(null)
  }

  if (loading || profileLoading) return (
    <div style={{ minHeight:'100vh', background:'#070809', display:'flex', alignItems:'center', justifyContent:'center', flexDirection:'column', gap:12 }}>
      <div style={{ width:32, height:32, border:'2px solid #1f232e', borderTopColor:'#00e5b8', borderRadius:'50%', animation:'spin 0.8s linear infinite' }} />
      <style>{`@keyframes spin { to { transform: rotate(360deg); }}`}</style>
      <span style={{ color:'#4a5168', fontSize:13, fontFamily:'sans-serif' }}>Loading UberTrack AU…</span>
    </div>
  )

  if (!user) return <AuthPage />
  if (!vehicleProfile) return <Onboarding user={user} onComplete={setVehicleProfile} />

  return (
    <Dashboard
      user={user}
      vehicleProfile={vehicleProfile}
      setVehicleProfile={setVehicleProfile}
      showInstall={showInstall}
      onInstall={handleInstall}
      onDismissInstall={() => setShowInstall(false)}
    />
  )
}
