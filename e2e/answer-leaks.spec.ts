import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';

const tickets = [
  {
    code: 'LAB-101', title: 'Aktivasi pelanggan baru', topic: 'WAN statis',
    forbidden: /tanpa konfigurasi IPv4|pasang default route IPv4 yang aktif|periksa jalur balik untuk trafik/i,
  },
  {
    code: 'INC-1047', title: 'Layanan kantor tidak bisa dibuka', topic: 'NAT',
    forbidden: /router online, pelanggan offline|tanpa translasi sumber|tidak memiliki rute balik|cocokkan aturan translasi|translasi sumber tidak mencakup|192\.168\.10\.0\/24/i,
  },
  {
    code: 'INC-1052', title: 'Koneksi pelanggan terputus', topic: 'Interfaces',
    forbidden: /uplink tidak aktif|periksa keadaan administrasi interface|status administratif port dapat|link atau alamat WAN belum bisa menjangkau|gateway ISP belum bisa dijangkau dari WAN|interface WAN dinonaktifkan secara administratif/i,
  },
  {
    code: 'INC-1061', title: 'Layanan luar jaringan tidak terjangkau', topic: 'Routing IPv4',
    forbidden: /default route salah arah|setelah perubahan routing|default route harus memakai|rute ke tujuan tidak mengarah|default route menunjuk ke/i,
  },
  {
    code: 'INC-1070', title: 'Akses lewat nama gagal', topic: 'DNS',
    forbidden: /IP bisa, nama gagal|perbaiki resolver di konsol klien|resolver [\d.]+ tidak tersedia di lab|alamat resolver DNS pada kedua PC keliru/i,
  },
  {
    code: 'INC-1083', title: 'Layanan eksternal tidak merespons', topic: 'Upstream',
    forbidden: /gangguan di jaringan ISP|tujuan di sisi upstream belum bisa dijangkau|anomali di luar router pelanggan|eskalasi ke ISP tepat|gangguan berada di sisi upstream ISP/i,
  },
] as const;

type Ticket = typeof tickets[number];
const assessmentCue = /nilai eskalasi|perubahan tidak diperlukan|konfigurasi perangkat hanya-baca|perubahan tidak diizinkan pada tiket ini|tiket ini hanya mengizinkan diagnosis/i;

async function expectNoDiagnosis(surface: Locator, ticket: Ticket) {
  const exposed = await surface.evaluate((element) => {
    const attributes = ['title', 'aria-label', 'aria-description', 'placeholder', 'alt'];
    return [
      element.textContent ?? '',
      ...[element, ...element.querySelectorAll('*')].flatMap(
        (item) => attributes.map((attribute) => item.getAttribute(attribute) ?? ''),
      ),
    ].join('\n').replace(/\s+/g, ' ');
  });
  expect(exposed, ticket.code).not.toMatch(ticket.forbidden);
  expect(exposed, ticket.code).not.toMatch(assessmentCue);
}

async function openTicket(page: Page, ticket: Ticket) {
  const row = page.getByRole('listitem').filter({ hasText: ticket.code });
  await expect(row.getByRole('heading', { name: ticket.title })).toBeVisible();
  await expect(row.getByText(ticket.topic, { exact: true })).toHaveCount(0);
  await expectNoDiagnosis(row, ticket);
  await row.getByRole('button', { name: `Buka lab ${ticket.title}` }).click();
  await expect(page.getByRole('heading', { name: ticket.title, level: 1 })).toBeVisible();
}

async function command(page: Page, input: string, client = false) {
  const log = page.getByRole('log', { name: 'Output terminal' });
  const field = page.getByRole('textbox', { name: client ? 'Perintah PC' : 'Perintah CLI' });
  const echoed = async () => (await log.textContent() ?? '').split('\n')
    .filter((line) => ['>', '#', ']'].some((prompt) => line.endsWith(`${prompt} ${input}`))).length;
  const before = await echoed();
  await field.fill(input);
  await field.press('Enter');
  await expect.poll(echoed).toBeGreaterThan(before);
}

