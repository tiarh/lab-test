import { test, expect, type Page } from '@playwright/test';

async function openLab(page: Page, title: string, vendor = 'MikroTik') {
  await page.goto('./');
  await page.getByRole('button', { name: vendor, exact: true }).click();
  await page.getByRole('button', { name: `Buka lab ${title}` }).click();
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
}

async function command(page: Page, text: string, client = false) {
  const input = page.getByRole('textbox', { name: client ? 'Perintah PC' : 'Perintah CLI' });
  const log = page.getByRole('log', { name: 'Output terminal' });
  const count = async () => (await log.textContent() ?? '').split('\n')
    .filter((line) => line.endsWith(`> ${text}`) || line.endsWith(`# ${text}`) || line.endsWith(`] ${text}`)).length;
  const before = await count();
  await input.fill(text);
  await input.press('Enter');
  await expect.poll(count).toBeGreaterThan(before);
}

test('NAT evidence, full recovery, and resume', async ({ page }) => {
  await openLab(page, 'Layanan kantor tidak bisa dibuka');
  await page.getByRole('button', { name: 'Jalankan semua probe' }).click();
  await expect(page.getByRole('button', { name: 'Uji IP eksternal · PC → tujuan' }).locator('..').getByLabel('Gagal')).toBeVisible();
  await command(page, '/ip firewall nat print');
  await command(page, '/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade');
  await expect(page.getByRole('button', { name: 'Uji IP eksternal · PC → tujuan' }).locator('..').getByLabel('Gagal')).toHaveCount(0);
  await page.getByRole('button', { name: 'Periksa penyelesaian' }).click();
  await expect(page.getByRole('status')).toContainText('Kedua PC');
  await command(page, '/ip route print');
  await expect(page.getByText('Selesai', { exact: true })).toBeVisible();
  const notes = 'Kedua PC sudah bisa mengakses web setelah perbaikan NAT.';
  await page.getByRole('textbox', { name: 'Catatan handover' }).fill(notes);
  await expect.poll(() => page.evaluate(() => new Promise<string | undefined>((resolve, reject) => {
    const request = indexedDB.open('lab-noc', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const read = db.transaction('attempts').objectStore('attempts').get('current-v2');
      read.onsuccess = () => { db.close(); resolve(read.result?.notes); };
      read.onerror = () => { db.close(); reject(read.error); };
    };
  }))).toBe(notes);
  await page.reload();
  await page.getByRole('button', { name: 'Lanjutkan sesi' }).click();
  await expect(page.getByRole('textbox', { name: 'Catatan handover' })).toHaveValue(notes);
  await expect(page.getByText('Selesai', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Reset lab' }).click();
  await page.getByRole('button', { name: 'Reset percobaan' }).click();
  await expect(page.getByRole('textbox', { name: 'Catatan handover' })).toHaveValue('');
  await page.getByRole('button', { name: 'Periksa penyelesaian' }).click();
  await expect(page.getByRole('status')).toContainText('PC A');
});

test('configure a fresh Huawei AR in vendor-specific CLI views', async ({ page }) => {
  await openLab(page, 'Aktivasi pelanggan baru', 'Huawei');
  for (const line of [
    'system-view', 'interface GigabitEthernet0/0/1', 'ip address 192.168.10.1 255.255.255.0',
    'undo shutdown', 'quit', 'acl number 2000', 'rule 5 permit source 192.168.10.0 0.0.0.255', 'quit',
    'interface GigabitEthernet0/0/0', 'ip address 203.0.113.2 255.255.255.252', 'undo shutdown',
    'nat outbound 2000', 'quit', 'ip route-static 0.0.0.0 0.0.0.0 203.0.113.1',
  ]) await command(page, line);
  await page.getByRole('button', { name: 'Periksa penyelesaian' }).click();
  await expect(page.getByRole('status')).toContainText('Kedua PC');
});

test('DNS repair acts on each simulated PC independently', async ({ page }) => {
  await openLab(page, 'Akses lewat nama gagal', 'Cisco');
  const terminalDevices = page.getByRole('group', { name: 'Perangkat terminal' });
  await terminalDevices.getByRole('button', { name: 'PC A', exact: true }).click();
  await command(page, 'dns 198.51.100.53', true);
  await page.getByRole('button', { name: 'Periksa penyelesaian' }).click();
  await expect(page.getByRole('status')).toContainText('PC B');
  await terminalDevices.getByRole('button', { name: 'PC B', exact: true }).click();
  await command(page, 'dns 198.51.100.53', true);
  await page.getByRole('button', { name: 'Periksa penyelesaian' }).click();
  await expect(page.getByRole('status')).toContainText('Kedua PC');
});

test('escalation accepts evidence collected at the router rather than PC', async ({ page }) => {
  await openLab(page, 'Layanan eksternal tidak merespons');
  await page.getByRole('textbox', { name: 'Catatan handover' }).fill('Dua PC terdampak. Gateway ISP merespons, tujuan eksternal gagal dari router. Mohon tim ISP investigasi.');
  await page.getByRole('button', { name: 'Periksa penyelesaian' }).click();
  await expect(page.getByRole('status')).toContainText('Rekam bukti');
  await page.getByRole('button', { name: 'Uji Gateway ISP · Router → next hop' }).click();
  await page.getByRole('button', { name: 'Uji IP eksternal · Router → tujuan' }).click();
  await page.getByRole('button', { name: 'Periksa penyelesaian' }).click();
  await expect(page.getByRole('status')).toContainText('Bukti mendukung eskalasi ke ISP');
});

test('catalog and workspace fit on a phone viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Katalog lab' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: 'Buka lab Koneksi pelanggan terputus' }).click();
  await expect(page.getByRole('heading', { name: 'Koneksi pelanggan terputus', level: 1 })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(page.getByRole('textbox', { name: 'Perintah CLI' })).toBeVisible();
});

test('catalog filters by ticket type and shows the selected profile in the lab', async ({ page }) => {
  await page.goto('./');
  const catalog = page.getByRole('list', { name: 'Kasus latihan' });
  const profiles = page.getByRole('group', { name: 'Profil perangkat' });
  await profiles.getByRole('button', { name: 'Huawei' }).click();
  await page.getByRole('group', { name: 'Jenis kasus' }).getByRole('button', { name: 'Provisioning' }).click();
  await expect(catalog.getByRole('listitem')).toHaveCount(1);
  await catalog.getByRole('button', { name: 'Buka lab Aktivasi pelanggan baru' }).click();
  await expect(page.getByRole('heading', { name: 'Aktivasi pelanggan baru', level: 1 })).toBeVisible();
  await expect(page.getByRole('main')).toBeFocused();
  await expect(page.getByText('LAB-101 · Huawei AR · VRP')).toBeVisible();
  await page.getByRole('button', { name: 'Katalog lab', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Jenis kasus' }).getByRole('button', { name: 'Eskalasi' })).toHaveCount(0);
  await page.getByRole('group', { name: 'Jenis kasus' }).getByRole('button', { name: 'Troubleshooting' }).click();
  await expect(catalog.getByRole('listitem')).toHaveCount(5);
  await catalog.getByRole('button', { name: 'Buka lab Layanan eksternal tidak merespons' }).click();
  await expect(catalog.getByRole('alert')).toContainText('mengganti percobaan');
  await catalog.getByRole('button', { name: 'Batal' }).click();
  await page.getByRole('button', { name: 'Lanjutkan sesi' }).click();
  await expect(page.getByRole('heading', { name: 'Aktivasi pelanggan baru', level: 1 })).toBeVisible();
});
