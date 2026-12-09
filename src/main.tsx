import { lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, ArrowDownRight, ArrowRight, BookOpen, Clock3, Layers3, Radio, Router, Terminal, Workflow } from 'lucide-react';
import { findScenario, scenarios, vendors, type Scenario } from './catalog';
import type { Vendor } from './engine';
import { Topology } from './Topology';
import { loadAttempt, makeAttempt, saveAttempt, type Attempt } from './session';
import './styles.css';

type Page = 'catalog' | 'curriculum' | 'workspace';
const LabWorkspace = lazy(async () => ({ default: (await import('./LabWorkspace')).LabWorkspace }));

const filters = ['Semua kasus', 'Provisioning', 'Troubleshooting', 'Eskalasi'] as const;
const curriculum = [
  { title: 'Operasi NOC', note: 'Alpha tersedia', subjects: 'Provisioning WAN statis, interface, default route, NAT, DNS, dan eskalasi upstream.', icon: Radio },
  { title: 'CCNA 200-301', note: 'Direncanakan', subjects: 'Dual-stack, switching, OSPF, akses, layanan, monitoring, dan otomasi.', icon: Layers3 },
  { title: 'CCNP Enterprise & Service Provider', note: 'Direncanakan', subjects: 'Routing lanjut, network assurance, SD-WAN, backbone, dan VPN pelanggan.', icon: Workflow },
  { title: 'Jalur Cisco spesialis', note: 'Direncanakan', subjects: 'Automation, Data Center, Security, Cybersecurity, Wireless, dan Collaboration.', icon: BookOpen },
];

