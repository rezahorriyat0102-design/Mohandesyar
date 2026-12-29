import { useEffect, useState } from 'react';
import { db, type Project } from './db/db';
import { ToastProvider } from './components/ui';
import { useCurrentProject } from './lib/store';
import { formatJalaliWithDay } from './lib/jalali';
import { LOGO } from './lib/brand';
import DashboardPage from './pages/DashboardPage';
import ComparePage from './pages/ComparePage';
import ProjectsPage from './pages/ProjectsPage';
import BoqPage from './pages/BoqPage';
import MetrePage from './pages/MetrePage';
import ReportsPage from './pages/ReportsPage';
import CalculatorPage from './pages/CalculatorPage';
import CertificatePage from './pages/CertificatePage';
import DxfPage from './pages/DxfPage';
import DefectPage from './pages/DefectPage';
import ListingPage from './pages/ListingPage';
import CpmPage from './pages/CpmPage';
import SurveyPage from './pages/SurveyPage';
import ExamPage from './pages/ExamPage';
import SettingsPage from './pages/SettingsPage';


type Tab = 'dashboard' | 'compare' | 'projects' | 'boq' | 'dxf' | 'inspect' | 'listing' | 'cpm' | 'survey' | 'reports' | 'cert' | 'calc' | 'exam' | 'metre' | 'settings';

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'dashboard', label: 'داشبورد', icon: '🏠' },
  { id: 'projects', label: 'پروژه‌ها', icon: '📁' },
  { id: 'compare', label: 'مقایسه', icon: '📊' },
  { id: 'metre', label: 'مترهٔ نو', icon: '📏' },
  { id: 'dxf', label: 'نقشه', icon: '🗺️' },
  { id: 'inspect', label: 'بازرسی', icon: '📷' },
  { id: 'listing', label: 'لیستوفر', icon: '📦' },
  { id: 'cpm', label: 'زمان‌بندی', icon: '📊' },
  { id: 'survey', label: 'نقشه‌برداری', icon: '🌐' },
  { id: 'reports', label: 'گزارش', icon: '📝' },
  { id: 'cert', label: 'صورت‌وضعیت', icon: '🧾' },
  { id: 'calc', label: 'حساب', icon: '🧮' },
  { id: 'exam', label: 'آزمون', icon: '🎓' },
];

const TITLES: Record<Tab, string> = {
  dashboard: 'داشبورد',
  projects: 'پروژه‌ها',
  compare: 'مقایسهٔ پروژه‌ها',
  boq: 'فهرست بها',
  metre: 'متره و برآورد مصالح',
  dxf: 'تحلیل نقشهٔ DXF',
  inspect: 'بازرسی فنی عکس کارگاه',
  listing: 'لیستوفر مصالح',
  cpm: 'برنامهٔ زمانی و مسیر بحرانی',
  survey: 'نقشه‌برداری و محاسبهٔ احجام',
  reports: 'گزارش روزانه',
  cert: 'صورت‌وضعیت کارکرد',
  calc: 'ماشین‌حساب مهندسی',
  exam: 'آزمون نظام مهندسی معماری',
  settings: 'تنظیمات',
};

