import { useState, useEffect, useCallback, useMemo, memo } from "react";
import { TriageSettings } from "./TriageSettings";
import {
  isHotkeySequence,
  useAppHotkeys,
  useCustomHotkeys,
  useFormatForDisplay,
  useHotkeyRecorder,
} from "@tanstack/react-hotkeys";
import { useParams } from "@tanstack/react-router";
import { useUIStore } from "@/stores/uiStore";
import { navigateToLabel, navigateToSettings } from "@/router/navigate";
import { useAccountStore } from "@/stores/accountStore";
import { getSetting, setSetting, getSecureSetting, setSecureSetting } from "@/services/db/settings";
import { GoogleConnectionsSection } from "./GoogleConnectionsSection";
import { PROVIDER_MODELS, CLAUDE_CODE_MODELS, DEFAULT_MODELS, resolveModel, type AiProvider } from "@/services/ai/types";
import { deleteAccount } from "@/services/db/accounts";
import { removeClient, reauthorizeAccount } from "@/services/gmail/tokenManager";
import { triggerSync, forceFullSync, resyncAccount, setSyncIntervalSeconds, getSyncIntervalSeconds, SYNC_INTERVAL_SETTING } from "@/services/gmail/syncManager";
import {
  registerComposeShortcut,
  getCurrentShortcut,
  DEFAULT_SHORTCUT,
} from "@/services/globalShortcut";
import {
  ArrowLeft,
  RefreshCw,
  Settings,
  UserCircle,
  Sparkles,
  Check,
  Mail,
  Info,
  ExternalLink,
  Github,
  Globe,
  Download,
  ChevronUp,
  ChevronDown,
  ChevronRight,
  RotateCcw,
  X,
  type LucideIcon,
} from "lucide-react";
import { SignatureEditor } from "./SignatureEditor";
import { TemplateEditor } from "./TemplateEditor";
import { FilterEditor } from "./FilterEditor";
import { LabelEditor } from "./LabelEditor";
import { ContactEditor } from "./ContactEditor";
import { SubscriptionManager } from "./SubscriptionManager";
import { SmartFolderEditor } from "./SmartFolderEditor";
import { QuickStepEditor } from "./QuickStepEditor";
import { SmartLabelEditor } from "./SmartLabelEditor";
import { firesInInputs, SHORTCUTS_BY_GROUP, type ShortcutId } from "@/constants/shortcuts";
import { COLOR_THEMES } from "@/constants/themes";
import {
  getAliasesForAccount,
  setDefaultAlias,
  mapDbAlias,
  type SendAsAlias,
} from "@/services/db/sendAsAliases";
import { ALL_NAV_ITEMS } from "@/components/layout/Sidebar";
import type { SidebarNavItem } from "@/stores/uiStore";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { TextField } from "@/components/ui/TextField";
import { Select, type SelectOption } from "@/components/ui/Select";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/SegmentedControl";
import { Switch } from "@/components/ui/Switch";
import { Checkbox } from "@/components/ui/Checkbox";
import { Tabs, TabsList, TabsTab, TabsPanel } from "@/components/ui/Tabs";
import { Tooltip } from "@/components/ui/Tooltip";
import { cx, isolatePopupKeys } from "@/components/ui/utils";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { Toggle, ToggleGroup } from "@ui-sdk/react/toggle";
import { TimeInput } from "@ui-sdk/react/time-input";
import appIcon from "@/assets/icon.png";

type SettingsTab = "general" | "accounts" | "mail" | "ai" | "about";

const tabs: { id: SettingsTab; label: string; icon: LucideIcon }[] = [
  { id: "general", label: "General", icon: Settings },
  { id: "accounts", label: "Accounts", icon: UserCircle },
  { id: "mail", label: "Mail", icon: Mail },
  { id: "ai", label: "AI", icon: Sparkles },
  { id: "about", label: "About", icon: Info },
];

/** Tab ids from before the five-tab layout, so old links (help cards, deep links) still land. */
const LEGACY_TABS: Record<string, SettingsTab> = {
  notifications: "general",
  composing: "general",
  "mail-rules": "mail",
  people: "mail",
  shortcuts: "about",
};

function resolveTab(tab: string | undefined): SettingsTab {
  if (!tab) return "general";
  if (tabs.some((t) => t.id === tab)) return tab as SettingsTab;
  return LEGACY_TABS[tab] ?? "general";
}

const THEME_OPTIONS: SegmentedOption<"light" | "dark" | "system">[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];
const FONT_SCALE_OPTIONS: SelectOption<"small" | "default" | "large" | "xlarge">[] = [
  { value: "small", label: "Small" },
  { value: "default", label: "Default" },
  { value: "large", label: "Large" },
  { value: "xlarge", label: "Extra Large" },
];
const PHISHING_SENSITIVITY_OPTIONS: SelectOption<"low" | "default" | "high">[] = [
  { value: "low", label: "Low" },
  { value: "default", label: "Default" },
  { value: "high", label: "High" },
];
const CACHE_SIZE_OPTIONS: SelectOption[] = [
  { value: "100", label: "100 MB" },
  { value: "250", label: "250 MB" },
  { value: "500", label: "500 MB" },
  { value: "1000", label: "1 GB" },
  { value: "2000", label: "2 GB" },
];
const UNDO_DELAY_OPTIONS: SelectOption[] = [
  { value: "5", label: "5 seconds" },
  { value: "10", label: "10 seconds" },
  { value: "30", label: "30 seconds" },
];
const REPLY_MODE_OPTIONS: SelectOption<"reply" | "replyAll">[] = [
  { value: "reply", label: "Reply" },
  { value: "replyAll", label: "Reply All" },
];
const MARK_AS_READ_OPTIONS: SelectOption<"instant" | "2s" | "manual">[] = [
  { value: "instant", label: "Instantly" },
  { value: "2s", label: "After 2 seconds" },
  { value: "manual", label: "Manually" },
];
const SYNC_PERIOD_OPTIONS: SelectOption[] = [
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "180", label: "Last 180 days" },
  { value: "365", label: "Last year" },
];
const SYNC_INTERVAL_OPTIONS: SelectOption[] = [
  { value: "15", label: "Every 15 seconds" },
  { value: "30", label: "Every 30 seconds" },
  { value: "60", label: "Every minute" },
  { value: "300", label: "Every 5 minutes" },
  { value: "900", label: "Every 15 minutes" },
];
const AI_PROVIDER_OPTIONS: SelectOption<AiProvider>[] = [
  { value: "claude_code", label: "Claude subscription" },
  { value: "claude", label: "Claude API" },
  { value: "openai", label: "OpenAI" },
  { value: "gemini", label: "Gemini" },
  { value: "ollama", label: "Local (Ollama, LM Studio)" },
  { value: "copilot", label: "GitHub Copilot" },
];
const AI_PROVIDER_NOTES: Partial<Record<AiProvider, string>> = {
  claude_code: "Uses the Claude Code CLI on this Mac. No API key needed.",
  ollama: "Runs on your own machine. No API key needed.",
  copilot: "Needs a GitHub token with models:read.",
};
const CLAUDE_CODE_MODEL_OPTIONS: SelectOption[] = CLAUDE_CODE_MODELS.map((m) => ({ value: m.id, label: m.label }));
const PROVIDER_MODEL_OPTIONS = Object.fromEntries(
  Object.entries(PROVIDER_MODELS).map(([provider, models]) => [
    provider,
    models.map((m) => ({ value: m.id, label: m.label })),
  ]),
) as Record<keyof typeof PROVIDER_MODELS, SelectOption[]>;
const NOTIFY_CATEGORIES = ["Primary", "Updates", "Promotions", "Social", "Newsletters"] as const;
const AUTO_ARCHIVE_CATEGORIES = ["Updates", "Promotions", "Social", "Newsletters"] as const;

// Velo's outlined and text-link button looks. `!` is needed because Tailwind orders same-property
// utilities alphabetically, so a plain override can lose to the variant's own color.
const OUTLINE_BUTTON = "bg-bg-tertiary! text-text-primary!";
const LINK_BUTTON = "h-auto px-0! py-0! hover:bg-transparent!";
const ACCENT_LINK = cx(LINK_BUTTON, "text-accent! hover:text-accent-hover!");
const DANGER_LINK = cx(LINK_BUTTON, "text-danger! hover:text-danger/80!");
const LINK_ROW =
  "w-[calc(100%+1rem)] h-auto justify-start gap-3 -mx-2 px-2! py-1! rounded-md! bg-transparent! hover:bg-bg-hover! text-left font-normal";
const CHIP_TOGGLE =
  "h-6 px-2.5 py-0 text-[12px] font-medium rounded-full border-0 transition-colors bg-bg-tertiary text-text-secondary hover:text-text-primary data-pressed:bg-accent data-pressed:text-white";

