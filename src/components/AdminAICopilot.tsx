import React, { useState, useRef, useEffect, useCallback, useMemo } from "react";
import {
  Sparkles,
  X,
  Send,
  Bot,
  User,
  CheckCircle2,
  AlertCircle,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  PanelRightClose,
  PanelLeftClose,
  GripHorizontal,
  Radio,
  Database,
  Play,
  Pause,
  Square,
  Gauge,
  Cpu,
  History,
  Settings,
  MessageSquare,
  Plus,
  Search,
  Trash2,
  Star,
  Copy,
  Check,
  Paperclip,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  CornerDownLeft,
  ClipboardPaste,
  Maximize2,
  Minimize2,
  FileText,
  Image as ImageIcon,
  BarChart3,
  RotateCcw,
  Lock,
  Download,
  CreditCard,
  Server
} from "lucide-react";
import { Language, TranslationDict } from "../translations";
import { Product, Vehicle, Customer, Order, Booking, Expense } from "../types";
import { triggerDashboardRefresh } from "../hooks/useDashboardRefresh";
import {
  isSupabaseConfigured,
  getOfflineInventoryFromSupabase,
  saveOfflineInventoryToSupabase,
  softDeleteOfflineInventoryInSupabase,
  getOrdersFromSupabase,
  saveOrderToSupabase,
  updateOrderStatusInSupabase,
  softDeleteOrderInSupabase,
  getBookingsFromSupabase,
  saveBookingToSupabase,
  saveVehicleToSupabase,
  saveProductToSupabase,
  saveExpenseToSupabase,
  saveAuditLogToSupabase,
  getLastSupabaseError
} from "../lib/supabase";

interface AdminAICopilotProps {
  lang: Language;
  t: TranslationDict;
  vehicles: Vehicle[];
  products: Product[];
  customers: Customer[];
  orders: Order[];
  bookings: Booking[];
  expenses: Expense[];
}

interface ActionSummary {
  type: string;
  title: string;
  details: string;
  status?: "success" | "error";
}

interface AttachmentItem {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  data: string; // base64 for image/pdf or raw text for text/csv/json
  previewUrl?: string;
  isText: boolean;
}

interface GeminiFunctionCall {
  id?: string;
  name: string;
  args: Record<string, any>;
}

interface PendingApprovalState {
  functionCalls: GeminiFunctionCall[];
  assistantContent: any;
  userMessage: string;
  historySnapshot: Array<{ sender: string; text: string }>;
  contextPayload: Record<string, any>;
  replyInBn: boolean;
  resolved?: "approved" | "declined";
}

interface Message {
  id: string;
  sender: "user" | "ai";
  text: string;
  actionSummary?: ActionSummary;
  attachments?: Array<{ name: string; mimeType: string; previewUrl?: string }>;
  pendingApproval?: PendingApprovalState;
  timestamp: string;
  viaVoice?: boolean;
  modelUsed?: string;
}

interface CopilotSession {
  id: string;
  title: string;
  updatedAt: string;
  starred?: boolean;
  hasDbAction?: boolean;
  hasVoice?: boolean;
  messages: Message[];
}

interface ApprovalPolicy {
  read: boolean;
  edit: boolean;
  commands: boolean;
  web: boolean;
  voiceAutoSpeak: boolean;
}

interface UsageMetrics {
  totalRequests: number;
  promptTokens: number;
  completionTokens: number;
  dbActionsCount: number;
  voiceTurns: number;
  avgLatencyMs: number;
  lastUpdated: string;
}

type VoiceLang = "bn-IN" | "en-IN";
type VoicePhase = "idle" | "listening" | "processing" | "speaking";
type ActiveTab = "chat" | "history" | "settings";
type HistoryFilter = "all" | "starred" | "actions" | "voice";
type SettingsSubTab = "provider" | "approvals" | "usage";

const SESSIONS_STORAGE_KEY = "sudipta_copilot_sessions_v1";
const APPROVALS_STORAGE_KEY = "sudipta_copilot_approvals_v1";
const USAGE_STORAGE_KEY = "sudipta_copilot_usage_v1";
const MODEL_STORAGE_KEY = "sudipta_ai_model";
const CUSTOM_MODELS_STORAGE_KEY = "sudipta_copilot_custom_models_v1";
const PROVIDER_STORAGE_KEY = "sudipta_copilot_provider_v1";
const TOKEN_BUDGET_STORAGE_KEY = "sudipta_copilot_token_budget_v1";
const VOICE_STORAGE_KEY = "sudipta_copilot_voice_v1";
const VAD_TIMEOUT_STORAGE_KEY = "sudipta_copilot_vad_ms_v1";

const COPILOT_VOICES = [
  { id: "Kore", label: "Kore — Warm Natural (Default)" },
  { id: "Zephyr", label: "Zephyr — Bright & Clear" },
  { id: "Puck", label: "Puck — Friendly Conversational" },
  { id: "Charon", label: "Charon — Calm Executive" },
  { id: "Fenrir", label: "Fenrir — Deep Authoritative" }
] as const;

type CopilotVoiceName = (typeof COPILOT_VOICES)[number]["id"];

type ApiProviderId = "google-gemini" | "anthropic" | "openai";

const API_PROVIDERS: Array<{
  id: ApiProviderId;
  name: string;
  bnName: string;
  statusLabel: string;
  bnStatusLabel: string;
  available: boolean;
  description: string;
  bnDescription: string;
}> = [
  {
    id: "google-gemini",
    name: "Google Gemini",
    bnName: "Google Gemini (সক্রিয়)",
    statusLabel: "Connected · Server Secrets",
    bnStatusLabel: "সক্রিয় · সার্ভার সিক্রেটস",
    available: true,
    description:
      "Authenticated server-side via GEMINI_API_KEY in Settings > Secrets. Supports fast chat, multimodal bills, DB tools, Bengali TTS, and Live Voice.",
    bnDescription:
      "সার্ভারের Settings > Secrets (GEMINI_API_KEY) দিয়ে সুরক্ষিতভাবে সংযুক্ত। দ্রুত চ্যাট, ছবি/বিল বিশ্লেষণ, ডেটাবেস অ্যাকশন এবং বাংলা ভয়েস সমর্থিত।"
  },
  {
    id: "anthropic",
    name: "Anthropic Claude",
    bnName: "Anthropic Claude",
    statusLabel: "External · Not Provisioned",
    bnStatusLabel: "এক্সটার্নাল · সক্রিয় নয়",
    available: false,
    description:
      "External provider profile preview (Claude 3.7 Sonnet / Haiku). Only Google Gemini endpoints are provisioned on this server.",
    bnDescription:
      "এক্সটার্নাল প্রোভাইডার প্রিভিউ (Claude 3.7 Sonnet / Haiku)। বর্তমানে এই সার্ভারে শুধুমাত্র Google Gemini এন্ডপয়েন্ট সক্রিয় আছে।"
  },
  {
    id: "openai",
    name: "OpenAI GPT",
    bnName: "OpenAI GPT",
    statusLabel: "External · Not Provisioned",
    bnStatusLabel: "এক্সটার্নাল · সক্রিয় নয়",
    available: false,
    description:
      "External provider profile preview (GPT-6 / GPT-4o). Only Google Gemini endpoints are provisioned on this server.",
    bnDescription:
      "এক্সটার্নাল প্রোভাইডার প্রিভিউ (GPT-6 / GPT-4o)। বর্তমানে এই সার্ভারে শুধুমাত্র Google Gemini এন্ডপয়েন্ট সক্রিয় আছে।"
  }
];

const EXTERNAL_PREVIEW_MODELS: Record<
  Exclude<ApiProviderId, "google-gemini">,
  Array<{ id: string; label: string; tier: string }>
> = {
  anthropic: [
    { id: "claude-3-5-sonnet", label: "Claude 3.5 Sonnet", tier: "Preview · External Gateway" },
    { id: "claude-3-7-sonnet", label: "Claude 3.7 Sonnet", tier: "Preview · External Gateway" },
    { id: "claude-3-5-haiku", label: "Claude 3.5 Haiku", tier: "Preview · External Gateway" }
  ],
  openai: [
    { id: "gpt-6-preview", label: "GPT-6 Preview", tier: "Preview · External Gateway" },
    { id: "gpt-4o", label: "GPT-4o", tier: "Preview · External Gateway" }
  ]
};

const DEPRECATED_MODEL_IDS = new Set([
  "gemini-1.5-flash",
  "gemini-1.5-pro",
  "gemini-pro",
  "gemini-2.0-flash",
  "gemini-2.0-pro",
  "gemini-2.0-flash-thinking",
  "gemini-3.1-pro-preview"
]);

const COPILOT_MODELS: Array<{
  id: string;
  shortLabel: string;
  label: string;
  tier: string;
}> = [
  {
    id: "gemini-2.5-flash",
    shortLabel: "Gemini 2.5 Flash",
    label: "Gemini 2.5 Flash — Ultra-Fast COO (Default)",
    tier: "Stable · Fast"
  },
  {
    id: "gemini-2.5-pro",
    shortLabel: "Gemini 2.5 Pro",
    label: "Gemini 2.5 Pro — Deep Strategy & Margin",
    tier: "Stable · Pro"
  },
  {
    id: "gemini-4-hydrogen",
    shortLabel: "Gemini 4 Hydrogen",
    label: "Gemini 4 Hydrogen — Next-Gen Balanced",
    tier: "Balanced · Smart"
  },
  {
    id: "gemini-3.1-flash-lite",
    shortLabel: "Gemini 3.1 Flash Lite",
    label: "Gemini 3.1 Flash Lite — Quick Replies",
    tier: "Compact · Light"
  }
];

type CopilotModelId = string;

const DEFAULT_APPROVALS: ApprovalPolicy = {
  read: true,
  edit: true,
  commands: true,
  web: true,
  voiceAutoSpeak: true
};

const DEFAULT_USAGE: UsageMetrics = {
  totalRequests: 0,
  promptTokens: 0,
  completionTokens: 0,
  dbActionsCount: 0,
  voiceTurns: 0,
  avgLatencyMs: 0,
  lastUpdated: new Date().toISOString()
};

const OFFLINE_CATEGORIES = ["Motor", "Controller", "Sensor", "Battery", "General"] as const;
type OfflineCategory = (typeof OFFLINE_CATEGORIES)[number];

const normalizeCategory = (raw?: string, fallbackName = ""): OfflineCategory => {
  const match = OFFLINE_CATEGORIES.find(
    (c) => c.toLowerCase() === String(raw || "").trim().toLowerCase()
  );
  if (match) return match;
  const lower = `${raw || ""} ${fallbackName}`.toLowerCase();
  if (lower.includes("motor") || lower.includes("hub") || lower.includes("মোটর")) return "Motor";
  if (lower.includes("controller") || lower.includes("কন্ট্রোলার")) return "Controller";
  if (lower.includes("sensor") || lower.includes("hall") || lower.includes("সেন্সর") || lower.includes("throttle")) return "Sensor";
  if (lower.includes("battery") || lower.includes("cell") || lower.includes("bms") || lower.includes("ব্যাটারি")) return "Battery";
  return "General";
};

const stripForSpeech = (text: string) =>
  text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*_`#✅❌⚠️•]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const fuzzyMatch = (needle: string, haystack: string): boolean => {
  const q = needle.trim().toLowerCase();
  if (!q) return true;
  const target = haystack.toLowerCase();
  if (target.includes(q)) return true;
  // Token + subsequence fuzzy check
  const words = q.split(/\s+/).filter(Boolean);
  if (words.every((w) => target.includes(w))) return true;
  let qi = 0;
  for (let i = 0; i < target.length && qi < q.length; i++) {
    if (target[i] === q[qi]) qi++;
  }
  return qi === q.length;
};

const formatRelativeTime = (iso: string, isBng: boolean): string => {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return isBng ? "এইমাত্র" : "Just now";
  if (mins < 60) return isBng ? `${mins} মিঃ আগে` : `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return isBng ? `${hrs} ঘণ্টা আগে` : `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return isBng ? `${days} দিন আগে` : `${days}d ago`;
};

const createEmptySession = (): CopilotSession => ({
  id: `sess_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
  title: "New Workshop Chat",
  updatedAt: new Date().toISOString(),
  starred: false,
  hasDbAction: false,
  hasVoice: false,
  messages: []
});

// Parse fenced code blocks so users can one-click copy code, invoices, or structured blocks
type ParsedSegment =
  | { type: "text"; content: string }
  | { type: "code"; lang: string; content: string };

