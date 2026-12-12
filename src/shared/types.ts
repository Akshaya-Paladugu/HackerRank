export type DataSourceTag = 'DEMO DATA' | 'UPLOADED CSV';

export type PrimaryObjective = 'ROAS' | 'CPA' | 'CTR' | 'CONVERSIONS' | 'REVENUE';

export type ProtectedMetric = 'MAX_CPA' | 'MIN_ROAS' | 'MIN_CTR' | 'MAX_FREQUENCY';

export type AdChannel =
  | 'Meta Ads'
  | 'Google Search'
  | 'YouTube'
  | 'LinkedIn'
  | 'TikTok'
  | 'Programmatic Display';

export type CampaignStatus = 'Active' | 'Paused' | 'Testing' | 'Insufficient Data';

export type EvidenceConfidence = 'HIGH' | 'MEDIUM' | 'LOW' | 'INSUFFICIENT';

export type CreativeFormat = 'Static Image' | 'Video' | 'Carousel' | 'Search Text';

export type CreativeStatus =
  | 'Winner'
  | 'Promising'
  | 'Fatigued'
  | 'Underperforming'
  | 'Needs Evidence';

export interface ClientBrief {
  clientId: string;
  clientName: string;
  industry: string;
  dataSource: DataSourceTag;
  totalBudget: number;
  primaryObjective: PrimaryObjective;
  primaryTarget: number;
  protectedMetric: ProtectedMetric;
  protectedThreshold: number;
  minCampaignSpend: number;
  maxCampaignSharePct: number;
  requirements: string[];
  missingInfoFlags: string[];
}

export interface CampaignRecord {
  campaignId: string;
  clientId: string;
  campaignName: string;
  channel: AdChannel;
  status: CampaignStatus;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  revenue: number;
  frequency: number;
  daysActive: number;
  dailyCap: number;
  minSpend: number;
  maxSpend: number;
  dataCompletenessPct: number;
  missingFields: string[];
}

export interface DerivedMetrics {
  ctrPct: number;
  cpc: number;
  cpm: number;
  cpa: number | null;
  roas: number;
  cvrPct: number;
}

export interface EnrichedCampaign extends CampaignRecord {
  metrics: DerivedMetrics;
  predictedRoas: number;
  predictedRoasRange: [number, number];
  predictedRoasFormula: string;
  evidenceConfidence: EvidenceConfidence;
  confidenceReason: string;
  protectedMetricViolated: boolean;
  protectedMetricDetail: string;
  objectiveScore: number;
}

export interface AdCreativeRecord {
  adId: string;
  campaignId: string;
  clientId: string;
  adName: string;
  format: CreativeFormat;
  version: string;
  headline: string;
  primaryCopy: string;
  ctaText: string;
  imageDescription: string;
  videoDescription: string;
  durationSec: number;
  hookType: string;
  visualTone: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  revenue: number;
  thumbstopRatePct: number | null;
  holdRatePct: number | null;
  fatigueScore: number;
}

export interface EnrichedAdCreative extends AdCreativeRecord {
  campaignName: string;
  channel: AdChannel;
  metricSource: string;
  metrics: DerivedMetrics;
  creativeStatus: CreativeStatus;
  statusReason: string;
  improvementAction: string;
  evidenceConfidence: EvidenceConfidence;
}

export interface CampaignDataset {
  dataSource: DataSourceTag;
  datasetLabel: string;
  loadedAt: string;
  clients: ClientBrief[];
  campaigns: CampaignRecord[];
  creatives: AdCreativeRecord[];
  notes: string[];
}

export interface EpistemicStatement {
  kind: 'FACT' | 'ESTIMATE' | 'PREDICTION';
  statement: string;
  evidenceRef?: string;
}

