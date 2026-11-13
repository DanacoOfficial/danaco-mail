// Ochrona przed SSRF: konta zewnętrzne mogą wskazywać dowolny serwer IMAP/SMTP, ale nie adresy wewnętrzne.
import dns from 'node:dns/promises'
import net from 'node:net'
import { allowedHosts } from '../config'

const TRUSTED = new Set<string>([...allowedHosts, 'mail.danaco-group.pl', 'mail.danaco-core.pl'])

export function isPrivateIp(ip: string): boolean {
  const v = net.isIP(ip)
  if (v === 4) {
    const [a, b] = ip.split('.').map(Number)
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)
  }
  if (v === 6) {
    const x = ip.toLowerCase()
    if (x === '::' || x === '::1') return true
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(x)
    if (mapped) return isPrivateIp(mapped[1])
    return /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || x.startsWith('ff')
  }
  return false
}

export class HostNotAllowed extends Error {
  code = 'host_not_allowed'
  constructor(host: string) { super(`Adres serwera „${host}" nie jest dozwolony (adresy wewnętrzne są zablokowane).`) }
}

// Serwer Danaco przechodzi po nazwie (w kontenerze produkcyjnym wskazuje przez /etc/hosts na 127.0.0.1).
export async function assertHostAllowed(host: string): Promise<void> {
  const h = (host || '').trim().toLowerCase().replace(/\.$/, '')
  if (!h || TRUSTED.has(h)) return
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) throw new HostNotAllowed(host)
  if (net.isIP(h)) { if (isPrivateIp(h)) throw new HostNotAllowed(host); return }
  let addrs: { address: string }[] = []
  try { addrs = await dns.lookup(h, { all: true }) } catch { return }
  if (addrs.some(a => isPrivateIp(a.address))) throw new HostNotAllowed(host)
}
