# Hasil probe dan pembahasan

Mode NOC adalah bawaan. Mode belajar menyimpan pilihan pengguna di browser dan menampilkan petunjuk proses secara bertahap. Keduanya menampilkan hasil mentah probe dan CLI selama pengerjaan. Pembahasan akar masalah tersedia setelah pengguna menekan **Periksa penyelesaian**, dengan label yang sama untuk semua tiket.

Katalog mengelompokkan lima insiden dalam **Troubleshooting**. **Provisioning** tetap menjadi kategori latihan aktivasi perangkat. Pengelompokan ini mempertahankan filter yang sudah ada tanpa menjadikan eskalasi sebagai petunjuk. RouterOS menyediakan penyuntingan NAT yang sama di seluruh tiket dan CLI dapat mengubah konfigurasi pada semua profil. Inspeksi menampilkan keadaan aktual perangkat simulasi.

Perubahan konfigurasi pada tiket upstream tercatat meski kemudian dibatalkan. Hasil penilaian dan ekspor setelah penilaian menampilkan tindakan itu dalam bagian **Perubahan tidak diperlukan**. Catatan tersebut tidak memberi penalti. Penilaian memeriksa apakah bukti konektivitas lokal dan kegagalan tujuan mendukung eskalasi. Validasi keputusan operator di handover terstruktur masuk Fase 4.

ESLint membatasi impor modul pembahasan ke `AssessmentResult.tsx` dan modul diagnostik lama ke `session.ts`. Unit test engine dapat menguji kedua modul secara langsung.

Saat migrasi, entri lama `current` di IndexedDB tetap utuh dan snapshot v2 disalin ke `current-v2` dalam satu transaksi. Bukti historis dikonversi menurut jenis probe dan status aslinya, dan pesan diagnosis lama diganti dengan observasi. Konfigurasi, revisi, catatan, dan checkpoint dipertahankan.

Build lama hanya membaca dan menulis `current`. Progresnya berjalan terpisah saat rollback, dan perubahan di build lama tidak menimpa `current-v2`. Build baru juga dapat menyelamatkan sesi v2 yang telanjur memakai kunci `current`, selama entri itu masih tersedia. Salinan v1 hanya tersedia jika sebelumnya memang ada sesi v1.

Ini pencegahan kebocoran jawaban melalui UI, bukan perlindungan kriptografis. Aplikasi berjalan di browser. Kode dan state simulator masih dapat diperiksa melalui alat pengembang. Fitur ini tidak memakai obfuscation atau enkripsi.
