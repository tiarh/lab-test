import { expect, test, type Locator, type Page } from '@playwright/test';

const officeTicket = 'Layanan kantor tidak bisa dibuka';
const nodes = ['PC A', 'PC B', 'Router CPE', 'Gateway ISP', 'Resolver DNS', 'Layanan web'] as const;
type Device = typeof nodes[number];

function node(topology: Locator, name: Device) {
  return topology.getByRole('button', { name: `Buka konsol ${name}`, exact: true });
}

async function openLab(page: Page, vendor = 'MikroTik', ticket = officeTicket) {
  await page.goto('./');
  await page.getByRole('button', { name: vendor, exact: true }).click();
  await page.getByRole('button', { name: `Buka lab ${ticket}` }).click();
  const topology = page.getByRole('region', { name: 'Topologi jaringan', exact: true });
  await expect(topology).toBeVisible();
  return topology;
}

async function command(page: Page, text: string, device: 'router' | 'pc' = 'router') {
  const input = page.getByRole('textbox', { name: device === 'router' ? 'Perintah CLI' : 'Perintah PC' });
  const output = page.getByRole('log', { name: 'Output terminal' });
  const count = async () => (await output.textContent() ?? '').split('\n')
    .filter((line) => ['>', '#', ']'].some((prompt) => line.endsWith(`${prompt} ${text}`))).length;
  const before = await count();
  await input.fill(text);
  await input.press('Enter');
  await expect.poll(count).toBeGreaterThan(before);
  return output;
}

