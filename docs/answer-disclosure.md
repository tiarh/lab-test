# Hasil probe dan pembahasan

Mode NOC adalah bawaan. Mode belajar menyimpan pilihan pengguna di browser dan menampilkan petunjuk proses secara bertahap. Keduanya menampilkan hasil mentah probe dan CLI selama pengerjaan. Pembahasan akar masalah tersedia di hasil setelah pengguna menekan **Periksa penyelesaian** atau **Nilai eskalasi**.

RouterOS memakai panel konfigurasi NAT yang sama di seluruh tiket. Tiket yang hanya mengizinkan pemeriksaan mempertahankan panel dalam keadaan baca-saja. Keluaran inspeksi yang diminta pengguna tetap menampilkan keadaan konfigurasi perangkat simulasi.

Sesi IndexedDB versi 1 dimuat sebagai versi 2. Bukti historis dikonversi menurut jenis probe dan status aslinya. Pesan diagnosis otomatis yang tersimpan di log terminal diganti dengan keluaran observasi. Konfigurasi, revisi, catatan, dan checkpoint sesi tetap dipertahankan.

Migrasi berjalan dari v1 ke v2. Jika production kembali ke build yang hanya memahami v1, percobaan v2 dapat dibuka lagi setelah build yang mendukung v2 aktif kembali.

Ini pencegahan kebocoran jawaban melalui UI, bukan perlindungan kriptografis. Aplikasi berjalan di browser. Kode dan state simulator masih dapat diperiksa melalui alat pengembang. Fitur ini tidak memakai obfuscation atau enkripsi.