export function SettingsPage() {
  const theme = useUIStore((s) => s.theme);
  const setTheme = useUIStore((s) => s.setTheme);
  const fontScale = useUIStore((s) => s.fontScale);
  const setFontScale = useUIStore((s) => s.setFontScale);
  const colorTheme = useUIStore((s) => s.colorTheme);
  const setColorTheme = useUIStore((s) => s.setColorTheme);
  const defaultReplyMode = useUIStore((s) => s.defaultReplyMode);
  const setDefaultReplyMode = useUIStore((s) => s.setDefaultReplyMode);
  const markAsReadBehavior = useUIStore((s) => s.markAsReadBehavior);
  const setMarkAsReadBehavior = useUIStore((s) => s.setMarkAsReadBehavior);
  const sendAndArchive = useUIStore((s) => s.sendAndArchive);
  const setSendAndArchive = useUIStore((s) => s.setSendAndArchive);
  const reduceMotion = useUIStore((s) => s.reduceMotion);
  const setReduceMotion = useUIStore((s) => s.setReduceMotion);
  const accounts = useAccountStore((s) => s.accounts);
  const removeAccountFromStore = useAccountStore((s) => s.removeAccount);
  const { tab } = useParams({ strict: false }) as { tab?: string };
  const activeTab = resolveTab(tab);
  const handleTabChange = useCallback((t: unknown) => {
    if (typeof t === "string") navigateToSettings(t);
  }, []);
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [undoSendDelay, setUndoSendDelay] = useState("5");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [apiSettingsSaved, setApiSettingsSaved] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncPeriodDays, setSyncPeriodDays] = useState("365");
  const [syncInterval, setSyncInterval] = useState(() => String(getSyncIntervalSeconds()));
  const [blockRemoteImages, setBlockRemoteImages] = useState(false);
  const [phishingDetectionEnabled, setPhishingDetectionEnabled] = useState(true);
  const [phishingSensitivity, setPhishingSensitivity] = useState<"low" | "default" | "high">("default");
  const [autostartEnabled, setAutostartEnabled] = useState(false);
  const [aiProvider, setAiProvider] = useState<AiProvider>("claude_code");
  const [claudeCodeModel, setClaudeCodeModel] = useState("haiku");
  const [claudeApiKey, setClaudeApiKey] = useState("");
  const [openaiApiKey, setOpenaiApiKey] = useState("");
  const [geminiApiKey, setGeminiApiKey] = useState("");
  const [copilotApiKey, setCopilotApiKey] = useState("");
  const [ollamaServerUrl, setOllamaServerUrl] = useState("http://localhost:11434");
  const [ollamaModel, setOllamaModel] = useState("llama3.2");
  const [claudeModel, setClaudeModel] = useState(DEFAULT_MODELS.claude);
  const [openaiModel, setOpenaiModel] = useState(DEFAULT_MODELS.openai);
  const [geminiModel, setGeminiModel] = useState(DEFAULT_MODELS.gemini);
  const [copilotModel, setCopilotModel] = useState(DEFAULT_MODELS.copilot);
  const [aiEnabled, setAiEnabled] = useState(true);
  const [aiAutoCategorize, setAiAutoCategorize] = useState(true);
  const [aiAutoSummarize, setAiAutoSummarize] = useState(true);
  const [aiKeySaved, setAiKeySaved] = useState(false);
  const [aiTesting, setAiTesting] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<"success" | "fail" | null>(null);
  const [aiAutoDraftEnabled, setAiAutoDraftEnabled] = useState(false);
  const [aiSmartRepliesEnabled, setAiSmartRepliesEnabled] = useState(false);
  const [aiWritingStyleEnabled, setAiWritingStyleEnabled] = useState(true);
  const [styleAnalyzing, setStyleAnalyzing] = useState(false);
  const [styleAnalyzeDone, setStyleAnalyzeDone] = useState(false);
  const [cacheMaxMb, setCacheMaxMb] = useState("500");
  const [cacheSizeMb, setCacheSizeMb] = useState<number | null>(null);
  const [clearingCache, setClearingCache] = useState(false);
  const [reauthStatus, setReauthStatus] = useState<Record<string, "idle" | "authorizing" | "done" | "error">>({});
  const [resyncStatus, setResyncStatus] = useState<Record<string, "idle" | "syncing" | "done" | "error">>({});
  const [autoArchiveCategories, setAutoArchiveCategories] = useState<Set<string>>(() => new Set());
  const [smartNotifications, setSmartNotifications] = useState(true);
  const [notifyCategories, setNotifyCategories] = useState<Set<string>>(() => new Set(["Primary"]));
  const [vipSenders, setVipSenders] = useState<{ email_address: string; display_name: string | null }[]>([]);
  const [newVipEmail, setNewVipEmail] = useState("");

  // Load settings from DB
  useEffect(() => {
    async function load() {
      const notif = await getSetting("notifications_enabled");
      setNotificationsEnabled(notif !== "false");
      const delay = await getSetting("undo_send_delay_seconds");
      setUndoSendDelay(delay ?? "5");
      const id = await getSetting("google_client_id");
      setClientId(id ?? "");
      const secret = await getSecureSetting("google_client_secret");
      setClientSecret(secret ?? "");
      const blockImg = await getSetting("block_remote_images");
      setBlockRemoteImages(blockImg === "true");
      const phishingEnabled = await getSetting("phishing_detection_enabled");
      setPhishingDetectionEnabled(phishingEnabled !== "false");
      const phishingSens = await getSetting("phishing_sensitivity");
      if (phishingSens === "low" || phishingSens === "high") setPhishingSensitivity(phishingSens);
      const syncDays = await getSetting("sync_period_days");
      setSyncPeriodDays(syncDays ?? "365");

      // Load autostart state
      try {
        const { isEnabled } = await import("@tauri-apps/plugin-autostart");
        setAutostartEnabled(await isEnabled());
      } catch {
        // autostart plugin may not be available in dev
      }

      // Load AI settings
      const provider = await getSetting("ai_provider");
      if (provider === "openai" || provider === "gemini" || provider === "ollama" || provider === "copilot" || provider === "claude") setAiProvider(provider);
      const claudeCodeModelVal = await getSetting("claude_code_model");
      if (claudeCodeModelVal) setClaudeCodeModel(claudeCodeModelVal);
      const ollamaUrl = await getSetting("ollama_server_url");
      if (ollamaUrl) setOllamaServerUrl(ollamaUrl);
      const ollamaModelVal = await getSetting("ollama_model");
      if (ollamaModelVal) setOllamaModel(ollamaModelVal);
      setClaudeModel(resolveModel("claude", await getSetting("claude_model")));
      const openaiModelVal = await getSetting("openai_model");
      if (openaiModelVal) setOpenaiModel(openaiModelVal);
      setGeminiModel(resolveModel("gemini", await getSetting("gemini_model")));
      const aiKey = await getSecureSetting("claude_api_key");
      setClaudeApiKey(aiKey ?? "");
      const oaiKey = await getSecureSetting("openai_api_key");
      setOpenaiApiKey(oaiKey ?? "");
      const gemKey = await getSecureSetting("gemini_api_key");
      setGeminiApiKey(gemKey ?? "");
      const copKey = await getSecureSetting("copilot_api_key");
      setCopilotApiKey(copKey ?? "");
      const copilotModelVal = await getSetting("copilot_model");
      if (copilotModelVal) setCopilotModel(copilotModelVal);
      const aiEn = await getSetting("ai_enabled");
      setAiEnabled(aiEn !== "false");
      const aiCat = await getSetting("ai_auto_categorize");
      setAiAutoCategorize(aiCat !== "false");
      const aiSum = await getSetting("ai_auto_summarize");
      setAiAutoSummarize(aiSum !== "false");
      const aiDraft = await getSetting("ai_auto_draft_enabled");
      setAiAutoDraftEnabled(aiDraft === "true");
      setAiSmartRepliesEnabled((await getSetting("ai_smart_replies_enabled")) === "true");
      const aiStyle = await getSetting("ai_writing_style_enabled");
      setAiWritingStyleEnabled(aiStyle !== "false");

      // Load auto-archive categories
      const autoArchive = await getSetting("auto_archive_categories");
      if (autoArchive) {
        setAutoArchiveCategories(new Set(autoArchive.split(",").map((s) => s.trim()).filter(Boolean)));
      }

      // Load smart notification settings
      const smartNotif = await getSetting("smart_notifications");
      setSmartNotifications(smartNotif !== "false");
      const notifCats = await getSetting("notify_categories");
      if (notifCats) {
        setNotifyCategories(new Set(notifCats.split(",").map((s) => s.trim()).filter(Boolean)));
      }
      try {
        const { getAllVipSenders } = await import("@/services/db/notificationVips");
        const activeId = accounts.find((a) => a.isActive)?.id;
        if (activeId) {
          const vips = await getAllVipSenders(activeId);
          setVipSenders(vips.map((v) => ({ email_address: v.email_address, display_name: v.display_name })));
        }
      } catch {
        // VIP table may not exist yet
      }

      // Load cache settings
      const cacheMax = await getSetting("attachment_cache_max_mb");
      setCacheMaxMb(cacheMax ?? "500");
      try {
        const { getCacheSize } = await import("@/services/attachments/cacheManager");
        const size = await getCacheSize();
        setCacheSizeMb(Math.round(size / (1024 * 1024) * 10) / 10);
      } catch {
        // cache manager may not be available
      }
    }
    load();
  }, []);

  const handleNotificationsToggle = useCallback(async () => {
    const newVal = !notificationsEnabled;
    setNotificationsEnabled(newVal);
    await setSetting("notifications_enabled", newVal ? "true" : "false");
  }, [notificationsEnabled]);

  const handleUndoDelayChange = useCallback(async (value: string) => {
    setUndoSendDelay(value);
    await setSetting("undo_send_delay_seconds", value);
  }, []);

  const handleThemeChange = useCallback(
    (val: "light" | "dark" | "system") => {
      setTheme(val);
      setSetting("theme", val);
    },
    [setTheme],
  );

  const handleSaveApiSettings = useCallback(async () => {
    const trimmedId = clientId.trim();
    if (trimmedId) {
      await setSetting("google_client_id", trimmedId);
    }
    const trimmedSecret = clientSecret.trim();
    if (trimmedSecret) {
      await setSecureSetting("google_client_secret", trimmedSecret);
    }
    setApiSettingsSaved(true);
    setTimeout(() => setApiSettingsSaved(false), 2000);
  }, [clientId, clientSecret]);

  const handleManualSync = useCallback(async () => {
    const activeIds = accounts.filter((a) => a.isActive).map((a) => a.id);
    if (activeIds.length === 0) return;
    setIsSyncing(true);
    try {
      await triggerSync(activeIds);
    } finally {
      setIsSyncing(false);
    }
  }, [accounts]);

  const handleForceFullSync = useCallback(async () => {
    const activeIds = accounts.filter((a) => a.isActive).map((a) => a.id);
    if (activeIds.length === 0) return;
    setIsSyncing(true);
    try {
      await forceFullSync(activeIds);
    } finally {
      setIsSyncing(false);
    }
  }, [accounts]);

  const handleAutostartToggle = useCallback(async () => {
    try {
      const { enable, disable } = await import("@tauri-apps/plugin-autostart");
      if (autostartEnabled) {
        await disable();
      } else {
        await enable();
      }
      setAutostartEnabled(!autostartEnabled);
    } catch (err) {
      console.error("Failed to toggle autostart:", err);
    }
  }, [autostartEnabled]);

  const handleRemoveAccount = useCallback(
    async (accountId: string) => {
      removeClient(accountId);
      await deleteAccount(accountId);
      removeAccountFromStore(accountId);
    },
    [removeAccountFromStore],
  );

  const handleReauthorizeAccount = useCallback(
    async (accountId: string, email: string) => {
      setReauthStatus((prev) => ({ ...prev, [accountId]: "authorizing" }));
      try {
        await reauthorizeAccount(accountId, email);
        setReauthStatus((prev) => ({ ...prev, [accountId]: "done" }));
        setTimeout(() => {
          setReauthStatus((prev) => ({ ...prev, [accountId]: "idle" }));
        }, 3000);
      } catch (err) {
        console.error("Re-authorization failed:", err);
        setReauthStatus((prev) => ({ ...prev, [accountId]: "error" }));
        setTimeout(() => {
          setReauthStatus((prev) => ({ ...prev, [accountId]: "idle" }));
        }, 3000);
      }
    },
    [],
  );

  const handleResyncAccount = useCallback(
    async (accountId: string) => {
      setResyncStatus((prev) => ({ ...prev, [accountId]: "syncing" }));
      try {
        await resyncAccount(accountId);
        setResyncStatus((prev) => ({ ...prev, [accountId]: "done" }));
        setTimeout(() => {
          setResyncStatus((prev) => ({ ...prev, [accountId]: "idle" }));
        }, 3000);
      } catch (err) {
        console.error("Resync failed:", err);
        setResyncStatus((prev) => ({ ...prev, [accountId]: "error" }));
        setTimeout(() => {
          setResyncStatus((prev) => ({ ...prev, [accountId]: "idle" }));
        }, 3000);
      }
    },
    [],
  );

  const handleColorThemeChange = useCallback(
    (id: string | null) => {
      if (id) setColorTheme(id as typeof colorTheme);
    },
    [setColorTheme],
  );

  const handleTestConnection = useCallback(async () => {
    setAiTesting(true);
    setAiTestResult(null);
    try {
      const { testConnection } = await import("@/services/ai/aiService");
      const ok = await testConnection();
      setAiTestResult(ok ? "success" : "fail");
    } catch {
      setAiTestResult("fail");
    } finally {
      setAiTesting(false);
    }
  }, []);

  const handleAddVip = useCallback(async () => {
    const email = newVipEmail.trim();
    if (!email) return;
    const activeId = accounts.find((a) => a.isActive)?.id;
    if (!activeId) return;
    const { addVipSender } = await import("@/services/db/notificationVips");
    await addVipSender(activeId, email);
    setVipSenders((prev) => [...prev, { email_address: email.toLowerCase(), display_name: null }]);
    setNewVipEmail("");
  }, [newVipEmail, accounts]);

  const notifyCategoryValues = useMemo(() => [...notifyCategories], [notifyCategories]);
  const autoArchiveValues = useMemo(() => [...autoArchiveCategories], [autoArchiveCategories]);
  const mailAccounts = useMemo(() => accounts.filter((a) => a.provider !== "caldav"), [accounts]);
  const calendarAccounts = useMemo(() => accounts.filter((a) => a.provider === "caldav"), [accounts]);

  const activeTabDef = tabs.find((t) => t.id === activeTab);
  const testResultFailMessage =
    aiProvider === "claude_code" ? "Couldn't connect. Run `claude` in a terminal and sign in." : "Couldn't connect.";
  const testResult = aiTestResult && (
    <span className={cx("text-[12px]", aiTestResult === "success" ? "text-success" : "text-danger")}>
      {aiTestResult === "success" ? "Connected" : testResultFailMessage}
    </span>
  );

  return (
    <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-(--color-bg-app)">
      {/* Header */}
      <div className="flex items-center gap-2 h-12 px-3 border-b border-border-secondary shrink-0 bg-bg-primary">
        <IconButton
          label="Back to Inbox"
          icon={<ArrowLeft className="size-[18px]" />}
          variant="ghost"
          onClick={() => navigateToLabel("inbox")}
        />
        <h1 className="text-[15px] font-semibold tracking-[-0.01em] text-text-primary">Settings</h1>
      </div>

      {/* Body: sidebar nav + content */}
      <Tabs
        value={activeTab}
        onValueChange={handleTabChange}
        orientation="vertical"
        className="flex flex-row flex-1 min-h-0 gap-0"
      >
        {/* Vertical tab sidebar */}
        <TabsList
          aria-label="Settings sections"
          className="w-48 flex-col items-stretch gap-px border-r border-border-secondary! px-2! py-2! overflow-y-auto shrink-0 bg-sidebar-bg [&>[data-slot=tabs-indicator]]:hidden"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <TabsTab
                key={tab.id}
                value={tab.id}
                icon={<Icon className="size-4 shrink-0 text-text-secondary in-data-selected:text-white" />}
                className="w-full h-7! justify-start gap-2! rounded-md px-2! text-[13px]! font-normal text-text-primary! hover:bg-sidebar-hover data-selected:bg-accent! data-selected:text-white!"
              >
                {tab.label}
              </TabsTab>
            );
          })}
        </TabsList>

        {/* Scrollable content */}
        <div className="flex-1 overflow-y-auto">
          <div className="max-w-[600px] mx-auto px-8 pt-6 pb-16">
            {/* Tab title */}
            {activeTabDef && (
              <h2 className="mb-6 px-1 text-[20px] font-semibold tracking-[-0.015em] text-text-primary">
                {activeTabDef.label}
              </h2>
            )}

            <TabsPanel value="general" className="space-y-7">
              <Section title="Appearance">
                <SettingRow label="Theme">
                  <SegmentedControl
                    aria-label="Theme"
                    options={THEME_OPTIONS}
                    value={theme}
                    onValueChange={handleThemeChange}
                  />
                </SettingRow>
                <SettingRow label="Accent color">
                  <RadioGroup
                    aria-label="Accent color"
                    value={colorTheme}
                    onValueChange={handleColorThemeChange}
                    className="flex flex-row items-center gap-2"
                  >
                    {COLOR_THEMES.map((t) => {
                      const isSelected = colorTheme === t.id;
                      return (
                        <Tooltip key={t.id} content={t.name} type="label">
                          <Radio
                            value={t.id}
                            className="relative size-5 m-0 p-0 border-0 rounded-full transition-shadow duration-150"
                            style={{
                              backgroundColor: t.swatch,
                              boxShadow: isSelected
                                ? `0 0 0 2px var(--color-bg-primary), 0 0 0 3.5px ${t.swatch}`
                                : "inset 0 0 0 0.5px rgb(0 0 0 / 0.12)",
                            }}
                          >
                            {isSelected && (
                              <Check className="absolute inset-0 m-auto size-3 text-white" strokeWidth={3} />
                            )}
                          </Radio>
                        </Tooltip>
                      );
                    })}
                  </RadioGroup>
                </SettingRow>
                <SettingRow label="Text size">
                  <Select
                    aria-label="Text size"
                    options={FONT_SCALE_OPTIONS}
                    value={fontScale}
                    onValueChange={setFontScale}
                    className="w-44"
                  />
                </SettingRow>
                <ToggleRow
                  label="Reduce motion"
                  checked={reduceMotion}
                  onToggle={() => setReduceMotion(!reduceMotion)}
                />
              </Section>

              <Section title="Reading">
                <SettingRow label="Mark as read">
                  <Select
                    aria-label="Mark as read"
                    options={MARK_AS_READ_OPTIONS}
                    value={markAsReadBehavior}
                    onValueChange={setMarkAsReadBehavior}
                    className="w-44"
                  />
                </SettingRow>
                <ToggleRow
                  label="Block remote images"
                  description="Stops senders from seeing when you open their mail."
                  checked={blockRemoteImages}
                  onToggle={async () => {
                    const newVal = !blockRemoteImages;
                    setBlockRemoteImages(newVal);
                    await setSetting("block_remote_images", newVal ? "true" : "false");
                  }}
                />
                <ToggleRow
                  label="Warn about suspicious links"
                  checked={phishingDetectionEnabled}
                  onToggle={async () => {
                    const newVal = !phishingDetectionEnabled;
                    setPhishingDetectionEnabled(newVal);
                    await setSetting("phishing_detection_enabled", newVal ? "true" : "false");
                  }}
                />
                {phishingDetectionEnabled && (
                  <SettingRow label="Sensitivity">
                    <Select
                      aria-label="Sensitivity"
                      options={PHISHING_SENSITIVITY_OPTIONS}
                      value={phishingSensitivity}
                      onValueChange={async (val) => {
                        setPhishingSensitivity(val);
                        await setSetting("phishing_sensitivity", val);
                      }}
                      className="w-44"
                    />
                  </SettingRow>
                )}
              </Section>

              <Section title="Sending">
                <SettingRow label="Default reply">
                  <Select
                    aria-label="Default reply"
                    options={REPLY_MODE_OPTIONS}
                    value={defaultReplyMode}
                    onValueChange={setDefaultReplyMode}
                    className="w-44"
                  />
                </SettingRow>
                <SettingRow label="Undo send">
                  <Select
                    aria-label="Undo send"
                    options={UNDO_DELAY_OPTIONS}
                    value={undoSendDelay}
                    onValueChange={handleUndoDelayChange}
                    className="w-44"
                  />
                </SettingRow>
                <ToggleRow
                  label="Archive after replying"
                  checked={sendAndArchive}
                  onToggle={() => setSendAndArchive(!sendAndArchive)}
                />
              </Section>

              <Section title="Notifications">
                <ToggleRow
                  label="Show notifications"
                  checked={notificationsEnabled}
                  onToggle={handleNotificationsToggle}
                />
                {notificationsEnabled && (
                  <ToggleRow
                    label="Only important mail"
                    description="Notify only for the categories and VIPs below."
                    checked={smartNotifications}
                    onToggle={async () => {
                      const newVal = !smartNotifications;
                      setSmartNotifications(newVal);
                      await setSetting("smart_notifications", newVal ? "true" : "false");
                    }}
                  />
                )}
                {notificationsEnabled && smartNotifications && (
                  <div>
                    <span className="text-[13px] text-text-primary">Categories</span>
                    <ToggleGroup
                      multiple
                      aria-label="Notify for categories"
                      value={notifyCategoryValues}
                      onValueChange={async (values) => {
                        const next = new Set(values);
                        setNotifyCategories(next);
                        await setSetting("notify_categories", [...next].join(","));
                      }}
                      className="flex flex-wrap gap-1.5 mt-2"
                    >
                      {NOTIFY_CATEGORIES.map((cat) => (
                        <Toggle key={cat} value={cat} className={CHIP_TOGGLE}>
                          {cat}
                        </Toggle>
                      ))}
                    </ToggleGroup>
                  </div>
                )}
                {notificationsEnabled && smartNotifications && (
                  <div>
                    <span className="text-[13px] text-text-primary">VIP senders</span>
                    <p className="text-[11px] leading-[1.4] text-text-tertiary mt-0.5">Always notify, whatever the category.</p>
                    {vipSenders.length > 0 && (
                      <ul className="mt-2">
                        {vipSenders.map((vip) => (
                          <li key={vip.email_address} className="group flex h-7 items-center justify-between gap-3">
                            <span className="text-[12px] text-text-secondary truncate">
                              {vip.display_name ? `${vip.display_name} (${vip.email_address})` : vip.email_address}
                            </span>
                            <Button
                              variant="ghost"
                              size="xs"
                              onClick={async () => {
                                const activeId = accounts.find((a) => a.isActive)?.id;
                                if (!activeId) return;
                                const { removeVipSender } = await import("@/services/db/notificationVips");
                                await removeVipSender(activeId, vip.email_address);
                                setVipSenders((prev) => prev.filter((v) => v.email_address !== vip.email_address));
                              }}
                              className={DANGER_LINK}
                            >
                              Remove
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="flex gap-2 mt-2">
                      <TextField
                        type="email"
                        aria-label="VIP sender email"
                        value={newVipEmail}
                        onChange={(e) => setNewVipEmail(e.target.value)}
                        placeholder="Add an email address"
                        className="flex-1"
                        inputClassName="h-7 text-[12px]"
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleAddVip();
                        }}
                      />
                      <Button
                        variant="secondary"
                        onClick={handleAddVip}
                        disabled={!newVipEmail.trim()}
                        className={OUTLINE_BUTTON}
                      >
                        Add
                      </Button>
                    </div>
                  </div>
                )}
              </Section>

              <Section title="Startup">
                <ToggleRow
                  label="Open at login"
                  description="Starts minimized to the tray."
                  checked={autostartEnabled}
                  onToggle={handleAutostartToggle}
                />
              </Section>
            </TabsPanel>

            <TabsPanel value="accounts" className="space-y-7">
              <Section title="Mail Accounts">
                {mailAccounts.length === 0 ? (
                  <p className="text-[13px] text-text-tertiary">No mail accounts</p>
                ) : (
                  mailAccounts.map((account) => {
                    const providerLabel = account.provider === "imap" ? "IMAP" : "Gmail";
                    return (
                      <div key={account.id} className="flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium text-text-primary truncate">
                            {account.displayName ?? account.email}
                          </div>
                          <div className="text-[12px] text-text-tertiary truncate">
                            {account.email} · {providerLabel}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-3">
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => handleReauthorizeAccount(account.id, account.email)}
                            disabled={reauthStatus[account.id] === "authorizing"}
                            className={ACCENT_LINK}
                          >
                            {reauthStatus[account.id] === "authorizing" && "Waiting..."}
                            {reauthStatus[account.id] === "done" && "Done"}
                            {reauthStatus[account.id] === "error" && "Failed"}
                            {(!reauthStatus[account.id] || reauthStatus[account.id] === "idle") && "Sign In Again"}
                          </Button>
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => handleResyncAccount(account.id)}
                            disabled={resyncStatus[account.id] === "syncing"}
                            className={ACCENT_LINK}
                          >
                            {resyncStatus[account.id] === "syncing" && "Resyncing..."}
                            {resyncStatus[account.id] === "done" && "Done"}
                            {resyncStatus[account.id] === "error" && "Failed"}
                            {(!resyncStatus[account.id] || resyncStatus[account.id] === "idle") && "Resync"}
                          </Button>
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => handleRemoveAccount(account.id)}
                            className={DANGER_LINK}
                          >
                            Remove
                          </Button>
                        </div>
                      </div>
                    );
                  })
                )}
              </Section>

              <SendAsAliasesSection />

              {calendarAccounts.length > 0 && (
                <Section title="Calendar Accounts">
                  {calendarAccounts.map((account) => (
                    <div key={account.id} className="flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-text-primary truncate">
                          {account.displayName ?? account.email}
                        </div>
                        <div className="text-[12px] text-text-tertiary truncate">{account.email} · CalDAV</div>
                      </div>
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => handleRemoveAccount(account.id)}
                        className={DANGER_LINK}
                      >
                        Remove
                      </Button>
                    </div>
                  ))}
                </Section>
              )}

              <ImapCalDavSection />

              <Section title="Sync">
                <div className="flex min-h-7 items-center justify-between gap-4">
                  <span className="text-[13px] text-text-primary">Check for new mail</span>
                  <Button
                    variant="secondary"
                    size="md"
                    icon={<RefreshCw size={14} className={isSyncing ? "animate-spin" : ""} />}
                    onClick={handleManualSync}
                    disabled={isSyncing || accounts.length === 0}
                    className={OUTLINE_BUTTON}
                  >
                    {isSyncing ? "Syncing..." : "Sync Now"}
                  </Button>
                </div>
                <SettingRow label="Check automatically" description="Also when you return to Velo, or press ⌘R.">
                  <Select
                    aria-label="Check automatically"
                    options={SYNC_INTERVAL_OPTIONS}
                    value={syncInterval}
                    onValueChange={async (val) => {
                      setSyncInterval(val);
                      setSyncIntervalSeconds(Number(val));
                      await setSetting(SYNC_INTERVAL_SETTING, val);
                    }}
                    className="w-44"
                  />
                </SettingRow>
                <SettingRow label="Download mail from" description="Applies on the next full resync.">
                  <Select
                    aria-label="Download mail from"
                    options={SYNC_PERIOD_OPTIONS}
                    value={syncPeriodDays}
                    onValueChange={async (val) => {
                      setSyncPeriodDays(val);
                      await setSetting("sync_period_days", val);
                    }}
                    className="w-44"
                  />
                </SettingRow>
                <div className="flex min-h-7 items-center justify-between gap-4">
                  <div className="min-w-0">
                    <span className="text-[13px] text-text-primary">Full resync</span>
                    <p className="text-[11px] leading-[1.4] text-text-tertiary mt-0.5">Downloads all mail again.</p>
                  </div>
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={handleForceFullSync}
                    disabled={isSyncing || accounts.length === 0}
                    className={OUTLINE_BUTTON}
                  >
                    {isSyncing ? "Syncing..." : "Resync All"}
                  </Button>
                </div>
                <SyncOfflineRows />
              </Section>

              <Section title="Google Connections">
                <GoogleConnectionsSection />
              </Section>

              <Section title="Storage">
                <div className="flex min-h-7 items-center justify-between gap-4">
                  <div>
                    <span className="text-[13px] text-text-primary">Attachment cache</span>
                    <p className="text-[11px] leading-[1.4] text-text-tertiary mt-0.5 tabular-nums">
                      {cacheSizeMb !== null ? `${cacheSizeMb} MB used` : "Calculating..."}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={async () => {
                      setClearingCache(true);
                      try {
                        const { clearAllCache } = await import("@/services/attachments/cacheManager");
                        await clearAllCache();
                        setCacheSizeMb(0);
                      } catch (err) {
                        console.error("Failed to clear cache:", err);
                      } finally {
                        setClearingCache(false);
                      }
                    }}
                    disabled={clearingCache}
                    className={OUTLINE_BUTTON}
                  >
                    {clearingCache ? "Clearing..." : "Clear"}
                  </Button>
                </div>
                <SettingRow label="Cache limit">
                  <Select
                    aria-label="Cache limit"
                    options={CACHE_SIZE_OPTIONS}
                    value={cacheMaxMb}
                    onValueChange={async (val) => {
                      setCacheMaxMb(val);
                      await setSetting("attachment_cache_max_mb", val);
                    }}
                    className="w-44"
                  />
                </SettingRow>
              </Section>

              <Disclosure title="Advanced">
                <Section title="Google OAuth Client">
                  <TextField
                    label="Client ID"
                    size="md"
                    type="text"
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    placeholder="Google OAuth Client ID"
                  />
                  <TextField
                    label="Client Secret"
                    size="md"
                    type="password"
                    value={clientSecret}
                    onChange={(e) => setClientSecret(e.target.value)}
                    placeholder="Google OAuth Client Secret"
                  />
                  <div className="flex justify-end">
                    <Button
                      variant="primary"
                      size="md"
                      onClick={handleSaveApiSettings}
                      disabled={!clientId.trim()}
                    >
                      {apiSettingsSaved ? "Saved" : "Save"}
                    </Button>
                  </div>
                </Section>
              </Disclosure>
            </TabsPanel>

            <TabsPanel value="mail" className="space-y-7">
              <Section title="Signatures">
                <SignatureEditor />
              </Section>

              <Section title="Templates">
                <TemplateEditor />
              </Section>

              <Section title="Labels">
                <LabelEditor />
              </Section>

              <Section title="Filters" description="Applied to new mail as it arrives.">
                <FilterEditor />
              </Section>

              <Section title="Smart Labels" description="Describe the mail in plain English and AI labels it during sync.">
                <SmartLabelEditor />
              </Section>

              <Section title="Smart Folders" description="Saved searches, such as is:unread, from:, has:attachment or after:.">
                <SmartFolderEditor />
              </Section>

              <Section title="Quick Steps" description="Several actions in one click, from a thread's right-click menu.">
                <QuickStepEditor />
              </Section>

              <Section title="Contacts">
                <ContactEditor />
              </Section>

              <Section title="Subscriptions" description="Newsletters and promotional senders you can unsubscribe from.">
                <SubscriptionManager />
              </Section>

              <SidebarNavEditor />
            </TabsPanel>

            <TabsPanel value="ai" className="space-y-7">
              <Section title="Provider">
                <SettingRow label="Provider" description={AI_PROVIDER_NOTES[aiProvider]}>
                  <Select
                    aria-label="AI Provider"
                    options={AI_PROVIDER_OPTIONS}
                    value={aiProvider}
                    onValueChange={async (val) => {
                      setAiProvider(val);
                      setAiTestResult(null);
                      await setSetting("ai_provider", val);
                      const { clearProviderClients } = await import("@/services/ai/providerManager");
                      clearProviderClients();
                    }}
                    className="w-52"
                  />
                </SettingRow>

                {aiProvider === "claude_code" ? (
                  <>
                    <SettingRow label="Model">
                      <Select
                        aria-label="Model"
                        options={CLAUDE_CODE_MODEL_OPTIONS}
                        value={claudeCodeModel}
                        onValueChange={async (val) => {
                          setClaudeCodeModel(val);
                          await setSetting("claude_code_model", val);
                          const { clearProviderClients } = await import("@/services/ai/providerManager");
                          clearProviderClients();
                        }}
                        className="w-52"
                      />
                    </SettingRow>
                    <div className="flex items-center justify-end gap-3">
                      {testResult}
                      <Button
                        variant="secondary"
                        size="md"
                        onClick={handleTestConnection}
                        disabled={aiTesting}
                        className={OUTLINE_BUTTON}
                      >
                        {aiTesting ? "Testing..." : "Test Connection"}
                      </Button>
                    </div>
                  </>
                ) : aiProvider === "ollama" ? (
                  <>
                    <TextField
                      label="Server URL"
                      size="md"
                      value={ollamaServerUrl}
                      onChange={(e) => setOllamaServerUrl(e.target.value)}
                      placeholder="http://localhost:11434"
                    />
                    <TextField
                      label="Model"
                      size="md"
                      value={ollamaModel}
                      onChange={(e) => setOllamaModel(e.target.value)}
                      placeholder="llama3.2"
                    />
                    <div className="flex items-center justify-end gap-3">
                      {testResult}
                      <Button
                        variant="secondary"
                        size="md"
                        onClick={handleTestConnection}
                        disabled={!ollamaServerUrl.trim() || !ollamaModel.trim() || aiTesting}
                        className={OUTLINE_BUTTON}
                      >
                        {aiTesting ? "Testing..." : "Test Connection"}
                      </Button>
                      <Button
                        variant="primary"
                        size="md"
                        onClick={async () => {
                          await setSetting("ollama_server_url", ollamaServerUrl.trim());
                          await setSetting("ollama_model", ollamaModel.trim());
                          const { clearProviderClients } = await import("@/services/ai/providerManager");
                          clearProviderClients();
                          setAiKeySaved(true);
                          setTimeout(() => setAiKeySaved(false), 2000);
                        }}
                        disabled={!ollamaServerUrl.trim() || !ollamaModel.trim()}
                      >
                        {aiKeySaved ? "Saved" : "Save"}
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <SettingRow label="Model">
                      <Select
                        aria-label="Model"
                        options={PROVIDER_MODEL_OPTIONS[aiProvider]}
                        value={
                          aiProvider === "claude" ? claudeModel
                          : aiProvider === "openai" ? openaiModel
                          : aiProvider === "copilot" ? copilotModel
                          : geminiModel
                        }
                        onValueChange={async (val) => {
                          const modelSettingMap = {
                            claude: "claude_model",
                            openai: "openai_model",
                            gemini: "gemini_model",
                            copilot: "copilot_model",
                          } as const;
                          if (aiProvider === "claude") setClaudeModel(val);
                          else if (aiProvider === "openai") setOpenaiModel(val);
                          else if (aiProvider === "copilot") setCopilotModel(val);
                          else setGeminiModel(val);
                          await setSetting(modelSettingMap[aiProvider], val);
                          const { clearProviderClients } = await import("@/services/ai/providerManager");
                          clearProviderClients();
                        }}
                        className="w-52"
                      />
                    </SettingRow>
                    <TextField
                      label={
                        aiProvider === "claude" ? "Anthropic API key"
                        : aiProvider === "openai" ? "OpenAI API key"
                        : aiProvider === "copilot" ? "GitHub personal access token"
                        : "Google AI API key"
                      }
                      size="md"
                      type="password"
                      value={
                        aiProvider === "claude" ? claudeApiKey
                        : aiProvider === "openai" ? openaiApiKey
                        : aiProvider === "copilot" ? copilotApiKey
                        : geminiApiKey
                      }
                      onChange={(e) => {
                        if (aiProvider === "claude") setClaudeApiKey(e.target.value);
                        else if (aiProvider === "openai") setOpenaiApiKey(e.target.value);
                        else if (aiProvider === "copilot") setCopilotApiKey(e.target.value);
                        else setGeminiApiKey(e.target.value);
                      }}
                      placeholder={
                        aiProvider === "claude" ? "sk-ant-..."
                        : aiProvider === "openai" ? "sk-..."
                        : aiProvider === "copilot" ? "ghp_..."
                        : "AI..."
                      }
                    />
                    <div className="flex items-center justify-end gap-3">
                      {testResult}
                      <Button
                        variant="secondary"
                        size="md"
                        onClick={handleTestConnection}
                        disabled={
                          !(aiProvider === "claude" ? claudeApiKey.trim()
                          : aiProvider === "openai" ? openaiApiKey.trim()
                          : aiProvider === "copilot" ? copilotApiKey.trim()
                          : geminiApiKey.trim()) || aiTesting
                        }
                        className={OUTLINE_BUTTON}
                      >
                        {aiTesting ? "Testing..." : "Test Connection"}
                      </Button>
                      <Button
                        variant="primary"
                        size="md"
                        onClick={async () => {
                          const keySettingMap = {
                            claude: "claude_api_key",
                            openai: "openai_api_key",
                            gemini: "gemini_api_key",
                            copilot: "copilot_api_key",
                          } as const;
                          const keyValue =
                            aiProvider === "claude" ? claudeApiKey.trim()
                            : aiProvider === "openai" ? openaiApiKey.trim()
                            : aiProvider === "copilot" ? copilotApiKey.trim()
                            : geminiApiKey.trim();
                          if (keyValue) {
                            await setSecureSetting(keySettingMap[aiProvider], keyValue);
                            const { clearProviderClients } = await import("@/services/ai/providerManager");
                            clearProviderClients();
                          }
                          setAiKeySaved(true);
                          setTimeout(() => setAiKeySaved(false), 2000);
                        }}
                        disabled={
                          !(aiProvider === "claude" ? claudeApiKey.trim()
                          : aiProvider === "openai" ? openaiApiKey.trim()
                          : aiProvider === "copilot" ? copilotApiKey.trim()
                          : geminiApiKey.trim())
                        }
                      >
                        {aiKeySaved ? "Saved" : "Save Key"}
                      </Button>
                    </div>
                  </>
                )}
              </Section>

              <Section title="Features">
                <ToggleRow
                  label="AI features"
                  description="Turns all AI features on or off."
                  checked={aiEnabled}
                  onToggle={async () => {
                    const newVal = !aiEnabled;
                    setAiEnabled(newVal);
                    await setSetting("ai_enabled", newVal ? "true" : "false");
                  }}
                />
                <ToggleRow
                  label="Sort inbox with AI"
                  checked={aiAutoCategorize}
                  onToggle={async () => {
                    const newVal = !aiAutoCategorize;
                    setAiAutoCategorize(newVal);
                    await setSetting("ai_auto_categorize", newVal ? "true" : "false");
                  }}
                />
                <ToggleRow
                  label="Summarize threads"
                  checked={aiAutoSummarize}
                  onToggle={async () => {
                    const newVal = !aiAutoSummarize;
                    setAiAutoSummarize(newVal);
                    await setSetting("ai_auto_summarize", newVal ? "true" : "false");
                  }}
                />
                <ToggleRow
                  label="Suggested replies"
                  checked={aiSmartRepliesEnabled}
                  onToggle={async () => {
                    const newVal = !aiSmartRepliesEnabled;
                    setAiSmartRepliesEnabled(newVal);
                    await setSetting("ai_smart_replies_enabled", newVal ? "true" : "false");
                  }}
                />
                <ToggleRow
                  label="Draft replies automatically"
                  checked={aiAutoDraftEnabled}
                  onToggle={async () => {
                    const newVal = !aiAutoDraftEnabled;
                    setAiAutoDraftEnabled(newVal);
                    await setSetting("ai_auto_draft_enabled", newVal ? "true" : "false");
                  }}
                />
                <ToggleRow
                  label="Write in my style"
                  description="Learns your tone from mail you've sent."
                  checked={aiWritingStyleEnabled}
                  onToggle={async () => {
                    const newVal = !aiWritingStyleEnabled;
                    setAiWritingStyleEnabled(newVal);
                    await setSetting("ai_writing_style_enabled", newVal ? "true" : "false");
                  }}
                />
                {aiWritingStyleEnabled && (
                  <div className="flex min-h-7 items-center justify-between gap-4">
                    <span className="text-[13px] text-text-primary">Writing style</span>
                    <Button
                      variant="secondary"
                      size="md"
                      onClick={async () => {
                        setStyleAnalyzing(true);
                        setStyleAnalyzeDone(false);
                        try {
                          const activeId = accounts.find((a) => a.isActive)?.id;
                          if (activeId) {
                            const { refreshWritingStyle } = await import("@/services/ai/writingStyleService");
                            await refreshWritingStyle(activeId);
                            setStyleAnalyzeDone(true);
                            setTimeout(() => setStyleAnalyzeDone(false), 3000);
                          }
                        } catch (err) {
                          console.error("Style analysis failed:", err);
                        } finally {
                          setStyleAnalyzing(false);
                        }
                      }}
                      disabled={styleAnalyzing}
                      className={OUTLINE_BUTTON}
                    >
                      {styleAnalyzing ? "Analyzing..." : styleAnalyzeDone ? "Done" : "Relearn"}
                    </Button>
                  </div>
                )}
              </Section>

              <Section title="Triage">
                <TriageSettings />
              </Section>

              <Section
                title="Categories"
                description="Bundle collapses a category into one inbox row; Schedule delivers it at set times."
              >
                <div>
                  <span className="text-[13px] text-text-primary">Skip the inbox for</span>
                  <ToggleGroup
                    multiple
                    aria-label="Skip the inbox for"
                    value={autoArchiveValues}
                    onValueChange={async (values) => {
                      const next = new Set(values);
                      setAutoArchiveCategories(next);
                      await setSetting("auto_archive_categories", [...next].join(","));
                    }}
                    className="flex flex-wrap gap-1.5 mt-2"
                  >
                    {AUTO_ARCHIVE_CATEGORIES.map((cat) => (
                      <Toggle key={cat} value={cat} className={CHIP_TOGGLE}>
                        {cat}
                      </Toggle>
                    ))}
                  </ToggleGroup>
                </div>
                <BundleSettings />
              </Section>
            </TabsPanel>

            <TabsPanel value="about" className="space-y-7">
              <AboutTab />
              <ShortcutsSection />
            </TabsPanel>
          </div>
        </div>
      </Tabs>
    </div>
  );
}