async function observeBeforeAssessment(page: Page, ticket: Ticket, cliPrefix: string) {
  await expect(page.getByRole('button', { name: 'Mode NOC', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Periksa penyelesaian', exact: true })).toBeVisible();
  await expect(page.getByText('Petunjuk bertahap', { exact: true })).toHaveCount(0);
  await expectNoDiagnosis(page.getByRole('main'), ticket);

  await page.getByRole('button', { name: 'Jalankan semua probe' }).click();
  await expect(page.getByLabel('Gagal', { exact: true }).first()).toBeVisible();
  await expectNoDiagnosis(page.getByRole('main'), ticket);

  await command(page, '?');
  const routerField = page.getByRole('textbox', { name: 'Perintah CLI' });
  await routerField.fill(cliPrefix);
  await routerField.press('Tab');
  await expectNoDiagnosis(page.getByRole('main'), ticket);
  await page.getByRole('group', { name: 'Perangkat terminal' }).getByRole('button', { name: 'PC A', exact: true }).click();
  await command(page, 'help', true);
  await command(page, 'nslookup status.lab.test', true);
  await command(page, 'curl status.lab.test', true);
  await command(page, 'ping status.lab.test', true);
  await expectNoDiagnosis(page.getByRole('main'), ticket);
}

async function checkHandover(page: Page, ticket: Ticket) {
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Ekspor handover' }).click();
  const download = await downloadPromise;
  const contents = await readFile(await download.path(), 'utf8');
  expect(download.suggestedFilename()).toBe(`${ticket.code.toLowerCase()}-handover.txt`);
  expect(contents).toContain(ticket.title);
  expect(contents).toContain('Bukti pengujian');
  expect(contents).not.toMatch(ticket.forbidden);
  expect(contents).not.toMatch(assessmentCue);
}

type StoredAttempt = {
  version: number;
  key: string;
  notes: string;
  evidence: unknown[];
  revision: number;
  clientLog: string[];
  routerLog: string[];
  checkpoints?: unknown[];
};

async function storedAttempt(page: Page, slot = 'current-v2') {
  return page.evaluate((key) => new Promise<StoredAttempt | undefined>((resolve, reject) => {
    const request = indexedDB.open('lab-noc', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const read = db.transaction('attempts').objectStore('attempts').get(key);
      read.onsuccess = () => { db.close(); resolve(read.result); };
      read.onerror = () => { db.close(); reject(read.error); };
    };
  }), slot);
}

async function writeStoredAttempt(
  page: Page,
  { from, to, patch, removeSource = false, removeCheckpoints = false }:
  { from: string; to: string; patch: Partial<StoredAttempt>; removeSource?: boolean; removeCheckpoints?: boolean },
) {
  await page.evaluate((edit) => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('lab-noc', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction('attempts', 'readwrite');
      const store = transaction.objectStore('attempts');
      const read = store.get(edit.from);
      read.onsuccess = () => {
        if (!read.result) { transaction.abort(); return; }
        const attempt = { ...read.result, ...edit.patch } as StoredAttempt;
        if (edit.removeCheckpoints) delete attempt.checkpoints;
        store.put(attempt, edit.to);
        if (edit.removeSource) store.delete(edit.from);
      };
      transaction.oncomplete = () => { db.close(); resolve(); };
      transaction.onabort = transaction.onerror = () => {
        db.close();
        reject(transaction.error ?? new Error(`Cannot seed attempt at ${edit.to}.`));
      };
    };
  }), { from, to, patch, removeSource, removeCheckpoints });
}

for (const ticket of tickets) {
  test(`${ticket.code} keeps the answer out of the in-progress surfaces and resumed session`, async ({ page }) => {
    await page.goto('./');
    await openTicket(page, ticket);
    await observeBeforeAssessment(page, ticket, '/ip');

    await page.getByRole('button', { name: 'Konfigurasi', exact: true }).click();
    await expect(page.getByRole('table', { name: 'Daftar aturan NAT' })).toBeVisible();
    await expect(page.getByLabel('Sumber subnet')).toHaveAttribute('placeholder', 'Alamat IPv4/prefix');
    await expectNoDiagnosis(page.getByRole('main'), ticket);
    if (ticket.code === 'INC-1047') {
      await page.getByLabel('Sumber subnet').fill('999.1.1.1/24');
      await expect(page.getByRole('alert').filter({ hasText: 'Sumber NAT' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Terapkan', exact: true })).toBeDisabled();
      await expectNoDiagnosis(page.getByRole('main'), ticket);
      await page.getByRole('button', { name: 'Tutup', exact: true }).click();
    }
    const configDevices = page.getByRole('group', { name: 'Perangkat konfigurasi' });
    await configDevices.getByRole('button', { name: 'PC A', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Ringkasan PC A' })).toBeVisible();
    await expectNoDiagnosis(page.getByRole('main'), ticket);
    await checkHandover(page, ticket);

    const notes = `Catatan latihan ${ticket.code} belum selesai.`;
    await page.getByRole('textbox', { name: 'Catatan handover' }).fill(notes);
    await expect.poll(async () => (await storedAttempt(page))?.notes).toBe(notes);
    await page.reload();
    const resume = page.getByRole('button', { name: 'Lanjutkan sesi' });
    await expectNoDiagnosis(resume.locator('..'), ticket);
    await resume.click();
    await expect(page.getByRole('heading', { name: ticket.title, level: 1 })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Catatan handover' })).toHaveValue(notes);
    await expect(page.getByLabel('Gagal', { exact: true }).first()).toBeVisible();
    await expectNoDiagnosis(page.getByRole('main'), ticket);
    await checkHandover(page, ticket);
  });
}

const alternateVendors = [
  { name: 'Cisco', cliPrefix: 'show', route: ['enable', 'configure terminal', 'ip route 192.0.2.0 255.255.255.0 203.0.113.1', 'do show ip route'] },
  { name: 'Huawei', cliPrefix: 'display', route: ['system-view', 'ip route-static 192.0.2.0 255.255.255.0 203.0.113.1', 'display ip routing-table'] },
] as const;

for (const vendor of alternateVendors) {
  for (const ticket of tickets) {
    test(`${vendor.name} ${ticket.code} uses scenario-neutral help, probes, and configuration`, async ({ page }) => {
      await page.goto('./');
      await page.getByRole('button', { name: vendor.name, exact: true }).click();
      await openTicket(page, ticket);
      await observeBeforeAssessment(page, ticket, vendor.cliPrefix);
      await page.getByRole('button', { name: 'Konfigurasi', exact: true }).click();
      await expect(page.getByText('Panel penyuntingan belum tersedia untuk profil ini.')).toBeVisible();
      await expectNoDiagnosis(page.getByRole('main'), ticket);
      await page.getByRole('group', { name: 'Perangkat konfigurasi' }).getByRole('button', { name: 'PC A', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Ringkasan PC A' })).toBeVisible();
      await expectNoDiagnosis(page.getByRole('main'), ticket);

      if (ticket.code === 'INC-1083') {
        await page.getByRole('button', { name: 'Terminal', exact: true }).click();
        await page.getByRole('group', { name: 'Perangkat terminal' }).getByRole('button', { name: 'Router CLI', exact: true }).click();
        for (const commandText of vendor.route) await command(page, commandText);
        const lines = (await page.getByRole('log').textContent() ?? '').split('\n');
        expect(lines.some((line) => /192\.0\.2\.0\/24.*203\.0\.113\.1/.test(line))).toBe(true);
        await expectNoDiagnosis(page.getByRole('main'), ticket);
      }
    });
  }
}

test('NOC mode shows raw failures and reveals the cause only in the assessment', async ({ page }) => {
  const ticket = tickets[1];
  await page.goto('./');
  await openTicket(page, ticket);
  await page.getByRole('button', { name: 'Jalankan semua probe' }).click();
  await expect(page.getByText(/request timed out|100% packet loss/i).first()).toBeVisible();
  await expect(page.getByText(/curl:.*timed out|curl:.*resolve/i).first()).toBeVisible();
  await expect(page.getByText('Pembahasan', { exact: true })).toHaveCount(0);
  await expectNoDiagnosis(page.getByRole('main'), ticket);
  await page.getByRole('button', { name: 'Periksa penyelesaian' }).click();
  await expect(page.getByText('Pembahasan', { exact: true })).toBeVisible();
  await expect(page.getByText(/translasi sumber tidak mencakup subnet PC pelanggan/i)).toBeVisible();
});

test('learning mode persists and shows hints progressively', async ({ page }) => {
  const ticket = tickets[1];
  await page.goto('./');
  await openTicket(page, ticket);
  const learning = page.getByRole('button', { name: 'Mode belajar', exact: true });
  await learning.click();
  await expect(learning).toHaveAttribute('aria-pressed', 'true');
  const hints = page.locator('details').filter({ hasText: 'Petunjuk bertahap' });
  await hints.getByText('Petunjuk bertahap', { exact: true }).click();
  await expect(hints.getByRole('listitem')).toHaveCount(0);
  await hints.getByRole('button', { name: 'Tampilkan petunjuk pertama' }).click();
  await expect(hints.getByRole('listitem')).toHaveCount(1);
  await expectNoDiagnosis(page.getByRole('main'), ticket);
  await hints.getByRole('button', { name: 'Tampilkan petunjuk berikutnya' }).click();
  await expect(hints.getByRole('listitem')).toHaveCount(2);
  await expect(page.getByText('Pembahasan', { exact: true })).toHaveCount(0);
  await expectNoDiagnosis(page.getByRole('main'), ticket);
  const notes = 'Sesi untuk menguji pilihan mode.';
  await page.getByRole('textbox', { name: 'Catatan handover' }).fill(notes);
  await expect.poll(async () => (await storedAttempt(page))?.notes).toBe(notes);
  await page.reload();
  await page.getByRole('button', { name: 'Lanjutkan sesi' }).click();
  await expect(learning).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Petunjuk bertahap', { exact: true })).toBeVisible();
});

test('opening a v1 attempt neutralizes saved probe and CLI explanations', async ({ page }) => {
  const ticket = tickets[1];
  const notes = 'Bukti operator dari sesi alpha.';
  const legacyDetail = 'Trafik PC keluar tanpa translasi sumber yang sesuai. ISP tidak memiliki rute balik.';
  await page.goto('./');
  await openTicket(page, ticket);
  await page.getByRole('textbox', { name: 'Catatan handover' }).fill(notes);
  await expect.poll(async () => (await storedAttempt(page))?.notes).toBe(notes);
  const saved = await storedAttempt(page);
  await writeStoredAttempt(page, {
    from: 'current-v2', to: 'current', removeSource: true, removeCheckpoints: true,
    patch: {
      version: 1,
      evidence: [{ id: 'client-internet', origin: 'a', revision: saved?.revision, ok: false, detail: legacyDetail }],
      clientLog: ['PC-A> curl status.lab.test', legacyDetail, 'PC-A> ping status.lab.test', `DNS: ${legacyDetail}`],
      routerLog: ['[admin@MikroTik] > client a nslookup status.lab.test', legacyDetail],
    },
  });

  await page.reload();
  await page.getByRole('button', { name: 'Lanjutkan sesi' }).click();
  await expect(page.getByRole('textbox', { name: 'Catatan handover' })).toHaveValue(notes);
  await expect(page.getByLabel('Gagal', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('log')).toContainText('client a nslookup status.lab.test');
  await expectNoDiagnosis(page.getByRole('main'), ticket);
  await page.getByRole('group', { name: 'Perangkat terminal' }).getByRole('button', { name: 'PC A', exact: true }).click();
  await expect(page.getByRole('log')).toContainText('curl status.lab.test');
  await expectNoDiagnosis(page.getByRole('main'), ticket);
  await checkHandover(page, ticket);
  await expect.poll(async () => (await storedAttempt(page))?.evidence[0]).toMatchObject({
    id: 'client-internet', origin: 'a', status: 'failed', rawOutput: expect.any(String),
  });
  expect((await storedAttempt(page))?.key).toBe(saved?.key);
  expect(await storedAttempt(page, 'current')).toMatchObject({
    version: 1, key: saved?.key, notes, evidence: [{ detail: legacyDetail }],
  });

  await writeStoredAttempt(page, {
    from: 'current', to: 'current', patch: { key: 'legacy-build-attempt', notes: 'Catatan baru dari versi lama.' },
  });
  await page.reload();
  await page.getByRole('button', { name: 'Lanjutkan sesi' }).click();
  await expect(page.getByRole('textbox', { name: 'Catatan handover' })).toHaveValue(notes);
  await expectNoDiagnosis(page.getByRole('main'), ticket);
  expect((await storedAttempt(page))?.key).toBe(saved?.key);
  expect(await storedAttempt(page, 'current')).toMatchObject({
    version: 1, key: 'legacy-build-attempt', notes: 'Catatan baru dari versi lama.',
  });
});

test('an existing v2 attempt in the previous slot moves forward intact', async ({ page }) => {
  const ticket = tickets[1];
  const notes = 'Percobaan v2 dari versi awal refactor.';
  await page.goto('./');
  await openTicket(page, ticket);
  await page.getByRole('textbox', { name: 'Catatan handover' }).fill(notes);
  await expect.poll(async () => (await storedAttempt(page))?.notes).toBe(notes);
  const key = (await storedAttempt(page))?.key;
  await writeStoredAttempt(page, { from: 'current-v2', to: 'current', removeSource: true, patch: {} });

  await page.reload();
  await page.getByRole('button', { name: 'Lanjutkan sesi' }).click();
  await expect(page.getByRole('textbox', { name: 'Catatan handover' })).toHaveValue(notes);
  await expectNoDiagnosis(page.getByRole('main'), ticket);
  await expect.poll(() => storedAttempt(page)).toMatchObject({ version: 2, key, notes });
});
