import type { Metadata } from 'next'
import { Space_Grotesk, Instrument_Sans, IBM_Plex_Mono } from 'next/font/google'
import './styles.css'

const display = Space_Grotesk({ subsets: ['latin'], variable: '--display' })
const body = Instrument_Sans({ subsets: ['latin'], variable: '--body' })
const mono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--mono' })

export const metadata: Metadata = {
  metadataBase: new URL(process.env.SKILLGUARD_PUBLIC_URL || 'http://localhost:3000'),
  title: 'SkillGuard — Scan an agent skill',
  description: 'Scan third-party AI agent skills before you install them. Nine deterministic rules, with evidence for every finding.',
  openGraph: { title: 'SkillGuard — Scan an agent skill', description: 'Check what an agent skill can touch before you install it.' },
}

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={`${display.variable} ${body.variable} ${mono.variable}`}><body>{children}</body></html>
}