function SendAsAliasesSection() {
  const accounts = useAccountStore((s) => s.accounts);
  const [aliases, setAliases] = useState<SendAsAlias[]>([]);

  useEffect(() => {
    const activeAccount = accounts.find((a) => a.isActive);
    if (!activeAccount) return;
    let cancelled = false;
    getAliasesForAccount(activeAccount.id).then((dbAliases) => {
      if (cancelled) return;
      setAliases(dbAliases.map(mapDbAlias));
    });
    return () => { cancelled = true; };
  }, [accounts]);

  const activeAccount = accounts.find((a) => a.isActive);

  const handleSetDefault = async (alias: SendAsAlias) => {
    if (!activeAccount) return;
    await setDefaultAlias(activeAccount.id, alias.id);
    setAliases((prev) =>
      prev.map((a) => ({
        ...a,
        isDefault: a.id === alias.id,
      })),
    );
  };

  return (
    <Section title="Send-As Aliases" description="Synced from Gmail. Pick the address new mail is sent from.">
      {aliases.length === 0 ? (
        <p className="text-[13px] text-text-tertiary">No aliases yet</p>
      ) : (
        aliases.map((alias) => {
          const status = [
            alias.isPrimary && "Primary",
            alias.isDefault && "Default",
            alias.verificationStatus !== "accepted" && alias.verificationStatus,
          ].filter(Boolean).join(" · ");
          return (
            <div key={alias.id} className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-[13px] text-text-primary truncate">
                  {alias.displayName ? `${alias.displayName} <${alias.email}>` : alias.email}
                </div>
                {status && <div className="text-[12px] text-text-tertiary">{status}</div>}
              </div>
              {!alias.isDefault && (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => handleSetDefault(alias)}
                  className={cx(ACCENT_LINK, "shrink-0")}
                >
                  Make Default
                </Button>
              )}
            </div>
          );
        })
      )}
    </Section>
  );
}

