import { FormEvent, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'

export function Login() {
  const { step, error, loading, sendOtp, verifyOtp } = useAuth()
  const [mobile, setMobile] = useState('')
  const [otp, setOtp] = useState('')
  const nav = useNavigate()

  async function handleMobile(e: FormEvent) {
    e.preventDefault()
    await sendOtp(mobile)
  }

  async function handleOtp(e: FormEvent) {
    e.preventDefault()
    const ok = await verifyOtp(otp)
    if (ok) nav('/dashboard')
  }

  return (
    <div style={{ maxWidth: 360, margin: '80px auto', fontFamily: 'sans-serif' }}>
      <h2>SmartBranch Back-Office</h2>
      {step === 'mobile' ? (
        <form onSubmit={handleMobile}>
          <label>Mobile number<br />
            <input value={mobile} onChange={e => setMobile(e.target.value)}
              placeholder="9999999999" required style={{ width: '100%', padding: 8, marginTop: 4 }} />
          </label>
          <button type="submit" disabled={loading} style={{ marginTop: 12, width: '100%', padding: 10 }}>
            {loading ? 'Sending…' : 'Send OTP'}
          </button>
        </form>
      ) : (
        <form onSubmit={handleOtp}>
          <label>Enter OTP<br />
            <input value={otp} onChange={e => setOtp(e.target.value)}
              placeholder="6-digit OTP" maxLength={6} required style={{ width: '100%', padding: 8, marginTop: 4 }} />
          </label>
          <button type="submit" disabled={loading} style={{ marginTop: 12, width: '100%', padding: 10 }}>
            {loading ? 'Verifying…' : 'Login'}
          </button>
        </form>
      )}
      {error && <p style={{ color: 'red', marginTop: 8 }}>{error}</p>}
    </div>
  )
}
