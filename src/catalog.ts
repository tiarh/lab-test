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
  hints: string[];
  mode: 'Provisioning' | 'Troubleshooting' | 'Eskalasi';
  minutes: number;
};

export const scenarios: Scenario[] = [
  {
    id: 'provision', code: 'LAB-101', title: 'Aktivasi pelanggan baru', mode: 'Provisioning', minutes: 20,
    summary: 'Dua PC sudah terhubung. Pelanggan menunggu aktivasi akses layanan.',
    brief: 'Pelanggan baru sudah tersambung ke router dan ISP sudah menyerahkan parameter koneksi. Siapkan akses untuk kedua PC menggunakan denah alamat.',
    checks: ['Gateway LAN terjangkau dari kedua PC.', 'Kedua PC bisa menguji IP, DNS, dan web simulasi.'],
    hints: ['Mulai dari denah alamat. Catat pengaturan yang sudah ada pada setiap perangkat.', 'Uji akses dari PC dan router secara terpisah sebelum menilai hasil akhir.'],
  },
  {
    id: 'nat', code: 'INC-1047', title: 'Layanan kantor tidak bisa dibuka', mode: 'Troubleshooting', minutes: 15,
    summary: 'Dua pengguna melaporkan aplikasi kantor tidak bisa dibuka setelah maintenance.',
    brief: 'Dua pengguna melaporkan aplikasi kantor tidak bisa dibuka. Tentukan titik putus, lakukan perubahan seminimal mungkin, lalu verifikasi layanan dari kedua PC.',
    checks: ['Bandingkan probe dari router dan PC pelanggan.', 'Pulihkan koneksi kedua PC dan uji layanan web.'],
    hints: ['Mulai dari keluhan pelanggan. Uji tujuan yang sama dari PC dan router.', 'Catat titik terakhir yang merespons, lalu bandingkan hasil PC A dan PC B.'],
  },
  {
    id: 'wan', code: 'INC-1052', title: 'Koneksi pelanggan terputus', mode: 'Troubleshooting', minutes: 10,
    summary: 'Pelanggan kehilangan akses ke tujuan eksternal.',
    brief: 'Pelanggan kehilangan koneksi. Periksa cakupan dampak, tentukan titik putus, dan buktikan layanan pulih.',
    checks: ['Catat titik terakhir yang masih dapat dijangkau.', 'Uji gateway ISP dan konektivitas kedua PC.'],
    hints: ['Uji gateway LAN dari sisi pelanggan.', 'Bandingkan jangkauan gateway ISP dan tujuan eksternal dari router.'],
  },
  {
    id: 'route', code: 'INC-1061', title: 'Layanan luar jaringan tidak terjangkau', mode: 'Troubleshooting', minutes: 15,
    summary: 'Layanan lokal masih dapat dijangkau, tetapi kedua PC gagal membuka tujuan eksternal.',
    brief: 'Kedua PC masih mencapai gateway lokal. Tentukan di mana akses ke tujuan eksternal gagal dan pulihkan layanan pelanggan.',
    checks: ['Bandingkan hasil uji lokal dan eksternal.', 'Uji kembali konektivitas IP dan layanan dari pelanggan.'],
    hints: ['Uji gateway ISP dan tujuan eksternal dari router.', 'Cocokkan titik pertama yang gagal dengan denah alamat.'],
  },
  {
    id: 'dns', code: 'INC-1070', title: 'Akses lewat nama gagal', mode: 'Troubleshooting', minutes: 10,
    summary: 'PC pelanggan menjangkau alamat IP tujuan, sementara aplikasi gagal dibuka lewat nama.',
    brief: 'Pelanggan masih bisa ping alamat IP layanan. Cari tahu mengapa aplikasi yang diakses lewat nama tidak terbuka di kedua PC.',
    checks: ['Bandingkan akses lewat IP dan nama.', 'Uji kembali akses layanan web dari kedua PC.'],
    hints: ['Ulangi uji IP dan nama dari PC yang sama.', 'Bandingkan hasil PC A dan PC B dengan denah alamat.'],
  },
  {
    id: 'upstream', code: 'INC-1083', title: 'Layanan eksternal tidak merespons', mode: 'Eskalasi', minutes: 15,
    summary: 'Pelanggan melaporkan tujuan eksternal tidak merespons. Tiket ini hanya mengizinkan pemeriksaan.',
    brief: 'Pelanggan melapor akses layanan putus. Tentukan cakupan gangguan dan siapkan catatan tindak lanjut. Konfigurasi perangkat hanya-baca untuk tiket ini.',
    checks: ['Rekam hasil uji gateway dan tujuan dari router.', 'Catat dampak, hasil probe, dan tindak lanjut yang disarankan.'],
    hints: ['Mulai dari titik uji terdekat dengan pelanggan.', 'Catat hop terakhir yang merespons dan tujuan yang tidak merespons.'],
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

export function commandGuide(vendor: Vendor): string[] {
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
