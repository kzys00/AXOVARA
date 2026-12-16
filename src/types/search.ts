export type LensType =
  | 'all'
  | 'expert'
  | 'realvoice'
  | 'critical'
  | 'beginner';

export type ViewType = 'report' | 'citations' | 'chain' | 'consult';

export type ComparisonTab =
  | 'all'
  | 'steps'
  | 'pros_cons'
  | 'cost';

export type SupportedLanguageCode = 'ja' | 'en' | 'zh' | 'ko' | 'es' | 'fr' | 'de';

export type AppMode = 'research' | 'pictures' | 'words' | 'sites';

export type ExpertiseLevel = 'beginner' | 'intermediate' | 'expert';

export type ResearchStage = 'home' | 'clarifying' | 'investigating' | 'results';

export interface AttachedFileItem {
  id: string;
  fileName: string;
  fileContext: string;
  fileType: 'audio' | 'document';
  addedAt: number;
}

export interface PictureItem {
  id: string;
  title: string;
  imageUrl: string;
  thumbnailUrl: string;
  sourceTitle: string;
  sourceUrl: string;
  domain: string;
  sourceDescription?: string;
  caption?: string;
  relevanceScore?: number;
  relevanceReason?: string;
  width?: number;
  height?: number;
  license?: string;
}

export interface PictureTabGroup {
  id: string;
  label: string;
  addedKeyword: string;
  query: string;
  images: PictureItem[];
  page?: number;
  hasMore?: boolean;
}

export interface PicturesSearchResult {
  query: string;
  tabs: PictureTabGroup[];
}

export interface WordCitation {
  title: string;
  url: string;
  domain: string;
  excerpt: string;
}

export interface WordExample {
  sentence: string;
  translation?: string;
}

export interface WordEntry {
  id: string;
  word: string;
  readingOrPartOfSpeech: string;
  phonetics: string;
  meaning: string;
  detailedMeanings?: string[];
  examples: WordExample[];
  citations: WordCitation[];
  relatedWords: string[];
}

export interface WordsSearchResult {
  query: string;
  entries: WordEntry[];
}

export interface SiteSearchItem {
  id: string;
  siteName: string;
  title: string;
  url: string;
  domain: string;
  excerpt: string;
  matchedKeywords: string[];
}

export interface SitesSearchResult {
  query: string;
  items: SiteSearchItem[];
  page?: number;
  hasMore?: boolean;
  totalNote?: string;
}

export interface SearchResultCard {
  id: string;
  title: string;
  source: string;
  sourceType: 'paper' | 'community' | 'official' | 'benchmark' | 'serendipity';
  url: string;
  lens: LensType[];
  credibilityScore: number; // 0 - 100
  year?: string;
  snippet: string;
  keyPoints: string[];
  metrics?: { label: string; value: string; positive?: boolean }[];
  tags: string[];
  comparisonCategory?: 'step' | 'pro' | 'con' | 'cost_capex' | 'cost_opex' | 'neutral';
  stepNumber?: number;
  costEstimate?: string;
  serendipityScore?: number;
  serendipityInsight?: string;
  originalTitle?: string;
  relevanceScore?: number;
  titleMatched?: boolean;
  queryOccurrences?: number;
  similarityScore?: number;
}

export interface ClarificationOption {
  id: string;
  label: string;
  description?: string;
}

export interface ClarificationQuestion {
  id: string;
  question: string;
  category: 'expertise' | 'direction' | 'depth' | 'scope';
  multiSelect?: boolean;
  options: ClarificationOption[];
}

export interface ClarificationAnswer {
  questionId: string;
  question: string;
  selectedLabels: string[];
}

export interface ReportSection {
  id: string;
  heading: string;
  body: string;
  keyTakeaway?: string;
}

export interface GlossaryTerm {
  term: string;
  explanation: string;
}

export interface ReportFigure {
  id: string;
  imageUrl?: string;
  caption: string;
  sourceTitle: string;
  sourceUrl: string;
  fallbackDiagramType?: 'architecture' | 'cycle' | 'comparison' | 'process';
}