test('topology buttons open the correct console by click and keyboard', async ({ page }) => {
  const topology = await openLab(page);
  const terminalTabs = page.getByRole('group', { name: 'Perangkat terminal' });
  const terminalToggle = page.getByRole('button', { name: 'Terminal', exact: true });
  for (const name of nodes) await expect(node(topology, name)).toBeVisible();
  await expect(node(topology, 'PC A')).toHaveAccessibleDescription('192.168.10.10/24');
  const terminalForm = page.getByRole('region', { name: 'Terminal latihan' });
  const [topologyBox, consoleBox] = await Promise.all([topology.boundingBox(), terminalForm.boundingBox()]);
  expect(topologyBox?.y).toBeLessThan(consoleBox?.y ?? 0);

  await page.getByRole('button', { name: 'Konfigurasi', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Konfigurasi perangkat' })).toBeVisible();
  const firstPc = node(topology, 'PC A');
  await firstPc.focus();
  await expect(firstPc).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(terminalToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('group', { name: 'Area konsol' })).toBeFocused();
  await expect(firstPc).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('region', { name: 'Konfigurasi perangkat' })).toBeHidden();
  await expect(terminalTabs.getByRole('button', { name: 'PC A', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(await command(page, 'ipconfig', 'pc')).toContainText('192.168.10.10');

  await node(topology, 'PC B').click();
  await expect(terminalTabs.getByRole('button', { name: 'PC B', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(await command(page, 'ipconfig', 'pc')).toContainText('192.168.10.20');

  await node(topology, 'Router CPE').click();
  await expect(terminalTabs.getByRole('button', { name: 'Router CLI', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('textbox', { name: 'Perintah CLI', exact: true })).toBeVisible();

  for (const name of ['Gateway ISP', 'Resolver DNS', 'Layanan web'] as const) {
    await node(topology, name).click();
    await expect(node(topology, name)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('log', { name: 'Output terminal' })).toContainText(name);
    await expect(page.getByRole('log', { name: 'Output terminal' })).toContainText(/baca saja/i);
    await expect(page.getByRole('textbox', { name: 'Perintah CLI', exact: true })).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Perintah PC', exact: true })).toHaveCount(0);
    await expect(page.getByText('Pembahasan', { exact: true })).toHaveCount(0);
  }

  await terminalTabs.getByRole('button', { name: 'Router CLI', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Perintah CLI', exact: true })).toBeVisible();
});

test('WAN link and administrative status follow CLI without treating reachability as link state', async ({ page }) => {
  const topology = await openLab(page);
  const wan = topology.getByRole('group', { name: 'Tautan WAN', exact: true });
  await expect(wan).toContainText('Administratif aktif');
  await expect(wan).toContainText('Link aktif');

  await command(page, '/interface disable ether1');
  await expect(wan).toContainText('Administratif nonaktif');
  await expect(wan).toContainText('Link turun');

  await command(page, '/interface enable ether1');
  await expect(wan).toContainText('Administratif aktif');
  await expect(wan).toContainText('Link aktif');

  await command(page, '/ip address add address=203.0.113.18/30 interface=ether1');
  await expect(wan).toContainText('203.0.113.18/30');
  await expect(wan).toContainText('Administratif aktif');
  await expect(wan).toContainText('Link aktif');
  const probe = page.getByRole('button', { name: 'Uji Gateway ISP · Router → next hop', exact: true });
  await probe.click();
  await expect(probe.locator('..').getByLabel('Gagal', { exact: true })).toBeVisible();
  await expect(wan).toContainText('Link aktif');
});

const profiles = [
  { vendor: 'MikroTik', lan: 'ether2', wan: 'ether1' },
  { vendor: 'Cisco', lan: 'GigabitEthernet0/1', wan: 'GigabitEthernet0/0' },
  { vendor: 'Huawei', lan: 'GigabitEthernet0/0/1', wan: 'GigabitEthernet0/0/0' },
] as const;

for (const profile of profiles) {
  test(`${profile.vendor} topology identifies interfaces, endpoints, and unknown upstream links`, async ({ page }) => {
    const topology = await openLab(page, profile.vendor);
    const firstLan = topology.getByRole('group', { name: 'Tautan LAN PC A', exact: true });
    const secondLan = topology.getByRole('group', { name: 'Tautan LAN PC B', exact: true });
    const wan = topology.getByRole('group', { name: 'Tautan WAN', exact: true });
    await expect(firstLan).toContainText(profile.lan);
    await expect(firstLan).toContainText('192.168.10.1/24');
    await expect(node(topology, 'PC A')).toContainText('192.168.10.10');
    await expect(secondLan).toContainText(profile.lan);
    await expect(secondLan).toContainText('192.168.10.1/24');
    await expect(node(topology, 'PC B')).toContainText('192.168.10.20');
    await expect(wan).toContainText(profile.wan);
    await expect(wan).toContainText('203.0.113.2');
    await expect(node(topology, 'Gateway ISP')).toContainText('203.0.113.1');
    const resolver = topology.getByRole('group', { name: 'Tautan ke Resolver DNS', exact: true });
    const service = topology.getByRole('group', { name: 'Tautan ke Layanan', exact: true });
    for (const upstream of [resolver, service]) await expect(upstream).toContainText('Link tidak dipantau');
    await expect(topology).toContainText('198.51.100.53');
    await expect(topology).toContainText('198.51.100.80');
  });
}

test('topology is usable on mobile and the extra consoles do not reveal the upstream answer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const topology = await openLab(page, 'MikroTik', 'Layanan eksternal tidak merespons');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const rawSurfaces = /gangguan berada di sisi upstream|perubahan tidak diperlukan|nilai eskalasi|tujuan di sisi upstream belum bisa dijangkau/i;
  const exposedTopology = await topology.evaluate((element) => [
    element.textContent,
    ...[...element.querySelectorAll('[title], [aria-label]')].flatMap(
      (item) => [item.getAttribute('title'), item.getAttribute('aria-label')],
    ),
  ].join('\n'));
  expect(exposedTopology).not.toMatch(rawSurfaces);
  await node(topology, 'Router CPE').focus();
  await page.keyboard.press('Tab');
  await expect(node(topology, 'Gateway ISP')).toBeFocused();
  for (const name of ['Gateway ISP', 'Resolver DNS', 'Layanan web'] as const) {
    await node(topology, name).focus();
    await expect(node(topology, name)).toBeFocused();
    await page.keyboard.press('Space');
    const log = page.getByRole('log', { name: 'Output terminal' });
    await expect(log).toContainText(name);
    await expect(log).not.toContainText(rawSurfaces);
    await expect(page.getByRole('button', { name: 'Periksa penyelesaian', exact: true })).toBeVisible();
  }
});
