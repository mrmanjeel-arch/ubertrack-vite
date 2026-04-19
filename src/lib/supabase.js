import { createClient } from '@supabase/supabase-js'

// Vite uses VITE_ prefix (much simpler than Create React App)
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const supabase = createClient(supabaseUrl, supabaseKey)
