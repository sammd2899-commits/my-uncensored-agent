export type ApiMode =
  | 'auto'
  | 'chat-completions'
  | 'responses'
  | 'anthropic-messages'
  | 'image-generation';

export type ImageSizeOption = '1024x1024' | '768x1344' | '1344x768' | '512x512';

export type EndpointStatus = 'untested' | 'connected' | 'error';

export interface CustomEndpoint {
  id: string;
  name: string;
  providerId: string;
  url: string;
  apiMode: ApiMode;
  defaultModel: string;
  discoveredModels: string[];
  contextLength: string; // "Auto" or numeric string like "32768"
  defaultImageSize?: ImageSizeOption;
  apiKey: string;
  useForNewChats: boolean;
  isFallback?: boolean;
  discoverModels: boolean;
  status: EndpointStatus;
  lastError?: string;
  lastTestedAt?: number;
}

export type AgentExecutionMode = 'auto-send' | 'preview-edit';
export type AgentModeType = 'prompt-optimizer' | 'autonomous-loop';

export type ThinkingMode = 'off' | 'low' | 'high';

export interface AgentModeSettings {
  enabled: boolean;
  mode: AgentModeType;
  executionMode: AgentExecutionMode;
  systemPrompt: string;
  temperature: number;
  topP: number;
  maxTokens: number;
  repeatPenalty: number;
  enableThinking: boolean;
  thinkingMode?: ThinkingMode;
  manualTemperature?: number;
  manualTopP?: number;
  autoSaveMemories: boolean;
  kaggleTimerEnabled: boolean;
  primaryQwenDeleted?: boolean;
  defaultImageDeleted?: boolean;
  liveSearchEnabled?: boolean;
}

export type ThemeMode = 'dark' | 'light';

export interface AppearanceSettings {
  theme: ThemeMode;
  compactMode: boolean;
  fontScale: number; // Percentage scale (85 - 130), default 100
}

export type ToolId = 'calculator' | 'datetime' | 'url_reader' | 'web_search';

export interface ToolSettings {
  enabledTools: Record<ToolId, boolean>;
  searchProvider: 'tavily' | 'serper';
  tavilyApiKey: string;
  serperApiKey: string;
}

export interface ToolCallRecord {
  id: string;
  name: string;
  args: string;
  result: string;
  status: 'running' | 'done' | 'error';
}

export type SearchSourceKind =
  | 'github'
  | 'huggingface'
  | 'wikipedia'
  | 'reddit'
  | 'web';

export interface SearchSourceItem {
  title: string;
  url: string;
  snippet: string;
  source: SearchSourceKind;
  meta?: string;
}

export interface AutonomousStep {
  id: string;
  index: number;
  title: string;
  status: 'pending' | 'running' | 'done' | 'error';
  output?: string;
}

export interface FileAttachment {
  id: string;
  name: string;
  type: string;
  size: number;
  content: string;
  truncated?: boolean;
  isImage?: boolean;
}

export type VisionContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export type WireMessageContent = string | VisionContentPart[];