function SyncOfflineRows() {
  const [pendingCount, setPendingCount] = useState(0);
  const [failedCount, setFailedCount] = useState(0);
  const [loading, setLoading] = useState(false);

  const loadCounts = useCallback(async () => {
    const { getPendingOpsCount, getFailedOpsCount } = await import("@/services/db/pendingOperations");
    setPendingCount(await getPendingOpsCount());
    setFailedCount(await getFailedOpsCount());
  }, []);

  useEffect(() => {
    loadCounts();
  }, [loadCounts]);

  const handleRetryFailed = async () => {
    setLoading(true);
    try {
      const { retryFailedOperations } = await import("@/services/db/pendingOperations");
      await retryFailedOperations();
      await loadCounts();
    } finally {
      setLoading(false);
    }
  };

  const handleClearFailed = async () => {
    setLoading(true);
    try {
      const { clearFailedOperations } = await import("@/services/db/pendingOperations");
      await clearFailedOperations();
      await loadCounts();
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="flex min-h-7 items-center justify-between gap-4">
        <span className="text-[13px] text-text-primary">Changes waiting to sync</span>
        <span className="text-[13px] text-text-secondary tabular-nums">{pendingCount}</span>
      </div>
      <div className="flex min-h-7 items-center justify-between gap-4">
        <span className="text-[13px] text-text-primary">Changes that failed to sync</span>
        <div className="flex items-center gap-3">
          {failedCount > 0 && (
            <>
              <Button variant="ghost" size="xs" onClick={handleRetryFailed} disabled={loading} className={ACCENT_LINK}>
                Retry
              </Button>
              <Button variant="ghost" size="xs" onClick={handleClearFailed} disabled={loading} className={DANGER_LINK}>
                Clear
              </Button>
            </>
          )}
          <span className="text-[13px] text-text-secondary tabular-nums">{failedCount}</span>
        </div>
      </div>
    </>
  );
}

function openExternal(url: string) {
  import("@tauri-apps/plugin-opener")
    .then(({ openUrl }) => openUrl(url))
    .catch((err) => console.error("Failed to open link:", err));
}

const ABOUT_LINKS = [
  { label: "Website", detail: "velomail.app", url: "https://velomail.app", icon: Globe },
  { label: "GitHub", detail: "avihaymenahem/velo", url: "https://github.com/avihaymenahem/velo", icon: Github },
  { label: "Contact", detail: "info@velomail.app", url: "mailto:info@velomail.app", icon: Mail },
] as const;

function AboutTab() {
  const [appVersion, setAppVersion] = useState("");
  const [tauriVersion, setTauriVersion] = useState("");
  const [webviewVersion, setWebviewVersion] = useState("");
  const [platformLabel, setPlatformLabel] = useState("...");
  const [checkingForUpdate, setCheckingForUpdate] = useState(false);
  const [updateVersion, setUpdateVersion] = useState<string | null>(null);
  const [updateCheckDone, setUpdateCheckDone] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);

  useEffect(() => {
    async function load() {
      const { getVersion, getTauriVersion } = await import("@tauri-apps/api/app");
      setAppVersion(await getVersion());
      setTauriVersion(await getTauriVersion());

      // Extract WebView version from user agent
      const ua = navigator.userAgent;
      const edgMatch = /Edg\/(\S+)/.exec(ua);
      const chromeMatch = /Chrome\/(\S+)/.exec(ua);
      const webkitMatch = /AppleWebKit\/(\S+)/.exec(ua);
      setWebviewVersion(edgMatch?.[1] ?? chromeMatch?.[1] ?? webkitMatch?.[1] ?? "Unknown");

      // Detect platform via Tauri OS plugin (reliable native arch detection)
      const { platform, arch } = await import("@tauri-apps/plugin-os");
      const p = platform();
      const a = arch();
      const archLabel = a === "aarch64" || a === "arm" ? "ARM" : a === "x86_64" ? "x64" : a;
      if (p === "macos") {
        setPlatformLabel(a === "aarch64" ? "macOS (Apple Silicon)" : `macOS (${archLabel})`);
      } else if (p === "windows") {
        setPlatformLabel(`Windows (${archLabel})`);
      } else if (p === "linux") {
        setPlatformLabel(`Linux (${archLabel})`);
      } else {
        setPlatformLabel(`${p} (${archLabel})`);
      }

      // Check if there's already a known update
      const { getAvailableUpdate } = await import("@/services/updateManager");
      const existing = getAvailableUpdate();
      if (existing) setUpdateVersion(existing.version);
    }
    load().catch((err) => console.error("Failed to load app info:", err));
  }, []);

  const handleCheckForUpdate = async () => {
    setCheckingForUpdate(true);
    setUpdateCheckDone(false);
    setUpdateVersion(null);
    try {
      const { checkForUpdateNow } = await import("@/services/updateManager");
      const result = await checkForUpdateNow();
      if (result) {
        setUpdateVersion(result.version);
      } else {
        setUpdateCheckDone(true);
      }
    } catch (err) {
      console.error("Update check failed:", err);
      setUpdateCheckDone(true);
    } finally {
      setCheckingForUpdate(false);
    }
  };

  const handleInstallUpdate = async () => {
    setInstallingUpdate(true);
    try {
      const { installUpdate } = await import("@/services/updateManager");
      await installUpdate();
    } catch (err) {
      console.error("Update install failed:", err);
      setInstallingUpdate(false);
    }
  };

  return (
    <>
      <div className="flex items-center gap-4 px-1">
        <img src={appIcon} alt="Velo" className="size-14 rounded-[13px]" />
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-text-primary">Velo</h3>
          <p className="text-[12px] text-text-tertiary tabular-nums">
            {appVersion ? `Version ${appVersion}` : "Loading..."}
          </p>
          <p className="mt-1 text-[12px] text-text-secondary">
            A fast, open-source email client. Your mail stays on your machine.
          </p>
        </div>
      </div>

      <Section title="App Info">
        <InfoRow label="Version" value={appVersion || "..."} />
        <InfoRow label="Tauri" value={tauriVersion || "..."} />
        <InfoRow label="WebView" value={webviewVersion || "..."} />
        <InfoRow label="Platform" value={platformLabel} />
      </Section>

      <Section title="Updates">
        <div className="flex min-h-7 items-center justify-between gap-4">
          <div>
            <span className="text-[13px] text-text-primary">
              {updateVersion ? `Version ${updateVersion} is available` : updateCheckDone ? "Velo is up to date" : "Software update"}
            </span>
          </div>
          {updateVersion ? (
            <Button
              variant="primary"
              size="md"
              icon={<Download size={14} />}
              onClick={handleInstallUpdate}
              disabled={installingUpdate}
            >
              {installingUpdate ? "Updating..." : "Update & Restart"}
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="md"
              icon={<RefreshCw size={14} className={checkingForUpdate ? "animate-spin" : ""} />}
              onClick={handleCheckForUpdate}
              disabled={checkingForUpdate}
              className={OUTLINE_BUTTON}
            >
              {checkingForUpdate ? "Checking..." : "Check for Updates"}
            </Button>
          )}
        </div>
      </Section>

      <Section title="Developer Tools">
        <div className="flex min-h-7 items-center justify-between gap-4">
          <span className="text-[13px] text-text-primary">Web inspector</span>
          <Button
            variant="secondary"
            size="md"
            onClick={async () => {
              const { invoke } = await import("@tauri-apps/api/core");
              await invoke("open_devtools");
            }}
            className={OUTLINE_BUTTON}
          >
            Open DevTools
          </Button>
        </div>
      </Section>

      <Section title="License">
        <div className="flex min-h-7 items-center justify-between gap-4">
          <span className="text-[13px] text-text-primary">Apache License 2.0</span>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => openExternal("https://www.apache.org/licenses/LICENSE-2.0")}
            className={cx(ACCENT_LINK, "font-normal")}
          >
            View License
          </Button>
        </div>
        <p className="text-[11px] leading-[1.5] text-text-tertiary">
          Copyright 2025 Velo Mail. Distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND.
        </p>
      </Section>

      <Section title="Links">
        {ABOUT_LINKS.map(({ label, detail, url, icon: Icon }) => (
          <Button key={url} variant="ghost" onClick={() => openExternal(url)} className={LINK_ROW}>
            <Icon className="size-4 text-text-tertiary shrink-0" />
            <span className="flex-1 text-[13px] text-text-primary">{label}</span>
            <span className="text-[12px] text-text-tertiary">{detail}</span>
            <ExternalLink size={12} className="text-text-tertiary shrink-0" />
          </Button>
        ))}
      </Section>
    </>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-[13px] text-text-primary">{label}</span>
      <span className="text-[13px] text-text-secondary tabular-nums select-text">{value}</span>
    </div>
  );
}

