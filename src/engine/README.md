# Mesin simulasi NOC

Mesin TypeScript ini menerima keadaan lab, menerjemahkan satu perintah CLI, dan menghasilkan keadaan baru serta keluaran terminal. Pengujian konektivitas memakai port, subnet, rute aktif, translasi sumber, dan status layanan pada keadaan tersebut. Worker dapat menyimpan dan mengirim ulang seluruh keadaan sebagai JSON.

## Topologi

- PC A menggunakan `192.168.10.10/24` dan PC B menggunakan `192.168.10.20/24`. Keduanya mengarah ke gateway LAN `192.168.10.1`.
- Router pelanggan memakai `203.0.113.2/30` di WAN dengan next hop ISP `203.0.113.1`.
- Resolver DNS berada di `198.51.100.53`. Host `status.lab.test` mengarah ke `198.51.100.80`.
- Port WAN/LAN RouterOS adalah `ether1`/`ether2`, IOS XE `GigabitEthernet0/0`/`GigabitEthernet0/1`, Huawei AR `GigabitEthernet0/0/0`/`GigabitEthernet0/0/1`.

## Contoh pemeriksaan

- RouterOS memakai `/interface print`, `/ip address print`, `/ip route print`, `/ip firewall nat print`, `/ping 198.51.100.80`, dan `/tool traceroute 198.51.100.80`.
- IOS XE memakai `show ip interface brief`, `show ip route`, `show running-config`, `show ip access-lists`, dan `show ip nat statistics`. Gunakan awalan `do` untuk inspeksi di mode konfigurasi.
- Huawei AR memakai `display ip interface brief`, `display ip routing-table`, `display current-configuration`, `display nat outbound`, dan `display acl 2000`.
- Konsol PC menerima `ipconfig`, `ping 198.51.100.80`, `nslookup status.lab.test`, dan `curl status.lab.test`. Atur resolver masing-masing PC dengan `dns 198.51.100.53`.

## Batas profil

CLI mengenali perintah dan opsi yang diperlukan untuk lab awal. Router menyimpan satu alamat IPv4 per port. Rute statis menggunakan next hop yang terhubung langsung. NAT mencakup IPv4 masquerade/PAT dan pencocokan sumber melalui ACL permit sederhana. Fixture ISP, pemetaan DNS, dan respons HTTP bersifat sintetis. Tiap probe selesai sinkron dan menghasilkan respons yang dapat diulang. File capture, sesi translasi per aliran, IPv6, routing dinamis, dan controller vendor memerlukan perluasan model.
