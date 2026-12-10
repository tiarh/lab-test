# Topologi operasional lab

Topologi menampilkan alamat aktual yang tersedia dalam state, nama port router sesuai profil, status administratif, dan keadaan link. Denah alamat tetap memuat alokasi yang diberikan dalam tiket. Hasil probe koneksi ditampilkan secara terpisah.

Pada enam tiket yang ada, kabel di sisi router dianggap terpasang dan kedua PC memakai satu interface LAN yang dimodelkan. Link ke router aktif selama interface tersebut diaktifkan, termasuk ketika IP belum diatur atau tidak cocok dengan subnet. Menonaktifkan interface menurunkan link. Link di belakang gateway ISP ditandai **Link tidak dipantau**. Topologi tidak menampilkan penyebab kegagalan layanan di sisi ISP.

Pilih Router CPE, PC A, atau PC B untuk membuka konsol yang sesuai. Gateway ISP, Resolver DNS, dan Layanan web membuka konsol informasi baca-saja dengan alamat yang sama dengan diagram. Ketiganya adalah endpoint simulasi yang belum memiliki parser CLI sendiri.
