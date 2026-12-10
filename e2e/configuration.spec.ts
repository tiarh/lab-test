import { readFile } from 'node:fs/promises';
import { test, expect, type Page } from '@playwright/test';

async function openNat(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: 'MikroTik', exact: true }).click();
  await page.getByRole('button', { name: 'Buka lab Layanan kantor tidak bisa dibuka' }).click();
  await expect(page.getByRole('heading', { name: 'Layanan kantor tidak bisa dibuka', level: 1 })).toBeVisible();
}

async function command(page: Page, text: string) {
  const input = page.getByRole('textbox', { name: 'Perintah CLI' });
  const log = page.getByRole('log', { name: 'Output terminal' });
  const count = async () => (await log.textContent() ?? '').split('\n')
    .filter((line) => line.endsWith(`> ${text}`) || line.endsWith(`# ${text}`) || line.endsWith(`] ${text}`)).length;
  const before = await count();
  await input.fill(text);
  await input.press('Enter');
  await expect.poll(count).toBeGreaterThan(before);
}

async function openConfiguration(page: Page) {
  await page.getByRole('button', { name: 'Konfigurasi', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Konfigurasi perangkat' })).toBeVisible();
}

async function stripCheckpoints(page: Page) {
  await expect.poll(() => page.evaluate(() => new Promise<boolean>((resolve, reject) => {
    const request = indexedDB.open('lab-noc', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const read = db.transaction('attempts').objectStore('attempts').get('current-v2');
      read.onsuccess = () => { db.close(); resolve(!!read.result); };
      read.onerror = () => { db.close(); reject(read.error); };
    };
  }))).toBe(true);
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('lab-noc', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction('attempts', 'readwrite');
      const store = transaction.objectStore('attempts');
      const read = store.get('current-v2');
      read.onsuccess = () => {
        const attempt = read.result;
        attempt.version = 1;
        delete attempt.checkpoints;
        store.put(attempt, 'current');
        store.delete('current-v2');
      };
      transaction.oncomplete = () => { db.close(); resolve(); };
      transaction.onerror = () => { db.close(); reject(transaction.error); };
    };
  }));
}

test('form repairs NAT, CLI reflects it, and both PCs recover', async ({ page }) => {
  await openNat(page);
  await openConfiguration(page);
  const source = page.getByLabel('Sumber subnet');
  await expect(source).toHaveValue('192.168.20.0/24');
  await source.fill('192.168.10.0/24');
  await expect(page.locator('.config-diff')).toContainText('192.168.10.0/24');
  await page.getByRole('button', { name: 'Terapkan', exact: true }).click();
  await expect(source).toHaveValue('192.168.10.0/24');
  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  await command(page, '/ip firewall nat print');
  await expect(page.getByRole('log', { name: 'Output terminal' })).toContainText('src-address=192.168.10.0/24');
  await page.getByRole('button', { name: 'Periksa penyelesaian' }).click();
  await expect(page.getByRole('status')).toContainText('Kedua PC');
});

test('undo restores the failing NAT configuration', async ({ page }) => {
  await openNat(page);
  await openConfiguration(page);
  const source = page.getByLabel('Sumber subnet');
  await source.fill('192.168.10.0/24');
  await page.getByRole('button', { name: 'Terapkan', exact: true }).click();
  await expect(source).toHaveValue('192.168.10.0/24');
  await page.getByRole('button', { name: 'Batalkan perubahan GUI' }).click();
  await expect(source).toHaveValue('192.168.20.0/24');
  await page.getByRole('button', { name: 'Periksa penyelesaian' }).click();
  await expect(page.getByRole('status')).toContainText('PC A');
});

test('CLI repair refreshes the configuration form', async ({ page }) => {
  await openNat(page);
  await command(page, '/ip firewall nat set 0 src-address=192.168.10.0/24');
  await openConfiguration(page);
  await expect(page.getByLabel('Sumber subnet')).toHaveValue('192.168.10.0/24');
});

test('invalid source input is rejected without changing state', async ({ page }) => {
  await openNat(page);
  await openConfiguration(page);
  const source = page.getByLabel('Sumber subnet');
  for (const bad of ['', '999.1.1.1/24', '192.168.10.0/33']) {
    await source.fill(bad);
    await expect(page.getByRole('alert')).toContainText('Sumber NAT');
    await expect(page.getByRole('button', { name: 'Terapkan', exact: true })).toBeDisabled();
  }
  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  await command(page, '/ip firewall nat print');
  await expect(page.getByRole('log', { name: 'Output terminal' })).toContainText('src-address=192.168.20.0/24');
});