function ShortcutsSection() {
  const [composeShortcut, setComposeShortcut] = useState(DEFAULT_SHORTCUT);
  const [recordingGlobal, setRecordingGlobal] = useState(false);

  useEffect(() => {
    const current = getCurrentShortcut();
    if (current) setComposeShortcut(current);
  }, []);

  const handleGlobalRecord = useCallback((e: React.KeyboardEvent) => {
    if (!recordingGlobal) return;
    e.preventDefault();
    e.stopPropagation();

    const parts: string[] = [];
    if (e.ctrlKey || e.metaKey) parts.push("CmdOrCtrl");
    if (e.altKey) parts.push("Alt");
    if (e.shiftKey) parts.push("Shift");

    const key = e.key;
    if (key !== "Control" && key !== "Meta" && key !== "Shift" && key !== "Alt") {
      parts.push(key.length === 1 ? key.toUpperCase() : key);
      const shortcut = parts.join("+");
      setComposeShortcut(shortcut);
      setRecordingGlobal(false);
      registerComposeShortcut(shortcut).catch((err) => {
        console.error("Failed to register shortcut:", err);
      });
    }
  }, [recordingGlobal]);

  return (
    <>
      <div className="px-1 pt-6">
        <h2 className="text-[17px] font-semibold tracking-[-0.01em] text-text-primary">Keyboard Shortcuts</h2>
        <p className="mt-1 text-[12px] text-text-tertiary">
          Click a shortcut, then press new keys. Esc cancels; Delete unassigns.
        </p>
      </div>

      <Section title="Global">
        <div className="flex min-h-7 items-center justify-between gap-4">
          <span className="text-[13px] text-text-primary">Compose from any app</span>
          <div className="flex items-center gap-2">
            <kbd className="text-[12px] bg-bg-tertiary px-2 py-0.5 rounded-md font-sans tabular-nums text-text-secondary">
              {composeShortcut}
            </kbd>
            <Button
              variant={recordingGlobal ? "primary" : "secondary"}
              size="xs"
              onClick={() => setRecordingGlobal(true)}
              onKeyDown={handleGlobalRecord}
              onBlur={() => setRecordingGlobal(false)}
              className={cx("px-2.5 font-normal", !recordingGlobal && "bg-bg-tertiary!")}
            >
              {recordingGlobal ? "Press keys..." : "Change"}
            </Button>
          </div>
        </div>
      </Section>

      <AppShortcutsSettings />
    </>
  );
}

