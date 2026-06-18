export function Dashboard() {
  function logout() {
    localStorage.removeItem('sb_token')
    window.location.href = '/login'
  }
  return (
    <div style={{ padding: 24, fontFamily: 'sans-serif' }}>
      <h2>SmartBranch Back-Office</h2>
      <p>Dashboard — Phase 5 will build out queues, KYC review, and configuration panels here.</p>
      <button onClick={logout}>Logout</button>
    </div>
  )
}