export default function App() {
  const [tab, setTab] = useState<Tab>('dashboard');
  const [projectId, setCurrent] = useCurrentProject();
  const [project, setProject] = useState<Project | null>(null);

  useEffect(() => {
    let alive = true;
    if (!projectId) { setProject(null); return; }
    db.projects.get(projectId).then((p) => { if (alive) setProject(p ?? null); });
    return () => { alive = false; };
  }, [projectId]);

  /* دکمهٔ برگشت گوشی (و دکمهٔ back مرورگر) بین بخش‌ها کار کند */
  useEffect(() => {
    const onPop = () => {
      const st = (history.state ?? {}) as { tab?: Tab };
      setTab(st.tab ?? 'dashboard');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const go = (t: Tab) => {
    if (t === tab) return;
    try {
      history.pushState({ tab: t }, '', '');
    } catch { /* در فایل محلی ممکن است مجاز نباشد */ }
    setTab(t);
  };

  const openProject = (id: number) => {
    setCurrent(id);
    go('boq');
  };

  const body = () => {
    switch (tab) {
      case 'dashboard':
        return <DashboardPage onGoto={(t) => go(t as Tab)} />;
      case 'projects':
        return <ProjectsPage onOpen={openProject} />;
      case 'compare':
        return <ComparePage onOpen={openProject} />;
      case 'boq':
        return projectId ? <BoqPage projectId={projectId} /> : <NeedProject onGoto={() => go('projects')} />;
      case 'metre':
        return project ? <MetrePage project={project} /> : <NeedProject onGoto={() => go('projects')} />;
      case 'dxf':
        return projectId ? <DxfPage projectId={projectId} /> : <NeedProject onGoto={() => go('projects')} />;
      case 'inspect':
        return projectId ? <DefectPage projectId={projectId} /> : <NeedProject onGoto={() => go('projects')} />;
      case 'listing':
        return projectId ? <ListingPage projectId={projectId} /> : <NeedProject onGoto={() => go('projects')} />;
      case 'cpm':
        return projectId ? <CpmPage projectId={projectId} /> : <NeedProject onGoto={() => go('projects')} />;
      case 'survey':
        return projectId ? <SurveyPage projectId={projectId} /> : <NeedProject onGoto={() => go('projects')} />;
      case 'reports':
        return project ? <ReportsPage project={project} /> : <NeedProject onGoto={() => go('projects')} />;
      case 'cert':
        return project ? <CertificatePage project={project} /> : <NeedProject onGoto={() => go('projects')} />;
      case 'calc':
        return <CalculatorPage />;
      case 'exam':
        return <ExamPage />;
      case 'settings':
        return <SettingsPage />;
    }
  };

  return (
    <ToastProvider>
      <div className="app">
        <header className="topbar">
          <div className="topbar-row">
            <div className="topbar-brand">
              <img className="brand-logo" src={LOGO} alt="مهندس‌یار" />
              <div>
                <h1>{TITLES[tab]}</h1>
              <div className="sub">
                {formatJalaliWithDay(new Date())}
                {project && tab !== 'projects' && tab !== 'calc' && tab !== 'settings' ? ` · ${project.name}` : ''}
              </div>
              </div>
            </div>
            <div className="topbar-actions">
              {tab !== 'boq' && projectId && (
                <button className="icon-btn" style={{ background: 'rgba(255,255,255,.16)', color: '#fff', border: 0 }}
                  onClick={() => go('boq')} title="فهرست بها">📋</button>
              )}
              <button className="icon-btn" style={{ background: 'rgba(255,255,255,.16)', color: '#fff', border: 0 }}
                onClick={() => go('settings')} title="تنظیمات">⚙️</button>
            </div>
          </div>
        </header>

        {body()}

        <footer className="app-footer">
          <span className="app-footer-name">reza horriyat</span>
          <span className="app-footer-sep">·</span>
          <span>مهندس‌یار</span>
        </footer>

        <nav className="nav">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id || (tab === 'boq' && t.id === 'projects') ? 'active' : ''}
              onClick={() => go(t.id)}>
              <span className="ico">{t.icon}</span>
              <span>{t.label}</span>
            </button>
          ))}
        </nav>
      </div>
    </ToastProvider>
  );
}

function NeedProject({ onGoto }: { onGoto: () => void }) {
  return (
    <div className="page">
      <div className="empty">
        <div className="ico">📁</div>
        <h3 style={{ margin: '0 0 4px', fontSize: 15, color: 'var(--text)' }}>اول یک پروژه انتخاب کنید</h3>
        <p>
          برای متره، فهرست بها، صورت‌وضعیت و گزارش روزانه باید یک پروژه فعال داشته باشید. اگر هنوز
          پروژه‌ای نساخته‌اید، از همین صفحه یکی بسازید.
        </p>
        <button className="btn btn-primary" onClick={onGoto}>رفتن به پروژه‌ها</button>
      </div>
    </div>
  );
}