/** Rebinds in-app shortcuts with TanStack Hotkeys' recorder; bindings save through ShortcutsProvider. */
function AppShortcutsSettings() {
  const appHotkeys = useAppHotkeys();
  const { customHotkeys, findConflicts, setCustomHotkey, resetCustomHotkey, resetCustomHotkeys } = useCustomHotkeys();
  const format = useFormatForDisplay();
  const [recordingId, setRecordingId] = useState<ShortcutId | null>(null);
  const [rejection, setRejection] = useState<string | null>(null);

  const recorder = useHotkeyRecorder({
    // A sequence ("g then i") can be rebound to another two-key sequence, or to one key (Enter or a pause commits).
    maxSteps: recordingId && isHotkeySequence(appHotkeys[recordingId].defaultHotkey ?? "") ? 2 : 1,
    idleTimeoutMs: 1500,
    validate: (hotkey, context) => {
      if (!recordingId) return false;
      if (recordingId === "app.send" && !firesInInputs(hotkey)) return "Send needs Cmd or Ctrl, since it works while typing";
      const [conflict] = findConflicts(recordingId, hotkey, context);
      return conflict ? `Already used by "${conflict.meta?.name ?? conflict.id}"` : true;
    },
    onReject: (r) => setRejection(r.message ?? "That key can't be a shortcut"),
    onRecord: (hotkey, context) => {
      if (recordingId) setCustomHotkey(recordingId, hotkey, context);
      setRecordingId(null);
      setRejection(null);
    },
    // Backspace/Delete with nothing recorded unbinds the shortcut.
    onClear: () => {
      if (recordingId) setCustomHotkey(recordingId, null);
      recorder.stopRecording();
      setRecordingId(null);
      setRejection(null);
    },
    onCancel: () => {
      setRecordingId(null);
      setRejection(null);
    },
  });
  const { startRecording, cancelRecording } = recorder;

  const toggleRecording = useCallback(
    (id: ShortcutId) => {
      if (recordingId === id) {
        cancelRecording();
        return;
      }
      setRecordingId(id);
      setRejection(null);
      startRecording();
    },
    [recordingId, startRecording, cancelRecording],
  );

  const stopOnBlur = useCallback(() => cancelRecording(), [cancelRecording]);
  const hasCustom = Object.keys(customHotkeys).length > 0;
  const recordedSoFar = recorder.steps.length > 0 ? `${format(recorder.steps)} …` : undefined;

  return (
    <>
      {hasCustom && (
        <div className="flex justify-end px-1">
          <Button variant="ghost" size="xs" onClick={resetCustomHotkeys} className={ACCENT_LINK}>
            Reset All Shortcuts
          </Button>
        </div>
      )}
      {SHORTCUTS_BY_GROUP.map(({ group, ids }) => (
        <Section key={group} title={group}>
            {ids.map((id) => {
              const appHotkey = appHotkeys[id];
              const isRecording = recordingId === id;
              return (
                <ShortcutRow
                  key={id}
                  id={id}
                  name={appHotkey.meta?.name ?? id}
                  label={appHotkey.hotkey ? format(appHotkey.hotkey, { sequenceSeparator: " then " }) : "Unassigned"}
                  defaultLabel={appHotkey.defaultHotkey ? format(appHotkey.defaultHotkey, { sequenceSeparator: " then " }) : "Unassigned"}
                  isCustom={id in customHotkeys}
                  isRecording={isRecording}
                  recordingLabel={isRecording ? recordedSoFar : undefined}
                  rejection={isRecording ? rejection : null}
                  onToggle={toggleRecording}
                  onReset={resetCustomHotkey}
                  onBlur={stopOnBlur}
                />
              );
            })}
        </Section>
      ))}
    </>
  );
}

