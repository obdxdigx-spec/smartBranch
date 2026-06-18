import { useState } from 'react'
import { api } from '../api/client'

export function useAuth() {
  const [step, setStep] = useState<'mobile' | 'otp'>('mobile')
  const [mobile, setMobile] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function sendOtp(mob: string) {
    setLoading(true); setError(null)
    try {
      await api.post('/auth/otp/send', { mobile: mob })
      setMobile(mob); setStep('otp')
    } catch (e: any) {
      setError(e.response?.data?.message ?? 'Failed to send OTP')
    } finally { setLoading(false) }
  }

  async function verifyOtp(otp: string): Promise<boolean> {
    setLoading(true); setError(null)
    try {
      const res = await api.post('/auth/otp/verify', { mobile, otp })
      localStorage.setItem('sb_token', res.data.token)
      return true
    } catch (e: any) {
      setError(e.response?.data?.message ?? 'Invalid OTP')
      return false
    } finally { setLoading(false) }
  }

  return { step, mobile, error, loading, sendOtp, verifyOtp }
}
