import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Bot,
  ChevronRight,
  Download,
  FileWarning,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import {
  get_campaign_performance,
  optimize_budget,
  recommend_experiment,
} from '../shared/agentTools.ts';
import {
  buildUploadedDataset,
  type CsvValidationIssue,
  generateCsvTemplates,
  parseCampaignsCsv,
  parseClientsCsv,
  parseCreativesCsv,
} from '../shared/csvParser.ts';
import type { CampaignDataset, PrimaryObjective } from '../shared/types.ts';

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

type SortKey = 'id' | 'name' | 'budget' | 'roas' | 'violations';

export function ClientManagement({
  dataset,
  selectedClientId,
  initialProfileOpen = false,
  onSelectClient,
  onReplaceDataset,
  onRestoreDemo,
  onNavigate,
}: {
  dataset: CampaignDataset;
  selectedClientId: string;
  initialProfileOpen?: boolean;
  onSelectClient: (clientId: string) => void;
  onReplaceDataset: (nextDataset: CampaignDataset) => void;
  onRestoreDemo: () => void;
  onNavigate: (tab: string) => void;
}) {
  const [viewMode, setViewMode] = useState<'list' | 'profile'>(
    initialProfileOpen ? 'profile' : 'list'
  );
  useEffect(() => {
    setViewMode(initialProfileOpen ? 'profile' : 'list');
  }, [initialProfileOpen]);
  const [search, setSearch] = useState('');
  const [objectiveFilter, setObjectiveFilter] = useState<'ALL' | PrimaryObjective>('ALL');
  const [sortBy, setSortBy] = useState<SortKey>('id');
  const [sortAsc, setSortAsc] = useState(true);

  const [clientsCsvText, setClientsCsvText] = useState('');
  const [campaignsCsvText, setCampaignsCsvText] = useState('');
  const [creativesCsvText, setCreativesCsvText] = useState('');
  const [validationIssues, setValidationIssues] = useState<CsvValidationIssue[]>([]);
  const [uploadStatusMsg, setUploadStatusMsg] = useState<string | null>(null);

  const enrichedClients = dataset.clients.map((cl) => {
    const perf = get_campaign_performance(dataset, { clientId: cl.clientId, includeAds: false });
    const opt = optimize_budget(dataset, { clientId: cl.clientId });
    return {
      client: cl,
      campaigns: perf.campaigns,
      totals: perf.portfolioTotals,
      optResult: opt.result,
      violators: perf.campaigns.filter((c) => c.protectedMetricViolated).length,
      insufficient: perf.campaigns.filter((c) => c.evidenceConfidence === 'INSUFFICIENT').length,
    };
  });

  const filteredClients = enrichedClients
    .filter((entry) => {
      const cl = entry.client;
      const matchesSearch =
        cl.clientName.toLowerCase().includes(search.toLowerCase()) ||
        cl.clientId.toLowerCase().includes(search.toLowerCase()) ||
        cl.industry.toLowerCase().includes(search.toLowerCase());
      const matchesObj = objectiveFilter === 'ALL' || cl.primaryObjective === objectiveFilter;
      return matchesSearch && matchesObj;
    })
    .sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'id') cmp = a.client.clientId.localeCompare(b.client.clientId);
      else if (sortBy === 'name') cmp = a.client.clientName.localeCompare(b.client.clientName);
      else if (sortBy === 'budget') cmp = a.client.totalBudget - b.client.totalBudget;
      else if (sortBy === 'roas')
        cmp = (a.totals?.blendedRoas ?? 0) - (b.totals?.blendedRoas ?? 0);
      else if (sortBy === 'violations') cmp = a.violators - b.violators;
      return sortAsc ? cmp : -cmp;
    });

  const activeEntry =
    enrichedClients.find((e) => e.client.clientId === selectedClientId) || enrichedClients[0];

  const handleOpenProfile = (clientId: string) => {
    onSelectClient(clientId);
    setViewMode('profile');
  };

  const toggleSort = (key: SortKey) => {
    if (sortBy === key) setSortAsc(!sortAsc);
    else {
      setSortBy(key);
      setSortAsc(key === 'id' || key === 'name');
    }
  };

  const handleFileRead = (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: (val: string) => void
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setter(String(reader.result ?? ''));
    };
    reader.readAsText(file);
  };

  const handleValidateAndImport = () => {
    const cRes = parseClientsCsv(clientsCsvText);
    const campRes = parseCampaignsCsv(campaignsCsvText);
    const crRes = parseCreativesCsv(creativesCsvText);

    const allIssues = [...cRes.issues, ...campRes.issues, ...crRes.issues];

    if (!cRes.ok || !campRes.ok || !crRes.ok) {
      setValidationIssues(allIssues);
      setUploadStatusMsg(
        'CSV validation failed. Fix the listed errors below before replacing the active dataset.'
      );
      return;
    }

    const { dataset: built, warnings } = buildUploadedDataset(
      cRes.rows,
      campRes.rows,
      crRes.rows,
      `Uploaded CSV (${cRes.rows.length} clients)`
    );

    setValidationIssues([...allIssues, ...warnings]);
    setUploadStatusMsg(
      `Imported ${built.clients.length} client(s), ${built.campaigns.length} campaign(s), and ${built.creatives.length} creative(s) as real UPLOADED CSV data.`
    );
    onReplaceDataset(built);
    if (built.clients[0]) {
      onSelectClient(built.clients[0].clientId);
      setViewMode('list');
    }
  };

  const loadSampleTemplatesIntoUploader = () => {
    const tpl = generateCsvTemplates();
    setClientsCsvText(tpl.clientsCsv);
    setCampaignsCsvText(tpl.campaignsCsv);
    setCreativesCsvText(tpl.creativesCsv);
    setValidationIssues([]);
    setUploadStatusMsg(
      'Loaded sample CSV template text. Click "Validate & Load CSV Dataset" to import.'
    );
  };

  const downloadAllTemplates = () => {
    const tpl = generateCsvTemplates();
    downloadTextFile('clients_template.csv', tpl.clientsCsv);
    downloadTextFile('campaigns_template.csv', tpl.campaignsCsv);
    downloadTextFile('creatives_template.csv', tpl.creativesCsv);
  };

  if (viewMode === 'profile' && activeEntry) {
    const cl = activeEntry.client;
    const optRes = activeEntry.optResult;
    const expRes = recommend_experiment(dataset, { clientId: cl.clientId });
    const totals = activeEntry.totals;

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <button
            onClick={() => setViewMode('list')}
            className="px-3.5 py-2 text-xs font-semibold bg-white border border-slate-300 text-slate-900 rounded-md hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Client List
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => onNavigate('agent')}
              className="px-4 py-2 text-xs font-semibold bg-[#0B1528] text-white rounded-md hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
            >
              <Bot className="w-3.5 h-3.5" /> Analyze Client with AI Agent
            </button>
            <button
              onClick={() => onNavigate('optimize')}
              className="px-3.5 py-2 text-xs font-semibold bg-white border border-slate-300 text-slate-900 rounded-md hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" /> Open Budget Optimizer
            </button>
            <button
              onClick={() => onNavigate('campaigns')}
              className="px-3.5 py-2 text-xs font-semibold bg-white border border-slate-300 text-slate-900 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Campaign Intelligence
            </button>
          </div>
        </div>

        {/* Client Profile Header Card */}
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <div className="text-xs font-mono text-slate-500">
                {cl.clientId} · {cl.industry} · {cl.dataSource}
              </div>
              <h1 className="text-2xl font-bold text-slate-900 mt-1">{cl.clientName}</h1>
            </div>
            <div className="text-right">
              <div className="text-xs text-slate-500">Total Fixed Advertising Budget</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                ${cl.totalBudget.toLocaleString()}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
            <div>
              <div className="text-slate-500">Primary Objective</div>
              <div className="font-semibold font-mono text-slate-900 mt-0.5">
                {cl.primaryObjective} (Target {cl.primaryTarget})
              </div>
            </div>
            <div>
              <div className="text-slate-500">Protected Secondary Metric</div>
              <div className="font-semibold font-mono text-red-700 mt-0.5">
                {cl.protectedMetric} ({cl.protectedThreshold})
              </div>
            </div>
            <div>
              <div className="text-slate-500">Min Campaign Spend</div>
              <div className="font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                ${cl.minCampaignSpend.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Max Single-Campaign Share</div>
              <div className="font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                {Math.round(cl.maxCampaignSharePct * 100)}% ($
                {Math.round(cl.totalBudget * cl.maxCampaignSharePct).toLocaleString()})
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-3 border-t border-slate-200 text-xs">
            <div>
              <h3 className="font-semibold text-slate-900 mb-2">Portfolio Guardrails</h3>
              <ul className="space-y-1 text-slate-600 list-disc pl-4">
                {cl.requirements.map((req, idx) => (
                  <li key={idx}>{req}</li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="font-semibold text-slate-900 mb-2">
                Historical Portfolio Performance
              </h3>
              {totals ? (
                <div className="grid grid-cols-2 gap-2 font-mono tabular-nums text-slate-700">
                  <div>Spend: ${totals.totalHistoricalSpend.toLocaleString()}</div>
                  <div>Revenue: ${totals.totalRevenue.toLocaleString()}</div>
                  <div>Blended ROAS: {totals.blendedRoas.toFixed(2)}x</div>
                  <div>
                    Blended CPA: {totals.blendedCpa !== null ? `$${totals.blendedCpa.toFixed(2)}` : 'n/a'}
                  </div>
                  <div>Blended CTR: {totals.blendedCtrPct.toFixed(2)}%</div>
                  <div>Conversions: {totals.totalConversions.toLocaleString()}</div>
                </div>
              ) : (
                <p className="text-slate-500">No historical campaign data recorded.</p>
              )}
            </div>
          </div>
        </div>

        {/* Relevant Recommendations */}
        {optRes && (
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Relevant Agent Recommendations
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div>
                <div className="text-slate-500">Recommended Budget Deployment</div>
                <div className="text-lg font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
                  ${optRes.allocatedBudget.toLocaleString()}
                </div>
                <div className="text-slate-500 mt-0.5">
                  Across {optRes.allocations.filter((a) => a.recommendedBudget > 0).length} eligible campaign(s)
                </div>
              </div>
              <div>
                <div className="text-slate-500">Unallocated Safety Reserve</div>
                <div className="text-lg font-bold font-mono tabular-nums text-amber-700 mt-0.5">
                  ${optRes.unallocatedBudget.toLocaleString()} ({optRes.unallocatedPct}%)
                </div>
                <div className="text-slate-500 mt-0.5">
                  {activeEntry.insufficient} sparse · {activeEntry.violators} violator(s) blocked
                </div>
              </div>
              <div>
                <div className="text-slate-500">Queued Creative/Data Experiments</div>
                <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {expRes.experiments.length} A/B Test(s)
                </div>
                <div className="text-slate-500 mt-0.5">
                  {expRes.experiments[0]?.proposedChangeType ?? 'No bottlenecks detected'}
                </div>
              </div>
            </div>
            {cl.missingInfoFlags.length > 0 && (
              <div className="pt-3 border-t border-slate-200 text-xs text-amber-800">
                Missing Data Flags: {cl.missingInfoFlags.join(' · ')}
              </div>
            )}
          </div>
        )}

        {/* Associated Campaigns Table */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">
              Associated Campaigns ({activeEntry.campaigns.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Campaign</th>
                  <th className="py-2.5 px-3 text-right">Hist. Spend</th>
                  <th className="py-2.5 px-3 text-right">CTR</th>
                  <th className="py-2.5 px-3 text-right">CPA</th>
                  <th className="py-2.5 px-3 text-right">ROAS</th>
                  <th className="py-2.5 px-3">Confidence</th>
                  <th className="py-2.5 px-3">Protected</th>
                  <th className="py-2.5 px-4 text-right">Rec. Budget</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeEntry.campaigns.map((camp) => {
                  const alloc = optRes?.allocations.find((a) => a.campaignId === camp.campaignId);
                  return (
                    <tr key={camp.campaignId} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">{camp.campaignName}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {camp.campaignId} · {camp.channel}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        ${camp.spend.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {camp.metrics.ctrPct.toFixed(2)}%
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {camp.metrics.cpa !== null ? `$${camp.metrics.cpa.toFixed(2)}` : 'n/a'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                        {camp.metrics.roas.toFixed(2)}x
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px]">
                        <span
                          className={
                            camp.evidenceConfidence === 'HIGH'
                              ? 'text-emerald-700 font-semibold'
                              : camp.evidenceConfidence === 'INSUFFICIENT'
                                ? 'text-amber-700 font-semibold'
                                : 'text-slate-700'
                          }
                        >
                          {camp.evidenceConfidence}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px]">
                        <span
                          className={
                            camp.protectedMetricViolated
                              ? 'text-red-700 font-semibold'
                              : 'text-emerald-700 font-semibold'
                          }
                        >
                          {camp.protectedMetricViolated ? 'VIOLATION' : 'PASS'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        ${(alloc?.recommendedBudget ?? 0).toLocaleString()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Active Dataset: {dataset.dataSource} · {dataset.clients.length} Clients Loaded
          </p>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-1">
            Client Management & CSV Ingestion
          </h1>
        </div>

        {dataset.dataSource === 'UPLOADED CSV' && (
          <button
            onClick={() => {
              onRestoreDemo();
              setUploadStatusMsg('Restored demonstration dataset.');
              setValidationIssues([]);
            }}
            className="px-3.5 py-2 text-xs font-semibold bg-white border border-slate-300 text-slate-900 rounded-md hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Restore DEMO DATA
          </button>
        )}
      </div>

      {/* Clickable Client Directory with Search, Filter & Sort */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search clients by ID, name, or industry..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0B1528]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
            {(['ALL', 'ROAS', 'CPA', 'CTR', 'CONVERSIONS', 'REVENUE'] as const).map((obj) => (
              <button
                key={obj}
                onClick={() => setObjectiveFilter(obj)}
                className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors cursor-pointer ${
                  objectiveFilter === obj
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {obj === 'ALL' ? 'All Objectives' : obj}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4">
                  <button
                    onClick={() => toggleSort('name')}
                    className="flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    Client <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3">Objective</th>
                <th className="py-2.5 px-3">Protected Guardrail</th>
                <th className="py-2.5 px-3 text-right">
                  <button
                    onClick={() => toggleSort('budget')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    Budget <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right">
                  <button
                    onClick={() => toggleSort('roas')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    Blended ROAS <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right">
                  <button
                    onClick={() => toggleSort('violations')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    Flags <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-4 text-right">Profile</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredClients.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-500">
                    No clients match your search or objective filter.
                  </td>
                </tr>
              ) : (
                filteredClients.map((entry) => {
                  const cl = entry.client;
                  const isSel = cl.clientId === selectedClientId;
                  return (
                    <tr
                      key={cl.clientId}
                      onClick={() => handleOpenProfile(cl.clientId)}
                      className={`cursor-pointer transition-colors ${
                        isSel ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-[#0B1528] hover:underline">
                          {cl.clientName}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {cl.clientId} · {cl.industry} · {entry.campaigns.length} campaigns
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-700">
                        {cl.primaryObjective} ({cl.primaryTarget})
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-700">
                        {cl.protectedMetric} ({cl.protectedThreshold})
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                        ${cl.totalBudget.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                        {(entry.totals?.blendedRoas ?? 0).toFixed(2)}x
                      </td>
                      <td className="py-2.5 px-3 text-right text-[11px]">
                        {entry.violators > 0 && (
                          <span className="text-red-700 font-medium">
                            {entry.violators} blocked
                          </span>
                        )}
                        {entry.violators > 0 && entry.insufficient > 0 && ' · '}
                        {entry.insufficient > 0 && (
                          <span className="text-amber-700 font-medium">
                            {entry.insufficient} sparse
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <span className="inline-flex items-center gap-1 font-semibold text-blue-700">
                          View Profile <ChevronRight className="w-3.5 h-3.5" />
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* CSV Upload & Validation Panel */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Replace Demo Data With Real CSV Files
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Strict parser detects empty files, header-only CSVs, missing columns, invalid numbers,
              and orphan IDs.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={loadSampleTemplatesIntoUploader}
              className="px-3 py-1.5 text-xs font-medium bg-slate-100 text-slate-800 rounded-md hover:bg-slate-200 transition-colors cursor-pointer"
            >
              Populate Sample CSVs
            </button>
            <button
              onClick={downloadAllTemplates}
              className="px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-800 rounded-md hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Download CSV Templates
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-800">1. Clients CSV</label>
              <label className="text-[11px] font-medium text-blue-700 hover:underline cursor-pointer">
                Choose File
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={(e) => handleFileRead(e, setClientsCsvText)}
                />
              </label>
            </div>
            <textarea
              rows={5}
              value={clientsCsvText}
              onChange={(e) => setClientsCsvText(e.target.value)}
              placeholder="client_id,client_name,total_budget,primary_objective,protected_metric,protected_threshold..."
              className="w-full p-2.5 text-[11px] font-mono border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0B1528]"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-800">2. Campaigns CSV</label>
              <label className="text-[11px] font-medium text-blue-700 hover:underline cursor-pointer">
                Choose File
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={(e) => handleFileRead(e, setCampaignsCsvText)}
                />
              </label>
            </div>
            <textarea
              rows={5}
              value={campaignsCsvText}
              onChange={(e) => setCampaignsCsvText(e.target.value)}
              placeholder="campaign_id,client_id,campaign_name,channel,spend,impressions,clicks,conversions,revenue..."
              className="w-full p-2.5 text-[11px] font-mono border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0B1528]"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-800">3. Creatives CSV</label>
              <label className="text-[11px] font-medium text-blue-700 hover:underline cursor-pointer">
                Choose File
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={(e) => handleFileRead(e, setCreativesCsvText)}
                />
              </label>
            </div>
            <textarea
              rows={5}
              value={creativesCsvText}
              onChange={(e) => setCreativesCsvText(e.target.value)}
              placeholder="ad_id,campaign_id,client_id,ad_name,format,headline,primary_copy,spend,impressions..."
              className="w-full p-2.5 text-[11px] font-mono border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0B1528]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            onClick={handleValidateAndImport}
            className="px-4 py-2 text-xs font-semibold bg-[#0B1528] text-white rounded-md hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" /> Validate & Load CSV Dataset
          </button>

          {uploadStatusMsg && (
            <span
              className={`text-xs font-medium ${
                validationIssues.some((i) => i.level === 'ERROR')
                  ? 'text-red-700'
                  : 'text-emerald-700'
              }`}
            >
              {uploadStatusMsg}
            </span>
          )}
        </div>

        {validationIssues.length > 0 && (
          <div className="border border-slate-200 rounded-md p-3 bg-slate-50 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
              <FileWarning className="w-4 h-4 text-amber-600" />
              CSV Validation Diagnostics ({validationIssues.length})
            </div>
            <ul className="space-y-1 text-xs font-mono">
              {validationIssues.map((issue, idx) => (
                <li
                  key={idx}
                  className={issue.level === 'ERROR' ? 'text-red-700' : 'text-amber-700'}
                >
                  [{issue.level}] {issue.file}: {issue.message}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
