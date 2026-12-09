# GitHub Actions dan deployment

Repo `tiarh/lab-test` menjalankan CI pada pull request ke `main` dan setiap push ke `main`. Workflow memeriksa lint, TypeScript, unit test, build Vite, serta tes browser Chromium terhadap `dist/`. Pada workflow rilis, verifikasi staging ini berjalan di server preview lokal runner.

## Persiapan

1. Buka **Settings → Pages**. Pilih **GitHub Actions** pada sumber build dan deployment.
2. Batasi environment `github-pages` ke branch `main`. Aktifkan status check **Checks and staging verification** pada pengaturan proteksi `main` jika tersedia.
3. Review kandidat rilis dan catat referensi review bersama SHA commit `main` yang diperiksa.

## Rilis

Jalankan **Release to GitHub Pages** dari branch `main` melalui tab **Actions**. Isi `expected_sha` dengan SHA lengkap dari commit yang telah direview dan `review_reference` dengan tautan PR atau catatan review. Workflow menolak SHA yang berbeda dari commit terpilih dan mencatat referensi review di ringkasan run. Pastikan review benar-benar selesai sebelum menjalankan rilis.

Workflow mengulang CI dan tes staging untuk SHA tersebut. Setelah lulus, workflow mengunggah `dist/` sebagai artifact Pages dan langsung menerbitkan artifact itu. Job produksi memeriksa `release.json` untuk memastikan URL sudah menyajikan SHA yang dirilis, lalu menjalankan tes browser terhadap URL tersebut. Catat URL, SHA, dan run yang lolos sebagai versi sehat terakhir.

## Pemulihan

Jika tes produksi gagal, lihat output smoke test dan artifact `production-test-results` di run terkait. Untuk memulihkan rilis, jalankan ulang **Re-run all jobs** pada run rilis sehat terakhir selama opsi itu tersedia. GitHub memakai SHA dan ref asli, lalu workflow membangun dan memverifikasi revisi itu lagi sebelum deploy. Jika run lama sudah tidak bisa dijalankan ulang, buat dan review PR revert ke keadaan rilis sehat, lalu rilis SHA `main` hasil revert. Verifikasi ulang versi dan alur lab dari URL produksi.

Referensi [konfigurasi Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages), [menjalankan workflow manual](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow), dan [menjalankan ulang workflow](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs).