const ShortcutRow = memo(function ShortcutRow({
  id,
  name,
  label,
  defaultLabel,
  isCustom,
  isRecording,
  recordingLabel,
  rejection,
  onToggle,
  onReset,
  onBlur,
}: {
  id: ShortcutId;
  name: string;
  label: string;
  defaultLabel: string;
  isCustom: boolean;
  isRecording: boolean;
  recordingLabel: string | undefined;
  rejection: string | null;
  onToggle: (id: ShortcutId) => void;
  onReset: (id: ShortcutId) => void;
  onBlur: () => void;
}) {
  return (
    <div>
      <div className="flex min-h-7 items-center justify-between">
        <span className="text-[13px] text-text-primary">{name}</span>
        <div className="flex items-center gap-2 ml-4 shrink-0">
          <Button
            variant={isRecording ? "primary" : "ghost"}
            size="xs"
            onClick={() => onToggle(id)}
            onBlur={isRecording ? onBlur : undefined}
            className={cx("px-2.5 font-mono font-normal", !isRecording && "bg-bg-tertiary!")}
          >
            {isRecording ? (recordingLabel ?? "Press key...") : label}
          </Button>
          {isCustom && (
            <IconButton
              label={`Reset to ${defaultLabel}`}
              icon={<X className="size-3" />}
              size="xs"
              onClick={() => onReset(id)}
            />
          )}
        </div>
      </div>
      {rejection && (
        <p role="alert" className="mt-1 text-xs text-danger text-right">
          {rejection}
        </p>
      )}
    </div>
  );
});

