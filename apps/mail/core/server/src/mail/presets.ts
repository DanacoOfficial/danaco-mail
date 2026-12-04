// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
export interface ProviderPreset {
  id: string; name: string; domains: string[]
  imap_host: string; imap_port: number; imap_secure: boolean
  smtp_host: string; smtp_port: number; smtp_secure: boolean; smtp_starttls: boolean
}
export const PROVIDER_PRESETS: ProviderPreset[] = [
  { id: 'danaco', name: 'Danaco (mail.danaco-group.pl)', domains: ['danaco-group.pl', 'danaco-core.pl', 'danacogroup.com.pl', 'danaco-lex.pl', 'naharnowcz.pl', 'naharnowicz.com.pl'],
    imap_host: 'mail.danaco-group.pl', imap_port: 993, imap_secure: true, smtp_host: 'mail.danaco-group.pl', smtp_port: 587, smtp_secure: false, smtp_starttls: true },
  { id: 'ovh', name: 'OVH (ssl0.ovh.net)', domains: ['ovh.net', 'danaco-group.com.pl', 'danacogroup.pl', 'e-kancelaria.app'],
    imap_host: 'ssl0.ovh.net', imap_port: 993, imap_secure: true, smtp_host: 'ssl0.ovh.net', smtp_port: 587, smtp_secure: false, smtp_starttls: true },
  { id: 'gmail', name: 'Gmail / Google Workspace', domains: ['gmail.com', 'googlemail.com'],
    imap_host: 'imap.gmail.com', imap_port: 993, imap_secure: true, smtp_host: 'smtp.gmail.com', smtp_port: 465, smtp_secure: true, smtp_starttls: false },
  { id: 'microsoft', name: 'Outlook / Microsoft 365', domains: ['outlook.com', 'hotmail.com', 'live.com', 'office365.com'],
    imap_host: 'outlook.office365.com', imap_port: 993, imap_secure: true, smtp_host: 'smtp.office365.com', smtp_port: 587, smtp_secure: false, smtp_starttls: true },
  { id: 'generic', name: 'Inny dostawca (ręcznie)', domains: [],
    imap_host: '', imap_port: 993, imap_secure: true, smtp_host: '', smtp_port: 587, smtp_secure: false, smtp_starttls: true },
]
export function presetForEmail(email: string): ProviderPreset | null {
  const dom = (email.split('@')[1] || '').toLowerCase()
  if (!dom) return null
  const match = PROVIDER_PRESETS.find(p => p.domains.includes(dom))
  if (match) return match
  // Produkt hostowany na OVH — dla nieznanej domeny zaproponuj OVH (pola pozostają edytowalne)
  return PROVIDER_PRESETS.find(p => p.id === 'ovh') || null
}
