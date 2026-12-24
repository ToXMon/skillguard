import { ImageResponse } from 'next/og'

export const alt = 'SkillGuard. Scan an agent skill.'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

export default function OpenGraphImage() {
  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column',
      justifyContent: 'center', padding: 88, backgroundColor: '#0c0e11', color: '#e9e7e2' }}>
      <div style={{ fontSize: 26, color: '#35c577', marginBottom: 26 }}>SkillGuard</div>
      <div style={{ fontSize: 84, lineHeight: 1, letterSpacing: -4 }}>Scan an agent skill.</div>
      <div style={{ fontSize: 30, marginTop: 32, color: '#8b9299' }}>Review what a skill can touch before you install it.</div>
    </div>, size)
}
