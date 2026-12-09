# Lab NOC Web

Simulator jaringan berbasis browser untuk latihan konfigurasi router, troubleshooting, dan eskalasi tiket NOC.

## Lab alpha

Enam tiket tersedia untuk profil MikroTik RouterOS v7, Cisco IOS XE, dan Huawei AR VRP. Peserta dapat mengaktifkan router dengan WAN statis, menangani gangguan uplink/default route/NAT/DNS, dan mengeskalasi gangguan upstream dengan bukti.

- Trafik, alamat, dan layanan seluruhnya disimulasikan dalam browser.
- Parser CLI mendukung perintah yang dipakai pada skenario ini. Lihat [referensi engine](src/engine/README.md).
- Koneksi dan penilaian dihitung dari keadaan simulasi. Coba jalankan probe dari router dan kedua PC.
- Penyimpanan lokal menyimpan satu percobaan aktif. Ekspor handover untuk menyimpan laporan di luar browser.

Katalog kurikulum menunjukkan paket CCNA dan CCNP yang direncanakan. Lab alpha berfokus pada dasar kerja NOC.

## Pengembangan

Gunakan Node.js 24 dan npm.

```sh
npm ci
npm run dev
npm run lint
npm run typecheck
npm run test
npm run build
npx playwright install chromium
npm run test:e2e
```

Playwright menjalankan browser terhadap hasil build. GitHub Actions menjalankan pemeriksaan yang sama dan menyiapkan rilis GitHub Pages. Lihat [prosedur deploy](docs/deployment.md).
