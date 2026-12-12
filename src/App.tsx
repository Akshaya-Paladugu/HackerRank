import { useMemo, useState } from 'react';
import {
  BarChart3,
  Bot,
  Briefcase,
  CheckSquare,
  FileSpreadsheet,
  FlaskConical,
  LayoutDashboard,
  Menu,
  Palette,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { AgentWorkspace } from './components/AgentWorkspace.tsx';
import { BudgetOptimizationView } from './components/BudgetOptimizationView.tsx';
import { CampaignIntelligence } from './components/CampaignIntelligence.tsx';
import { ClientManagement } from './components/ClientManagement.tsx';
import { CreativeIntelligenceView } from './components/CreativeIntelligenceView.tsx';
import { EvaluationCenterView } from './components/EvaluationCenterView.tsx';
import { ExecutiveOverview } from './components/ExecutiveOverview.tsx';
import { ExperimentRecommendationsView } from './components/ExperimentRecommendationsView.tsx';
import { ReportsExportView } from './components/ReportsExportView.tsx';
import { generateDemoDataset } from './shared/demoData.ts';
import type { CampaignDataset } from './shared/types.ts';

type SectionId =
  | 'overview'
  | 'clients'
  | 'campaigns'
  | 'agent'
  | 'optimize'
  | 'creative'
  | 'experiments'
  | 'evaluation'
  | 'reports';

const NAV_ITEMS: Array<{ id: SectionId; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Executive Overview', icon: LayoutDashboard },
  { id: 'clients', label: 'Client Management', icon: Briefcase },
  { id: 'campaigns', label: 'Campaign Intelligence', icon: BarChart3 },
  { id: 'agent', label: 'AI Agent Workspace', icon: Bot },
  { id: 'optimize', label: 'Budget Optimization', icon: SlidersHorizontal },
  { id: 'creative', label: 'Creative Intelligence', icon: Palette },
  { id: 'experiments', label: 'Experiment Recommendations', icon: FlaskConical },
  { id: 'evaluation', label: 'Evaluation Center', icon: CheckSquare },
  { id: 'reports', label: 'Reports and Export', icon: FileSpreadsheet },
];

const STORAGE_KEY = 'campaigniq_uploaded_dataset_v1';

function loadInitialDataset(): CampaignDataset {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as CampaignDataset;
      if (parsed && Array.isArray(parsed.clients) && parsed.clients.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Ignore storage read errors and fall back to synthetic DEMO DATA
  }
  return generateDemoDataset();
}

export default function App() {
  const demoDataset = useMemo(() => generateDemoDataset(), []);
  const [dataset, setDataset] = useState<CampaignDataset>(() => loadInitialDataset());
  const [activeSection, setActiveSection] = useState<SectionId>('overview');
  const [selectedClientId, setSelectedClientId] = useState<string>(
    () => loadInitialDataset().clients[0]?.clientId ?? 'CL-001'
  );
  const [openClientProfile, setOpenClientProfile] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const handleReplaceDataset = (nextDataset: CampaignDataset) => {
    setDataset(nextDataset);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(nextDataset));
    } catch {
      // Ignore quota errors
    }
  };

  const handleRestoreDemo = () => {
    setDataset(demoDataset);
    setSelectedClientId(demoDataset.clients[0]?.clientId ?? 'CL-001');
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
  };

  const activeNav = NAV_ITEMS.find((n) => n.id === activeSection) || NAV_ITEMS[0];

  const renderSection = () => {
    switch (activeSection) {
      case 'overview':
        return (
          <ExecutiveOverview
            dataset={dataset}
            selectedClientId={selectedClientId}
            onSelectClient={(id) => {
              setSelectedClientId(id);
              setOpenClientProfile(true);
              setActiveSection('clients');
            }}
            onNavigate={(tab) => {
              setOpenClientProfile(false);
              setActiveSection(tab as SectionId);
            }}
          />
        );
      case 'clients':
        return (
          <ClientManagement
            dataset={dataset}
            selectedClientId={selectedClientId}
            initialProfileOpen={openClientProfile}
            onSelectClient={setSelectedClientId}
            onReplaceDataset={handleReplaceDataset}
            onRestoreDemo={handleRestoreDemo}
            onNavigate={(tab) => {
              setOpenClientProfile(false);
              setActiveSection(tab as SectionId);
            }}
          />
        );
      case 'campaigns':
        return <CampaignIntelligence dataset={dataset} selectedClientId={selectedClientId} />;
      case 'agent':
        return <AgentWorkspace dataset={dataset} selectedClientId={selectedClientId} />;
      case 'optimize':
        return <BudgetOptimizationView dataset={dataset} selectedClientId={selectedClientId} />;
      case 'creative':
        return <CreativeIntelligenceView dataset={dataset} selectedClientId={selectedClientId} />;
      case 'experiments':
        return (
          <ExperimentRecommendationsView dataset={dataset} selectedClientId={selectedClientId} />
        );
      case 'evaluation':
        return <EvaluationCenterView dataset={dataset} selectedClientId={selectedClientId} />;
      case 'reports':
        return <ReportsExportView dataset={dataset} selectedClientId={selectedClientId} />;
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex">
      {/* Desktop Dark Navy Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#0B1528] text-slate-100 border-r border-slate-800 no-print">
        <div className="h-16 px-5 flex items-center border-b border-slate-800/80">
          <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
            CAMPAIGNIQ
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setOpenClientProfile(false);
                  setActiveSection(item.id);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-white text-[#0B1528] font-semibold'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 text-[11px] text-slate-400 space-y-1">
          <div className="font-medium text-slate-200">
            Data Source: {dataset.dataSource}
          </div>
          <div>
            {dataset.dataSource === 'DEMO DATA'
              ? 'Synthetic 30-client benchmark set (not actual HackerRank data)'
              : `${dataset.clients.length} client(s) from uploaded CSV`}
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-64 max-w-xs bg-[#0B1528] text-white flex flex-col z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800">
              <span className="font-display text-lg font-bold tracking-tight">CAMPAIGNIQ</span>
              <button
                onClick={() => setMobileNavOpen(false)}
                className="p-1 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setOpenClientProfile(false);
                      setActiveSection(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      active
                        ? 'bg-white text-[#0B1528] font-semibold'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Header Bar */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-700 hover:text-slate-900 cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 min-w-0">
              <span className="hidden sm:inline font-medium text-slate-900 whitespace-nowrap">
                {activeNav.label}
              </span>
              <span className="hidden sm:inline text-slate-300">/</span>
              <select
                value={selectedClientId}
                onChange={(e) => setSelectedClientId(e.target.value)}
                aria-label="Select active client"
                className="text-xs font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 max-w-[240px] truncate focus:outline-none focus:ring-2 focus:ring-[#0B1528]"
              >
                {dataset.clients.map((c) => (
                  <option key={c.clientId} value={c.clientId}>
                    {c.clientId} · {c.clientName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span
              className={`hidden md:inline text-xs font-mono font-semibold whitespace-nowrap ${
                dataset.dataSource === 'DEMO DATA' ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              {dataset.dataSource}
            </span>
            <button
              onClick={() => setActiveSection('optimize')}
              className="px-3.5 py-2 text-xs font-semibold bg-[#0B1528] text-white rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Optimize Budget
            </button>
          </div>
        </header>

        {/* Explicit Demo Data Notice Banner when synthetic data is active */}
        {dataset.dataSource === 'DEMO DATA' && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 no-print">
            <span>
              <strong>DEMO DATA ACTIVE:</strong> Viewing synthetic 30-client agency demonstration
              dataset (not actual HackerRank challenge data).
            </span>
            <button
              onClick={() => setActiveSection('clients')}
              className="font-semibold underline hover:text-amber-950 cursor-pointer whitespace-nowrap"
            >
              Upload Real CSV Data →
            </button>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1360px] w-full mx-auto">
          {renderSection()}
        </main>
      </div>
    </div>
  );
}
