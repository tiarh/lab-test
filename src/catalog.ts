import type { ProbeId, ScenarioId, Vendor } from './engine';

export const vendors = {
  mikrotik: { name: 'MikroTik', os: 'RouterOS v7', wan: 'ether1', lan: 'ether2' },
  cisco: { name: 'Cisco', os: 'IOS XE 17.x', wan: 'GigabitEthernet0/0', lan: 'GigabitEthernet0/1' },
  huawei: { name: 'Huawei', os: 'AR · VRP', wan: 'GigabitEthernet0/0/0', lan: 'GigabitEthernet0/0/1' },
} satisfies Record<Vendor, { name: string; os: string; wan: string; lan: string }>;

export type Scenario = {
  id: ScenarioId;
  code: string;
  title: string;
  summary: string;
  brief: string;
  checks: string[];
  lesson: string;
  mode: 'Provisioning' | 'Troubleshooting' | 'Eskalasi';
  topic: string;
  minutes: number;
};

export const scenarios: Scenario[] = [
  {
    id: 'provision', code: 'LAB-101', title: 'Aktivasi pelanggan baru', mode: 'Provisioning', topic: 'WAN statis', minutes: 20,
    summary: 'Siapkan router dari konfigurasi kosong sampai dua PC pelanggan bisa menjangkau layanan.',
    brief: 'Pelanggan baru sudah tersambung ke port LAN. ISP menyediakan IP WAN statis. Konfigurasikan LAN, WAN, default route, dan NAT sesuai denah alamat.',
    checks: ['Gateway LAN terjangkau dari kedua PC.', 'Kedua PC bisa menguji IP, DNS, dan web simulasi.'],
    lesson: 'Verifikasi LAN dan WAN secara terpisah. Setelah router menemukan jalan ke upstream, periksa jalur balik untuk trafik dari kedua PC.',
  },
  {
    id: 'nat', code: 'INC-1047', title: 'Router online, pelanggan offline', mode: 'Troubleshooting', topic: 'NAT', minutes: 15,
    summary: 'Pisahkan konektivitas router dari pengalaman pelanggan setelah maintenance.',
    brief: 'Dua PC pelanggan bisa mencapai gateway LAN, tetapi aplikasi kantor tidak dapat dibuka. Link WAN terpantau aktif. Tentukan titik putus dan lakukan perubahan seminimal mungkin.',
    checks: ['Bandingkan probe dari router dan PC pelanggan.', 'Pulihkan koneksi kedua PC dan uji layanan web.'],
    lesson: 'Sumber trafik dari router berbeda dari trafik LAN. Cocokkan aturan translasi dengan kedua alamat PC dan antarmuka keluar.',
  },
  {
    id: 'wan', code: 'INC-1052', title: 'Uplink tidak aktif', mode: 'Troubleshooting', topic: 'Interfaces', minutes: 10,
    summary: 'Temukan mengapa port WAN tidak dapat meneruskan paket ke ISP.',
    brief: 'Pelanggan kehilangan koneksi setelah pengecekan port. Alamat WAN sudah dialokasikan dan ada pada tiket. Periksa keadaan administrasi interface sebelum mengubah konfigurasi.',
    checks: ['Buktikan status antarmuka WAN.', 'Uji gateway ISP dan konektivitas kedua PC.'],
    lesson: 'Status administratif port dapat mematikan jalur sekalipun pengalamatan dan rute sudah ada.',
  },
  {
    id: 'route', code: 'INC-1061', title: 'Default route salah arah', mode: 'Troubleshooting', topic: 'Routing IPv4', minutes: 15,
    summary: 'Diagnosis jalur keluar ketika link dan gateway lokal tetap sehat.',
    brief: 'Kedua PC bisa menjangkau router, tetapi layanan eksternal hilang setelah perubahan routing. Bandingkan next hop aktif dengan informasi serah terima ISP.',
    checks: ['Periksa tabel rute dan next hop.', 'Uji kembali konektivitas IP dan layanan dari pelanggan.'],
    lesson: 'Link yang aktif hanya menunjukkan jalur lokal tersedia. Default route harus memakai next hop ISP yang benar.',
  },
  {
    id: 'dns', code: 'INC-1070', title: 'IP bisa, nama gagal', mode: 'Troubleshooting', topic: 'DNS', minutes: 10,
    summary: 'Bedakan gangguan resolver dari gangguan jalur IP.',
    brief: 'PC pelanggan masih bisa ping IP tujuan. Aplikasi yang memakai nama domain gagal. Resolver yang disediakan untuk lab adalah 198.51.100.53.',
    checks: ['Bandingkan probe IP dan DNS.', 'Pulihkan resolusi nama dan akses layanan web.'],
    lesson: 'Tes IP dan DNS dari klien mempersempit diagnosis. Perbaiki resolver di konsol klien jika konfigurasi klien yang keliru.',
  },
  {
    id: 'upstream', code: 'INC-1083', title: 'Gangguan di jaringan ISP', mode: 'Eskalasi', topic: 'Upstream', minutes: 15,
    summary: 'Gunakan bukti jalur lokal dan kegagalan tujuan untuk menyiapkan eskalasi.',
    brief: 'Pelanggan melapor layanan putus. Router dikelola tim NOC, sedangkan jaringan di balik gateway WAN dikelola ISP. Tiket ini berizin diagnosis saja.',
    checks: ['Rekam hasil uji gateway ISP dan tujuan dari router.', 'Tulis handover berisi dampak, hasil probe dan rekomendasi eskalasi.'],
    lesson: 'Hop terakhir yang terjangkau dan tujuan yang gagal memberi tim ISP titik awal investigasi. Simpan juga cakupan pelanggan terdampak.',
  },
];

export const probes: { id: ProbeId; label: string; origin: string }[] = [
  { id: 'gateway', label: 'Gateway LAN', origin: 'PC → router' },
  { id: 'wan-gateway', label: 'Gateway ISP', origin: 'Router → next hop' },
  { id: 'router-internet', label: 'IP eksternal', origin: 'Router → tujuan' },
  { id: 'client-internet', label: 'IP eksternal', origin: 'PC → tujuan' },
  { id: 'client-dns', label: 'Resolusi DNS', origin: 'PC → resolver' },
  { id: 'client-web', label: 'Layanan web', origin: 'PC → status.lab.test' },
];

export function isVendor(value: unknown): value is Vendor {
  return typeof value === 'string' && Object.hasOwn(vendors, value);
}

export function findScenario(value: unknown) {
  return scenarios.find((scenario) => scenario.id === value);
}

export function commandGuide(vendor: Vendor, scenario: ScenarioId): string[] {
  if (scenario === 'dns') return ['ipconfig', 'nslookup status.lab.test', 'dns 198.51.100.53'];
  if (vendor === 'mikrotik') return [
    '/interface print', '/ip address print', '/ip route print', '/ip firewall nat print', '/ping 198.51.100.80',
  ];
  if (vendor === 'cisco') return [
    'enable', 'show ip interface brief', 'show ip route', 'show running-config', 'ping 198.51.100.80',
  ];
  return [
    'display ip interface brief', 'display ip routing-table', 'display nat outbound', 'display current-configuration', 'ping 198.51.100.80',
  ];
}
