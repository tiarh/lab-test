import type { LabState, ScenarioId } from './model'

const scenarioDiagnosis: Record<ScenarioId, string> = {
  provision: 'Router pelanggan dimulai tanpa konfigurasi IPv4. Koneksi membutuhkan alamat LAN dan WAN, default route, dan NAT untuk trafik pelanggan.',
  nat: 'Translasi sumber tidak mencakup subnet PC pelanggan. Trafik dari router masih bisa mencapai tujuan, tetapi ISP tidak memiliki rute balik ke alamat privat PC.',
  wan: 'Interface WAN dinonaktifkan secara administratif. Gateway ISP tidak dapat dijangkau walaupun alamat WAN sudah dikonfigurasi.',
  route: 'Default route menunjuk ke next hop yang salah. Uplink lokal masih berfungsi, tetapi router tidak memilih jalur yang tepat ke tujuan eksternal.',
  dns: 'Alamat resolver DNS pada kedua PC keliru. Akses ke alamat IP tetap berfungsi, tetapi nama layanan tidak dapat di-resolve.',
  upstream: 'Gangguan berada di sisi upstream ISP. Gateway ISP dapat dijangkau dari router, tetapi tujuan di baliknya tidak merespons.',
}

export function revealDiagnosis(state: LabState): string {
  return scenarioDiagnosis[state.scenario]
}