const parseMessageSegments = (text: string): ParsedSegment[] => {
  const segments: ParsedSegment[] = [];
  const regex = /```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: "text", content: text.slice(lastIndex, match.index) });
    }
    segments.push({
      type: "code",
      lang: match[1] || "text",
      content: match[2].trim()
    });
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) {
    segments.push({ type: "text", content: text.slice(lastIndex) });
  }
  return segments.length > 0 ? segments : [{ type: "text", content: text }];
};

// Audio PCM helpers for Gemini Live API (16kHz input, 24kHz output)
const float32ToInt16Base64 = (float32Array: Float32Array): string => {
  const int16 = new Int16Array(float32Array.length);
  for (let i = 0; i < float32Array.length; i++) {
    const s = Math.max(-1, Math.min(1, float32Array[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
};

const base64PcmToFloat32 = (base64: string): Float32Array => {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
};

export default function AdminAICopilot({
  lang,
  vehicles,
  products,
  customers,
  orders,
  bookings,
  expenses
}: AdminAICopilotProps) {
  const isBng = lang === "bn";

  // Drawer / Dock / Expanded / Position states
  const [isOpen, setIsOpen] = useState(false);
  const [isDocked, setIsDocked] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [dockSide, setDockSide] = useState<"left" | "right">("right");
  const [position, setPosition] = useState<{ x: number; y: number }>(() => {
    if (typeof window === "undefined") return { x: 24, y: 24 };
    return {
      x: Math.max(16, window.innerWidth - 216),
      y: Math.max(16, window.innerHeight - 76)
    };
  });
  const [isDragging, setIsDragging] = useState(false);

  // Navigation & Settings Tabs
  const [activeTab, setActiveTab] = useState<ActiveTab>("chat");
  const [settingsSubTab, setSettingsSubTab] = useState<SettingsSubTab>("provider");
  const [historySearch, setHistorySearch] = useState("");
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>("all");
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [showApprovalsDrawer, setShowApprovalsDrawer] = useState(false);

  // Persistent Sessions
  const [sessions, setSessions] = useState<CopilotSession[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const raw = window.localStorage.getItem(SESSIONS_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch {
        // ignore corrupt storage
      }
    }
    return [createEmptySession()];
  });

  const [activeSessionId, setActiveSessionId] = useState<string>(() => sessions[0]?.id || "");

  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(sessions.slice(0, 40)));
      } catch {
        // ignore storage quota errors
      }
    }
  }, [sessions]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) || sessions[0] || createEmptySession(),
    [sessions, activeSessionId]
  );

  const messages = activeSession.messages;
  const messagesRef = useRef<Message[]>(messages);
  messagesRef.current = messages;

  const activeSessionIdRef = useRef<string>(activeSession.id);
  activeSessionIdRef.current = activeSession.id;

  // Approval policy
  const [approvals, setApprovals] = useState<ApprovalPolicy>(() => {
    if (typeof window !== "undefined") {
      try {
        const raw = window.localStorage.getItem(APPROVALS_STORAGE_KEY);
        if (raw) return { ...DEFAULT_APPROVALS, ...JSON.parse(raw) };
      } catch {
        // ignore
      }
    }
    return DEFAULT_APPROVALS;
  });

  const approvalsRef = useRef<ApprovalPolicy>(approvals);
  approvalsRef.current = approvals;

  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(APPROVALS_STORAGE_KEY, JSON.stringify(approvals));
      } catch {}
    }
  }, [approvals]);

  // Real usage metrics
  const [usage, setUsage] = useState<UsageMetrics>(() => {
    if (typeof window !== "undefined") {
      try {
        const raw = window.localStorage.getItem(USAGE_STORAGE_KEY);
        if (raw) return { ...DEFAULT_USAGE, ...JSON.parse(raw) };
      } catch {}
    }
    return DEFAULT_USAGE;
  });

  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(USAGE_STORAGE_KEY, JSON.stringify(usage));
      } catch {}
    }
  }, [usage]);

  // Composer, attachments, copy-paste & selection states
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [selectedSnippet, setSelectedSnippet] = useState("");
  const [uiNotice, setUiNotice] = useState<string | null>(null);

  // Voice & TTS Audio Player states
  const [voiceLang, setVoiceLang] = useState<VoiceLang>(isBng ? "bn-IN" : "en-IN");
  const [liveVoiceMode, setLiveVoiceMode] = useState(false);
  const [liveTransport, setLiveTransport] = useState<"gemini-live" | "stt-tts">("stt-tts");
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [voicePhase, setVoicePhase] = useState<VoicePhase>("idle");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [playbackSpeed, setPlaybackSpeed] = useState<1 | 1.5 | 2>(1);
  const [ttsState, setTtsState] = useState<"idle" | "playing" | "paused">("idle");
  const [activeAudioMsgId, setActiveAudioMsgId] = useState<string | null>(null);

  const [selectedVoice, setSelectedVoice] = useState<CopilotVoiceName>(() => {
    if (typeof window === "undefined") return "Kore";
    const saved = window.localStorage.getItem(VOICE_STORAGE_KEY) as CopilotVoiceName | null;
    return COPILOT_VOICES.some((v) => v.id === saved) ? (saved as CopilotVoiceName) : "Kore";
  });

  const selectedVoiceRef = useRef<CopilotVoiceName>(selectedVoice);
  selectedVoiceRef.current = selectedVoice;

  const updateSelectedVoice = useCallback((voice: CopilotVoiceName) => {
    setSelectedVoice(voice);
    selectedVoiceRef.current = voice;
    if (typeof window !== "undefined") {
      window.localStorage.setItem(VOICE_STORAGE_KEY, voice);
    }
  }, []);

  const [vadSilenceMs, setVadSilenceMs] = useState<number>(() => {
    if (typeof window === "undefined") return 2200;
    const raw = Number(window.localStorage.getItem(VAD_TIMEOUT_STORAGE_KEY));
    return Number.isFinite(raw) && raw >= 1200 && raw <= 5000 ? raw : 2200;
  });

  const vadSilenceMsRef = useRef<number>(vadSilenceMs);
  vadSilenceMsRef.current = vadSilenceMs;

  const updateVadSilenceMs = useCallback((ms: number) => {
    const safeMs = Math.max(1200, Math.min(5000, Math.round(ms)));
    setVadSilenceMs(safeMs);
    vadSilenceMsRef.current = safeMs;
    if (typeof window !== "undefined") {
      window.localStorage.setItem(VAD_TIMEOUT_STORAGE_KEY, String(safeMs));
    }
  }, []);

  const vadTimerRef = useRef<number | null>(null);

  // API Provider, Model Selection & Token Budget Alert
  const [selectedProvider, setSelectedProvider] = useState<ApiProviderId>(() => {
    if (typeof window === "undefined") return "google-gemini";
    const saved = window.localStorage.getItem(PROVIDER_STORAGE_KEY) as ApiProviderId | null;
    return API_PROVIDERS.some((p) => p.id === saved) ? (saved as ApiProviderId) : "google-gemini";
  });

  const selectedProviderRef = useRef<ApiProviderId>(selectedProvider);
  selectedProviderRef.current = selectedProvider;

  const updateSelectedProvider = useCallback((providerId: ApiProviderId) => {
    setSelectedProvider(providerId);
    selectedProviderRef.current = providerId;
    if (typeof window !== "undefined") {
      window.localStorage.setItem(PROVIDER_STORAGE_KEY, providerId);
    }
  }, []);

  const [tokenBudget, setTokenBudget] = useState<number>(() => {
    if (typeof window === "undefined") return 250000;
    const raw = Number(window.localStorage.getItem(TOKEN_BUDGET_STORAGE_KEY));
    return Number.isFinite(raw) && raw >= 50000 ? raw : 250000;
  });

  const updateTokenBudget = useCallback((nextBudget: number) => {
    setTokenBudget(nextBudget);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(TOKEN_BUDGET_STORAGE_KEY, String(nextBudget));
    }
  }, []);

  const [customModels, setCustomModels] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem(CUSTOM_MODELS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter(
            (id): id is string =>
              typeof id === "string" &&
              /^gemini-[a-z0-9._-]{2,64}$/i.test(id.trim()) &&
              !DEPRECATED_MODEL_IDS.has(id.trim().toLowerCase()) &&
              !COPILOT_MODELS.some((m) => m.id === id.trim())
          );
        }
      }
    } catch {}
    return [];
  });

  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(CUSTOM_MODELS_STORAGE_KEY, JSON.stringify(customModels));
      } catch {}
    }
  }, [customModels]);

  const [customModelInput, setCustomModelInput] = useState("");
  const [customModelNotice, setCustomModelNotice] = useState<string | null>(null);

  const allAvailableModels = useMemo(
    () => [
      ...COPILOT_MODELS,
      ...customModels.map((id) => ({
        id,
        shortLabel: id,
        label: `${id} — Custom Model`,
        tier: "Custom · Manual"
      }))
    ],
    [customModels]
  );

  const [selectedModel, setSelectedModel] = useState<CopilotModelId>(() => {
    if (typeof window === "undefined") return "gemini-2.5-flash";
    const saved = window.localStorage.getItem(MODEL_STORAGE_KEY)?.trim() || "";
    if (!saved || DEPRECATED_MODEL_IDS.has(saved.toLowerCase())) {
      window.localStorage.setItem(MODEL_STORAGE_KEY, "gemini-2.5-flash");
      return "gemini-2.5-flash";
    }
    const isBuiltIn = COPILOT_MODELS.some((m) => m.id === saved);
    const isCustomValid = /^gemini-[a-z0-9._-]{2,64}$/i.test(saved);
    return isBuiltIn || isCustomValid ? saved : "gemini-2.5-flash";
  });

  const selectedModelRef = useRef<CopilotModelId>(selectedModel);
  selectedModelRef.current = selectedModel;

  const updateSelectedModel = useCallback((modelId: CopilotModelId) => {
    const cleaned = modelId.trim();
    const safeId =
      !cleaned || DEPRECATED_MODEL_IDS.has(cleaned.toLowerCase()) ? "gemini-2.5-flash" : cleaned;
    setSelectedModel(safeId);
    selectedModelRef.current = safeId;
    if (typeof window !== "undefined") {
      window.localStorage.setItem(MODEL_STORAGE_KEY, safeId);
    }
  }, []);

  const handleAddCustomModel = useCallback(() => {
    const candidate = customModelInput.trim();
    setCustomModelNotice(null);
    if (!candidate) return;
    if (DEPRECATED_MODEL_IDS.has(candidate.toLowerCase())) {
      setCustomModelNotice(
        isBng
          ? `'${candidate}' পুরোনো বা ইনভ্যালিড মডেল (404)। অনুগ্রহ করে gemini-2.5-flash বা স্ট্যাবল মডেল দিন।`
          : `'${candidate}' is deprecated/unsupported (404). Please use gemini-2.5-flash or another active Gemini model.`
      );
      return;
    }
    if (!/^gemini-[a-z0-9._-]{2,64}$/i.test(candidate)) {
      setCustomModelNotice(
        isBng
          ? "সঠিক Gemini মডেল আইডি লিখুন (যেমন: gemini-2.5-flash বা gemini-2.5-flash-lite)।"
          : "Enter a valid Gemini model ID (e.g. gemini-2.5-flash or gemini-2.5-flash-lite)."
      );
      return;
    }
    if (!COPILOT_MODELS.some((m) => m.id === candidate) && !customModels.includes(candidate)) {
      setCustomModels((prev) => [...prev, candidate]);
    }
    updateSelectedModel(candidate);
    setCustomModelInput("");
    setCustomModelNotice(
      isBng ? `মডেল '${candidate}' যুক্ত ও সিলেক্ট করা হয়েছে।` : `Model '${candidate}' added and selected.`
    );
  }, [customModelInput, customModels, isBng, updateSelectedModel]);

  const handleRemoveCustomModel = useCallback(
    (modelId: string) => {
      setCustomModels((prev) => prev.filter((id) => id !== modelId));
      if (selectedModelRef.current === modelId) {
        updateSelectedModel("gemini-2.5-flash");
      }
    },
    [updateSelectedModel]
  );

  const chatScrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const liveVoiceRef = useRef(liveVoiceMode);
  liveVoiceRef.current = liveVoiceMode;

  const voiceMutedRef = useRef(voiceMuted);
  voiceMutedRef.current = voiceMuted;

  const voiceLangRef = useRef<VoiceLang>(voiceLang);
  voiceLangRef.current = voiceLang;

  const loadingRef = useRef(loading);
  loadingRef.current = loading;

  const playbackSpeedRef = useRef<1 | 1.5 | 2>(playbackSpeed);
  playbackSpeedRef.current = playbackSpeed;

  const audioElementRef = useRef<HTMLAudioElement | null>(null);
  const audioObjectUrlRef = useRef<string | null>(null);
  const ttsSessionIdRef = useRef(0);
  const lastSpokenTextRef = useRef<string>("");
  const ttsEngineRef = useRef<"none" | "speech" | "audio">("none");
  const recognitionRef = useRef<any>(null);

  // Gemini Live WebSocket refs
  const liveWsRef = useRef<WebSocket | null>(null);
  const liveInputCtxRef = useRef<AudioContext | null>(null);
  const liveOutputCtxRef = useRef<AudioContext | null>(null);
  const liveStreamRef = useRef<MediaStream | null>(null);
  const liveProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const liveNextPlayTimeRef = useRef<number>(0);
  const liveOutputSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const liveInputBufferRef = useRef<string>("");
  const liveOutputBufferRef = useRef<string>("");

  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  }>({ active: false, startX: 0, startY: 0, origX: 0, origY: 0, moved: false });

  const WINDOW_W = isExpanded ? 620 : 440;
  const WINDOW_H = isExpanded ? 700 : 636;
  const LAUNCHER_W = 196;
  const LAUNCHER_H = 52;

  const clampPosition = useCallback(
    (x: number, y: number, openState: boolean, expandedState: boolean) => {
      if (typeof window === "undefined") return { x, y };
      const targetW = expandedState ? 620 : 440;
      const targetH = expandedState ? 700 : 636;
      const boxW = openState ? Math.min(targetW, window.innerWidth - 20) : LAUNCHER_W;
      const boxH = openState ? Math.min(targetH, window.innerHeight - 24) : LAUNCHER_H;
      return {
        x: Math.max(10, Math.min(x, window.innerWidth - boxW - 10)),
        y: Math.max(10, Math.min(y, window.innerHeight - boxH - 10))
      };
    },
    []
  );

  useEffect(() => {
    const handleResize = () => {
      setPosition((prev) => clampPosition(prev.x, prev.y, isOpen, isExpanded));
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [clampPosition, isOpen, isExpanded]);

  useEffect(() => {
    setPosition((prev) => clampPosition(prev.x, prev.y, isOpen, isExpanded));
  }, [isOpen, isExpanded, clampPosition]);

  // Isolated scroll strictly inside Copilot message panel
  useEffect(() => {
    if (isOpen && !isDocked && activeTab === "chat") {
      const container = chatScrollRef.current;
      if (container) {
        requestAnimationFrame(() => {
          container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
        });
      }
    }
  }, [isOpen, isDocked, activeTab, messages.length, interimTranscript]);

  useEffect(() => {
    if (isOpen && !isDocked && activeTab === "chat") {
      requestAnimationFrame(() => {
        inputRef.current?.focus({ preventScroll: true });
      });
    }
  }, [isOpen, isDocked, activeTab]);

  // Auto-resize textarea without shifting page
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 108)}px`;
  }, [input, interimTranscript]);

  // Pointer-based dragging
  const startDrag = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button, select, input, textarea, label")) return;
    e.preventDefault();
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: position.x,
      origY: position.y,
      moved: false
    };
    setIsDragging(true);
  };

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (!dragStateRef.current.active) return;
      const dx = e.clientX - dragStateRef.current.startX;
      const dy = e.clientY - dragStateRef.current.startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        dragStateRef.current.moved = true;
      }
      setPosition(
        clampPosition(
          dragStateRef.current.origX + dx,
          dragStateRef.current.origY + dy,
          isOpen,
          isExpanded
        )
      );
    };
    const onPointerUp = () => {
      if (!dragStateRef.current.active) return;
      dragStateRef.current.active = false;
      setIsDragging(false);
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [clampPosition, isOpen, isExpanded]);

  const handleDockToSide = () => {
    const center = position.x + (isOpen ? WINDOW_W / 2 : LAUNCHER_W / 2);
    const side = typeof window !== "undefined" && center < window.innerWidth / 2 ? "left" : "right";
    setDockSide(side);
    setIsDocked(true);
  };

  const handleUndock = () => {
    setIsDocked(false);
    setIsOpen(true);
  };

  const updateSessionMessages = useCallback(
    (
      sessionId: string,
      updater: (prev: Message[]) => Message[],
      metaPatch?: Partial<Pick<CopilotSession, "title" | "hasDbAction" | "hasVoice">>
    ) => {
      setSessions((prev) =>
        prev.map((sess) => {
          if (sess.id !== sessionId) return sess;
          const nextMsgs = updater(sess.messages);
          const firstUser = nextMsgs.find((m) => m.sender === "user");
          const derivedTitle =
            metaPatch?.title ||
            (sess.title === "New Workshop Chat" && firstUser
              ? firstUser.text.slice(0, 48) + (firstUser.text.length > 48 ? "..." : "")
              : sess.title);
          return {
            ...sess,
            ...metaPatch,
            title: derivedTitle,
            updatedAt: new Date().toISOString(),
            messages: nextMsgs
          };
        })
      );
    },
    []
  );

  const handleStartNewChat = useCallback(() => {
    const emptyCurrent = activeSession.messages.length === 0;
    if (emptyCurrent) {
      setActiveTab("chat");
      return;
    }
    const fresh = createEmptySession();
    setSessions((prev) => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
    setActiveTab("chat");
    setInput("");
    setAttachments([]);
  }, [activeSession.messages.length]);

  const handleSelectSession = useCallback((sessId: string) => {
    setActiveSessionId(sessId);
    setActiveTab("chat");
  }, []);

  const handleToggleStar = useCallback((sessId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSessions((prev) =>
      prev.map((s) => (s.id === sessId ? { ...s, starred: !s.starred } : s))
    );
  }, []);

  const handleDeleteSession = useCallback(
    (sessId: string, e: React.MouseEvent) => {
      e.stopPropagation();
      setSessions((prev) => {
        const filtered = prev.filter((s) => s.id !== sessId);
        if (filtered.length === 0) {
          const fresh = createEmptySession();
          setActiveSessionId(fresh.id);
          return [fresh];
        }
        if (activeSessionId === sessId) {
          setActiveSessionId(filtered[0].id);
        }
        return filtered;
      });
    },
    [activeSessionId]
  );

  const handleClearAllHistory = useCallback(() => {
    const fresh = createEmptySession();
    setSessions([fresh]);
    setActiveSessionId(fresh.id);
    setConfirmClearHistory(false);
    setActiveTab("chat");
  }, []);

  // Copy / Paste / Edit helpers
  const copyToClipboard = useCallback(async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 1800);
    } catch {
      setUiNotice(isBng ? "ক্লিপবোর্ড অ্যাক্সেস পাওয়া যায়নি।" : "Clipboard permission unavailable.");
    }
  }, [isBng]);

  const handlePasteToPrompt = useCallback((textToInsert: string) => {
    setInput((prev) => (prev.trim() ? `${prev.trim()}\n${textToInsert}` : textToInsert));
    setSelectedSnippet("");
    setActiveTab("chat");
    requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
    });
  }, []);

  const handlePasteFromClipboard = useCallback(async () => {
    try {
      const clipText = await navigator.clipboard.readText();
      if (clipText) {
        handlePasteToPrompt(clipText);
      }
    } catch {
      setUiNotice(
        isBng
          ? "ব্রাউজার থেকে সরাসরি পেস্ট করার অনুমতি নেই, ইনপুট বক্সে Ctrl+V ব্যবহার করুন।"
          : "Clipboard read blocked by browser — use Ctrl+V directly inside the box."
      );
    }
  }, [handlePasteToPrompt, isBng]);

  const handleChatTextSelection = useCallback(() => {
    if (typeof window === "undefined") return;
    const sel = window.getSelection()?.toString().trim() || "";
    setSelectedSnippet(sel.length > 2 ? sel : "");
  }, []);

  // File & Image Attachment Handler
  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files: File[] = e.target.files ? Array.from(e.target.files) : [];
    if (files.length === 0) return;

    const nextItems: AttachmentItem[] = [];
    for (const file of files.slice(0, 4)) {
      if (file.size > 6 * 1024 * 1024) {
        setUiNotice(isBng ? `${file.name} ফাইলটি ৬MB-এর বেশি।` : `${file.name} exceeds 6MB limit.`);
        continue;
      }
      const isText =
        file.type.startsWith("text/") ||
        file.type === "application/json" ||
        /\.(txt|csv|json|md|log)$/i.test(file.name);

      if (isText) {
        const textContent = await file.text();
        nextItems.push({
          id: `att_${Date.now()}_${Math.random()}`,
          name: file.name,
          mimeType: file.type || "text/plain",
          size: file.size,
          data: textContent,
          isText: true
        });
      } else {
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ""));
          reader.readAsDataURL(file);
        });
        const base64 = dataUrl.split(",")[1] || "";
        nextItems.push({
          id: `att_${Date.now()}_${Math.random()}`,
          name: file.name,
          mimeType: file.type || "application/octet-stream",
          size: file.size,
          data: base64,
          previewUrl: file.type.startsWith("image/") ? dataUrl : undefined,
          isText: false
        });
      }
    }

    if (nextItems.length > 0) {
      setAttachments((prev) => [...prev, ...nextItems].slice(0, 4));
    }
    e.target.value = "";
  };

  // Speech Synthesis & Audio Player (TTS) helpers
  const cleanupAudioElement = useCallback(() => {
    if (audioElementRef.current) {
      try {
        audioElementRef.current.onended = null;
        audioElementRef.current.onerror = null;
        audioElementRef.current.pause();
        audioElementRef.current.src = "";
      } catch {}
      audioElementRef.current = null;
    }
    if (audioObjectUrlRef.current) {
      try {
        URL.revokeObjectURL(audioObjectUrlRef.current);
      } catch {}
      audioObjectUrlRef.current = null;
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    ttsSessionIdRef.current += 1;
    ttsEngineRef.current = "none";
    cleanupAudioElement();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    setTtsState("idle");
    setVoicePhase((p) => (p === "speaking" ? "idle" : p));
  }, [cleanupAudioElement]);

  const stopRecognition = useCallback(() => {
    if (vadTimerRef.current !== null && typeof window !== "undefined") {
      window.clearTimeout(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }
    setInterimTranscript("");
    setVoicePhase((p) => (p === "listening" ? "idle" : p));
  }, []);

  const stopGeminiLiveSession = useCallback(() => {
    for (const src of liveOutputSourcesRef.current) {
      try {
        src.stop();
      } catch {}
    }
    liveOutputSourcesRef.current = [];
    liveNextPlayTimeRef.current = 0;

    if (liveProcessorRef.current) {
      try {
        liveProcessorRef.current.disconnect();
      } catch {}
      liveProcessorRef.current = null;
    }
    if (liveStreamRef.current) {
      for (const track of liveStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {}
      }
      liveStreamRef.current = null;
    }
    if (liveInputCtxRef.current) {
      try {
        liveInputCtxRef.current.close();
      } catch {}
      liveInputCtxRef.current = null;
    }
    if (liveOutputCtxRef.current) {
      try {
        liveOutputCtxRef.current.close();
      } catch {}
      liveOutputCtxRef.current = null;
    }
    if (liveWsRef.current) {
      const ws = liveWsRef.current;
      liveWsRef.current = null;
      try {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "close" }));
        }
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close();
        }
      } catch {}
    }
    liveInputBufferRef.current = "";
    liveOutputBufferRef.current = "";
    setInterimTranscript("");
  }, []);

  useEffect(() => {
    return () => {
      stopRecognition();
      stopSpeaking();
      stopGeminiLiveSession();
    };
  }, [stopRecognition, stopSpeaking, stopGeminiLiveSession]);

  const startListening = useCallback(
    (onFinalText: (spokenText: string) => void) => {
      if (typeof window === "undefined") return;
      const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (!SpeechRec) {
        setVoiceError(
          isBng
            ? "এই ব্রাউজারে ভয়েস ইনপুট সমর্থিত নয়। অনুগ্রহ করে Chrome বা Edge ব্যবহার করুন।"
            : "Web Speech Recognition is not supported in this browser. Please use Chrome or Edge."
        );
        setLiveVoiceMode(false);
        return;
      }

      stopSpeaking();
      stopRecognition();
      setVoiceError(null);

      try {
        const rec = new SpeechRec();
        rec.lang = voiceLangRef.current;
        rec.interimResults = true;
        rec.continuous = true;
        rec.maxAlternatives = 1;

        let finalCaptured = "";
        let latestInterim = "";
        let hasSpoken = false;

        const clearVadTimer = () => {
          if (vadTimerRef.current !== null) {
            window.clearTimeout(vadTimerRef.current);
            vadTimerRef.current = null;
          }
        };

        const scheduleVadStop = (delayMs: number) => {
          clearVadTimer();
          vadTimerRef.current = window.setTimeout(() => {
            try {
              rec.stop();
            } catch {}
          }, delayMs);
        };

        rec.onstart = () => {
          setVoicePhase("listening");
          // Give generous initial wait before first word, then switch to VAD silence timeout
          scheduleVadStop(Math.max(6000, vadSilenceMsRef.current * 2));
        };

        rec.onresult = (event: any) => {
          hasSpoken = true;
          let interim = "";
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const transcript = event.results[i][0]?.transcript || "";
            if (event.results[i].isFinal) {
              finalCaptured += transcript + " ";
            } else {
              interim += transcript;
            }
          }
          latestInterim = interim;
          setInterimTranscript((finalCaptured + interim).trim());
          // Wait full configured VAD silence duration after last spoken audio before processing
          scheduleVadStop(vadSilenceMsRef.current);
        };

        rec.onerror = (event: any) => {
          clearVadTimer();
          const errType = event?.error;
          if (errType === "not-allowed" || errType === "service-not-allowed") {
            setVoiceError(isBng ? "মাইক্রোফোন অনুমতি দেওয়া হয়নি।" : "Microphone permission denied.");
            setLiveVoiceMode(false);
            setVoicePhase("idle");
          } else if (errType === "no-speech" && liveVoiceRef.current) {
            setVoicePhase("idle");
          } else if (errType !== "aborted") {
            setVoiceError(isBng ? `ভয়েস ত্রুটি: ${errType}` : `Voice recognition error: ${errType}`);
            setVoicePhase("idle");
          }
        };

        rec.onend = () => {
          clearVadTimer();
          recognitionRef.current = null;
          const cleaned = (finalCaptured + (hasSpoken ? ` ${latestInterim}` : "")).trim();
          setInterimTranscript("");
          if (cleaned) {
            onFinalText(cleaned);
          } else if (liveVoiceRef.current && !loadingRef.current) {
            setVoicePhase("idle");
            setTimeout(() => {
              if (liveVoiceRef.current && !loadingRef.current) {
                startListening(onFinalText);
              }
            }, 350);
          } else {
            setVoicePhase("idle");
          }
        };

        recognitionRef.current = rec;
        rec.start();
      } catch {
        setVoiceError(isBng ? "মাইক্রোফোন চালু করা যায়নি।" : "Could not start microphone.");
        setLiveVoiceMode(false);
        setVoicePhase("idle");
      }
    },
    [isBng, stopRecognition, stopSpeaking]
  );

  const speakWithBrowserSynthesis = useCallback(
    (clean: string, speed: number, sessionId: number, onAfterSpeak?: () => void) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        setTtsState("idle");
        setVoicePhase("idle");
        onAfterSpeak?.();
        return;
      }

      try {
        window.speechSynthesis.cancel();
        ttsEngineRef.current = "speech";
        const utter = new SpeechSynthesisUtterance(clean);
        const targetLang = /[\u0980-\u09FF]/.test(clean) ? "bn-IN" : voiceLangRef.current;
        utter.lang = targetLang;
        utter.rate = speed;
        utter.pitch = 1;

        const voices = window.speechSynthesis.getVoices();
        const exactVoice =
          voices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase()) ||
          voices.find((v) => v.lang.toLowerCase().startsWith(targetLang.slice(0, 2).toLowerCase()));
        if (exactVoice) {
          utter.voice = exactVoice;
        }

        utter.onstart = () => {
          if (ttsSessionIdRef.current !== sessionId) return;
          setTtsState("playing");
          setVoicePhase("speaking");
        };
        utter.onpause = () => {
          if (ttsSessionIdRef.current !== sessionId) return;
          setTtsState("paused");
        };
        utter.onresume = () => {
          if (ttsSessionIdRef.current !== sessionId) return;
          setTtsState("playing");
          setVoicePhase("speaking");
        };
        utter.onend = () => {
          if (ttsSessionIdRef.current !== sessionId) return;
          ttsEngineRef.current = "none";
          setTtsState("idle");
          setVoicePhase("idle");
          onAfterSpeak?.();
        };
        utter.onerror = () => {
          if (ttsSessionIdRef.current !== sessionId) return;
          ttsEngineRef.current = "none";
          setTtsState("idle");
          setVoicePhase("idle");
          onAfterSpeak?.();
        };

        setTtsState("playing");
        setVoicePhase("speaking");
        window.speechSynthesis.speak(utter);
      } catch {
        ttsEngineRef.current = "none";
        setTtsState("idle");
        setVoicePhase("idle");
        onAfterSpeak?.();
      }
    },
    []
  );

  const speakText = useCallback(
    async (
      text: string,
      onAfterSpeak?: () => void,
      options?: { msgId?: string; speedOverride?: 1 | 1.5 | 2; forceSpeak?: boolean }
    ) => {
      if (voiceMutedRef.current && !options?.forceSpeak) {
        onAfterSpeak?.();
        return;
      }

      const clean = stripForSpeech(text);
      if (!clean) {
        onAfterSpeak?.();
        return;
      }

      const sessionId = ttsSessionIdRef.current + 1;
      ttsSessionIdRef.current = sessionId;
      cleanupAudioElement();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {}
      }

      const speed = options?.speedOverride ?? playbackSpeedRef.current;
      lastSpokenTextRef.current = clean;
      if (options?.msgId) {
        setActiveAudioMsgId(options.msgId);
      }

      const isBengali = /[\u0980-\u09FF]/.test(clean) || voiceLangRef.current === "bn-IN";

      if (isBengali || options?.forceSpeak) {
        try {
          setTtsState("playing");
          setVoicePhase("speaking");
          const ttsRes = await fetch("/api/gemini/tts", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              text: clean,
              language: isBengali ? "bn" : "en",
              voiceName: selectedVoiceRef.current
            })
          });

          if (ttsSessionIdRef.current !== sessionId) return;

          if (ttsRes.ok) {
            const ttsData = await ttsRes.json();
            if (ttsData?.audio) {
              const binaryStr = atob(ttsData.audio);
              const bytes = new Uint8Array(binaryStr.length);
              for (let i = 0; i < binaryStr.length; i++) {
                bytes[i] = binaryStr.charCodeAt(i);
              }
              const blob = new Blob([bytes], { type: ttsData.mimeType || "audio/wav" });
              const objectUrl = URL.createObjectURL(blob);
              audioObjectUrlRef.current = objectUrl;

              const audio = new Audio(objectUrl);
              audio.playbackRate = speed;
              audioElementRef.current = audio;
              ttsEngineRef.current = "audio";

              audio.onended = () => {
                if (ttsSessionIdRef.current !== sessionId) return;
                ttsEngineRef.current = "none";
                cleanupAudioElement();
                setTtsState("idle");
                setVoicePhase("idle");
                onAfterSpeak?.();
              };
              audio.onerror = () => {
                if (ttsSessionIdRef.current !== sessionId) return;
                cleanupAudioElement();
                speakWithBrowserSynthesis(clean, speed, sessionId, onAfterSpeak);
              };

              await audio.play();
              return;
            }
          }
        } catch {
          if (ttsSessionIdRef.current !== sessionId) return;
        }
      }

      if (ttsSessionIdRef.current !== sessionId) return;
      speakWithBrowserSynthesis(clean, speed, sessionId, onAfterSpeak);
    },
    [cleanupAudioElement, speakWithBrowserSynthesis]
  );

  const handleTogglePlayPause = useCallback(() => {
    if (ttsState === "playing") {
      if (ttsEngineRef.current === "audio" && audioElementRef.current) {
        audioElementRef.current.pause();
        setTtsState("paused");
        setVoicePhase("idle");
      } else if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.pause();
        setTtsState("paused");
        setVoicePhase("idle");
      }
      return;
    }

    if (ttsState === "paused") {
      if (ttsEngineRef.current === "audio" && audioElementRef.current) {
        audioElementRef.current.playbackRate = playbackSpeedRef.current;
        audioElementRef.current.play().catch(() => {});
        setTtsState("playing");
        setVoicePhase("speaking");
      } else if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.resume();
        setTtsState("playing");
        setVoicePhase("speaking");
      }
      return;
    }

    const aiMsgs = messagesRef.current.filter((m) => m.sender === "ai" && m.text.trim());
    const targetMsg =
      (activeAudioMsgId && aiMsgs.find((m) => m.id === activeAudioMsgId)) ||
      aiMsgs[aiMsgs.length - 1];
    if (targetMsg) {
      speakText(targetMsg.text, undefined, { msgId: targetMsg.id, forceSpeak: true });
    }
  }, [activeAudioMsgId, speakText, ttsState]);

  const handleSpeedChange = useCallback(
    (nextSpeed: 1 | 1.5 | 2) => {
      setPlaybackSpeed(nextSpeed);
      playbackSpeedRef.current = nextSpeed;
      if (ttsState === "playing") {
        if (ttsEngineRef.current === "audio" && audioElementRef.current) {
          audioElementRef.current.playbackRate = nextSpeed;
        } else if (ttsEngineRef.current === "speech" && lastSpokenTextRef.current) {
          speakText(lastSpokenTextRef.current, undefined, {
            msgId: activeAudioMsgId || undefined,
            speedOverride: nextSpeed,
            forceSpeak: true
          });
        }
      }
    },
    [activeAudioMsgId, speakText, ttsState]
  );

  // Build live workshop context snapshot
  const buildContextPayload = useCallback(async () => {
    const offlineItems = (isSupabaseConfigured ? await getOfflineInventoryFromSupabase() : null) || [];
    const liveBookings = (isSupabaseConfigured ? await getBookingsFromSupabase() : null) || bookings;

    const totalSalesValue = orders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
    const pendingOrdersList = orders.filter(
      (o) => o.status === "Pending Verification" || o.status === "Order Placed"
    );
    const pendingOrderValue = pendingOrdersList.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
    const totalExpensesValue = expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
    const lowStockOnlineList = products.filter((p) => Number(p.stock || 0) <= 5);

    const highMarginParts = [
      ...offlineItems.map((i: any) => {
        const cost = Number(i.cost || 0);
        const retail = Number(i.retail || i.sellingPrice || 0);
        const profit = retail - cost;
        const marginPct = retail > 0 && cost > 0 ? Math.round((profit / retail) * 100) : 0;
        return {
          source: "offline_rack",
          name: i.name,
          category: i.category || "General",
          location: i.location || "Rack A",
          stock: Number(i.qty || 0),
          cost,
          sellingPrice: retail,
          fittingCharge: Number(i.fittingCharge || 0),
          unitProfit: profit,
          marginPct
        };
      }),
      ...products.map((p: any) => {
        const cost = Number(p.purchasePrice ?? p.costPrice ?? 0);
        const retail = Number(p.offerPrice || p.price || 0);
        const profit = retail - cost;
        const marginPct = retail > 0 && cost > 0 ? Math.round((profit / retail) * 100) : 0;
        return {
          source: "online_store",
          name: p.titleEng || p.name,
          category: p.category || "General",
          location: "Online Catalog",
          stock: Number(p.stock || 0),
          cost,
          sellingPrice: retail,
          fittingCharge: 0,
          unitProfit: profit,
          marginPct
        };
      })
    ]
      .filter((x) => x.sellingPrice > 0 && x.cost > 0 && x.unitProfit > 0)
      .sort((a, b) => b.unitProfit - a.unitProfit)
      .slice(0, 12);

    return {
      currentDateTime: new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
      vehiclesCount: vehicles.length,
      productsCount: products.length,
      ordersCount: orders.length,
      bookingsCount: liveBookings.length,
      customersCount: customers.length,
      expensesCount: expenses.length,
      offlineInventoryCount: offlineItems.length,
      lowStockProducts: lowStockOnlineList.length,
      pendingOrders: pendingOrdersList.length,
      pendingBookings: liveBookings.filter(
        (b: any) => b.status === "Pending" || b.status === "In Progress"
      ).length,
      totalSales: totalSalesValue,
      financialMetrics: {
        totalOrderRevenue: totalSalesValue,
        pendingOrderValue,
        totalExpenses: totalExpensesValue,
        netOperatingCashflow: totalSalesValue - totalExpensesValue,
        averageOrderValue: orders.length > 0 ? Math.round(totalSalesValue / orders.length) : 0,
        pendingServiceRevenue: liveBookings
          .filter((b: any) => b.paymentStatus !== "Paid" && b.status !== "Cancelled")
          .reduce((sum: number, b: any) => sum + Number(b.totalAmount || 0), 0)
      },
      lowStockOnlineItems: lowStockOnlineList.slice(0, 20).map((p: any) => ({
        name: p.titleEng || p.name,
        category: p.category,
        stock: Number(p.stock || 0),
        price: Number(p.offerPrice || p.price || 0),
        cost: Number(p.purchasePrice ?? p.costPrice ?? 0)
      })),
      productsSummary: products.slice(0, 40).map((p: any) => ({
        id: p.id,
        name: p.titleEng || p.name,
        category: p.category,
        stock: Number(p.stock || 0),
        cost: Number(p.purchasePrice ?? p.costPrice ?? 0),
        price: Number(p.offerPrice || p.price || 0)
      })),
      highMarginParts,
      lowStockOfflineItems: offlineItems
        .filter((i: any) => Number(i.qty || 0) <= Number(i.minStock ?? 5))
        .slice(0, 20)
        .map((i: any) => ({
          name: i.name,
          location: i.location,
          qty: i.qty,
          minStock: i.minStock ?? 5
        })),
      offlineInventorySummary: offlineItems.slice(0, 80).map((i: any) => ({
        id: i.id,
        name: i.name,
        category: i.category,
        location: i.location,
        qty: i.qty,
        minStock: i.minStock ?? 5,
        cost: i.cost ?? 0,
        retail: i.retail ?? 0,
        b2b: i.b2b ?? 0,
        fittingCharge: i.fittingCharge ?? 0
      })),
      ordersSummary: orders.slice(0, 25).map((o) => ({
        id: o.id,
        orderId: (o as any).orderId || o.id,
        customerName: o.customerName,
        customerPhone: o.customerPhone,
        totalAmount: o.totalAmount,
        status: o.status,
        itemsText: Array.isArray(o.items) ? o.items.map((it: any) => `${it.name} x${it.quantity}`).join(", ") : ""
      })),
      bookingsSummary: liveBookings.slice(0, 20).map((b: any) => ({
        id: b.id,
        customerName: b.customerName,
        vehicleDetails: b.vehicleDetails,
        serviceType: b.serviceType,
        technicianName: b.technicianName,
        totalAmount: b.totalAmount,
        status: b.status
      })),
      vehiclesSummary: vehicles.slice(0, 20).map((v) => ({
        brand: v.brand,
        model: v.model,
        price: (v as any).offerPrice || v.price,
        stock: (v as any).stockQuantity ?? (v as any).stock ?? 0
      })),
      expensesSummary: expenses.slice(0, 12).map((e) => ({
        description: e.description,
        category: e.category,
        amount: e.amount,
        date: e.date
      }))
    };
  }, [bookings, customers.length, expenses, orders, products, vehicles]);

  // Execute Gemini Function Calling tools directly against Supabase
  const executeSupabaseFunctionCalls = useCallback(
    async (
      functionCalls: GeminiFunctionCall[],
      useBn: boolean
    ): Promise<{
      summaries: ActionSummary[];
      spokenConfirmation: string | null;
      anySuccess: boolean;
      toolResults: Array<{ id?: string; name: string; result: Record<string, any> }>;
    }> => {
      const summaries: ActionSummary[] = [];
      const confirmationParts: string[] = [];
      const toolResults: Array<{ id?: string; name: string; result: Record<string, any> }> = [];
      let anySuccess = false;

      for (const fc of functionCalls) {
        const args = fc.args || {};

        if (fc.name === "manage_offline_inventory") {
          const op = String(args.operation || "add").toLowerCase();
          const itemName = String(args.itemName || "").trim();
          const requestedRack = args.location ? String(args.location).trim() : "";
          const qtyMode = String(args.quantityMode || (op === "update" ? "set" : "increment")).toLowerCase();
          const qtyValue = args.qty !== undefined && args.qty !== null ? Number(args.qty) : undefined;

          const currentItems = (await getOfflineInventoryFromSupabase()) || [];
          const needle = itemName.toLowerCase();
          const candidates = currentItems.filter((it: any) => {
            const hay = String(it.name || "").toLowerCase();
            return hay === needle || hay.includes(needle) || needle.includes(hay);
          });
          const matched =
            (requestedRack
              ? candidates.find(
                  (it: any) => String(it.location || "").toLowerCase() === requestedRack.toLowerCase()
                )
              : undefined) || candidates[0];

          if (op === "delete") {
            if (!matched) {
              summaries.push({
                type: "offline_inventory",
                title: useBn ? "আইটেম পাওয়া যায়নি" : "Item Not Found",
                details: `"${itemName}" was not found in offline_inventory.`,
                status: "error"
              });
              confirmationParts.push(
                useBn ? `${itemName} ইনভেন্টরিতে পাওয়া যায়নি।` : `Could not find ${itemName} in offline inventory.`
              );
              toolResults.push({
                id: fc.id,
                name: fc.name,
                result: { success: false, error: `Item "${itemName}" was not found in offline inventory.` }
              });
              continue;
            }
            const ok = isSupabaseConfigured
              ? await softDeleteOfflineInventoryInSupabase(matched.id, matched)
              : true;
            if (ok) {
              anySuccess = true;
              summaries.push({
                type: "offline_inventory",
                title: useBn ? "অফলাইন ইনভেন্টরি থেকে ডিলিট হয়েছে" : "Deleted from Offline Inventory",
                details: `${matched.name} (${matched.location || "Rack A"})`,
                status: "success"
              });
              confirmationParts.push(
                useBn
                  ? `${matched.name} অফলাইন ইনভেন্টরি থেকে ডিলিট করা হয়েছে।`
                  : `Deleted ${matched.name} from offline inventory.`
              );
              toolResults.push({
                id: fc.id,
                name: fc.name,
                result: { success: true, operation: "delete", itemName: matched.name, location: matched.location || "Rack A" }
              });
            } else {
              const errMsg = getLastSupabaseError() || matched.name;
              summaries.push({
                type: "offline_inventory",
                title: useBn ? "সুপাবেস ত্রুটি" : "Supabase Delete Failed",
                details: errMsg,
                status: "error"
              });
              toolResults.push({ id: fc.id, name: fc.name, result: { success: false, error: errMsg } });
            }
            continue;
          }

          if (matched) {
            const currentQty = Number(matched.qty || 0);
            let nextQty = currentQty;
            if (qtyValue !== undefined && !Number.isNaN(qtyValue)) {
              if (qtyMode === "increment" || (op === "add" && qtyMode !== "set")) {
                nextQty = currentQty + qtyValue;
              } else if (qtyMode === "decrement") {
                nextQty = Math.max(0, currentQty - qtyValue);
              } else {
                nextQty = qtyValue;
              }
            }

            const updatedPayload = {
              id: matched.id,
              itemType: matched.itemType || "offline",
              name: matched.name,
              category: args.category ? normalizeCategory(args.category, matched.name) : normalizeCategory(matched.category, matched.name),
              location: requestedRack || matched.location || "Rack A",
              cost: args.cost !== undefined ? Number(args.cost) : Number(matched.cost || 0),
              mrp: args.mrp !== undefined ? Number(args.mrp) : Number(matched.mrp || 0),
              retail: args.retail !== undefined ? Number(args.retail) : Number(matched.retail || 0),
              b2b: args.b2b !== undefined ? Number(args.b2b) : Number(matched.b2b || 0),
              fittingCharge:
                args.fittingCharge !== undefined
                  ? Number(args.fittingCharge)
                  : Number(matched.fittingCharge || 0),
              qty: nextQty,
              minStock: args.minStock !== undefined ? Number(args.minStock) : Number(matched.minStock ?? 5),
              minThreshold: args.minStock !== undefined ? Number(args.minStock) : Number(matched.minStock ?? 5),
              notes: args.notes !== undefined ? String(args.notes) : String(matched.notes || ""),
              lastUpdated: new Date().toISOString().split("T")[0]
            };

            const ok = isSupabaseConfigured ? await saveOfflineInventoryToSupabase(updatedPayload) : true;
            if (ok) {
              anySuccess = true;
              summaries.push({
                type: "offline_inventory",
                title: useBn ? "অফলাইন ইনভেন্টরি আপডেট হয়েছে" : "Offline Inventory Updated",
                details: `${updatedPayload.name} [${updatedPayload.category}] · ${updatedPayload.location} · Qty: ${updatedPayload.qty}`,
                status: "success"
              });
              confirmationParts.push(
                useBn
                  ? `${updatedPayload.location}-এ ${updatedPayload.name}-এর স্টক এখন ${updatedPayload.qty} পিস।`
                  : `Updated ${updatedPayload.name} in ${updatedPayload.location} to stock ${updatedPayload.qty}.`
              );
              toolResults.push({
                id: fc.id,
                name: fc.name,
                result: {
                  success: true,
                  operation: "updated",
                  itemName: updatedPayload.name,
                  location: updatedPayload.location,
                  previousQty: currentQty,
                  newQty: updatedPayload.qty,
                  retail: updatedPayload.retail,
                  cost: updatedPayload.cost,
                  minStock: updatedPayload.minStock
                }
              });
            } else {
              const errMsg = getLastSupabaseError() || matched.name;
              summaries.push({
                type: "offline_inventory",
                title: useBn ? "সুপাবেস আপডেট ব্যর্থ" : "Supabase Update Failed",
                details: errMsg,
                status: "error"
              });
              toolResults.push({ id: fc.id, name: fc.name, result: { success: false, error: errMsg } });
            }
          } else {
            const category = normalizeCategory(args.category, itemName);
            const newQty = qtyValue !== undefined && !Number.isNaN(qtyValue) ? qtyValue : 1;
            const newPayload = {
              id: `inv_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
              itemType: "offline",
              name: itemName,
              category,
              location: requestedRack || "Rack A",
              cost: Number(args.cost || 0),
              mrp: Number(args.mrp || 0),
              retail: Number(args.retail || 0),
              b2b: Number(args.b2b || 0),
              fittingCharge: Number(args.fittingCharge || 0),
              qty: newQty,
              minStock: Number(args.minStock ?? 5),
              minThreshold: Number(args.minStock ?? 5),
              notes: String(args.notes || "Added via Admin AI Copilot"),
              lastUpdated: new Date().toISOString().split("T")[0]
            };

            const ok = isSupabaseConfigured ? await saveOfflineInventoryToSupabase(newPayload) : true;
            if (ok) {
              anySuccess = true;
              summaries.push({
                type: "offline_inventory",
                title: useBn ? "নতুন আইটেম সুপাবেসে যোগ হয়েছে" : "Added to Offline Inventory",
                details: `${newPayload.name} [${newPayload.category}] · ${newPayload.location} · Qty: ${newPayload.qty}`,
                status: "success"
              });
              confirmationParts.push(
                useBn
                  ? `${newPayload.location}-এ ${newPayload.qty}টি ${newPayload.name} যোগ করা হয়েছে।`
                  : `Added ${newPayload.qty} ${newPayload.name} to ${newPayload.location}.`
              );
              toolResults.push({
                id: fc.id,
                name: fc.name,
                result: {
                  success: true,
                  operation: "created",
                  itemName: newPayload.name,
                  category: newPayload.category,
                  location: newPayload.location,
                  newQty: newPayload.qty,
                  retail: newPayload.retail
                }
              });
            } else {
              const errMsg = getLastSupabaseError() || itemName;
              summaries.push({
                type: "offline_inventory",
                title: useBn ? "সুপাবেস ইনসার্ট ব্যর্থ" : "Supabase Insert Failed",
                details: errMsg,
                status: "error"
              });
              toolResults.push({ id: fc.id, name: fc.name, result: { success: false, error: errMsg } });
            }
          }
        } else if (fc.name === "manage_orders") {
          const op = String(args.operation || "update_status").toLowerCase();
          const allOrders = (isSupabaseConfigured ? await getOrdersFromSupabase() : null) || orders;

          if (op === "create") {
            const ordId = `ord_${Date.now()}`;
            const newOrder = {
              id: ordId,
              orderId: ordId,
              customerId: `c_${Date.now()}`,
              customerName: args.customerName || "Walk-in Customer",
              customerPhone: args.customerPhone || "N/A",
              customerAddress: args.address || "Ashoknagar",
              items: [
                {
                  id: "item_1",
                  name: args.itemName || "EV Spare / Service",
                  quantity: Number(args.quantity || 1),
                  price: Number(args.totalAmount || 0)
                }
              ],
              totalAmount: Number(args.totalAmount || 0),
              status: args.status || "Pending Verification",
              notes: args.notes || "Created by Admin AI Copilot",
              createdAt: new Date().toISOString()
            };
            const ok = isSupabaseConfigured ? await saveOrderToSupabase(newOrder) : true;
            if (ok) {
              anySuccess = true;
              summaries.push({
                type: "orders",
                title: useBn ? "নতুন অর্ডার সুপাবেসে সেভ হয়েছে" : "Order Created in Supabase",
                details: `#${ordId} · ${newOrder.customerName} · ₹${newOrder.totalAmount.toLocaleString()}`,
                status: "success"
              });
              confirmationParts.push(
                useBn
                  ? `${newOrder.customerName}-এর জন্য নতুন অর্ডার তৈরি করা হয়েছে।`
                  : `Created order for ${newOrder.customerName}.`
              );
              toolResults.push({
                id: fc.id,
                name: fc.name,
                result: {
                  success: true,
                  operation: "create",
                  orderId: ordId,
                  customerName: newOrder.customerName,
                  totalAmount: newOrder.totalAmount,
                  status: newOrder.status
                }
              });
            } else {
              const errMsg = getLastSupabaseError() || "Order creation failed";
              toolResults.push({ id: fc.id, name: fc.name, result: { success: false, error: errMsg } });
            }
          } else {
            const targetId = String(args.orderId || "").trim().toLowerCase();
            const targetName = String(args.customerName || "").trim().toLowerCase();
            const matchedOrder = allOrders.find((o: any) => {
              const oid = String(o.id || "").toLowerCase();
              const oCode = String(o.orderId || o.order_id || "").toLowerCase();
              const cname = String(o.customerName || "").toLowerCase();
              if (targetId && (oid === targetId || oCode === targetId || oid.includes(targetId) || oCode.includes(targetId))) {
                return true;
              }
              if (targetName && cname.includes(targetName)) return true;
              return false;
            });

            if (!matchedOrder) {
              summaries.push({
                type: "orders",
                title: useBn ? "অর্ডার পাওয়া যায়নি" : "Order Not Found",
                details: args.orderId || args.customerName || "Unknown order",
                status: "error"
              });
              confirmationParts.push(useBn ? "অর্ডারটি খুঁজে পাওয়া যায়নি।" : "Could not find matching order.");
              toolResults.push({
                id: fc.id,
                name: fc.name,
                result: { success: false, error: `Could not find order for ${args.orderId || args.customerName || "request"}.` }
              });
              continue;
            }

            const displayOrderId = (matchedOrder as any).orderId || (matchedOrder as any).order_id || matchedOrder.id;

            if (op === "delete") {
              const ok = isSupabaseConfigured ? await softDeleteOrderInSupabase(matchedOrder.id, matchedOrder) : true;
              if (ok) {
                anySuccess = true;
                summaries.push({
                  type: "orders",
                  title: useBn ? "অর্ডার ট্র্যাশে পাঠানো হয়েছে" : "Order Removed",
                  details: `#${displayOrderId} (${matchedOrder.customerName})`,
                  status: "success"
                });
                confirmationParts.push(
                  useBn ? `অর্ডার #${displayOrderId} সরানো হয়েছে।` : `Removed order ${displayOrderId}.`
                );
                toolResults.push({
                  id: fc.id,
                  name: fc.name,
                  result: { success: true, operation: "delete", orderId: displayOrderId, customerName: matchedOrder.customerName }
                });
              } else {
                const errMsg = getLastSupabaseError() || "Order delete failed";
                toolResults.push({ id: fc.id, name: fc.name, result: { success: false, error: errMsg } });
              }
            } else {
              const nextStatus = String(args.status || "Order Confirmed");
              const ok = isSupabaseConfigured ? await updateOrderStatusInSupabase(matchedOrder.id, nextStatus) : true;
              if (ok) {
                anySuccess = true;
                summaries.push({
                  type: "orders",
                  title: useBn ? "অর্ডার স্ট্যাটাস আপডেট হয়েছে" : "Order Status Updated",
                  details: `#${displayOrderId} (${matchedOrder.customerName}) → ${nextStatus}`,
                  status: "success"
                });
                confirmationParts.push(
                  useBn ? `অর্ডার স্ট্যাটাস "${nextStatus}" করা হয়েছে।` : `Order status updated to ${nextStatus}.`
                );
                toolResults.push({
                  id: fc.id,
                  name: fc.name,
                  result: {
                    success: true,
                    operation: "update_status",
                    orderId: displayOrderId,
                    customerName: matchedOrder.customerName,
                    newStatus: nextStatus
                  }
                });
              } else {
                const errMsg = getLastSupabaseError() || "Order status update failed";
                toolResults.push({ id: fc.id, name: fc.name, result: { success: false, error: errMsg } });
              }
            }
          }
        } else if (fc.name === "manage_service_bookings") {
          const op = String(args.operation || "update").toLowerCase();
          const allBookings = (isSupabaseConfigured ? await getBookingsFromSupabase() : null) || bookings;

          if (op === "create") {
            const bkId = `s_${Date.now()}`;
            const newBooking = {
              id: bkId,
              customerName: args.customerName || "Walk-in Customer",
              customerPhone: args.customerPhone || "N/A",
              vehicleDetails: args.vehicleDetails || "Electric Scooter",
              bookingDate: new Date().toISOString().split("T")[0],
              serviceType: args.serviceType || "General Service",
              repairDetails: args.repairDetails || "",
              technicianName: args.technicianName || "Unassigned",
              serviceCharge: Number(args.totalAmount || 0),
              totalAmount: Number(args.totalAmount || 0),
              paymentStatus: args.paymentStatus || "Unpaid",
              status: args.status || "Pending",
              createdAt: new Date().toISOString()
            };
            const ok = isSupabaseConfigured ? await saveBookingToSupabase(newBooking) : true;
            if (ok) {
              anySuccess = true;
              summaries.push({
                type: "booking",
                title: useBn ? "নতুন সার্ভিস জব কার্ড সেভ হয়েছে" : "Service Job Card Created",
                details: `#${bkId} · ${newBooking.customerName} · ${newBooking.serviceType} (${newBooking.status})`,
                status: "success"
              });
              confirmationParts.push(
                useBn
                  ? `${newBooking.customerName}-এর জন্য নতুন সার্ভিস বুকিং তৈরি হয়েছে।`
                  : `Created service booking for ${newBooking.customerName}.`
              );
              toolResults.push({
                id: fc.id,
                name: fc.name,
                result: {
                  success: true,
                  operation: "create",
                  bookingId: bkId,
                  customerName: newBooking.customerName,
                  vehicleDetails: newBooking.vehicleDetails,
                  serviceType: newBooking.serviceType,
                  status: newBooking.status
                }
              });
            } else {
              const errMsg = getLastSupabaseError() || "Failed to save booking";
              toolResults.push({ id: fc.id, name: fc.name, result: { success: false, error: errMsg } });
            }
          } else {
            const targetId = String(args.bookingId || "").trim().toLowerCase();
            const targetName = String(args.customerName || "").trim().toLowerCase();
            const matchedBooking = allBookings.find((b: any) => {
              const bid = String(b.id || "").toLowerCase();
              const cname = String(b.customerName || "").toLowerCase();
              if (targetId && (bid === targetId || bid.includes(targetId))) return true;
              if (targetName && cname.includes(targetName)) return true;
              return false;
            });

            if (!matchedBooking) {
              summaries.push({
                type: "booking",
                title: useBn ? "সার্ভিস বুকিং পাওয়া যায়নি" : "Service Booking Not Found",
                details: args.bookingId || args.customerName || "Unknown booking",
                status: "error"
              });
              toolResults.push({
                id: fc.id,
                name: fc.name,
                result: { success: false, error: `Could not find booking for ${args.bookingId || args.customerName || "request"}.` }
              });
              continue;
            }

            const updatedBooking = {
              ...matchedBooking,
              ...(args.status ? { status: String(args.status) } : {}),
              ...(args.technicianName ? { technicianName: String(args.technicianName) } : {}),
              ...(args.repairDetails ? { repairDetails: String(args.repairDetails) } : {}),
              ...(args.paymentStatus ? { paymentStatus: String(args.paymentStatus) } : {}),
              ...(args.totalAmount !== undefined ? { totalAmount: Number(args.totalAmount) } : {})
            };

            const ok = isSupabaseConfigured ? await saveBookingToSupabase(updatedBooking) : true;
            if (ok) {
              anySuccess = true;
              summaries.push({
                type: "booking",
                title: useBn ? "সার্ভিস বুকিং আপডেট হয়েছে" : "Service Job Updated",
                details: `#${matchedBooking.id} (${matchedBooking.customerName}) → ${updatedBooking.status}`,
                status: "success"
              });
              confirmationParts.push(
                useBn
                  ? `${matchedBooking.customerName}-এর সার্ভিস স্ট্যাটাস "${updatedBooking.status}" করা হয়েছে।`
                  : `Updated service job for ${matchedBooking.customerName} to ${updatedBooking.status}.`
              );
              toolResults.push({
                id: fc.id,
                name: fc.name,
                result: {
                  success: true,
                  operation: "update",
                  bookingId: matchedBooking.id,
                  customerName: matchedBooking.customerName,
                  status: updatedBooking.status,
                  technicianName: updatedBooking.technicianName,
                  totalAmount: updatedBooking.totalAmount
                }
              });
            } else {
              const errMsg = getLastSupabaseError() || "Failed to update booking";
              toolResults.push({ id: fc.id, name: fc.name, result: { success: false, error: errMsg } });
            }
          }
        } else if (fc.name === "manage_showroom_and_catalog") {
          const op = String(args.operation || "");
          if (op === "add_expense") {
            const newEx = {
              id: `ex_${Date.now()}`,
              description: args.name || "Shop Expense",
              amount: Number(args.price || 500),
              category: args.category || "Operations",
              date: new Date().toISOString().split("T")[0]
            };
            const ok = isSupabaseConfigured ? await saveExpenseToSupabase(newEx) : true;
            if (ok) {
              anySuccess = true;
              summaries.push({
                type: "expense",
                title: useBn ? "খরচ সেভ হয়েছে" : "Expense Logged",
                details: `${newEx.description} · ₹${newEx.amount.toLocaleString()}`,
                status: "success"
              });
              confirmationParts.push(
                useBn ? `${newEx.amount} টাকার খরচ সেভ করা হয়েছে।` : `Logged expense of ${newEx.amount} rupees.`
              );
              toolResults.push({
                id: fc.id,
                name: fc.name,
                result: { success: true, operation: "add_expense", description: newEx.description, amount: newEx.amount, category: newEx.category }
              });
            } else {
              const errMsg = getLastSupabaseError() || "Failed to save expense";
              toolResults.push({ id: fc.id, name: fc.name, result: { success: false, error: errMsg } });
            }
          } else if (op === "add_spare_part") {
            const newPart = {
              id: `p_${Date.now()}`,
              name: args.name || "EV Part",
              titleEng: args.name || "EV Part",
              titleBen: args.name || "EV Part",
              category: args.category || "Other",
              brand: args.brand || "Sudipta Power",
              price: Number(args.price || 1500),
              offerPrice: Number(args.price || 1500),
              stock: Number(args.stock ?? 5),
              descriptionEng: args.description || args.name || ""
            };
            const ok = isSupabaseConfigured ? await saveProductToSupabase(newPart) : true;
            if (ok) {
              anySuccess = true;
              summaries.push({
                type: "product",
                title: useBn ? "স্পেয়ার পার্টস যুক্ত হয়েছে" : "Spare Part Saved",
                details: `${newPart.titleEng} · Qty: ${newPart.stock} · ₹${newPart.price}`,
                status: "success"
              });
              confirmationParts.push(
                useBn ? `${newPart.titleEng} ক্যাটালগে যোগ করা হয়েছে।` : `Added ${newPart.titleEng} to spare parts catalog.`
              );
              toolResults.push({
                id: fc.id,
                name: fc.name,
                result: { success: true, operation: "add_spare_part", name: newPart.titleEng, stock: newPart.stock, price: newPart.price }
              });
            } else {
              const errMsg = getLastSupabaseError() || "Failed to add spare part";
              toolResults.push({ id: fc.id, name: fc.name, result: { success: false, error: errMsg } });
            }
          } else if (op === "add_vehicle") {
            const newVeh = {
              id: `v_${Date.now()}`,
              brand: args.brand || "FLEETO",
              model: args.name || "EV Scooter",
              price: Number(args.price || 65000),
              offerPrice: Number(args.price || 65000),
              stockQuantity: Number(args.stock ?? 3),
              stock: Number(args.stock ?? 3),
              descriptionEng: args.description || args.name || ""
            };
            const ok = isSupabaseConfigured ? await saveVehicleToSupabase(newVeh) : true;
            if (ok) {
              anySuccess = true;
              summaries.push({
                type: "vehicle",
                title: useBn ? "নতুন স্কুটার যুক্ত হয়েছে" : "Vehicle Added",
                details: `${newVeh.brand} ${newVeh.model} · ₹${newVeh.price.toLocaleString()}`,
                status: "success"
              });
              confirmationParts.push(
                useBn ? `${newVeh.brand} ${newVeh.model} শোরুমে যুক্ত করা হয়েছে।` : `Added ${newVeh.brand} ${newVeh.model} to showroom.`
              );
              toolResults.push({
                id: fc.id,
                name: fc.name,
                result: { success: true, operation: "add_vehicle", brand: newVeh.brand, model: newVeh.model, price: newVeh.price, stock: newVeh.stock }
              });
            } else {
              const errMsg = getLastSupabaseError() || "Failed to add vehicle";
              toolResults.push({ id: fc.id, name: fc.name, result: { success: false, error: errMsg } });
            }
          }
        }
      }

      if (anySuccess) {
        setUsage((u) => ({
          ...u,
          dbActionsCount: u.dbActionsCount + summaries.filter((s) => s.status === "success").length,
          lastUpdated: new Date().toISOString()
        }));
        if (isSupabaseConfigured) {
          saveAuditLogToSupabase({
            actor: "ADMIN AI COPILOT",
            role: "Admin",
            action: summaries.map((s) => `${s.title}: ${s.details}`).join(" | "),
            module: "AI Copilot",
            severity: "info"
          }).catch(() => {});
        }
        triggerDashboardRefresh();
      }

      return {
        summaries,
        spokenConfirmation: confirmationParts.length > 0 ? confirmationParts.join(" ") : null,
        anySuccess,
        toolResults
      };
    },
    [bookings, orders]
  );

  // Check whether proposed functionCalls require manual approval based on user's Auto-Approve settings
  const requiresManualApproval = useCallback((fnCalls: GeminiFunctionCall[]): boolean => {
    const policy = approvalsRef.current;
    for (const fc of fnCalls) {
      if (fc.name === "manage_offline_inventory" || fc.name === "manage_showroom_and_catalog") {
        if (!policy.edit) return true;
      } else if (fc.name === "manage_orders" || fc.name === "manage_service_bookings") {
        if (!policy.commands) return true;
      }
    }
    return false;
  }, []);

  // Resolve a pending approval card
  const handleResolveApproval = useCallback(
    async (msgId: string, approved: boolean) => {
      const targetMsg = messagesRef.current.find((m) => m.id === msgId);
      const pending = targetMsg?.pendingApproval;
      if (!pending || pending.resolved) return;

      const sessionId = activeSessionIdRef.current;
      updateSessionMessages(sessionId, (prev) =>
        prev.map((m) =>
          m.id === msgId && m.pendingApproval
            ? { ...m, pendingApproval: { ...m.pendingApproval, resolved: approved ? "approved" : "declined" } }
            : m
        )
      );

      if (!approved) {
        const declineText = pending.replyInBn
          ? "ঠিক আছে সুদীপ্ত দা, ডেটাবেস আপডেটটি বাতিল করা হয়েছে।"
          : "Understood Sudipta Da, cancelled the database update.";
        updateSessionMessages(sessionId, (prev) => [
          ...prev,
          {
            id: `ai_declined_${Date.now()}`,
            sender: "ai",
            text: declineText,
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
          }
        ]);
        return;
      }

      setLoading(true);
      try {
        const execResult = await executeSupabaseFunctionCalls(pending.functionCalls, pending.replyInBn);
        let displayReply = execResult.spokenConfirmation || (pending.replyInBn ? "কাজটি সম্পন্ন হয়েছে!" : "Approved & executed!");

        if (pending.assistantContent && execResult.toolResults.length > 0) {
          try {
            const confirmRes = await fetch("/api/gemini/copilot/tool-response", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                language: pending.replyInBn ? "bn" : "en",
                model: selectedModelRef.current,
                contextData: pending.contextPayload,
                conversationHistory: pending.historySnapshot,
                userMessage: pending.userMessage,
                assistantContent: pending.assistantContent,
                toolResults: execResult.toolResults
              })
            });
            if (confirmRes.ok) {
              const confirmData = await confirmRes.json();
              if (confirmData?.reply) displayReply = confirmData.reply;
            }
          } catch {}
        }

        const aiMsgId = `ai_app_${Date.now()}`;
        updateSessionMessages(
          sessionId,
          (prev) => [
            ...prev,
            {
              id: aiMsgId,
              sender: "ai",
              text: displayReply,
              actionSummary:
                execResult.summaries.length > 0
                  ? {
                      type: execResult.summaries[0].type,
                      title: execResult.summaries.map((s) => s.title).join(" & "),
                      details: execResult.summaries.map((s) => s.details).join("\n"),
                      status: execResult.anySuccess ? "success" : "error"
                    }
                  : undefined,
              timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
              modelUsed: selectedModelRef.current
            }
          ],
          { hasDbAction: execResult.anySuccess }
        );
      } finally {
        setLoading(false);
      }
    },
    [executeSupabaseFunctionCalls, updateSessionMessages]
  );

  // Unified text & multimodal & voice submit handler
  const submitCommand = useCallback(
    async (rawText: string, viaVoice = false, attachedList: AttachmentItem[] = []) => {
      const userText = rawText.trim();
      if ((!userText && attachedList.length === 0) || loadingRef.current) return;

      if (selectedProviderRef.current !== "google-gemini") {
        setUiNotice(
          isBng
            ? "বর্তমানে শুধুমাত্র Google Gemini সার্ভার গেটওয়ে সক্রিয়। Settings > API & Models থেকে Google Gemini সিলেক্ট করুন।"
            : "Only Google Gemini server gateway is provisioned. Switch API Provider to Google Gemini in Settings."
        );
        setActiveTab("settings");
        setSettingsSubTab("provider");
        return;
      }

      const sessionId = activeSessionIdRef.current;
      const replyInBn = viaVoice ? voiceLangRef.current === "bn-IN" : isBng;
      const userMsgId = `u_${Date.now()}`;
      const timeLabel = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

      const displayPrompt =
        userText ||
        (replyInBn
          ? `সংযুক্ত ফাইল বিশ্লেষণ করো (${attachedList.map((a) => a.name).join(", ")})`
          : `Analyze attached file(s): ${attachedList.map((a) => a.name).join(", ")}`);

      updateSessionMessages(
        sessionId,
        (prev) => [
          ...prev,
          {
            id: userMsgId,
            sender: "user",
            text: displayPrompt,
            attachments:
              attachedList.length > 0
                ? attachedList.map((a) => ({ name: a.name, mimeType: a.mimeType, previewUrl: a.previewUrl }))
                : undefined,
            timestamp: timeLabel,
            viaVoice
          }
        ],
        viaVoice ? { hasVoice: true } : undefined
      );

      setLoading(true);
      setVoicePhase("processing");

      let finalSpokenReply = "";
      let createdAiMsgId = "";
      const startMs = performance.now();

      try {
        const contextPayload = await buildContextPayload();

        const historySnapshot = messagesRef.current
          .slice(-14)
          .map((m) => ({
            sender: m.sender,
            text: m.actionSummary
              ? `${m.text}\n[Database update completed: ${m.actionSummary.title} — ${m.actionSummary.details}]`
              : m.text
          }));

        const res = await fetch("/api/gemini/copilot", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: userText,
            language: replyInBn ? "bn" : "en",
            model: selectedModelRef.current,
            conversationHistory: historySnapshot,
            attachments: attachedList.map((a) => ({
              name: a.name,
              mimeType: a.mimeType,
              data: a.data,
              isText: a.isText
            })),
            contextData: contextPayload
          })
        });

        const latency = Math.round(performance.now() - startMs);
        const data = await res.json();

        if (data?.usageMetadata || res.ok) {
          const pTok = Number(data?.usageMetadata?.promptTokenCount || 0);
          const cTok = Number(data?.usageMetadata?.candidatesTokenCount || 0);
          setUsage((prev) => {
            const nextTotal = prev.totalRequests + 1;
            return {
              totalRequests: nextTotal,
              promptTokens: prev.promptTokens + pTok,
              completionTokens: prev.completionTokens + cTok,
              dbActionsCount: prev.dbActionsCount,
              voiceTurns: prev.voiceTurns + (viaVoice ? 1 : 0),
              avgLatencyMs:
                prev.totalRequests === 0
                  ? latency
                  : Math.round((prev.avgLatencyMs * prev.totalRequests + latency) / nextTotal),
              lastUpdated: new Date().toISOString()
            };
          });
        }

        if (!res.ok) {
          const isKeyIssue = data?.code === "GEMINI_API_KEY_INVALID" || res.status === 401;
          const isModelNotFound = data?.code === "GEMINI_MODEL_NOT_FOUND" || res.status === 404;
          if (isModelNotFound && selectedModelRef.current !== "gemini-2.5-flash") {
            updateSelectedModel("gemini-2.5-flash");
          }
          const errText = isKeyIssue
            ? replyInBn
              ? "Gemini API Key সঠিক নয় বা সেট করা নেই। অনুগ্রহ করে Settings > Secrets বা Vercel Environment Variable (GEMINI_API_KEY) চেক করুন।"
              : "Your Gemini API key is invalid or not set. Please check GEMINI_API_KEY in Settings > Secrets or Vercel Environment Variables."
            : isModelNotFound
            ? replyInBn
              ? `নির্বাচিত মডেলটি (404) পাওয়া যায়নি। অটোমেটিক 'gemini-2.5-flash'-এ সুইচ করা হয়েছে—আবার মেসেজ পাঠান।`
              : "Selected model returned 404 Not Found. Switched back to 'gemini-2.5-flash'—please resend your message."
            : data?.error ||
              (replyInBn
                ? "AI সার্ভারে সাময়িক সমস্যা হয়েছে। একটু পরে আবার চেষ্টা করুন।"
                : "AI Copilot service is temporarily unavailable. Please try again.");
          finalSpokenReply = errText;
          updateSessionMessages(sessionId, (prev) => [
            ...prev,
            {
              id: `ai_err_${Date.now()}`,
              sender: "ai",
              text: errText,
              actionSummary: {
                type: "error",
                title: isKeyIssue
                  ? replyInBn ? "API Key প্রয়োজন" : "Gemini API Key Required"
                  : isModelNotFound
                  ? replyInBn ? "মডেল রিসেট হয়েছে (404 ফিক্স)" : "Model Reset to gemini-2.5-flash"
                  : replyInBn ? "AI ত্রুটি" : "Copilot Notice",
                details: data?.error || errText,
                status: "error"
              },
              timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
              viaVoice
            }
          ]);
          return;
        }

        const fnCalls: GeminiFunctionCall[] = Array.isArray(data.functionCalls)
          ? data.functionCalls
          : [];

        let combinedSummary: ActionSummary | undefined = data.actionSummary;
        let displayReply = (data.reply || "").trim();

        if (fnCalls.length > 0) {
          if (requiresManualApproval(fnCalls)) {
            const approvalMsgId = `ai_appr_${Date.now()}`;
            createdAiMsgId = approvalMsgId;
            const approvalPrompt = replyInBn
              ? "নিরাপত্তার জন্য নিচের ডেটাবেস পরিবর্তনটি অনুমোদন (Approve) করুন:"
              : "Approval required before modifying workshop records:";
            finalSpokenReply = approvalPrompt;

            updateSessionMessages(sessionId, (prev) => [
              ...prev,
              {
                id: approvalMsgId,
                sender: "ai",
                text: displayReply || approvalPrompt,
                pendingApproval: {
                  functionCalls: fnCalls,
                  assistantContent: data.assistantContent,
                  userMessage: displayPrompt,
                  historySnapshot,
                  contextPayload,
                  replyInBn
                },
                timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
                viaVoice,
                modelUsed: data.model || selectedModelRef.current
              }
            ]);
            return;
          }

          const execResult = await executeSupabaseFunctionCalls(fnCalls, replyInBn);
          if (execResult.summaries.length > 0) {
            combinedSummary = {
              type: execResult.summaries[0].type,
              title: execResult.summaries.map((s) => s.title).join(" & "),
              details: execResult.summaries.map((s) => s.details).join("\n"),
              status: execResult.anySuccess ? "success" : "error"
            };
          }

          if (data.assistantContent && execResult.toolResults.length > 0) {
            try {
              const confirmRes = await fetch("/api/gemini/copilot/tool-response", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  language: replyInBn ? "bn" : "en",
                  model: selectedModelRef.current,
                  contextData: contextPayload,
                  conversationHistory: historySnapshot,
                  userMessage: displayPrompt,
                  assistantContent: data.assistantContent,
                  toolResults: execResult.toolResults
                })
              });
              if (confirmRes.ok) {
                const confirmData = await confirmRes.json();
                if (confirmData?.reply) displayReply = confirmData.reply;
              }
            } catch {}
          }

          if (!displayReply) {
            displayReply =
              execResult.spokenConfirmation ||
              (replyInBn ? "কাজটি সম্পন্ন হয়েছে!" : "All set, done!");
          }
        } else if (data.actionPerformed) {
          triggerDashboardRefresh();
        }

        if (!displayReply) {
          displayReply = replyInBn
            ? "হ্যাঁ, আমি আপনার সাথেই আছি। বলুন কীভাবে সাহায্য করতে পারি?"
            : "I'm here — how can I help with the workshop today?";
        }

        finalSpokenReply = displayReply;
        const aiMsgId = `ai_${Date.now()}`;
        createdAiMsgId = aiMsgId;
        setActiveAudioMsgId(aiMsgId);

        updateSessionMessages(
          sessionId,
          (prev) => [
            ...prev,
            {
              id: aiMsgId,
              sender: "ai",
              text: displayReply,
              actionSummary: combinedSummary,
              timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
              viaVoice,
              modelUsed: data.model || selectedModelRef.current
            }
          ],
          combinedSummary?.status === "success" ? { hasDbAction: true } : undefined
        );
      } catch {
        const fallbackText = replyInBn
          ? "সার্ভারের সাথে সংযোগ করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।"
          : "Could not reach the AI Copilot server. Please try again.";
        finalSpokenReply = fallbackText;
        const errMsgId = `ai_err_${Date.now()}`;
        createdAiMsgId = errMsgId;
        setActiveAudioMsgId(errMsgId);
        updateSessionMessages(sessionId, (prev) => [
          ...prev,
          {
            id: errMsgId,
            sender: "ai",
            text: fallbackText,
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
          }
        ]);
      } finally {
        setLoading(false);
        const shouldResumeLive = () => {
          if (liveVoiceRef.current && liveWsRef.current?.readyState !== WebSocket.OPEN) {
            startListening((nextText) => submitCommand(nextText, true));
          } else if (!liveVoiceRef.current) {
            setVoicePhase("idle");
          }
        };

        const shouldSpeak =
          (viaVoice || (liveVoiceRef.current && approvalsRef.current.voiceAutoSpeak)) &&
          !voiceMutedRef.current &&
          finalSpokenReply;

        if (shouldSpeak) {
          speakText(finalSpokenReply, shouldResumeLive, { msgId: createdAiMsgId || undefined });
        } else {
          shouldResumeLive();
        }
      }
    },
    [
      buildContextPayload,
      executeSupabaseFunctionCalls,
      isBng,
      requiresManualApproval,
      speakText,
      startListening,
      updateSessionMessages
    ]
  );

  // Start true bidirectional Gemini Live WebSocket voice session with graceful fallback to STT + Gemini TTS
  const startGeminiLiveSession = useCallback(async () => {
    if (typeof window === "undefined") return;
    stopRecognition();
    stopSpeaking();
    stopGeminiLiveSession();
    setVoiceError(null);
    setVoicePhase("processing");

    let settled = false;
    const startSttFallback = () => {
      if (settled || !liveVoiceRef.current) return;
      settled = true;
      setLiveTransport("stt-tts");
      startListening((spoken) => submitCommand(spoken, true));
    };

    try {
      // Check runtime capability before opening WebSocket so serverless deployments (e.g., Vercel)
      // switch straight to STT + Gemini TTS without triggering failed wss:// handshake errors.
      let wsLiveAvailable = false;
      try {
        const capController = new AbortController();
        const capTimer = window.setTimeout(() => capController.abort(), 2500);
        const capRes = await fetch("/api/gemini/live-capabilities", {
          cache: "no-store",
          signal: capController.signal
        });
        window.clearTimeout(capTimer);
        if (capRes.ok) {
          const capData = await capRes.json().catch(() => null);
          wsLiveAvailable = Boolean(capData?.wsLiveAvailable);
        }
      } catch {
        wsLiveAvailable = false;
      }

      if (!liveVoiceRef.current) return;
      if (!wsLiveAvailable) {
        startSttFallback();
        return;
      }

      const contextPayload = await buildContextPayload();
      if (!liveVoiceRef.current) return;

      const wsProtocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${wsProtocol}//${window.location.host}/ws/gemini-live`);
      liveWsRef.current = ws;

      let readyReceived = false;
      const connectTimeout = window.setTimeout(() => {
        if (!readyReceived) {
          stopGeminiLiveSession();
          startSttFallback();
        }
      }, 4500);

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: "init",
            language: voiceLangRef.current === "bn-IN" ? "bn" : "en",
            voiceName: selectedVoiceRef.current,
            vadSilenceMs: vadSilenceMsRef.current,
            contextData: contextPayload
          })
        );
      };

      ws.onmessage = async (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "ready") {
            readyReceived = true;
            settled = true;
            window.clearTimeout(connectTimeout);
            setLiveTransport("gemini-live");
            setVoicePhase("listening");

            // Setup 16kHz mic capture & 24kHz PCM playback
            try {
              const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
              const inputCtx = new AudioCtx({ sampleRate: 16000 });
              const outputCtx = new AudioCtx({ sampleRate: 24000 });
              if (inputCtx.state === "suspended") await inputCtx.resume().catch(() => {});
              if (outputCtx.state === "suspended") await outputCtx.resume().catch(() => {});
              liveInputCtxRef.current = inputCtx;
              liveOutputCtxRef.current = outputCtx;

              const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
              if (!liveVoiceRef.current) {
                stream.getTracks().forEach((t) => t.stop());
                stopGeminiLiveSession();
                return;
              }
              liveStreamRef.current = stream;
              const source = inputCtx.createMediaStreamSource(stream);
              const processor = inputCtx.createScriptProcessor(4096, 1, 1);
              liveProcessorRef.current = processor;

              processor.onaudioprocess = (e) => {
                if (!liveWsRef.current || liveWsRef.current.readyState !== WebSocket.OPEN) return;
                const base64 = float32ToInt16Base64(e.inputBuffer.getChannelData(0));
                liveWsRef.current.send(JSON.stringify({ type: "audio", data: base64 }));
              };

              source.connect(processor);
              processor.connect(inputCtx.destination);
            } catch {
              stopGeminiLiveSession();
              setVoiceError(isBng ? "মাইক্রোফোন অনুমতি দেওয়া হয়নি।" : "Microphone permission denied.");
              setLiveVoiceMode(false);
              setVoicePhase("idle");
            }
          } else if (msg.type === "inputTranscript" && msg.text) {
            liveInputBufferRef.current += msg.text;
            setInterimTranscript(liveInputBufferRef.current.trim());
            setVoicePhase("listening");
          } else if (msg.type === "outputTranscript" && msg.text) {
            liveOutputBufferRef.current += msg.text;
          } else if (msg.type === "audio" && msg.data && !voiceMutedRef.current) {
            const outCtx = liveOutputCtxRef.current;
            if (outCtx) {
              setVoicePhase("speaking");
              const float32 = base64PcmToFloat32(msg.data);
              const buffer = outCtx.createBuffer(1, float32.length, 24000);
              buffer.copyToChannel(float32, 0);
              const src = outCtx.createBufferSource();
              src.buffer = buffer;
              src.playbackRate.value = playbackSpeedRef.current;
              src.connect(outCtx.destination);

              const now = outCtx.currentTime;
              const startAt = Math.max(now, liveNextPlayTimeRef.current);
              src.start(startAt);
              liveNextPlayTimeRef.current = startAt + buffer.duration / playbackSpeedRef.current;
              liveOutputSourcesRef.current.push(src);
              src.onended = () => {
                liveOutputSourcesRef.current = liveOutputSourcesRef.current.filter((s) => s !== src);
              };
            }
          } else if (msg.type === "interrupted") {
            for (const src of liveOutputSourcesRef.current) {
              try {
                src.stop();
              } catch {}
            }
            liveOutputSourcesRef.current = [];
            liveNextPlayTimeRef.current = 0;
            setVoicePhase("listening");
          } else if (msg.type === "turnComplete") {
            const sessionId = activeSessionIdRef.current;
            const userSpoken = liveInputBufferRef.current.trim();
            const aiSpoken = liveOutputBufferRef.current.trim();
            liveInputBufferRef.current = "";
            liveOutputBufferRef.current = "";
            setInterimTranscript("");

            const timeLabel = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
            const newMsgs: Message[] = [];
            if (userSpoken) {
              newMsgs.push({
                id: `u_live_${Date.now()}`,
                sender: "user",
                text: userSpoken,
                timestamp: timeLabel,
                viaVoice: true
              });
            }
            if (aiSpoken) {
              newMsgs.push({
                id: `ai_live_${Date.now() + 1}`,
                sender: "ai",
                text: aiSpoken,
                timestamp: timeLabel,
                viaVoice: true,
                modelUsed: "gemini-4-live"
              });
            }
            if (newMsgs.length > 0) {
              updateSessionMessages(sessionId, (prev) => [...prev, ...newMsgs], { hasVoice: true });
              setUsage((u) => ({
                ...u,
                totalRequests: u.totalRequests + 1,
                voiceTurns: u.voiceTurns + 1,
                lastUpdated: new Date().toISOString()
              }));
            }
            setVoicePhase("listening");
          } else if (msg.type === "toolCalls" && Array.isArray(msg.functionCalls)) {
            const exec = await executeSupabaseFunctionCalls(
              msg.functionCalls,
              voiceLangRef.current === "bn-IN"
            );
            if (liveWsRef.current?.readyState === WebSocket.OPEN) {
              liveWsRef.current.send(
                JSON.stringify({
                  type: "toolResponse",
                  functionResponses: exec.toolResults
                })
              );
            }
          } else if (msg.type === "error") {
            window.clearTimeout(connectTimeout);
            stopGeminiLiveSession();
            startSttFallback();
          }
        } catch {}
      };

      ws.onerror = () => {
        window.clearTimeout(connectTimeout);
        if (!readyReceived) {
          stopGeminiLiveSession();
          startSttFallback();
        }
      };

      ws.onclose = () => {
        window.clearTimeout(connectTimeout);
        if (liveVoiceRef.current && !readyReceived) {
          stopGeminiLiveSession();
          startSttFallback();
        }
      };
    } catch {
      stopGeminiLiveSession();
      startSttFallback();
    }
  }, [
    buildContextPayload,
    executeSupabaseFunctionCalls,
    startListening,
    stopGeminiLiveSession,
    stopRecognition,
    stopSpeaking,
    submitCommand,
    updateSessionMessages
  ]);

  const handleFormSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if ((!input.trim() && attachments.length === 0) || loading) return;
    const text = input;
    const filesToSend = attachments;
    setInput("");
    setAttachments([]);
    submitCommand(text, false, filesToSend);
  };

  const handleToggleLiveVoiceMode = () => {
    if (liveVoiceMode) {
      setLiveVoiceMode(false);
      stopRecognition();
      stopSpeaking();
      stopGeminiLiveSession();
      setVoicePhase("idle");
    } else {
      setLiveVoiceMode(true);
      setIsOpen(true);
      setIsDocked(false);
      setActiveTab("chat");
      startGeminiLiveSession();
    }
  };

  const handleSingleMicToggle = () => {
    if (voicePhase === "listening") {
      setLiveVoiceMode(false);
      stopRecognition();
      stopGeminiLiveSession();
    } else {
      startListening((spoken) => submitCommand(spoken, true));
    }
  };

  // Filtered history list
  const filteredSessions = useMemo(() => {
    return sessions
      .filter((s) => s.messages.length > 0 || s.id === activeSession.id)
      .filter((s) => {
        if (historyFilter === "starred" && !s.starred) return false;
        if (historyFilter === "actions" && !s.hasDbAction) return false;
        if (historyFilter === "voice" && !s.hasVoice) return false;
        if (!historySearch.trim()) return true;
        const combined = [
          s.title,
          ...s.messages.map((m) => `${m.text} ${m.actionSummary?.title || ""} ${m.actionSummary?.details || ""}`)
        ].join(" ");
        return fuzzyMatch(historySearch, combined);
      })
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }, [sessions, activeSession.id, historyFilter, historySearch]);

  const recentSessions = useMemo(
    () =>
      sessions
        .filter((s) => s.messages.length > 0 && s.id !== activeSession.id)
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        .slice(0, 3),
    [sessions, activeSession.id]
  );

  const quickPrompts = useMemo(
    () => [
      {
        title: isBng ? "লো-স্টক ও র‍্যাক অ্যালার্ট" : "Low-Stock & Rack Alert",
        desc: isBng ? "কোন পার্টস শেষ হতে চলেছে দেখো" : "Spot imminent shortages before stockout",
        prompt: isBng
          ? "চেক করো কোন অফলাইন র‍্যাক আইটেম আর অনলাইন স্পেয়ার পার্টসগুলোর স্টক কমে গেছে এবং কত পিস রি-স্টক করা উচিত?"
          : "Check which offline rack items and online spare parts are low on stock and recommend exact restock quantities."
      },
      {
        title: isBng ? "হাই-মার্জিন সেলস স্ট্র্যাটেজি" : "High-Margin Spares Strategy",
        desc: isBng ? "সবচেয়ে বেশি লাভের পার্টস ও কম্বো" : "Top profit EV parts & workshop upsells",
        prompt: isBng
          ? "আমাদের ইনভেন্টরিতে কোন ইভি স্পেয়ার পার্টস আর সার্ভিস কম্বোতে সবচেয়ে বেশি প্রফিট মার্জিন আছে?"
          : "Which EV spare parts and workshop fitting combos in our live inventory give the highest profit margins today?"
      },
      {
        title: isBng ? "পেন্ডিং অর্ডার ও ক্যাশফ্লো" : "Pending Orders & Cashflow",
        desc: isBng ? "আজকের বাকি টাকা ও জব কার্ড" : "Today's pending orders & service revenue",
        prompt: isBng
          ? "আজকের পেন্ডিং অর্ডার, বাকি সার্ভিস জব কার্ড আর নেট ক্যাশফ্লো স্টেটাস জানাও।"
          : "Give me a summary of pending orders, unpaid service job cards, and net cashflow right now."
      },
      {
        title: isBng ? "EV সেলস পিচ মেন্টর" : "EV Sales Pitch Mentor",
        desc: isBng ? "কাস্টমারকে স্কুটি বা EMI বোঝানো" : "Persuasive pitch for Fleeto / Battery EMI",
        prompt: isBng
          ? "শোরুমে আসা কাস্টমারকে Fleeto ই-স্কুটি আর লিথিয়াম ব্যাটারি ইএমআই নিয়ে কীভাবে কনভিন্স করব?"
          : "How should I pitch our showroom EV scooters and Lithium Battery EMI facility to a walk-in customer?"
      }
    ],
    [isBng]
  );

  const approvalSummaryText = useMemo(() => {
    const active: string[] = [];
    if (approvals.read) active.push(isBng ? "রিড" : "Read");
    if (approvals.edit) active.push(isBng ? "এডিট" : "Edit");
    if (approvals.commands) active.push(isBng ? "অর্ডার/জব" : "Commands");
    if (approvals.web) active.push(isBng ? "কনটেক্সট" : "Context");
    if (approvals.voiceAutoSpeak) active.push(isBng ? "ভয়েস" : "Voice");
    return active.length > 0 ? active.join(", ") : isBng ? "সব ম্যানুয়াল অনুমোদন" : "Manual confirm all";
  }, [approvals, isBng]);

  const activeModelMeta =
    allAvailableModels.find((m) => m.id === selectedModel) || allAvailableModels[0];

  // Docked edge tab UI
  if (isDocked) {
    return (
      <div
        className={`fixed top-1/2 -translate-y-1/2 z-50 ${
          dockSide === "left" ? "left-0" : "right-0"
        }`}
      >
        <button
          type="button"
          onClick={handleUndock}
          className={`flex flex-col items-center gap-2 py-3.5 px-2.5 bg-slate-900 text-white shadow-xl border border-slate-700 cursor-pointer transition-all hover:px-3.5 ${
            dockSide === "left" ? "rounded-r-2xl border-l-0" : "rounded-l-2xl border-r-0"
          }`}
          title={isBng ? "এআই কোপাইলট খুলুন" : "Expand AI Copilot"}
        >
          <div className="relative">
            <Sparkles className="w-4 h-4 text-amber-300" />
            {(liveVoiceMode || voicePhase === "listening" || voicePhase === "speaking") && (
              <span className="absolute -top-1 -right-1 flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
              </span>
            )}
          </div>
          <span
            className="text-[10px] font-bold tracking-wider uppercase"
            style={{ writingMode: "vertical-rl" }}
          >
            {isBng ? "AI কোপাইলট" : "AI Copilot"}
          </span>
        </button>
      </div>
    );
  }

  return (
    <>
      {/* Draggable Floating Trigger when Closed */}
      {!isOpen && (
        <div
          style={{ left: `${position.x}px`, top: `${position.y}px` }}
          onPointerDown={startDrag}
          className="fixed z-50 touch-none select-none"
        >
          <div className="flex items-center gap-1 bg-slate-900 text-white rounded-full shadow-2xl border border-slate-700 p-1">
            <button
              type="button"
              onClick={() => {
                if (!dragStateRef.current.moved) setIsOpen(true);
              }}
              className="flex items-center gap-2 pl-3.5 pr-2.5 py-2 rounded-full hover:bg-white/10 transition cursor-pointer font-semibold text-xs whitespace-nowrap shrink-0"
              title="Open Admin AI Copilot (Drag to move)"
            >
              <Sparkles className="w-4 h-4 text-emerald-400" />
              <span className="tracking-wide">{isBng ? "এআই কোপাইলট" : "AI Copilot"}</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleDockToSide();
              }}
              className="p-1.5 rounded-full hover:bg-white/15 text-slate-300 hover:text-white transition cursor-pointer"
              title={isBng ? "সাইডে মিনিমাইজ করুন" : "Dock to side"}
            >
              <PanelRightClose className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Draggable & Expandable Workspace Window */}
      {isOpen && (
        <div
          style={{ left: `${position.x}px`, top: `${position.y}px` }}
          className={`fixed ${
            isExpanded ? "w-[620px] h-[700px]" : "w-[440px] h-[636px]"
          } max-w-[calc(100vw-1.25rem)] max-h-[calc(100vh-1.25rem)] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 z-50 flex flex-col overflow-hidden transition-[width,height] duration-150 ${
            isDragging ? "ring-2 ring-emerald-500/50" : ""
          }`}
        >
          {/* Draggable Workspace Top Bar */}
          <div
            onPointerDown={startDrag}
            className="bg-slate-900 text-white px-3.5 py-2.5 flex items-center justify-between border-b border-slate-800 cursor-grab active:cursor-grabbing touch-none select-none shrink-0"
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-slate-800 border border-slate-700 text-emerald-400 flex items-center justify-center shrink-0">
                <Bot className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h4 className="text-xs font-semibold tracking-tight truncate">
                    {isBng ? "সুদীপ্ত AI কো-পাইলট" : "Sudipta AI Co-Pilot"}
                  </h4>
                  <GripHorizontal className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                </div>
                <p className="text-[11px] text-slate-400 flex items-center gap-1.5 truncate">
                  <span>{isBng ? "বস মোড · সুদীপ্ত দাস" : "Boss Mode · Sudipta Das"}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-emerald-400 truncate">{activeModelMeta.shortLabel}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleStartNewChat}
                className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 hover:text-white transition cursor-pointer"
                title={isBng ? "নতুন চ্যাট" : "New Chat"}
              >
                <Plus className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setVoiceLang((prev) => (prev === "bn-IN" ? "en-IN" : "bn-IN"))}
                className="px-2 py-1 text-[10px] font-mono font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 transition cursor-pointer"
                title={isBng ? "ভয়েস ভাষা (BN / EN)" : "Voice Language (BN-IN / EN-IN)"}
              >
                {voiceLang === "bn-IN" ? "BN" : "EN"}
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !voiceMuted;
                  setVoiceMuted(next);
                  if (next) stopSpeaking();
                }}
                className={`p-1.5 rounded-lg transition cursor-pointer ${
                  voiceMuted
                    ? "bg-rose-500/20 text-rose-300"
                    : "hover:bg-slate-800 text-slate-300 hover:text-white"
                }`}
                title={voiceMuted ? "Unmute Audio" : "Mute Audio"}
              >
                {voiceMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              </button>

              <button
                type="button"
                onClick={() => setIsExpanded((v) => !v)}
                className="p-1.5 hover:bg-slate-800 rounded-lg text-slate-300 hover:text-white transition cursor-pointer hidden sm:inline-flex"
                title={isExpanded ? "Compact Window" : "Expand Window"}
              >
                {isExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>

              <button
                type="button"
                onClick={handleDockToSide}
                className="p-1.5 hover:bg-slate-800 rounded-lg text-slate-300 hover:text-white transition cursor-pointer"
                title={isBng ? "পাশে মিনিমাইজ" : "Dock to Side"}
              >
                {position.x < (typeof window !== "undefined" ? window.innerWidth / 2 : 500) ? (
                  <PanelLeftClose className="w-3.5 h-3.5" />
                ) : (
                  <PanelRightClose className="w-3.5 h-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  setLiveVoiceMode(false);
                  stopRecognition();
                  stopSpeaking();
                  stopGeminiLiveSession();
                }}
                className="p-1.5 hover:bg-slate-800 rounded-lg text-slate-300 hover:text-white transition cursor-pointer"
                title={isBng ? "বন্ধ করুন" : "Close"}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Clean Single-Line Segmented Workspace Navigation */}
          <div className="px-3 py-1.5 bg-slate-100 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1 p-0.5 bg-slate-200/80 dark:bg-slate-900 rounded-lg">
              <button
                type="button"
                onClick={() => setActiveTab("chat")}
                className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md transition cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === "chat"
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>{isBng ? "চ্যাট" : "Chat"}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("history")}
                className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md transition cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === "history"
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span>{isBng ? "হিস্ট্রি" : "History"}</span>
                <span className="font-mono tabular-nums text-[10px] opacity-70">
                  ({sessions.filter((s) => s.messages.length > 0).length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("settings")}
                className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md transition cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === "settings"
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <Settings className="w-3.5 h-3.5" />
                <span>{isBng ? "সেটিংস" : "Settings"}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleToggleLiveVoiceMode}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                liveVoiceMode
                  ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                  : "bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-emerald-500"
              }`}
            >
              <Radio className={`w-3.5 h-3.5 ${liveVoiceMode ? "animate-pulse" : ""}`} />
              <span>
                {liveVoiceMode
                  ? isBng ? "লাইভ চালু" : "Live ON"
                  : isBng ? "লাইভ ভয়েস" : "Live Voice"}
              </span>
            </button>
          </div>

          {/* Inline Error / Notice Banner */}
          {(voiceError || uiNotice) && (
            <div className="px-3.5 py-1.5 bg-rose-50 dark:bg-rose-950/50 border-b border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-[11px] flex items-center justify-between gap-2 shrink-0">
              <span className="truncate">{voiceError || uiNotice}</span>
              <button
                type="button"
                onClick={() => {
                  setVoiceError(null);
                  setUiNotice(null);
                }}
                className="text-rose-500 hover:text-rose-700 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* ================= TAB 1: CHAT ================= */}
          {activeTab === "chat" && (
            <>
              {/* Sleek TTS Audio Player & Live Voice Status Strip */}
              <div className="px-3.5 py-1.5 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleTogglePlayPause}
                    className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition cursor-pointer whitespace-nowrap ${
                      ttsState === "playing"
                        ? "bg-slate-900 dark:bg-emerald-600 text-white"
                        : "bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {ttsState === "playing" ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                    <span>
                      {ttsState === "playing"
                        ? isBng ? "পজ" : "Pause"
                        : ttsState === "paused"
                        ? isBng ? "রিজিউম" : "Resume"
                        : isBng ? "শুনুন" : "Play"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={stopSpeaking}
                    disabled={ttsState === "idle"}
                    className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:text-rose-600 disabled:opacity-40 disabled:pointer-events-none transition cursor-pointer"
                  >
                    <Square className="w-2.5 h-2.5 fill-current" />
                    <span>{isBng ? "থামান" : "Stop"}</span>
                  </button>

                  <div className="flex items-center gap-1 ml-1">
                    <Gauge className="w-3 h-3 text-slate-400" />
                    <select
                      aria-label="TTS Playback Speed"
                      value={playbackSpeed}
                      onChange={(e) => handleSpeedChange(Number(e.target.value) as 1 | 1.5 | 2)}
                      className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-mono font-semibold rounded-md px-1.5 py-0.5 cursor-pointer"
                    >
                      <option value={1}>1x</option>
                      <option value={1.5}>1.5x</option>
                      <option value={2}>2x</option>
                    </select>
                  </div>
                </div>

                {/* Live Audio Waveform Indicator */}
                <div className="flex items-center gap-1.5 min-w-0">
                  <div className="flex items-center gap-0.5 h-4" aria-hidden="true">
                    {[0.4, 0.85, 0.55, 1, 0.5].map((scale, idx) => {
                      const active = voicePhase === "listening" || voicePhase === "speaking";
                      const barColor =
                        voicePhase === "listening"
                          ? "bg-emerald-500"
                          : voicePhase === "speaking"
                          ? "bg-indigo-500"
                          : voicePhase === "processing"
                          ? "bg-amber-500"
                          : "bg-slate-300 dark:bg-slate-700";
                      return (
                        <span
                          key={idx}
                          className={`w-0.5 rounded-full transition-all duration-150 ${barColor} ${
                            active ? "animate-bounce" : ""
                          }`}
                          style={{
                            height: active ? `${Math.round(scale * 14)}px` : "4px",
                            animationDelay: `${idx * 80}ms`,
                            animationDuration: "650ms"
                          }}
                        />
                      );
                    })}
                  </div>
                  <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                    {voicePhase === "listening"
                      ? liveTransport === "gemini-live"
                        ? "Live Audio"
                        : isBng ? "শুনছি..." : "Listening"
                      : voicePhase === "speaking"
                      ? isBng ? "বলছি..." : "Speaking"
                      : voicePhase === "processing"
                      ? isBng ? "কাজ চলছে..." : "Thinking"
                      : voiceLang === "bn-IN" ? "bn-IN" : "en-IN"}
                  </span>
                </div>
              </div>

              {/* Main Isolated Scroll Area: Welcome Screen OR Chat Thread */}
              <div
                ref={chatScrollRef}
                onMouseUp={handleChatTextSelection}
                onKeyUp={handleChatTextSelection}
                className="flex-1 overflow-y-auto copilot-chat-scroll p-4 bg-white dark:bg-slate-950/60"
              >
                {messages.length === 0 ? (
                  <div className="space-y-5 py-1">
                    {/* Welcome Hero */}
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                        Sudipta E-Scooty Service · Boss Mode COO
                      </p>
                      <h3 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white text-balance">
                        {isBng ? "আজ কীভাবে সাহায্য করতে পারি, সুদীপ্ত দা?" : "What can I do for you?"}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        {isBng
                          ? "ইনভেন্টরি স্টক আপডেট, অর্ডার, জব কার্ড, বিল বিশ্লেষণ বা ইভি সেলস পিচ—বাংলা বা ইংরেজিতে লিখুন বা কথা বলুন।"
                          : "Ask in Bengali or English to update rack inventory, process orders, analyze uploaded bills, or prepare EV sales pitches."}
                      </p>
                    </div>

                    {/* Quick Action Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {quickPrompts.map((qp, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => submitCommand(qp.prompt, false)}
                          className="text-left p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-emerald-500/60 dark:hover:border-emerald-500/50 bg-slate-50/70 dark:bg-slate-900/80 hover:bg-slate-100/70 dark:hover:bg-slate-900 transition cursor-pointer group"
                        >
                          <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                            {qp.title}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                            {qp.desc}
                          </div>
                        </button>
                      ))}
                    </div>

                    {/* Recent Conversations */}
                    {recentSessions.length > 0 && (
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                            {isBng ? "সাম্প্রতিক চ্যাট (Recent)" : "Recent"}
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveTab("history")}
                            className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                          >
                            {isBng ? "সব হিস্ট্রি দেখুন" : "View all history"}
                          </button>
                        </div>

                        <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                          {recentSessions.map((sess) => (
                            <button
                              key={sess.id}
                              type="button"
                              onClick={() => handleSelectSession(sess.id)}
                              className="w-full text-left px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-900 transition cursor-pointer flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                                  {sess.title}
                                </div>
                                <div className="text-[11px] text-slate-400 font-mono tabular-nums flex items-center gap-1.5 mt-0.5">
                                  <span>{sess.messages.length} msgs</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{formatRelativeTime(sess.updatedAt, isBng)}</span>
                                </div>
                              </div>
                              {sess.starred && <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0" />}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    {messages.map((msg) => {
                      const segments = parseMessageSegments(msg.text);
                      return (
                        <div
                          key={msg.id}
                          className={`flex gap-2.5 ${msg.sender === "user" ? "justify-end" : "justify-start"}`}
                        >
                          {msg.sender === "ai" && (
                            <div className="w-7 h-7 rounded-lg bg-slate-900 dark:bg-slate-800 border border-slate-700 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                              <Bot className="w-3.5 h-3.5" />
                            </div>
                          )}

                          <div
                            className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                              msg.sender === "user"
                                ? "bg-slate-900 dark:bg-emerald-700 text-white rounded-br-xs"
                                : "bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-bl-xs border border-slate-200 dark:border-slate-800"
                            }`}
                          >
                            {/* Cline-style Top Message Header with 1-Click Copy Right Next to Text */}
                            {msg.sender === "ai" && (
                              <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-slate-200/70 dark:border-slate-800 text-[10px]">
                                <span className="font-mono text-slate-500 dark:text-slate-400 truncate">
                                  {msg.modelUsed || activeModelMeta.shortLabel}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => copyToClipboard(msg.text, `${msg.id}_top`)}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition cursor-pointer shrink-0"
                                  title={isBng ? "উত্তর কপি করুন" : "Copy response"}
                                >
                                  {copiedKey === `${msg.id}_top` ? (
                                    <>
                                      <Check className="w-2.5 h-2.5 text-emerald-500" />
                                      <span>{isBng ? "কপিড" : "Copied"}</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-2.5 h-2.5" />
                                      <span>{isBng ? "কপি" : "Copy"}</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            )}

                            {/* Attached files preview on user turn */}
                            {msg.attachments && msg.attachments.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 mb-2">
                                {msg.attachments.map((att, idx) => (
                                  <div
                                    key={idx}
                                    className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white/10 border border-white/20 text-[10px]"
                                  >
                                    {att.previewUrl ? (
                                      <img
                                        src={att.previewUrl}
                                        alt={att.name}
                                        className="w-5 h-5 rounded object-cover"
                                        referrerPolicy="no-referrer"
                                      />
                                    ) : (
                                      <FileText className="w-3 h-3" />
                                    )}
                                    <span className="max-w-[120px] truncate">{att.name}</span>
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Message content with copyable code/invoice blocks */}
                            <div className="space-y-2 select-text">
                              {segments.map((seg, sIdx) =>
                                seg.type === "code" ? (
                                  <div
                                    key={sIdx}
                                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-900 text-slate-100 overflow-hidden"
                                  >
                                    <div className="px-2.5 py-1 bg-slate-800 flex items-center justify-between text-[10px] font-mono text-slate-300 border-b border-slate-700">
                                      <span>{seg.lang}</span>
                                      <button
                                        type="button"
                                        onClick={() => copyToClipboard(seg.content, `${msg.id}_code_${sIdx}`)}
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-slate-700 text-emerald-300 cursor-pointer"
                                      >
                                        {copiedKey === `${msg.id}_code_${sIdx}` ? (
                                          <>
                                            <Check className="w-3 h-3" />
                                            <span>{isBng ? "কপিড" : "Copied"}</span>
                                          </>
                                        ) : (
                                          <>
                                            <Copy className="w-3 h-3" />
                                            <span>{isBng ? "কপি ব্লক" : "Copy Block"}</span>
                                          </>
                                        )}
                                      </button>
                                    </div>
                                    <pre className="p-2.5 text-[11px] font-mono overflow-x-auto whitespace-pre-wrap">
                                      {seg.content}
                                    </pre>
                                  </div>
                                ) : (
                                  <p key={sIdx} className="whitespace-pre-wrap break-words">
                                    {seg.content}
                                  </p>
                                )
                              )}
                            </div>

                            {/* Interactive Approval Card when Auto-Approve is OFF */}
                            {msg.pendingApproval && (
                              <div className="mt-2.5 p-2.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-slate-800 dark:text-slate-100 space-y-2">
                                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                                  <span>
                                    {msg.pendingApproval.resolved === "approved"
                                      ? isBng ? "অনুমোদিত ও সম্পন্ন" : "Approved & Executed"
                                      : msg.pendingApproval.resolved === "declined"
                                      ? isBng ? "বাতিল করা হয়েছে" : "Declined"
                                      : isBng ? "অ্যাকশন অনুমোদন প্রয়োজন" : "Action Approval Required"}
                                  </span>
                                </div>
                                <div className="space-y-1 text-[10px] font-mono text-slate-600 dark:text-slate-300">
                                  {msg.pendingApproval.functionCalls.map((fc, idx) => (
                                    <div key={idx} className="truncate">
                                      • {fc.name}({JSON.stringify(fc.args)})
                                    </div>
                                  ))}
                                </div>
                                {!msg.pendingApproval.resolved && (
                                  <div className="flex items-center gap-2 pt-1">
                                    <button
                                      type="button"
                                      onClick={() => handleResolveApproval(msg.id, true)}
                                      className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold transition cursor-pointer"
                                    >
                                      {isBng ? "অনুমোদন করুন" : "Approve & Run"}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleResolveApproval(msg.id, false)}
                                      className="px-3 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 text-[11px] font-medium transition cursor-pointer"
                                    >
                                      {isBng ? "বাতিল" : "Cancel"}
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Action Summary Card */}
                            {msg.actionSummary && (
                              <div
                                className={`mt-2.5 p-2.5 rounded-xl text-[11px] border ${
                                  msg.actionSummary.status === "error"
                                    ? "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200"
                                    : "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200"
                                }`}
                              >
                                <div className="flex items-center gap-1.5 font-semibold mb-0.5">
                                  {msg.actionSummary.status === "error" ? (
                                    <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-600" />
                                  ) : (
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                                  )}
                                  <span>{msg.actionSummary.title}</span>
                                  <Database className="w-3 h-3 ml-auto opacity-60 shrink-0" />
                                </div>
                                <p className="text-[10px] opacity-85 font-mono whitespace-pre-wrap">
                                  {msg.actionSummary.details}
                                </p>
                              </div>
                            )}

                            {/* Message Footer: Easy Copy, Edit/Reuse, Listen & Metadata */}
                            <div
                              className={`flex items-center justify-between gap-2 text-[10px] mt-2 pt-1.5 border-t ${
                                msg.sender === "user"
                                  ? "border-white/15 text-slate-300"
                                  : "border-slate-200/70 dark:border-slate-800 text-slate-500 dark:text-slate-400"
                              }`}
                            >
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => copyToClipboard(msg.text, msg.id)}
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded transition cursor-pointer ${
                                    msg.sender === "user"
                                      ? "hover:bg-white/15 text-white/90"
                                      : "hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                                  }`}
                                  title={isBng ? "টেক্সট কপি করুন" : "Copy output"}
                                >
                                  {copiedKey === msg.id ? (
                                    <>
                                      <Check className="w-2.5 h-2.5 text-emerald-500" />
                                      <span>{isBng ? "কপিড" : "Copied"}</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-2.5 h-2.5" />
                                      <span>{isBng ? "কপি" : "Copy"}</span>
                                    </>
                                  )}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handlePasteToPrompt(msg.text)}
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded transition cursor-pointer ${
                                    msg.sender === "user"
                                      ? "hover:bg-white/15 text-white/90"
                                      : "hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                                  }`}
                                  title={isBng ? "ইনপুটে বসিয়ে এডিট করুন" : "Paste to input & edit"}
                                >
                                  <CornerDownLeft className="w-2.5 h-2.5" />
                                  <span>{isBng ? "এডিট" : "Edit"}</span>
                                </button>

                                {msg.sender === "ai" && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      speakText(msg.text, undefined, { msgId: msg.id, forceSpeak: true })
                                    }
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded transition cursor-pointer ${
                                      activeAudioMsgId === msg.id && ttsState === "playing"
                                        ? "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 font-semibold"
                                        : "hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                                    }`}
                                    title={isBng ? "বার্তাটি শুনুন" : "Listen to reply"}
                                  >
                                    <Volume2 className="w-2.5 h-2.5" />
                                    <span>{isBng ? "শুনুন" : "Listen"}</span>
                                  </button>
                                )}
                              </div>

                              <div className="flex items-center gap-1 font-mono tabular-nums text-[10px]">
                                {msg.viaVoice && <Mic className="w-2.5 h-2.5" />}
                                <span>{msg.timestamp}</span>
                              </div>
                            </div>
                          </div>

                          {msg.sender === "user" && (
                            <div className="w-7 h-7 rounded-lg bg-slate-800 text-white flex items-center justify-center shrink-0 mt-0.5">
                              <User className="w-3.5 h-3.5" />
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {loading && (
                      <div className="flex gap-2.5 items-center text-xs text-slate-500">
                        <div className="w-7 h-7 rounded-lg bg-slate-900 text-emerald-400 flex items-center justify-center animate-pulse">
                          <Bot className="w-3.5 h-3.5" />
                        </div>
                        <span>
                          {isBng ? "ওয়ার্কশপ ডেটা চেক করছি ও উত্তর তৈরি হচ্ছে..." : "Analyzing workshop state & preparing reply..."}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Text Selection Quick Copy/Edit Bar */}
              {selectedSnippet && (
                <div className="px-3.5 py-1.5 bg-emerald-50 dark:bg-emerald-950/50 border-t border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-2 text-[11px] shrink-0">
                  <span className="truncate text-emerald-900 dark:text-emerald-200 font-medium">
                    “{selectedSnippet.slice(0, 48)}{selectedSnippet.length > 48 ? "..." : ""}”
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => copyToClipboard(selectedSnippet, "selection")}
                      className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 font-medium cursor-pointer"
                    >
                      {copiedKey === "selection" ? (isBng ? "কপিড" : "Copied") : (isBng ? "কপি" : "Copy")}
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePasteToPrompt(selectedSnippet)}
                      className="px-2 py-0.5 rounded bg-emerald-600 text-white font-medium cursor-pointer"
                    >
                      {isBng ? "ইনপুটে নিন" : "Paste to Edit"}
                    </button>
                  </div>
                </div>
              )}

              {/* Collapsible Auto-Approve Permissions Bar & Drawer */}
              <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowApprovalsDrawer((v) => !v)}
                  className="w-full px-3.5 py-1.5 flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition cursor-pointer"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="font-medium truncate">
                      {isBng ? "অটো-অ্যাপ্রুভ:" : "Auto-approve:"}{" "}
                      <span className="text-slate-500 dark:text-slate-400 font-normal">
                        {approvalSummaryText}
                      </span>
                    </span>
                  </div>
                  {showApprovalsDrawer ? (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                  )}
                </button>

                {showApprovalsDrawer && (
                  <div className="px-3.5 pb-2.5 pt-1 grid grid-cols-2 gap-1.5 border-t border-slate-200/70 dark:border-slate-800 text-[11px]">
                    {(
                      [
                        { key: "read", label: isBng ? "ক্যাটালগ ও স্ট্যাটস রিড" : "Read Catalog & Stats" },
                        { key: "edit", label: isBng ? "স্টক ও ইনভেন্টরি এডিট" : "Edit Stock & Catalog" },
                        { key: "commands", label: isBng ? "অর্ডার ও সার্ভিস জব" : "Orders & Service Jobs" },
                        { key: "web", label: isBng ? "লাইভ কনটেক্সট সিঙ্ক" : "Live Context Sync" },
                        { key: "voiceAutoSpeak", label: isBng ? "লাইভ ভয়েস অটো-স্পিক" : "Live Voice Auto-Speak" }
                      ] as const
                    ).map((item) => (
                      <label
                        key={item.key}
                        className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-slate-700 dark:text-slate-200"
                      >
                        <input
                          type="checkbox"
                          checked={approvals[item.key]}
                          onChange={(e) =>
                            setApprovals((prev) => ({ ...prev, [item.key]: e.target.checked }))
                          }
                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        <span className="truncate">{item.label}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              {/* Prompt Composer (Attachments + Textarea + Model Selector + Mic + Send) */}
              <form
                onSubmit={handleFormSubmit}
                className="p-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 space-y-2 shrink-0"
              >
                {/* Attachment Preview Strip */}
                {attachments.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {attachments.map((att) => (
                      <div
                        key={att.id}
                        className="flex items-center gap-1.5 pl-1.5 pr-1 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-200"
                      >
                        {att.previewUrl ? (
                          <img
                            src={att.previewUrl}
                            alt={att.name}
                            className="w-5 h-5 rounded object-cover"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <ImageIcon className="w-3.5 h-3.5 text-slate-500" />
                        )}
                        <span className="max-w-[110px] truncate">{att.name}</span>
                        <button
                          type="button"
                          onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== att.id))}
                          className="p-0.5 hover:text-rose-500 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="relative">
                  <textarea
                    ref={inputRef}
                    rows={1}
                    value={voicePhase === "listening" && interimTranscript ? interimTranscript : input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleFormSubmit();
                      }
                    }}
                    onPointerDown={() => {
                      inputRef.current?.focus({ preventScroll: true });
                    }}
                    placeholder={
                      voicePhase === "listening"
                        ? isBng
                          ? "🎤 শুনছি বলুন (Live Subtitle Active)..."
                          : "🎤 Listening (Live Subtitle Active)..."
                        : isBng
                        ? "বাংলায় বা ইংরেজিতে লিখুন, ছবি/বিল যুক্ত করুন বা মাইকে বলুন..."
                        : "Type in Bengali or English, attach a bill/part photo, or tap mic..."
                    }
                    className={`w-full resize-none bg-slate-50 dark:bg-slate-950 border rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 min-w-0 transition ${
                      voicePhase === "listening"
                        ? "border-rose-400 text-rose-700 dark:text-rose-200 focus:ring-rose-500/20 pr-16"
                        : "border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 focus:ring-emerald-500/20"
                    }`}
                  />
                  {voicePhase === "listening" && (
                    <span className="absolute right-2.5 top-2.5 text-[10px] font-mono font-semibold text-rose-600 dark:text-rose-400 animate-pulse pointer-events-none">
                      Live...
                    </span>
                  )}
                </div>

                {/* Composer Bottom Action Bar: Attachment + Paste + Plan/Act Mode + Model Dropdown + Mic + Send */}
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1 min-w-0">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*,.txt,.csv,.json,.md,.pdf"
                      multiple
                      onChange={handleFileSelect}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition cursor-pointer shrink-0"
                      title={isBng ? "ছবি বা ফাইল যুক্ত করুন" : "Attach image or file"}
                    >
                      <Paperclip className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={handlePasteFromClipboard}
                      className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition cursor-pointer shrink-0"
                      title={isBng ? "ক্লিপবোর্ড থেকে পেস্ট করুন" : "Paste from clipboard"}
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                    </button>

                    {/* Cline / Roo Code Plan vs Act Mode Toggle */}
                    <div
                      className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0"
                      title={isBng ? "Plan (আগে অনুমতি) / Act (স্বয়ংক্রিয় কাজ)" : "Plan (Ask first) / Act (Auto-execute)"}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setApprovals((prev) => ({ ...prev, edit: false, commands: false }))
                        }
                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold transition cursor-pointer whitespace-nowrap ${
                          !approvals.edit && !approvals.commands
                            ? "bg-white dark:bg-slate-700 text-amber-700 dark:text-amber-300 shadow-xs"
                            : "text-slate-500 dark:text-slate-400 hover:text-slate-800"
                        }`}
                      >
                        Plan
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setApprovals((prev) => ({ ...prev, edit: true, commands: true }))
                        }
                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold transition cursor-pointer whitespace-nowrap ${
                          approvals.edit || approvals.commands
                            ? "bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-xs"
                            : "text-slate-500 dark:text-slate-400 hover:text-slate-800"
                        }`}
                      >
                        Act
                      </button>
                    </div>

                    <select
                      aria-label="Active Copilot Model"
                      value={selectedModel}
                      onChange={(e) => updateSelectedModel(e.target.value)}
                      className="bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-medium rounded-lg px-2 py-1 max-w-[130px] truncate focus:outline-none cursor-pointer"
                    >
                      {allAvailableModels.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.shortLabel}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleSingleMicToggle}
                      disabled={loading}
                      className={`p-2 rounded-lg transition cursor-pointer ${
                        voicePhase === "listening"
                          ? "bg-rose-500 hover:bg-rose-600 text-white animate-pulse"
                          : "bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
                      }`}
                      title={
                        voicePhase === "listening"
                          ? isBng ? "ভয়েস বন্ধ" : "Stop Listening"
                          : isBng ? "ভয়েসে বলুন" : "Speak Command"
                      }
                    >
                      {voicePhase === "listening" ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                    </button>

                    <button
                      type="submit"
                      disabled={loading || (!input.trim() && attachments.length === 0)}
                      className="px-3 py-2 bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1.5"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{isBng ? "পাঠান" : "Send"}</span>
                    </button>
                  </div>
                </div>
              </form>
            </>
          )}

          {/* ================= TAB 2: HISTORY & FUZZY SEARCH ================= */}
          {activeTab === "history" && (
            <div className="flex-1 flex flex-col overflow-hidden bg-white dark:bg-slate-950/60">
              <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    {isBng ? "চ্যাট হিস্ট্রি ও টাস্ক লগ" : "Conversation History"}
                  </h3>
                  {!confirmClearHistory ? (
                    <button
                      type="button"
                      onClick={() => setConfirmClearHistory(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{isBng ? "সব মুছুন" : "Delete All History"}</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleClearAllHistory}
                        className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        {isBng ? "নিশ্চিত মুছুন" : "Confirm"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearHistory(false)}
                        className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] cursor-pointer"
                      >
                        {isBng ? "না" : "Cancel"}
                      </button>
                    </div>
                  )}
                </div>

                {/* Fuzzy Search Bar */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder={
                      isBng
                        ? "ফাজি সার্চ: প্রম্পট, অর্ডার বা পার্টস খুঁজুন..."
                        : "Fuzzy search past prompts, orders, or parts..."
                    }
                    className="w-full pl-8 pr-8 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                  />
                  {historySearch && (
                    <button
                      type="button"
                      onClick={() => setHistorySearch("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Interactive Filter Controls */}
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg">
                  {(
                    [
                      { id: "all", label: isBng ? "সব" : "All" },
                      { id: "starred", label: isBng ? "তারকাচিহ্নিত" : "Starred" },
                      { id: "actions", label: isBng ? "ডেটাবেস কাজ" : "DB Actions" },
                      { id: "voice", label: isBng ? "ভয়েস" : "Voice" }
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setHistoryFilter(f.id)}
                      className={`flex-1 py-1 text-[11px] font-medium rounded-md transition cursor-pointer whitespace-nowrap ${
                        historyFilter === f.id
                          ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                          : "text-slate-600 dark:text-slate-400 hover:text-slate-900"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Session List */}
              <div className="flex-1 overflow-y-auto copilot-chat-scroll divide-y divide-slate-100 dark:divide-slate-800">
                {filteredSessions.length === 0 ? (
                  <div className="p-8 text-center space-y-2">
                    <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      {isBng ? "কোনো ম্যাচিং চ্যাট পাওয়া যায়নি।" : "No matching conversations found."}
                    </p>
                    <button
                      type="button"
                      onClick={handleStartNewChat}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-xs font-medium cursor-pointer"
                    >
                      {isBng ? "নতুন চ্যাট শুরু করুন" : "Start New Chat"}
                    </button>
                  </div>
                ) : (
                  filteredSessions.map((sess) => {
                    const lastMsg = sess.messages[sess.messages.length - 1];
                    return (
                      <div
                        key={sess.id}
                        onClick={() => handleSelectSession(sess.id)}
                        className={`px-3.5 py-3 hover:bg-slate-50 dark:hover:bg-slate-900/80 transition cursor-pointer flex items-start justify-between gap-2 ${
                          sess.id === activeSession.id ? "bg-emerald-50/50 dark:bg-emerald-950/20" : ""
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                            {sess.title}
                          </div>
                          {lastMsg && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                              {lastMsg.text}
                            </p>
                          )}
                          <div className="text-[10px] font-mono tabular-nums text-slate-400 flex items-center gap-1.5">
                            <span>{sess.messages.length} msgs</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatRelativeTime(sess.updatedAt, isBng)}</span>
                            {sess.hasDbAction && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-emerald-600 dark:text-emerald-400">DB</span>
                              </>
                            )}
                            {sess.hasVoice && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Voice</span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => handleToggleStar(sess.id, e)}
                            className="p-1.5 rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-800 text-slate-400 hover:text-amber-500 cursor-pointer"
                            title={sess.starred ? "Unstar" : "Star"}
                          >
                            <Star
                              className={`w-3.5 h-3.5 ${
                                sess.starred ? "text-amber-400 fill-amber-400" : ""
                              }`}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleDeleteSession(sess.id, e)}
                            className="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950 text-slate-400 hover:text-rose-600 cursor-pointer"
                            title={isBng ? "মুছে ফেলুন" : "Delete"}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* ================= TAB 3: SETTINGS & API CONFIGURATION ================= */}
          {activeTab === "settings" && (
            <div className="flex-1 flex flex-col overflow-hidden bg-white dark:bg-slate-950/60">
              {/* Settings Header & Sub-Tabs */}
              <div className="px-3.5 pt-3 pb-2 border-b border-slate-200 dark:border-slate-800 space-y-2 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {isBng ? "সেটিংস ও এপিআই কনফিগারেশন" : "Settings & API Configuration"}
                  </h3>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                    {selectedProvider === "google-gemini"
                      ? isBng ? "সার্ভার সক্রিয়" : "Server Active"
                      : isBng ? "প্রিভিউ মোড" : "Preview Only"}
                  </span>
                </div>

                <div className="flex items-center gap-1 overflow-x-auto">
                  {(
                    [
                      { id: "provider", label: isBng ? "প্রোভাইডার ও মডেল" : "API & Models" },
                      { id: "approvals", label: isBng ? "অ্যাপ্রুভাল ও ভয়েস" : "Permissions & Voice" },
                      { id: "usage", label: isBng ? "বিলিং ও ইউসেজ" : "Billing & Usage" }
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setSettingsSubTab(st.id)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition cursor-pointer whitespace-nowrap shrink-0 ${
                        settingsSubTab === st.id
                          ? "bg-slate-900 dark:bg-slate-800 text-white"
                          : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-900"
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto copilot-chat-scroll p-4 space-y-4">
                {settingsSubTab === "provider" && (
                  <>
                    {/* API Provider Selector */}
                    <div className="space-y-2">
                      <label
                        htmlFor="copilot-api-provider-select"
                        className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5"
                      >
                        <Server className="w-3.5 h-3.5 text-slate-500" />
                        <span>{isBng ? "এপিআই প্রোভাইডার (API Provider)" : "API Provider"}</span>
                      </label>

                      <select
                        id="copilot-api-provider-select"
                        value={selectedProvider}
                        onChange={(e) => updateSelectedProvider(e.target.value as ApiProviderId)}
                        className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 cursor-pointer"
                      >
                        {API_PROVIDERS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {isBng ? `${p.bnName} — ${p.bnStatusLabel}` : `${p.name} — ${p.statusLabel}`}
                          </option>
                        ))}
                      </select>

                      {(() => {
                        const activeProv =
                          API_PROVIDERS.find((p) => p.id === selectedProvider) || API_PROVIDERS[0];
                        return (
                          <div
                            className={`p-3 rounded-xl border text-[11px] space-y-2 ${
                              activeProv.available
                                ? "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300"
                                : "border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold flex items-center gap-1.5">
                                <Lock className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                <span>{isBng ? activeProv.bnName : activeProv.name}</span>
                              </span>
                              <span className="font-mono text-[10px]">
                                {isBng ? activeProv.bnStatusLabel : activeProv.statusLabel}
                              </span>
                            </div>
                            <p className="leading-relaxed">
                              {isBng ? activeProv.bnDescription : activeProv.description}
                            </p>
                            {!activeProv.available && (
                              <button
                                type="button"
                                onClick={() => updateSelectedProvider("google-gemini")}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 text-white text-[11px] font-semibold transition cursor-pointer whitespace-nowrap"
                              >
                                {isBng
                                  ? "Google Gemini-তে ফিরে যান (সক্রিয়)"
                                  : "Switch to Google Gemini (Active)"}
                              </button>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    {/* Model Selection */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="copilot-settings-model-select"
                          className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5"
                        >
                          <Cpu className="w-3.5 h-3.5 text-slate-500" />
                          <span>{isBng ? "মডেল সিলেকশন (Model Selection)" : "Model Selection"}</span>
                        </label>
                        {selectedProvider === "google-gemini" && (
                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {activeModelMeta.shortLabel}
                          </span>
                        )}
                      </div>

                      {selectedProvider === "google-gemini" ? (
                        <>
                          <select
                            id="copilot-settings-model-select"
                            value={selectedModel}
                            onChange={(e) => updateSelectedModel(e.target.value)}
                            className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 cursor-pointer"
                          >
                            {allAvailableModels.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.label}
                              </option>
                            ))}
                          </select>

                          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                            {allAvailableModels.map((m) => {
                              const isSelected = selectedModel === m.id;
                              const isCustom = customModels.includes(m.id);
                              return (
                                <div
                                  key={m.id}
                                  className={`flex items-center justify-between gap-2 px-3 py-2.5 transition ${
                                    isSelected
                                      ? "bg-emerald-50/70 dark:bg-emerald-950/30"
                                      : "hover:bg-slate-50 dark:hover:bg-slate-900"
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => updateSelectedModel(m.id)}
                                    className="flex-1 text-left min-w-0 cursor-pointer"
                                  >
                                    <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                      {m.label}
                                    </div>
                                    <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                                      {m.id} · {m.tier}
                                    </div>
                                  </button>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {isSelected && (
                                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                    )}
                                    {isCustom && (
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveCustomModel(m.id)}
                                        className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                                        title={isBng ? "কাস্টম মডেল মুছুন" : "Remove custom model"}
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {/* Add Custom Model ID Manually */}
                          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 space-y-2">
                            <label
                              htmlFor="copilot-custom-model-input"
                              className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                            >
                              {isBng ? "কাস্টম মডেল নাম যোগ করুন" : "Add Custom Model Name"}
                            </label>
                            <div className="flex items-center gap-1.5">
                              <input
                                id="copilot-custom-model-input"
                                type="text"
                                value={customModelInput}
                                onChange={(e) => setCustomModelInput(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    handleAddCustomModel();
                                  }
                                }}
                                placeholder="e.g. gemini-2.5-flash-lite"
                                className="flex-1 min-w-0 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                              />
                              <button
                                type="button"
                                onClick={handleAddCustomModel}
                                disabled={!customModelInput.trim()}
                                className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
                              >
                                {isBng ? "যুক্ত করুন" : "Add"}
                              </button>
                            </div>
                            {customModelNotice && (
                              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                                {customModelNotice}
                              </p>
                            )}
                          </div>
                        </>
                      ) : (
                        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden opacity-80">
                          {EXTERNAL_PREVIEW_MODELS[selectedProvider].map((em) => (
                            <div
                              key={em.id}
                              className="px-3 py-2.5 flex items-center justify-between gap-2 bg-slate-50/60 dark:bg-slate-900/40"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                                  {em.label}
                                </div>
                                <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                  {em.id} · {em.tier}
                                </div>
                              </div>
                              <span className="text-[10px] font-mono text-amber-600 dark:text-amber-400 whitespace-nowrap shrink-0">
                                {isBng ? "সংযুক্ত নয়" : "Not Connected"}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Speech & Live Engines Reference */}
                    <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5 text-[11px]">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                        {isBng ? "ভয়েস ও স্পিচ ইঞ্জিন" : "Voice & Speech Engines"}
                      </div>
                      <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 font-mono">
                        <span>Live Bidirectional Voice</span>
                        <span>gemini-4-live</span>
                      </div>
                      <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 font-mono">
                        <span>Bengali / English TTS</span>
                        <span>gemini-3.8-flash-lite-tts</span>
                      </div>
                    </div>
                  </>
                )}

                {settingsSubTab === "approvals" && (
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {isBng ? "টুল ও ডেটাবেস অনুমোদন (Auto-Approve)" : "Autonomous Action Permissions"}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {isBng
                          ? "যেসব অপশন বন্ধ থাকবে, সেগুলোর ক্ষেত্রে এআই ডেটাবেস আপডেটের আগে আপনার অনুমোদন চাইবে।"
                          : "Unchecked operations pause with an inline confirmation card in chat before modifying Supabase."}
                      </p>

                      <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
                        {(
                          [
                            { key: "read", title: isBng ? "ডেটা ও ক্যাটালগ পড়া (Read)" : "Read Inventory & Stats", desc: isBng ? "রিপোর্ট, স্টক ও অর্ডার দেখা" : "Inspect orders, racks, and cashflow" },
                            { key: "edit", title: isBng ? "স্টক ও ক্যাটালগ এডিট (Edit)" : "Edit Inventory & Catalog", desc: isBng ? "র‍্যাক স্টক, পার্টস ও স্কুটার যোগ/আপডেট" : "Add/update racks, spares, vehicles, expenses" },
                            { key: "commands", title: isBng ? "অর্ডার ও জব কার্ড (Commands)" : "Execute Orders & Service Jobs", desc: isBng ? "অর্ডার স্ট্যাটাস ও সার্ভিস জব আপডেট" : "Update order status and service job cards" },
                            { key: "web", title: isBng ? "রিয়েল-টাইম কনটেক্সট" : "Live Context Sync", desc: isBng ? "অ্যাপের লাইভ ডেটাবেস স্ন্যাপশট পাঠানো" : "Send live workshop context with each turn" },
                            { key: "voiceAutoSpeak", title: isBng ? "অটো ভয়েস প্লেব্যাক" : "Live Voice Auto-Speak", desc: isBng ? "ভয়েস মোডে উত্তর স্বয়ংক্রিয়ভাবে পড়ে শোনানো" : "Automatically speak replies in Voice mode" }
                          ] as const
                        ).map((row) => (
                          <label
                            key={row.key}
                            className="flex items-center justify-between gap-3 p-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900/60"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                                {row.title}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {row.desc}
                              </div>
                            </div>
                            <input
                              type="checkbox"
                              checked={approvals[row.key]}
                              onChange={(e) =>
                                setApprovals((prev) => ({ ...prev, [row.key]: e.target.checked }))
                              }
                              className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 shrink-0"
                            />
                          </label>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {isBng ? "হিউম্যান-লাইক ভয়েস ও স্পিড" : "Human-Like Voice Persona & Speed"}
                      </div>

                      <div>
                        <label
                          htmlFor="copilot-voice-persona-select"
                          className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
                        >
                          {isBng ? "ভয়েস পার্সোনা (Gemini Live ও TTS)" : "Voice Persona (Gemini Live & TTS)"}
                        </label>
                        <select
                          id="copilot-voice-persona-select"
                          value={selectedVoice}
                          onChange={(e) => updateSelectedVoice(e.target.value as CopilotVoiceName)}
                          className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-800 dark:text-slate-100 cursor-pointer"
                        >
                          {COPILOT_VOICES.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={voiceLang}
                          onChange={(e) => setVoiceLang(e.target.value as VoiceLang)}
                          className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-800 dark:text-slate-100"
                        >
                          <option value="bn-IN">বাংলা (bn-IN)</option>
                          <option value="en-IN">English (en-IN)</option>
                        </select>
                        <select
                          value={playbackSpeed}
                          onChange={(e) => handleSpeedChange(Number(e.target.value) as 1 | 1.5 | 2)}
                          className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-800 dark:text-slate-100 font-mono"
                        >
                          <option value={1}>1x Speed</option>
                          <option value={1.5}>1.5x Speed</option>
                          <option value={2}>2x Speed</option>
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="copilot-vad-timeout-select"
                          className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
                        >
                          {isBng
                            ? "ভয়েস পজ / VAD টাইমআউট (মাঝপথে না কাটার জন্য)"
                            : "Voice Pause / VAD Timeout (Wait Before Processing)"}
                        </label>
                        <select
                          id="copilot-vad-timeout-select"
                          value={vadSilenceMs}
                          onChange={(e) => updateVadSilenceMs(Number(e.target.value))}
                          className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 text-xs font-mono text-slate-800 dark:text-slate-100 cursor-pointer"
                        >
                          <option value={1500}>1.5s — Quick Turn</option>
                          <option value={2200}>2.2s — Natural Speech (Default)</option>
                          <option value={3000}>3.0s — Patient / Long Sentences</option>
                          <option value={4000}>4.0s — Extended Pause</option>
                        </select>
                      </div>
                    </div>
                  </div>
                )}

                {settingsSubTab === "usage" && (
                  <div className="space-y-4">
                    {/* Billing & Quota Status */}
                    <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <CreditCard className="w-3.5 h-3.5 text-emerald-600" />
                          <span>{isBng ? "বিলিং ও প্রজেক্ট কোটা" : "Billing & API Quota"}</span>
                        </span>
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          Settings &gt; Secrets
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div>
                          <div className="text-slate-500 dark:text-slate-400">
                            {isBng ? "সক্রিয় প্রোভাইডার" : "Active Provider"}
                          </div>
                          <div className="font-semibold text-slate-800 dark:text-slate-100">
                            Google Gemini
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500 dark:text-slate-400">
                            {isBng ? "ডিফল্ট মডেল" : "Default Model"}
                          </div>
                          <div className="font-mono font-semibold text-slate-800 dark:text-slate-100 truncate">
                            {activeModelMeta.shortLabel}
                          </div>
                        </div>
                      </div>

                      {/* Configurable Local Monthly Token Alert Threshold */}
                      {(() => {
                        const totalUsedTokens = usage.promptTokens + usage.completionTokens;
                        const pct = Math.min(100, Math.round((totalUsedTokens / tokenBudget) * 100));
                        const overBudget = totalUsedTokens >= tokenBudget;
                        return (
                          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <label
                                htmlFor="copilot-token-budget"
                                className="text-slate-600 dark:text-slate-300 font-medium"
                              >
                                {isBng ? "টোকেন বাজেট অ্যালার্ট" : "Token Alert Budget"}
                              </label>
                              <select
                                id="copilot-token-budget"
                                value={tokenBudget}
                                onChange={(e) => updateTokenBudget(Number(e.target.value))}
                                className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-0.5 text-[11px] font-mono tabular-nums text-slate-800 dark:text-slate-100 cursor-pointer"
                              >
                                <option value={50000}>50,000 tokens</option>
                                <option value={250000}>250,000 tokens</option>
                                <option value={1000000}>1,000,000 tokens</option>
                                <option value={5000000}>5,000,000 tokens</option>
                              </select>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                              <div
                                className={`h-full transition-all ${
                                  overBudget ? "bg-amber-600" : "bg-emerald-600"
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              <span>
                                {totalUsedTokens.toLocaleString()} / {tokenBudget.toLocaleString()} tokens
                              </span>
                              <span>{pct}%</span>
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Session Usage Header & Actions */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                        <BarChart3 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{isBng ? "সেশন ইউসেজ মেট্রিক্স" : "Session Usage Metrics"}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const report = {
                              exportedAt: new Date().toISOString(),
                              provider: selectedProvider,
                              activeModel: selectedModel,
                              tokenBudget,
                              sessionsCount: sessions.filter((s) => s.messages.length > 0).length,
                              usage
                            };
                            const blob = new Blob([JSON.stringify(report, null, 2)], {
                              type: "application/json"
                            });
                            const url = URL.createObjectURL(blob);
                            const link = document.createElement("a");
                            link.href = url;
                            link.download = `sudipta-copilot-usage-${new Date().toISOString().slice(0, 10)}.json`;
                            link.click();
                            setTimeout(() => URL.revokeObjectURL(url), 1000);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                        >
                          <Download className="w-3 h-3" />
                          <span>{isBng ? "এক্সপোর্ট" : "Export JSON"}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setUsage({
                              ...DEFAULT_USAGE,
                              lastUpdated: new Date().toISOString()
                            })
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>{isBng ? "রিসেট" : "Reset"}</span>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      {[
                        { label: isBng ? "মোট প্রম্পট" : "Total Requests", value: usage.totalRequests.toLocaleString() },
                        { label: isBng ? "ডেটাবেস অ্যাকশন" : "DB Actions", value: usage.dbActionsCount.toLocaleString() },
                        { label: isBng ? "প্রম্পট টোকেন" : "Input Tokens", value: usage.promptTokens.toLocaleString() },
                        { label: isBng ? "রিপ্লাই টোকেন" : "Output Tokens", value: usage.completionTokens.toLocaleString() },
                        { label: isBng ? "ভয়েস টার্ন" : "Voice Turns", value: usage.voiceTurns.toLocaleString() },
                        { label: isBng ? "গড় রেসপন্স সময়" : "Avg Latency", value: `${usage.avgLatencyMs} ms` }
                      ].map((stat, idx) => (
                        <div
                          key={idx}
                          className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900"
                        >
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {stat.label}
                          </div>
                          <div className="text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                            {stat.value}
                          </div>
                        </div>
                      ))}
                    </div>

                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      {isBng
                        ? "বিলিং এবং এপিআই কোটা আপনার Google Cloud / Gemini API প্রজেক্ট (Settings > Secrets) থেকে স্বয়ংক্রিয়ভাবে পরিচালিত হয়।"
                        : "Billing and API quota are managed automatically through your connected Gemini API project in Settings > Secrets."}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