test('a stale draft is blocked and reload recovers', async ({ page }) => {
  await openNat(page);
  await openConfiguration(page);
  const source = page.getByLabel('Sumber subnet');
  await source.fill('192.168.30.0/24');
  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  await command(page, '/ip firewall nat set 0 src-address=192.168.10.0/24');
  await openConfiguration(page);
  await expect(page.getByRole('alert')).toContainText('Sesi berubah');
  await expect(page.getByRole('button', { name: 'Terapkan', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Muat ulang' }).click();
  await expect(source).toHaveValue('192.168.10.0/24');
});

async function downloadHandover(page: Page) {
  const started = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Ekspor handover' }).click();
  return readFile(await (await started).path(), 'utf8');
}

test('INC-1083 accepts GUI changes and assesses them only after verification', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'MikroTik', exact: true }).click();
  await page.getByRole('button', { name: 'Buka lab Layanan eksternal tidak merespons' }).click();
  await openConfiguration(page);
  const source = page.getByLabel('Sumber subnet');
  const unnecessarySubnet = '192.168.30.0/24';
  await source.fill(unnecessarySubnet);
  const apply = page.getByRole('button', { name: 'Terapkan', exact: true });
  await expect(apply).toBeEnabled();
  await apply.click();
  await expect(page.getByRole('table', { name: 'Daftar aturan NAT' })).toContainText(unnecessarySubnet);
  await expect(page.getByRole('button', { name: 'Nilai eskalasi' })).toHaveCount(0);
  await expect(page.getByText(/perubahan tidak diperlukan|perubahan tidak diizinkan pada tiket ini/i)).toHaveCount(0);
  expect(await downloadHandover(page)).not.toMatch(/perubahan tidak diperlukan/i);

  await page.getByRole('textbox', { name: 'Catatan handover' }).fill('Dua PC terdampak. Catatan pemeriksaan untuk operator berikutnya.');
  await page.getByRole('button', { name: 'Jalankan semua probe' }).click();
  await page.getByRole('button', { name: 'Periksa penyelesaian' }).click();
  const assessment = page.getByRole('region', { name: 'Pembahasan' });
  await expect(assessment.getByRole('heading', { name: 'Perubahan tidak diperlukan' })).toBeVisible();
  await expect(assessment.getByRole('listitem')).toContainText(unnecessarySubnet);
  const exported = await downloadHandover(page);
  expect(exported).toMatch(/Perubahan tidak diperlukan\r?\n[^\r\n]*192\.168\.30\.0\/24/);
});

test('keyboard-only users can apply and return to the terminal', async ({ page }) => {
  await openNat(page);
  await page.getByRole('button', { name: 'Konfigurasi', exact: true }).focus();
  await page.keyboard.press('Enter');
  const source = page.getByLabel('Sumber subnet');
  await expect(source).toBeVisible();
  await source.focus();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('192.168.10.0/24');
  await page.getByRole('button', { name: 'Terapkan', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(source).toHaveValue('192.168.10.0/24');
  await source.focus();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('textbox', { name: 'Perintah CLI' })).toBeVisible();
});

test('configuration panel fits a phone viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openNat(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await openConfiguration(page);
  await expect(page.getByLabel('Sumber subnet')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Perintah CLI' })).toBeVisible();
});

test('Winbox adds a NAT rule and the CLI reflects it', async ({ page }) => {
  await openNat(page);
  await openConfiguration(page);
  const table = page.getByRole('table', { name: 'Daftar aturan NAT' });
  await page.getByRole('button', { name: 'Tambah', exact: true }).click();
  const source = page.getByLabel('Sumber subnet');
  await expect(source).toHaveValue('');
  await source.fill('192.168.40.0/24');
  await page.getByRole('button', { name: 'Terapkan', exact: true }).click();
  await expect(table).toContainText('192.168.40.0/24');
  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  await command(page, '/ip firewall nat print');
  await expect(page.getByRole('log', { name: 'Output terminal' })).toContainText('src-address=192.168.40.0/24');
});

test('Winbox removes the selected NAT rule', async ({ page }) => {
  await openNat(page);
  await openConfiguration(page);
  const table = page.getByRole('table', { name: 'Daftar aturan NAT' });
  await page.getByRole('button', { name: 'Tambah', exact: true }).click();
  await page.getByLabel('Sumber subnet').fill('192.168.40.0/24');
  await page.getByRole('button', { name: 'Terapkan', exact: true }).click();
  await expect(table).toContainText('192.168.40.0/24');
  await page.getByRole('button', { name: 'Hapus', exact: true }).click();
  await expect(table).not.toContainText('192.168.40.0/24');
  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  await command(page, '/ip firewall nat print');
  await expect(page.getByRole('log', { name: 'Output terminal' })).not.toContainText('src-address=192.168.40.0/24');
});

test('an alpha attempt without checkpoints still loads and can be edited', async ({ page }) => {
  await openNat(page);
  await stripCheckpoints(page);
  await page.reload();
  await page.getByRole('button', { name: 'Lanjutkan sesi' }).click();
  await expect(page.getByRole('heading', { name: 'Layanan kantor tidak bisa dibuka', level: 1 })).toBeVisible();
  await openConfiguration(page);
  const source = page.getByLabel('Sumber subnet');
  await source.fill('192.168.10.0/24');
  await page.getByRole('button', { name: 'Terapkan', exact: true }).click();
  await expect(source).toHaveValue('192.168.10.0/24');
});