export interface BudgetAllocationRow {
  campaignId: string;
  campaignName: string;
  channel: AdChannel;
  historicalSpend: number;
  recommendedBudget: number;
  deltaAmount: number;
  deltaPct: number;
  shareOfTotalBudgetPct: number;
  action: 'SCALE' | 'MAINTAIN' | 'REDUCE' | 'PAUSE_OR_CAP' | 'TEST_RESERVE_ONLY' | 'HOLD_UNFUNDED';
  evidenceConfidence: EvidenceConfidence;
  protectedMetricStatus: 'PASS' | 'VIOLATION';
  rationale: string;
  expectedConversionsRange: [number, number];
  expectedRevenueRange: [number, number];
}

export interface OptimizationResult {
  clientId: string;
  clientName: string;
  dataSource: DataSourceTag;
  totalBudget: number;
  allocatedBudget: number;
  unallocatedBudget: number;
  unallocatedPct: number;
  primaryObjective: PrimaryObjective;
  protectedMetric: ProtectedMetric;
  protectedThreshold: number;
  allocations: BudgetAllocationRow[];
  unallocatedReasons: string[];
  unlockEvidenceNeeded: string[];
  epistemicSummary: EpistemicStatement[];
}

export interface ExperimentRecommendation {
  experimentId: string;
  clientId: string;
  campaignId: string;
  campaignName: string;
  channel: AdChannel;
  triggerReason: string;
  hypothesis: string;
  controlGroup: string;
  variantGroup: string;
  creativeTargetAdId: string | null;
  creativeTargetName: string | null;
  proposedChangeType:
    | 'COPY_VARIATION'
    | 'HOOK_AND_VIDEO'
    | 'VIDEO_RETENTION'
    | 'VISUAL_REFRESH'
    | 'CAROUSEL_SEQUENCE'
    | 'LANDING_OR_OFFER_MISMATCH'
    | 'ATTRIBUTION_CHECK';
  variantSpecs: string[];
  recommendedTestBudget: number;
  requiredMinImpressions: number;
  requiredMinClicks: number;
  expectedDurationDays: number;
  stoppingConditions: string;
  primarySuccessMetric: string;
  protectedSecondaryMetric: string;
  successMetric: string;
  expectedOutcomePrediction: string;
  decisionRule: string;
  evidenceCitations: string[];
}

export interface ValidationCheckItem {
  checkId: string;
  ruleName: string;
  passed: boolean;
  expected: string;
  actual: string;
  severity: 'CRITICAL' | 'WARNING';
}

export interface ConstraintValidationResult {
  clientId: string;
  valid: boolean;
  totalBudget: number;
  totalAllocated: number;
  unallocatedBudget: number;
  violationCount: number;
  checks: ValidationCheckItem[];
}

export interface DecisionEvaluationResult {
  clientId: string;
  verdict: 'PASS' | 'WARN' | 'FAIL';
  groundedScorePct: number;
  checksPassed: number;
  checksTotal: number;
  constraintValidation: ConstraintValidationResult;
  numericalAudit: {
    claim: string;
    verified: boolean;
    detail: string;
  }[];
  unsupportedClaims: string[];
  missingEvidenceGaps: string[];
  summary: string;
}

export interface ToolExecutionTrace {
  stepIndex: number;
  toolName: string;
  args: Record<string, unknown>;
  durationMs: number;
  summary: string;
  output: unknown;
}

export interface AgentResponsePayload {
  answer: string;
  clientId: string;
  dataSource: DataSourceTag;
  toolTrace: ToolExecutionTrace[];
  validation: ConstraintValidationResult | null;
  evaluation: DecisionEvaluationResult | null;
  modelUsed: string;
}

export interface EvaluationTestCaseResult {
  testId: string;
  title: string;
  category: string;
  status: 'PASS' | 'WARN' | 'FAIL';
  passed: boolean;
  durationMs: number;
  expectedInvariant: string;
  actualResult: string;
  evidenceSnippet: string;
}

export interface EvaluationSuiteReport {
  runAt: string;
  dataSource: DataSourceTag;
  totalTests: number;
  passedTests: number;
  warningTests: number;
  failedTests: number;
  passRatePct: number;
  totalDurationMs: number;
  results: EvaluationTestCaseResult[];
}
