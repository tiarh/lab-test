import { ipv4, probeOutput } from './model'

// Attempts from before Phase 1 stored generated probe explanations in terminal logs.
const legacyFailures = new Set([
  'PC tidak dapat mencapai gateway LAN. Periksa link dan alamat LAN.',
  'Gateway LAN tidak menjawab ping.',
  'Link atau alamat WAN belum bisa menjangkau gateway ISP.',
  'ISP tidak memiliki rute balik ke alamat privat PC.',
  'Alamat tujuan tidak tersedia pada topologi lab.',
  'Gateway ISP belum bisa dijangkau dari WAN.',
  'Rute ke tujuan tidak mengarah ke gateway ISP yang aktif.',
  'Trafik PC keluar tanpa translasi sumber yang sesuai. ISP tidak memiliki rute balik.',
  'Gateway ISP menjawab. Tujuan di sisi upstream belum bisa dijangkau.',
])

export function migrateLegacyDiagnosticLine(line: string): string {
  if (line === 'Tiket ini hanya mengizinkan diagnosis. Rekam bukti dan eskalasi tanpa mengubah konfigurasi.' ||
    line === 'Tiket ini hanya mengizinkan pemeriksaan. Perubahan konfigurasi tidak diterapkan.') {
    return 'Perubahan konfigurasi tidak diterapkan.'
  }
  const dns = line.startsWith('DNS: ')
  const message = dns ? line.slice(5) : line
  const resolver = /^Resolver (\S+) tidak tersedia di lab\.$/.exec(message)
  if (!legacyFailures.has(message) && !(resolver && ipv4(resolver[1]) !== null)) {
    return line
  }
  return dns ? probeOutput('client-dns', 'failed') : 'Request timed out.'
}