export interface MemoryItem {
  id: string;
  content: string;
  category: string;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface PersonaProfile {
  id: string;
  name: string;
  description: string;
  systemPrompt: string;
  temperature: number;
  isBuiltin?: boolean;
}

export interface SlashCommand {
  id: string;
  trigger: string; // e.g., "/fix"
  label: string;
  description: string;
  template: string;
  isBuiltin?: boolean;
}

export interface ChatFolder {
  id: string;
  name: string;
  createdAt: number;
}

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

export interface SecuritySettings {
  pinEnabled: boolean;
  pinHash: string;
  pinSalt: string;
}

export interface ArtifactPreview {
  language: 'html' | 'svg' | 'mermaid';
  code: string;
  title?: string;
}

export interface MessageErrorInfo {
  message: string;
  code?: string;
  hint?: string;
  isNgrokOffline?: boolean;
}

export type MessagePhase =
  | 'optimizing'
  | 'planning'
  | 'executing'
  | 'tools'
  | 'thinking'
  | 'streaming'
  | 'generating-image';

export interface GeneratedImageMeta {
  prompt: string;
  size?: string;
  remoteUrl?: string;
  storedLocally?: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  isThinking?: boolean;
  phase?: MessagePhase;
  statusText?: string;
  originalPrompt?: string;
  optimizedPrompt?: string;
  promptUsed?: string;
  attachments?: FileAttachment[];
  toolCalls?: ToolCallRecord[];
  sources?: SearchSourceItem[];
  autonomousSteps?: AutonomousStep[];
  generatedImage?: GeneratedImageMeta;
  endpointName?: string;
  modelId?: string;
  createdAt: number;
  error?: MessageErrorInfo;
}

export interface ChatSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  endpointId: string;
  modelId: string;
  folderId?: string | null;
  pinned?: boolean;
  personaId?: string;
  compactedSummary?: string;
  isPublic?: boolean;
  shareId?: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface PendingAgentPreview {
  originalPrompt: string;
  optimizedPrompt: string;
  chatId: string | null;
  editingUserMessageId?: string;
  attachments?: FileAttachment[];
}

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

export type SettingsTab =
  | 'endpoints'
  | 'agent'
  | 'personas'
  | 'marketplace'
  | 'memory'
  | 'commands'
  | 'usage'
  | 'appearance'
  | 'security'
  | 'license'
  | 'data'
  | 'feedback';

export interface AuthUserProfile {
  id: string;
  email: string;
}

export type MarketplaceCategory =
  | 'All'
  | 'Coding'
  | 'Content'
  | 'Data'
  | 'Business'
  | 'General';

export interface MarketplacePersona {
  id: string;
  userId: string | null;
  name: string;
  shortDescription: string;
  category: Exclude<MarketplaceCategory, 'All'>;
  systemPrompt: string;
  authorName: string;
  importsCount: number;
  createdAt: string;
}

export interface UsageStats {
  totalMessages: number;
  totalTokens: number;
  speedSamplesCount: number;
  speedTpsSum: number;
  modelCounts: Record<string, number>;
  personaCounts: Record<string, number>;
  updatedAt: number;
}

export type FeedbackCategory = 'Bug Report' | 'Feature Request' | 'General';

export interface PublicSharedChat {
  id: string;
  title: string;
  modelId: string;
  shareId: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}

export interface BackupPayload {
  version: 1 | 2;
  exportedAt: string;
  endpoints: CustomEndpoint[];
  chats: ChatSession[];
  folders?: ChatFolder[];
  memories?: MemoryItem[];
  personas?: PersonaProfile[];
  slashCommands?: SlashCommand[];
  agentSettings: AgentModeSettings;
  appearance: AppearanceSettings;
  toolSettings?: ToolSettings;
}

export type IndianPaymentMethod = 'upi' | 'card' | 'netbanking' | 'wallet';

export type PaymentMode = 'demo' | 'live';

export type LicensePaymentStatus = 'Paid' | 'Pending' | 'Failed';

export type IndianCardNetwork = 'RuPay' | 'Visa' | 'Mastercard' | 'Unknown';

export interface LifetimeLicensePlan {
  id: 'lumina-lifetime-inr';
  name: string;
  tagline: string;
  priceInr: number; // Base subtotal in INR (₹)
  gstRate: number; // e.g., 0.0236 for 2.36% GST & Gateway Charge (rounded up to nearest ₹1)
  platformFeeInr: number;
  benefits: string[];
}

export interface LicenseReceiptRecord {
  id: string;
  licenseId: string;
  invoiceNumber: string;
  orderId: string;
  paymentId: string;
  planId: LifetimeLicensePlan['id'];
  planName: string;
  subtotalInr: number;
  gstInr: number;
  platformFeeInr: number;
  totalInr: number;
  currency: 'INR';
  method: IndianPaymentMethod;
  methodLabel: string; // e.g., "UPI · name@okaxis", "RuPay •••• 4242", "HDFC NetBanking"
  referralCode?: string;
  discountPercent?: number;
  status: LicensePaymentStatus;
  mode: PaymentMode;
  userEmail?: string;
  createdAt: number;
  failureReason?: string;
}

export interface LicenseState {
  unlocked: boolean;
  licenseId: string | null;
  unlockedAt: number | null;
  activeReceipt: LicenseReceiptRecord | null;
  attempts: LicenseReceiptRecord[];
  paymentMode: PaymentMode;
  backendUrl: string;
  updatedAt?: number;
}