export interface CitationItem {
  id: string;
  title: string;
  url: string;
  domain: string;
  sourceCategory: 'official' | 'paper' | 'community' | 'benchmark' | 'maps';
  authorityScore: number; // 0 - 100 from gemini-decision-1 rubric
  isOfficialOrPaper?: boolean;
  excerpt: string;
  chainStepLabel?: string;
}

export interface MapPlaceLink {
  title: string;
  uri: string;
  reviewSnippets?: string[];
}

export interface ResearchReport {
  id: string;
  query: string;
  expertiseLevel: ExpertiseLevel;
  title: string;
  executiveSummary: string;
  sections: ReportSection[];
  glossary: GlossaryTerm[];
  figures: ReportFigure[];
  citations: CitationItem[];
  mapPlaces?: MapPlaceLink[];
  chainNodes: ChainNode[];
  attachedFileName?: string;
  createdAt: number;
}

export interface ResearchAppendResponse {
  section: ReportSection;
  citations: CitationItem[];
  figures: ReportFigure[];
  glossary: GlossaryTerm[];
}

export interface RecentSearchEntry {
  id: string;
  query: string;
  category: string;
  searchedAt: string;
  hitCount: number;
  summaryHint: string;
  mode?: AppMode;
  pinned?: boolean;
}

export interface PoolBufferEntry {
  normalizedQuery: string;
  query: string;
  category: string;
  summaryHint: string;
  mode: AppMode;
  count: number;
  lastSearchedAtMs: number;
}

export interface GlobalPoolSummary {
  totalSearches: number;
  entryCount: number;
  windowStartedAt: string;
  nextResetAt: string;
  resetCount: number;
  source: 'firestore' | 'server';
}

export type WorkspaceExportTarget = 'keep' | 'gmail' | 'docs' | 'tasks' | 'note';

export interface SavedCloudNote {
  id: string;
  title: string;
  content: string;
  query: string;
  exportTarget: WorkspaceExportTarget;
  externalUrl: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CanvasItem {
  id: string;
  title: string;
  source: string;
  snippet: string;
  keyPoints: string[];
  lens: LensType[];
  tags: string[];
  url?: string;
  imageUrl?: string;
  thumbnailUrl?: string;
  userNotes?: string;
  addedAt: number;
  itemType?: 'card' | 'report' | 'synthesis' | 'image';
  savedReport?: ResearchReport;
}

export interface GeneratedPlan {
  title: string;
  summary: string;
  steps: { step: number; task: string; details: string; estimatedTime: string }[];
}

export interface GeneratedMatrix {
  headers: string[];
  rows: { name: string; values: string[] }[];
}

export interface TrendingSummary {
  id: string;
  query: string;
  title: string;
  badge: string;
  searchVolume: string;
  category: string;
  summary: string;
  keyInsights: string[];
  perspectives: string[];
  updatedAt: string;
  cardData: SearchResultCard;
}

export interface WebSource {
  title: string;
  url: string;
  domain: string;
  snippet?: string;
}

export interface SearchMeta {
  query: string;
  overview: string;
  webSources: WebSource[];
  searchQueries: string[];
  provider: 'gemini-google-grounding' | 'live-web-search';
}

export interface EvidencePoint {
  point: string;
  sourceSection: string;
  exactQuote: string;
  verifiedInText?: boolean;
}

export interface CardSourceSection {
  id: string;
  label: string;
  text: string;
}

export interface CardGroundedSummary {
  cardId: string;
  cardTitle: string;
  easySummary: string;
  evidencePoints: EvidencePoint[];
  sourceSections: CardSourceSection[];
  pageContentFetched: boolean;
}

export type ChainRelationType = 'deep_dive' | 'prerequisite' | 'application' | 'counterpoint';

export interface ChainNode {
  id: string;
  parentId: string | null;
  depth: number;
  title: string;
  url: string;
  domain: string;
  source: string;
  relationType: ChainRelationType;
  relationReason: string;
  snippet: string;
  keyPoints: string[];
  nextKeywords: string[];
  similarityScore: number; // 0 - 100 via gemini-embedding-2 cosine similarity
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: number;
  modelLabel?: string;
}

export interface DocumentAnalysisResult {
  fileName: string;
  mimeType: string;
  summary: string;
  keyPoints: { point: string; location: string; quote?: string }[];
  extractedTable?: { headers: string[]; rows: string[][] };
  answer?: string;
}