function App() {
  const [page, setPage] = useState<Page>('catalog');
  const [vendor, setVendor] = useState<Vendor>('mikrotik');
  const [filter, setFilter] = useState<(typeof filters)[number]>('Semua kasus');
  const [attempt, setAttempt] = useState<Attempt>();
  const [ready, setReady] = useState(false);
  const [storageWarning, setStorageWarning] = useState(false);
  const [candidate, setCandidate] = useState<Scenario>();

  useEffect(() => {
    let active = true;
    loadAttempt().then((record) => {
      if (!active || !record) return;
      setAttempt(record);
      setVendor(record.vendor);
    }).catch(() => {
      if (active) setStorageWarning(true);
    }).finally(() => {
      if (active) setReady(true);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (ready && attempt) void saveAttempt(attempt).catch(() => setStorageWarning(true));
  }, [attempt, ready]);

  function navigate(next: Page) {
    setPage(next);
    setCandidate(undefined);
    window.scrollTo(0, 0);
  }

  function start(scenario: Scenario, replace = false) {
    if (attempt?.vendor === vendor && attempt.scenario === scenario.id) {
      navigate('workspace');
      return;
    }
    if (attempt && !replace) {
      setCandidate(scenario);
      return;
    }
    setAttempt(makeAttempt(vendor, scenario.id));
    navigate('workspace');
  }

  const activeScenario = findScenario(attempt?.scenario);
  const filtered = scenarios.filter((item) => filter === 'Semua kasus' || item.mode === filter);

  return (
    <>
      <header className="site-header">
        <div className="frame navigation">
          <button type="button" className="brand" onClick={() => navigate('catalog')}>
            <span className="brand-symbol"><Workflow size={22} strokeWidth={2.3} /></span><span>Lab NOC Web</span>
          </button>
          <nav aria-label="Navigasi utama">
            <button type="button" aria-current={page === 'catalog' ? 'page' : undefined} onClick={() => navigate('catalog')}>Katalog</button>
            <button type="button" aria-current={page === 'curriculum' ? 'page' : undefined} onClick={() => navigate('curriculum')}>Kurikulum</button>
            {attempt && <button type="button" aria-current={page === 'workspace' ? 'page' : undefined} onClick={() => navigate('workspace')}>Workspace</button>}
          </nav>
          <span className="edition"><i /> Alpha 0.1</span>
        </div>
      </header>
      <main className="frame">
        {storageWarning && <p className="notice" role="status">Penyimpanan lokal tidak tersedia. Ekspor handover sebelum meninggalkan halaman.</p>}
        {page === 'catalog' && (
          <>
            <section className="hero">
              <div className="hero-copy">
                <p className="eyebrow"><Activity size={16} /> Simulator jaringan multivendor</p>
                <h1>Latihan sebelum<br />masuk shift.</h1>
                <p>Pilih tiket, periksa CLI router, dan buktikan koneksi pulih dari sisi pelanggan.</p>
                <a className="primary-button hero-button" href="#lab-catalog">Pilih kasus <ArrowDownRight size={17} /></a>
              </div>
              <div className="hero-diagram">
                <div className="diagram-caption"><Router size={18} /> Denah lab <span>Jaringan simulasi</span></div>
                <Topology />
                <p className="diagram-foot"><Terminal size={16} /> CLI per vendor <span>•</span> <Activity size={16} /> Probe dari PC dan router</p>
              </div>
            </section>
            {attempt && activeScenario && <div className="resume-strip">
              <span className="small-glyph"><Clock3 size={19} /></span>
              <div><b>{activeScenario.title}</b><small>Percobaan tersimpan · {vendors[attempt.vendor].name}</small></div>
              <button type="button" className="secondary-button" onClick={() => navigate('workspace')}>Lanjutkan sesi <ArrowRight size={16} /></button>
            </div>}
            <section className="catalog" id="lab-catalog">
              <div className="catalog-head">
                <div><h2>Katalog lab</h2><p>Gunakan profil perangkat yang ingin kamu latih.</p></div>
                <div className="vendor-picker" aria-label="Profil perangkat">
                  {(Object.keys(vendors) as Vendor[]).map((item) => <button key={item} type="button" aria-pressed={vendor === item} onClick={() => setVendor(item)}>{vendors[item].name}</button>)}
                </div>
              </div>
              <div className="filter-row" aria-label="Jenis kasus">
                {filters.map((item) => <button key={item} type="button" aria-pressed={filter === item} onClick={() => setFilter(item)}>{item}</button>)}
                <span>{filtered.length} kasus</span>
              </div>
              {candidate && <div className="notice reset-notice" role="alert">
                <span>Membuka {candidate.title} akan mengganti percobaan yang tersimpan.</span>
                <button type="button" className="secondary-button" onClick={() => setCandidate(undefined)}>Batal</button>
                <button type="button" className="primary-button" onClick={() => start(candidate, true)}>Mulai dan ganti sesi</button>
              </div>}
              <div className="lab-cards">
                {filtered.map((item) => (
                  <article className="lab-card" key={item.id}>
                    <div className="card-meta"><span>{item.code}</span><span className={`mode mode-${item.mode.toLowerCase()}`}>{item.mode}</span></div>
                    <h3>{item.title}</h3>
                    <p>{item.summary}</p>
                    <div className="card-footer">
                      <div><span><Clock3 size={14} /> {item.minutes} mnt</span><span>{item.topic}</span></div>
                      <button type="button" className="open-lab" disabled={!ready} aria-label={`Buka lab ${item.title}`} onClick={() => start(item)}><ArrowRight size={19} /></button>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          </>
        )}
        {page === 'curriculum' && <section className="curriculum-page">
          <p className="eyebrow"><BookOpen size={17} /> Jalur belajar</p>
          <h1>Kurikulum</h1>
          <div className="curriculum-list">
            {curriculum.map(({ title, note, subjects, icon: Icon }) => <article key={title}>
              <span className="small-glyph"><Icon size={22} /></span><div><h2>{title}</h2><p>{subjects}</p></div><span className="mode">{note}</span>
            </article>)}
          </div>
        </section>}
        {page === 'workspace' && attempt && activeScenario && (
          <Suspense fallback={<p className="notice" role="status">Membuka workspace…</p>}>
            <LabWorkspace key={attempt.key} attempt={attempt} scenario={activeScenario} setAttempt={setAttempt}
              onBack={() => navigate('catalog')} onReset={() => setAttempt(makeAttempt(attempt.vendor, attempt.scenario))} />
          </Suspense>
        )}
      </main>
      <footer className="frame site-footer"><span>Lab NOC Web</span><span>RouterOS · IOS XE · Huawei VRP</span></footer>
    </>
  );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<App />);
