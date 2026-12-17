import { createContext, useContext, useState, useEffect, useCallback } from 'react'
import { API } from '../config/api.js'

const AuthContext = createContext(null)

const CREDS = { credentials: 'include' }

export function AuthProvider({ children }) {
  const [user,    setUser]    = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch(`${API}/api/auth/me`, { ...CREDS, headers: { 'Content-Type': 'application/json' } })
      .then(r => r.json())
      .then(data => { if (data.user) setUser(data.user) })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  const login = useCallback(async (email, password) => {
    const res  = await fetch(`${API}/api/auth/login`, {
      ...CREDS,
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ email, password }),
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || 'Login failed')
    setUser(data.user)
    return data.user
  }, [])

  const register = useCallback(async (payload) => {
    const res  = await fetch(`${API}/api/auth/register`, {
      ...CREDS,
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(payload),
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || 'Registration failed')
    setUser(data.user)
    return data.user
  }, [])

  // Agree to the current Terms and Conditions (shown by components/TermsGate.jsx)
  const acceptTerms = useCallback(async (version) => {
    const res  = await fetch(`${API}/api/auth/accept-terms`, {
      ...CREDS,
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ accept_terms: true, version }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || 'Could not save — please try again')
    setUser(u => (u ? { ...u, terms_accepted: true, terms_version: data.terms_version || version } : u))
    return true
  }, [])

  const logout = useCallback(async () => {
    try {
      await fetch(`${API}/api/auth/logout`, { ...CREDS, method: 'POST', headers: { 'Content-Type': 'application/json' } })
    } catch { /* ignore network error on logout */ }
    setUser(null)
  }, [])

  const updateProfile = useCallback(async (payload) => {
    const res   = await fetch(`${API}/api/auth/profile`, {
      ...CREDS,
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body:   JSON.stringify(payload),
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || 'Update failed')
    setUser(data.user)
    return data.user
  }, [])

  const changePassword = useCallback(async (payload) => {
    const res   = await fetch(`${API}/api/auth/change-password`, {
      ...CREDS,
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body:   JSON.stringify(payload),
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || 'Password change failed')
    return data
  }, [])

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, updateProfile, changePassword, acceptTerms }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