function ImapCalDavSection() {
  const accounts = useAccountStore((s) => s.accounts);
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const [account, setAccount] = useState<import("@/services/db/accounts").DbAccount | null>(null);

  useEffect(() => {
    if (!activeAccountId) return;
    import("@/services/db/accounts").then(({ getAccount }) => {
      getAccount(activeAccountId).then(setAccount);
    });
  }, [activeAccountId]);

  const activeUiAccount = accounts.find((a) => a.id === activeAccountId);
  const isImap = activeUiAccount?.provider === "imap";

  if (!isImap || !account) return null;

  return (
    <Section title="Calendar (CalDAV)">
      <CalDavSettingsInline account={account} onSaved={() => {
        // Reload account
        import("@/services/db/accounts").then(({ getAccount }) => {
          getAccount(account.id).then(setAccount);
        });
      }} />
    </Section>
  );
}

function CalDavSettingsInline({ account, onSaved }: { account: import("@/services/db/accounts").DbAccount; onSaved: () => void }) {
  const [CalDav, setCalDav] = useState<typeof import("@/components/settings/CalDavSettings").CalDavSettings | null>(null);

  useEffect(() => {
    import("@/components/settings/CalDavSettings").then((m) => setCalDav(() => m.CalDavSettings));
  }, []);

  if (!CalDav) return <div className="text-xs text-text-tertiary">Loading...</div>;

  return <CalDav account={account} onSaved={onSaved} />;
}

function SidebarNavEditor() {
  const sidebarNavConfig = useUIStore((s) => s.sidebarNavConfig);
  const setSidebarNavConfig = useUIStore((s) => s.setSidebarNavConfig);

  const items: SidebarNavItem[] = (() => {
    if (!sidebarNavConfig) return ALL_NAV_ITEMS.map((i) => ({ id: i.id, visible: true }));
    // Append any ALL_NAV_ITEMS entries missing from saved config (e.g. newly added sections)
    const savedIds = new Set(sidebarNavConfig.map((i) => i.id));
    const missing = ALL_NAV_ITEMS.filter((i) => !savedIds.has(i.id)).map((i) => ({ id: i.id, visible: true }));
    return [...sidebarNavConfig, ...missing];
  })();
  const navLookup = new Map(ALL_NAV_ITEMS.map((n) => [n.id, n]));

  const moveItem = (index: number, direction: -1 | 1) => {
    const next = [...items];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    const a = next[index];
    const b = next[target];
    if (!a || !b) return;
    next[index] = b;
    next[target] = a;
    setSidebarNavConfig(next);
  };

  const toggleItem = (index: number) => {
    const next = [...items];
    const current = next[index];
    // Inbox cannot be hidden
    if (!current || current.id === "inbox") return;
    next[index] = { ...current, visible: !current.visible };
    setSidebarNavConfig(next);
  };

  const resetToDefaults = () => {
    setSidebarNavConfig(ALL_NAV_ITEMS.map((i) => ({ id: i.id, visible: true })));
  };

  const isDefault =
    !sidebarNavConfig ||
    (items.length === ALL_NAV_ITEMS.length &&
      items.every((item, i) => item.id === ALL_NAV_ITEMS[i]?.id && item.visible));

  return (
    <Section title="Sidebar">
      <div className="space-y-1">
        {items.map((item, index) => {
          const nav = navLookup.get(item.id);
          if (!nav) return null;
          const Icon = nav.icon;
          const isInbox = item.id === "inbox";
          return (
            <div
              key={item.id}
              className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px] transition-colors ${
                item.visible ? "text-text-primary" : "text-text-tertiary"
              }`}
            >
              <IconButton
                label={`Move ${nav.label} up`}
                icon={<ChevronUp className="size-3.5" />}
                size="xs"
                onClick={() => moveItem(index, -1)}
                aria-disabled={index === 0}
                className={index === 0 ? "opacity-25 cursor-not-allowed" : undefined}
              />
              <IconButton
                label={`Move ${nav.label} down`}
                icon={<ChevronDown className="size-3.5" />}
                size="xs"
                onClick={() => moveItem(index, 1)}
                aria-disabled={index === items.length - 1}
                className={index === items.length - 1 ? "opacity-25 cursor-not-allowed" : undefined}
              />
              <Icon size={16} className="shrink-0 ml-1" />
              <span className="flex-1 truncate">{nav.label}</span>
              <Switch
                size="md"
                aria-label={isInbox ? "Inbox is always visible" : `Show ${nav.label} in sidebar`}
                checked={item.visible}
                onCheckedChange={() => toggleItem(index)}
                disabled={isInbox}
                className={isInbox ? "opacity-40 cursor-not-allowed" : undefined}
              />
            </div>
          );
        })}
      </div>
      {!isDefault && (
        <Button
          variant="ghost"
          size="xs"
          icon={<RotateCcw className="size-3" />}
          onClick={resetToDefaults}
          className={cx(ACCENT_LINK, "mt-2")}
        >
          Reset to defaults
        </Button>
      )}
    </Section>
  );
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  /** One-line footnote under the group, for settings that aren't self-explanatory. */
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h3 className="px-4 mb-1.5 text-[11px] font-semibold tracking-normal text-text-tertiary">
        {title}
      </h3>
      {/* Grouped inset list: rows split by hairlines inset to the text. */}
      <div className="rounded-xl bg-bg-primary px-4 shadow-[0_0_0_0.5px_var(--color-border-primary)] [&>*]:py-2.5 [&>*+*]:border-t [&>*+*]:border-border-secondary">
        {children}
      </div>
      {description && (
        <p className="px-4 mt-1.5 text-[11px] leading-[1.4] text-text-tertiary">{description}</p>
      )}
    </section>
  );
}

/** Quiet collapsed group for rarely-needed settings. Native <details>, so no state. */
function Disclosure({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group">
      <summary className="flex w-fit cursor-default list-none items-center gap-1 rounded-md px-4 py-1 text-[12px] font-medium text-text-secondary outline-none hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent/40 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-3 transition-transform duration-150 ease-out group-open:rotate-90" />
        {title}
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

function SettingRow({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-7 items-center justify-between gap-4">
      <div className="min-w-0">
        <span className="text-[13px] text-text-primary">{label}</span>
        {description && (
          <p className="text-[11px] leading-[1.4] text-text-tertiary mt-0.5">{description}</p>
        )}
      </div>
      {children}
    </div>
  );
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_TOGGLE =
  "w-8 h-6 p-0 text-[11px] font-medium rounded-md border-0 transition-colors bg-bg-tertiary text-text-secondary data-pressed:bg-accent data-pressed:text-white";

function BundleSettings() {
  const accounts = useAccountStore((s) => s.accounts);
  const activeAccountId = accounts.find((a) => a.isActive)?.id;
  const [rules, setRules] = useState<Record<string, { bundled: boolean; delivery: boolean; days: number[]; hour: number; minute: number }>>({});

  useEffect(() => {
    if (!activeAccountId) return;
    import("@/services/db/bundleRules").then(async ({ getBundleRules }) => {
      const dbRules = await getBundleRules(activeAccountId);
      const map: typeof rules = {};
      for (const r of dbRules) {
        let schedule = { days: [6], hour: 9, minute: 0 };
        try {
          if (r.delivery_schedule) schedule = JSON.parse(r.delivery_schedule);
        } catch { /* use defaults */ }
        map[r.category] = {
          bundled: r.is_bundled === 1,
          delivery: r.delivery_enabled === 1,
          days: schedule.days,
          hour: schedule.hour,
          minute: schedule.minute,
        };
      }
      setRules(map);
    });
  }, [activeAccountId]);

  const saveRule = async (category: string, update: Partial<typeof rules[string]>) => {
    if (!activeAccountId) return;
    const current = rules[category] ?? { bundled: false, delivery: false, days: [6], hour: 9, minute: 0 };
    const merged = { ...current, ...update };
    setRules((prev) => ({ ...prev, [category]: merged }));
    const { setBundleRule } = await import("@/services/db/bundleRules");
    await setBundleRule(
      activeAccountId,
      category,
      merged.bundled,
      merged.delivery,
      merged.delivery ? { days: merged.days, hour: merged.hour, minute: merged.minute } : null,
    );
  };

  return (
    <>
      {(["Newsletters", "Promotions", "Social", "Updates"] as const).map((cat) => {
        const rule = rules[cat];
        return (
          <div key={cat} className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-text-primary">{cat}</span>
              <div className="flex items-center gap-3">
                <Checkbox
                  label="Bundle"
                  checked={rule?.bundled ?? false}
                  onCheckedChange={(bundled) => saveRule(cat, { bundled })}
                />
                <Checkbox
                  label="Schedule"
                  checked={rule?.delivery ?? false}
                  onCheckedChange={(delivery) => saveRule(cat, { delivery })}
                />
              </div>
            </div>
            {rule?.delivery && (
              <div className="space-y-2 pt-1">
                <ToggleGroup
                  multiple
                  aria-label={`${cat} delivery days`}
                  value={rule.days.map(String)}
                  onValueChange={(values) => saveRule(cat, { days: values.map(Number).sort() })}
                  className="flex gap-1"
                >
                  {DAY_NAMES.map((name, idx) => (
                    <Toggle key={name} value={String(idx)} className={DAY_TOGGLE}>
                      {name}
                    </Toggle>
                  ))}
                </ToggleGroup>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-text-tertiary">at</span>
                  <TimeInput
                    aria-label={`${cat} delivery time`}
                    value={`${String(rule.hour).padStart(2, "0")}:${String(rule.minute).padStart(2, "0")}`}
                    onValueChange={(value) => {
                      if (!value) return;
                      const [h, m] = value.split(":").map(Number);
                      saveRule(cat, { hour: h ?? 9, minute: m ?? 0 });
                    }}
                    onKeyDown={isolatePopupKeys}
                    className="bg-bg-tertiary text-text-primary text-[12px] h-6 px-2 rounded-md border-0"
                  />
                </div>
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onToggle,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex min-h-7 items-center justify-between gap-4">
      <div className="min-w-0">
        <span className="text-[13px] text-text-primary">{label}</span>
        {description && (
          <p className="text-[11px] leading-[1.4] text-text-tertiary mt-0.5">{description}</p>
        )}
      </div>
      <Switch size="sm" aria-label={label} checked={checked} onCheckedChange={onToggle} className="ml-4" />
    </div>
  );
}
