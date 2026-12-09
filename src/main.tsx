import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowRight, Workflow } from 'lucide-react';
import { findScenario, scenarios, vendors, type Scenario } from './catalog';
import type { Vendor } from './engine';
import { loadAttempt, loadTrainingMode, makeAttempt, saveAttempt, saveTrainingMode, type Attempt, type TrainingMode } from './session';
import './styles.css';

type Page = 'catalog' | 'curriculum' | 'workspace';
const LabWorkspace = lazy(async () => ({ default: (await import('./LabWorkspace')).LabWorkspace }));

const filters = ['Semua kasus', 'Provisioning', 'Troubleshooting', 'Eskalasi'] as const;
const curriculum = [
  { title: 'Operasi NOC', note: 'Alpha tersedia', subjects: 'Provisioning WAN statis, interface, default route, NAT, DNS, dan eskalasi upstream.' },
  { title: 'CCNA 200-301', note: 'Direncanakan', subjects: 'Dual-stack, switching, OSPF, akses, layanan, monitoring, dan otomasi.' },
  { title: 'CCNP Enterprise & Service Provider', note: 'Direncanakan', subjects: 'Routing lanjut, network assurance, SD-WAN, backbone, dan VPN pelanggan.' },
  { title: 'Jalur Cisco spesialis', note: 'Direncanakan', subjects: 'Automation, Data Center, Security, Cybersecurity, Wireless, dan Collaboration.' },
];

function App() {
  const mainContent = useRef<HTMLElement>(null);
  const [page, setPage] = useState<Page>('catalog');
  const [vendor, setVendor] = useState<Vendor>('mikrotik');
  const [filter, setFilter] = useState<(typeof filters)[number]>('Semua kasus');
  const [attempt, setAttempt] = useState<Attempt>();
  const [ready, setReady] = useState(false);
  const [storageWarning, setStorageWarning] = useState(false);
  const [candidate, setCandidate] = useState<Scenario>();
  const [trainingMode, setTrainingMode] = useState(loadTrainingMode);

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
    mainContent.current?.focus({ preventScroll: true });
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

  function changeTrainingMode(mode: TrainingMode) {
    setTrainingMode(mode);
    saveTrainingMode(mode);
  }

  const activeScenario = findScenario(attempt?.scenario);
  const filtered = scenarios.filter((item) => filter === 'Semua kasus' || item.mode === filter);

  return (
    <>
      <header className="site-header">
        <a className="skip-link" href="#main-content">Lompat ke isi</a>
        <div className="frame navigation">
          <button type="button" className="brand" onClick={() => navigate('catalog')}>
            <span className="brand-symbol"><Workflow size={22} strokeWidth={2.3} /></span><span>Lab NOC Web</span>
          </button>
          <nav aria-label="Navigasi utama">
            <button type="button" aria-current={page === 'catalog' ? 'page' : undefined} onClick={() => navigate('catalog')}>Katalog</button>
            <button type="button" aria-current={page === 'curriculum' ? 'page' : undefined} onClick={() => navigate('curriculum')}>Kurikulum</button>
            {attempt && <button type="button" aria-current={page === 'workspace' ? 'page' : undefined} onClick={() => navigate('workspace')}>Workspace</button>}
          </nav>
        </div>
      </header>
      <main ref={mainContent} className="frame" id="main-content" tabIndex={-1}>
        {storageWarning && <p className="notice" role="status">Penyimpanan lokal tidak tersedia. Ekspor handover sebelum meninggalkan halaman.</p>}
        {page === 'catalog' && (
          <section className="catalog page-body" aria-labelledby="catalog-title">
            <div className="catalog-head">
              <div>
                <h1 id="catalog-title">Katalog lab</h1>
                <p>Pilih perangkat dan tiket untuk latihan konfigurasi atau troubleshooting.</p>
              </div>
              <div className="profile">
                <span id="profile-label">Profil perangkat</span>
                <div className="vendor-picker" role="group" aria-labelledby="profile-label">
                  {(Object.keys(vendors) as Vendor[]).map((item) => (
                    <button key={item} type="button" aria-pressed={vendor === item} onClick={() => {
                      setVendor(item);
                      setCandidate(undefined);
                    }}>{vendors[item].name}</button>
                  ))}
                </div>
              </div>
            </div>
            {attempt && activeScenario && <div className="resume-strip">
              <div><small>Sesi tersimpan · {vendors[attempt.vendor].name}</small><b>{activeScenario.title}</b></div>
              <button type="button" className="text-button" onClick={() => navigate('workspace')}>Lanjutkan sesi <ArrowRight size={16} /></button>
            </div>}
            <div className="filter-row" role="group" aria-label="Jenis kasus">
              {filters.map((item) => <button key={item} type="button" aria-pressed={filter === item} onClick={() => {
                setFilter(item);
                setCandidate(undefined);
              }}>{item}</button>)}
              <span>{filtered.length} kasus</span>
            </div>
            <ul className="lab-list" aria-label="Kasus latihan">
              {filtered.map((item) => (
                <li className="lab-list-item" key={item.id}>
                  <article className="lab-row">
                    <span className="case-code">{item.code}</span>
                    <div className="lab-description"><h2>{item.title}</h2><p>{item.summary}</p></div>
                    <p className="lab-meta">{item.minutes} menit</p>
                    <button type="button" className="secondary-button open-lab" disabled={!ready} aria-label={`Buka lab ${item.title}`} onClick={() => start(item)}>
                      Buka lab <ArrowRight size={15} />
                    </button>
                  </article>
                  {candidate?.id === item.id && <div className="notice reset-notice" role="alert">
                    <span>Membuka lab ini akan mengganti percobaan yang tersimpan.</span>
                    <button type="button" className="secondary-button" onClick={() => setCandidate(undefined)}>Batal</button>
                    <button type="button" className="primary-button" onClick={() => start(candidate, true)}>Mulai dan ganti sesi</button>
                  </div>}
                </li>
              ))}
            </ul>
          </section>
        )}
        {page === 'curriculum' && <section className="curriculum-page page-body">
          <h1>Kurikulum</h1>
          <div className="curriculum-list">
            {curriculum.map(({ title, note, subjects }) => <article key={title}>
              <div><h2>{title}</h2><p>{subjects}</p></div><span className="curriculum-status">{note}</span>
            </article>)}
          </div>
        </section>}
        {page === 'workspace' && attempt && activeScenario && (
          <Suspense fallback={<p className="notice" role="status">Membuka workspace…</p>}>
            <LabWorkspace key={attempt.key} attempt={attempt} scenario={activeScenario} setAttempt={setAttempt}
              trainingMode={trainingMode} onTrainingMode={changeTrainingMode}
              onBack={() => navigate('catalog')} onReset={() => setAttempt(makeAttempt(attempt.vendor, attempt.scenario))} />
          </Suspense>
        )}
      </main>
      <footer className="frame site-footer"><span>Lab NOC Web</span><span>Alpha 0.1</span></footer>
    </>
  );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<App />);
