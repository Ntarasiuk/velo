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
  PenLine,
  Bell,
  Filter,
  Users,
  UserCircle,
  Keyboard,
  Sparkles,
  Check,
  Mail,
  Info,
  ExternalLink,
  Github,
  Scale,
  Globe,
  Download,
  ChevronUp,
  ChevronDown,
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
import { Switch } from "@/components/ui/Switch";
import { Checkbox } from "@/components/ui/Checkbox";
import { Tabs, TabsList, TabsTab, TabsPanel } from "@/components/ui/Tabs";
import { Tooltip } from "@/components/ui/Tooltip";
import { cx, isolatePopupKeys } from "@/components/ui/utils";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { Toggle, ToggleGroup } from "@ui-sdk/react/toggle";
import { TimeInput } from "@ui-sdk/react/time-input";
import appIcon from "@/assets/icon.png";

type SettingsTab = "general" | "notifications" | "composing" | "mail-rules" | "people" | "accounts" | "shortcuts" | "ai" | "about";

const tabs: { id: SettingsTab; label: string; icon: LucideIcon }[] = [
  { id: "general", label: "General", icon: Settings },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "composing", label: "Composing", icon: PenLine },
  { id: "mail-rules", label: "Mail Rules", icon: Filter },
  { id: "people", label: "People", icon: Users },
  { id: "accounts", label: "Accounts", icon: UserCircle },
  { id: "shortcuts", label: "Shortcuts", icon: Keyboard },
  { id: "ai", label: "AI", icon: Sparkles },
  { id: "about", label: "About", icon: Info },
];

const THEME_OPTIONS: SelectOption<"light" | "dark" | "system">[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];
const READING_PANE_OPTIONS: SelectOption<"right" | "bottom" | "hidden">[] = [
  { value: "right", label: "Right" },
  { value: "bottom", label: "Bottom" },
  { value: "hidden", label: "Off — expand in list" },
];
const DENSITY_OPTIONS: SelectOption<"compact" | "default" | "spacious">[] = [
  { value: "compact", label: "Compact" },
  { value: "default", label: "Default" },
  { value: "spacious", label: "Spacious" },
];
const FONT_SCALE_OPTIONS: SelectOption<"small" | "default" | "large" | "xlarge">[] = [
  { value: "small", label: "Small" },
  { value: "default", label: "Default" },
  { value: "large", label: "Large" },
  { value: "xlarge", label: "Extra Large" },
];
const INBOX_VIEW_OPTIONS: SelectOption<"unified" | "split">[] = [
  { value: "unified", label: "Unified" },
  { value: "split", label: "Split (Categories)" },
];
const PHISHING_SENSITIVITY_OPTIONS: SelectOption<"low" | "default" | "high">[] = [
  { value: "low", label: "Low (fewer warnings)" },
  { value: "default", label: "Default" },
  { value: "high", label: "High (more warnings)" },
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
  { value: "365", label: "Last 1 year" },
];
const SYNC_INTERVAL_OPTIONS: SelectOption[] = [
  { value: "15", label: "Every 15 seconds" },
  { value: "30", label: "Every 30 seconds" },
  { value: "60", label: "Every minute" },
  { value: "300", label: "Every 5 minutes" },
  { value: "900", label: "Every 15 minutes" },
];
const AI_PROVIDER_OPTIONS: SelectOption<AiProvider>[] = [
  { value: "claude_code", label: "Claude subscription (Claude Code)" },
  { value: "claude", label: "Claude (Anthropic API key)" },
  { value: "openai", label: "OpenAI" },
  { value: "gemini", label: "Gemini (Google)" },
  { value: "ollama", label: "Local AI (Ollama / LMStudio)" },
  { value: "copilot", label: "GitHub Copilot" },
];
const CLAUDE_CODE_MODEL_OPTIONS: SelectOption[] = CLAUDE_CODE_MODELS.map((m) => ({ value: m.id, label: m.label }));
const PROVIDER_MODEL_OPTIONS = Object.fromEntries(
  Object.entries(PROVIDER_MODELS).map(([provider, models]) => [
    provider,
    models.map((m) => ({ value: m.id, label: m.label })),
  ]),
) as Record<keyof typeof PROVIDER_MODELS, SelectOption[]>;
const NOTIFY_CATEGORIES = ["Primary", "Updates", "Promotions", "Social", "Newsletters"] as const;

// Velo's outlined and text-link button looks. `!` is needed because Tailwind orders same-property
// utilities alphabetically, so a plain override can lose to the variant's own color.
const OUTLINE_BUTTON = "bg-bg-tertiary! text-text-primary!";
const LINK_BUTTON = "h-auto px-0! py-0! hover:bg-transparent!";
const ACCENT_LINK = cx(LINK_BUTTON, "text-accent! hover:text-accent-hover!");
const DANGER_LINK = cx(LINK_BUTTON, "text-danger! hover:text-danger/80!");
const LINK_CARD =
  "w-[calc(100%+1rem)] h-auto justify-start gap-3 -mx-2 px-2! py-1.5! rounded-md! bg-transparent! hover:bg-bg-hover! text-left font-normal";
const CHIP_TOGGLE =
  "h-6 px-2.5 py-0 text-[12px] font-medium rounded-full border-0 transition-colors bg-bg-tertiary text-text-secondary hover:text-text-primary data-pressed:bg-accent data-pressed:text-white";

export function SettingsPage() {
  const theme = useUIStore((s) => s.theme);
  const setTheme = useUIStore((s) => s.setTheme);
  const readingPanePosition = useUIStore((s) => s.readingPanePosition);
  const setReadingPanePosition = useUIStore((s) => s.setReadingPanePosition);
  const emailDensity = useUIStore((s) => s.emailDensity);
  const setEmailDensity = useUIStore((s) => s.setEmailDensity);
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
  const inboxViewMode = useUIStore((s) => s.inboxViewMode);
  const setInboxViewMode = useUIStore((s) => s.setInboxViewMode);
  const reduceMotion = useUIStore((s) => s.reduceMotion);
  const setReduceMotion = useUIStore((s) => s.setReduceMotion);
  const accounts = useAccountStore((s) => s.accounts);
  const removeAccountFromStore = useAccountStore((s) => s.removeAccount);
  const { tab } = useParams({ strict: false }) as { tab?: string };
  const activeTab = (tab && tabs.some((t) => t.id === tab) ? tab : "general") as SettingsTab;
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

  const notifyCategoryValues = useMemo(() => [...notifyCategories], [notifyCategories]);

  const activeTabDef = tabs.find((t) => t.id === activeTab);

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
          className="w-52 flex-col items-stretch gap-px border-r border-border-secondary! px-2! py-2! overflow-y-auto shrink-0 bg-sidebar-bg [&>[data-slot=tabs-indicator]]:hidden"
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
          <div className="max-w-[640px] mx-auto px-8 pt-6 pb-12">
            {/* Tab title */}
            {activeTabDef && (
              <div className="mb-5 px-1">
                <h2 className="text-[20px] font-semibold tracking-[-0.015em] text-text-primary">
                  {activeTabDef.label}
                </h2>
              </div>
            )}

            <TabsPanel value="general" className="space-y-6">
              <Section title="Appearance">
                <SettingRow label="Theme">
                  <Select
                    aria-label="Theme"
                    options={THEME_OPTIONS}
                    value={theme}
                    onValueChange={(val) => {
                      setTheme(val);
                      setSetting("theme", val);
                    }}
                    className="w-48"
                  />
                </SettingRow>
                <SettingRow label="Reading pane">
                  <Select
                    aria-label="Reading pane"
                    options={READING_PANE_OPTIONS}
                    value={readingPanePosition}
                    onValueChange={setReadingPanePosition}
                    className="w-48"
                  />
                </SettingRow>
                <SettingRow label="Email density">
                  <Select
                    aria-label="Email density"
                    options={DENSITY_OPTIONS}
                    value={emailDensity}
                    onValueChange={setEmailDensity}
                    className="w-48"
                  />
                </SettingRow>
                <SettingRow label="Font size">
                  <Select
                    aria-label="Font size"
                    options={FONT_SCALE_OPTIONS}
                    value={fontScale}
                    onValueChange={setFontScale}
                    className="w-48"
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
                          className={`relative w-7 h-7 m-0 p-0 border-0 rounded-full transition-all ${
                            isSelected
                              ? "ring-2 ring-offset-2 ring-offset-bg-primary scale-110"
                              : "hover:scale-105"
                          }`}
                          style={{
                            backgroundColor: t.swatch,
                            boxShadow: isSelected
                              ? `0 0 0 2px var(--color-bg-primary), 0 0 0 4px ${t.swatch}`
                              : undefined,
                          }}
                        >
                          {isSelected && (
                            <Check className="absolute inset-0 m-auto size-3.5 text-white drop-shadow-sm" />
                          )}
                        </Radio>
                        </Tooltip>
                      );
                    })}
                  </RadioGroup>
                </SettingRow>
                <SettingRow label="Inbox view mode">
                  <Select
                    aria-label="Inbox view mode"
                    options={INBOX_VIEW_OPTIONS}
                    value={inboxViewMode}
                    onValueChange={setInboxViewMode}
                    className="w-48"
                  />
                </SettingRow>
                <ToggleRow
                  label="Reduce motion"
                  description="Disable animated background effects (fixes flickering on some GPUs)"
                  checked={reduceMotion}
                  onToggle={() => setReduceMotion(!reduceMotion)}
                />
              </Section>

              <SidebarNavEditor />

              <Section title="Startup">
                <ToggleRow
                  label="Launch at login"
                  description="Start Velo automatically when you log in (minimized to tray)"
                  checked={autostartEnabled}
                  onToggle={handleAutostartToggle}
                />
              </Section>

              <Section title="Privacy & Security">
                <ToggleRow
                  label="Block remote images"
                  description="Hides tracking pixels and remote images until you choose to load them"
                  checked={blockRemoteImages}
                  onToggle={async () => {
                    const newVal = !blockRemoteImages;
                    setBlockRemoteImages(newVal);
                    await setSetting("block_remote_images", newVal ? "true" : "false");
                  }}
                />
                <ToggleRow
                  label="Phishing link detection"
                  description="Scan message links for phishing indicators and show warnings"
                  checked={phishingDetectionEnabled}
                  onToggle={async () => {
                    const newVal = !phishingDetectionEnabled;
                    setPhishingDetectionEnabled(newVal);
                    await setSetting("phishing_detection_enabled", newVal ? "true" : "false");
                  }}
                />
                {phishingDetectionEnabled && (
                  <SettingRow label="Detection sensitivity">
                    <Select
                      aria-label="Detection sensitivity"
                      options={PHISHING_SENSITIVITY_OPTIONS}
                      value={phishingSensitivity}
                      onValueChange={async (val) => {
                        setPhishingSensitivity(val);
                        await setSetting("phishing_sensitivity", val);
                      }}
                      className="w-48"
                    />
                  </SettingRow>
                )}
              </Section>

              <Section title="Storage">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[13px] text-text-primary">Attachment cache</span>
                    <p className="text-xs text-text-tertiary mt-0.5">
                      {cacheSizeMb !== null ? `${cacheSizeMb} MB used` : "Calculating..."}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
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
                    {clearingCache ? "Clearing..." : "Clear Cache"}
                  </Button>
                </div>
                <SettingRow label="Max cache size">
                  <Select
                    aria-label="Max cache size"
                    options={CACHE_SIZE_OPTIONS}
                    value={cacheMaxMb}
                    onValueChange={async (val) => {
                      setCacheMaxMb(val);
                      await setSetting("attachment_cache_max_mb", val);
                    }}
                    className="w-48"
                  />
                </SettingRow>
              </Section>
            </TabsPanel>

            <TabsPanel value="notifications" className="space-y-6">
              <Section title="Notifications">
                <ToggleRow
                  label="Enable notifications"
                  checked={notificationsEnabled}
                  onToggle={handleNotificationsToggle}
                />
                <ToggleRow
                  label="Smart notifications"
                  description="Only notify for selected categories and VIP senders"
                  checked={smartNotifications}
                  onToggle={async () => {
                    const newVal = !smartNotifications;
                    setSmartNotifications(newVal);
                    await setSetting("smart_notifications", newVal ? "true" : "false");
                  }}
                />
              </Section>

              {smartNotifications && (
                <>
                  <Section title="Category Filters">
                    <div>
                      <span className="text-[13px] text-text-primary">Notify for categories</span>
                      <ToggleGroup
                        multiple
                        aria-label="Notify for categories"
                        value={notifyCategoryValues}
                        onValueChange={async (values) => {
                          const next = new Set(values);
                          setNotifyCategories(next);
                          await setSetting("notify_categories", [...next].join(","));
                        }}
                        className="flex flex-wrap gap-2 mt-2"
                      >
                        {NOTIFY_CATEGORIES.map((cat) => (
                          <Toggle key={cat} value={cat} className={CHIP_TOGGLE}>
                            {cat}
                          </Toggle>
                        ))}
                      </ToggleGroup>
                    </div>
                  </Section>

                  <Section title="VIP Senders">
                    <p className="text-xs text-text-tertiary mb-2">
                      These senders always trigger notifications regardless of category
                    </p>
                    <div className="space-y-1.5">
                      {vipSenders.map((vip) => (
                        <div key={vip.email_address} className="flex items-center justify-between py-1">
                          <span className="text-xs text-text-primary truncate">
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
                            className={cx(DANGER_LINK, "ml-2")}
                          >
                            Remove
                          </Button>
                        </div>
                      ))}
                    </div>
                    <div className="flex gap-2 mt-2">
                      <TextField
                        type="email"
                        aria-label="VIP sender email"
                        value={newVipEmail}
                        onChange={(e) => setNewVipEmail(e.target.value)}
                        placeholder="email@example.com"
                        className="flex-1"
                        inputClassName="h-7 text-xs"
                        onKeyDown={async (e) => {
                          if (e.key !== "Enter" || !newVipEmail.trim()) return;
                          const activeId = accounts.find((a) => a.isActive)?.id;
                          if (!activeId) return;
                          const { addVipSender } = await import("@/services/db/notificationVips");
                          await addVipSender(activeId, newVipEmail.trim());
                          setVipSenders((prev) => [...prev, { email_address: newVipEmail.trim().toLowerCase(), display_name: null }]);
                          setNewVipEmail("");
                        }}
                      />
                      <Button
                        variant="primary"
                        onClick={async () => {
                          if (!newVipEmail.trim()) return;
                          const activeId = accounts.find((a) => a.isActive)?.id;
                          if (!activeId) return;
                          const { addVipSender } = await import("@/services/db/notificationVips");
                          await addVipSender(activeId, newVipEmail.trim());
                          setVipSenders((prev) => [...prev, { email_address: newVipEmail.trim().toLowerCase(), display_name: null }]);
                          setNewVipEmail("");
                        }}
                        disabled={!newVipEmail.trim()}
                      >
                        Add
                      </Button>
                    </div>
                  </Section>
                </>
              )}
            </TabsPanel>

            <TabsPanel value="composing" className="space-y-6">
              <Section title="Sending">
                <SettingRow label="Undo send delay">
                  <Select
                    aria-label="Undo send delay"
                    options={UNDO_DELAY_OPTIONS}
                    value={undoSendDelay}
                    onValueChange={handleUndoDelayChange}
                    className="w-48"
                  />
                </SettingRow>
                <ToggleRow
                  label="Send and archive"
                  description="Automatically archive threads after sending a reply"
                  checked={sendAndArchive}
                  onToggle={() => setSendAndArchive(!sendAndArchive)}
                />
              </Section>

              <Section title="Behavior">
                <SettingRow label="Default reply action">
                  <Select
                    aria-label="Default reply action"
                    options={REPLY_MODE_OPTIONS}
                    value={defaultReplyMode}
                    onValueChange={setDefaultReplyMode}
                    className="w-48"
                  />
                </SettingRow>
                <SettingRow label="Mark as read">
                  <Select
                    aria-label="Mark as read"
                    options={MARK_AS_READ_OPTIONS}
                    value={markAsReadBehavior}
                    onValueChange={setMarkAsReadBehavior}
                    className="w-48"
                  />
                </SettingRow>
              </Section>

              <Section title="Signatures">
                <SignatureEditor />
              </Section>

              <Section title="Templates">
                <TemplateEditor />
              </Section>
            </TabsPanel>

            <TabsPanel value="mail-rules" className="space-y-6">
              <Section title="Labels">
                <p className="text-xs text-text-tertiary mb-3">
                  Create, rename, recolor, delete, or reorder your Gmail labels.
                </p>
                <LabelEditor />
              </Section>

              <Section title="Filters">
                <p className="text-xs text-text-tertiary mb-3">
                  Filters automatically apply actions to new incoming emails during sync.
                </p>
                <FilterEditor />
              </Section>

              <Section title="Smart Labels">
                <p className="text-xs text-text-tertiary mb-3">
                  Describe what emails should get a label using plain English. AI automatically labels matching emails during sync.
                </p>
                <SmartLabelEditor />
              </Section>

              <Section title="Smart Folders">
                <p className="text-xs text-text-tertiary mb-3">
                  Smart folders are saved searches that automatically show matching emails. Use search operators like <code className="bg-bg-tertiary px-1 rounded">is:unread</code>, <code className="bg-bg-tertiary px-1 rounded">from:</code>, <code className="bg-bg-tertiary px-1 rounded">has:attachment</code>, <code className="bg-bg-tertiary px-1 rounded">after:</code>.
                </p>
                <SmartFolderEditor />
              </Section>

              <Section title="Quick Steps">
                <p className="text-xs text-text-tertiary mb-3">
                  Quick steps let you chain multiple actions together into a single click.
                  Apply them from the right-click menu on any thread.
                </p>
                <QuickStepEditor />
              </Section>
            </TabsPanel>

            <TabsPanel value="people" className="space-y-6">
              <Section title="Contacts">
                <p className="text-xs text-text-tertiary mb-3">
                  Contacts are automatically added when you send or receive emails. Edit display names or remove contacts below.
                </p>
                <ContactEditor />
              </Section>

              <Section title="Subscriptions">
                <p className="text-xs text-text-tertiary mb-3">
                  View all detected newsletter and promotional senders. Unsubscribe using RFC 8058 one-click POST, mailto, or browser fallback.
                </p>
                <SubscriptionManager />
              </Section>
            </TabsPanel>

            <TabsPanel value="accounts" className="space-y-6">
              <Section title="Mail Accounts">
                {accounts.filter((a) => a.provider !== "caldav").length === 0 ? (
                  <p className="text-[13px] text-text-tertiary">
                    No mail accounts connected
                  </p>
                ) : (
                  <div className="space-y-2">
                    {accounts.filter((a) => a.provider !== "caldav").map((account) => {
                      const providerLabel = account.provider === "imap" ? "IMAP" : "Gmail";
                      return (
                        <div
                          key={account.id}
                          className="flex items-center justify-between py-1.5"
                        >
                          <div>
                            <div className="text-[13px] font-medium text-text-primary flex items-center gap-2">
                              {account.displayName ?? account.email}
                              <span className="text-[0.6rem] font-medium px-1.5 py-0.5 rounded-full bg-bg-tertiary text-text-tertiary">
                                {providerLabel}
                              </span>
                            </div>
                            <div className="text-xs text-text-tertiary">
                              {account.email}
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            <Button
                              variant="ghost"
                              size="xs"
                              onClick={() => handleReauthorizeAccount(account.id, account.email)}
                              disabled={reauthStatus[account.id] === "authorizing"}
                              className={ACCENT_LINK}
                            >
                              {reauthStatus[account.id] === "authorizing" && "Waiting..."}
                              {reauthStatus[account.id] === "done" && "Done!"}
                              {reauthStatus[account.id] === "error" && "Failed"}
                              {(!reauthStatus[account.id] || reauthStatus[account.id] === "idle") && "Re-authorize"}
                            </Button>
                            <Button
                              variant="ghost"
                              size="xs"
                              onClick={() => handleResyncAccount(account.id)}
                              disabled={resyncStatus[account.id] === "syncing"}
                              className={ACCENT_LINK}
                            >
                              {resyncStatus[account.id] === "syncing" && "Resyncing..."}
                              {resyncStatus[account.id] === "done" && "Done!"}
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
                    })}
                  </div>
                )}
              </Section>

              {accounts.some((a) => a.provider === "caldav") && (
                <Section title="Calendar Accounts">
                  <div className="space-y-2">
                    {accounts.filter((a) => a.provider === "caldav").map((account) => (
                      <div
                        key={account.id}
                        className="flex items-center justify-between py-1.5"
                      >
                        <div>
                          <div className="text-[13px] font-medium text-text-primary flex items-center gap-2">
                            {account.displayName ?? account.email}
                            <span className="text-[0.6rem] font-medium px-1.5 py-0.5 rounded-full bg-accent/10 text-accent">
                              CalDAV
                            </span>
                          </div>
                          <div className="text-xs text-text-tertiary">
                            {account.email}
                          </div>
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
                  </div>
                </Section>
              )}

              <SendAsAliasesSection />

              <ImapCalDavSection />

              <Section title="Google API">
                <div className="space-y-3">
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
                  <Button
                    variant="primary"
                    size="md"
                    onClick={handleSaveApiSettings}
                    disabled={!clientId.trim()}
                  >
                    {apiSettingsSaved ? "Saved!" : "Save"}
                  </Button>
                </div>
              </Section>

              <Section title="Google Connections">
                <GoogleConnectionsSection />
              </Section>

              <Section title="Sync">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] text-text-primary">
                    Check for new mail
                  </span>
                  <Button
                    variant="primary"
                    size="md"
                    icon={<RefreshCw size={14} className={isSyncing ? "animate-spin" : ""} />}
                    onClick={handleManualSync}
                    disabled={isSyncing || accounts.length === 0}
                  >
                    {isSyncing ? "Syncing..." : "Sync now"}
                  </Button>
                </div>
                <SettingRow label="Check automatically">
                  <Select
                    aria-label="Check automatically"
                    options={SYNC_INTERVAL_OPTIONS}
                    value={syncInterval}
                    onValueChange={async (val) => {
                      setSyncInterval(val);
                      setSyncIntervalSeconds(Number(val));
                      await setSetting(SYNC_INTERVAL_SETTING, val);
                    }}
                    className="w-48"
                  />
                </SettingRow>
                <p className="text-xs text-text-tertiary">
                  Also checks when you return to the window, or press ⌘R.
                </p>
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[13px] text-text-primary">
                      Full resync
                    </span>
                    <p className="text-xs text-text-tertiary mt-0.5">
                      Re-download all emails from scratch
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="md"
                    icon={<RefreshCw size={14} className={isSyncing ? "animate-spin" : ""} />}
                    onClick={handleForceFullSync}
                    disabled={isSyncing || accounts.length === 0}
                    className={OUTLINE_BUTTON}
                  >
                    {isSyncing ? "Syncing..." : "Full resync"}
                  </Button>
                </div>
              </Section>

              <Section title="Sync Period">
                <SettingRow label="Sync emails from">
                  <Select
                    aria-label="Sync emails from"
                    options={SYNC_PERIOD_OPTIONS}
                    value={syncPeriodDays}
                    onValueChange={async (val) => {
                      setSyncPeriodDays(val);
                      await setSetting("sync_period_days", val);
                    }}
                    className="w-48"
                  />
                </SettingRow>
                <p className="text-xs text-text-tertiary">
                  Changes apply on the next full resync.
                </p>
              </Section>

              <SyncOfflineSection />
            </TabsPanel>

            <TabsPanel value="ai" className="space-y-6">
              <Section title="Provider">
                <p className="text-xs text-text-tertiary mb-3">
                  Choose which AI provider to use for summarization, compose assistance, and smart categorization.
                </p>
                <SettingRow label="AI Provider">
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
                    className="w-48"
                  />
                </SettingRow>
                <p className="text-xs text-text-tertiary">
                  {aiProvider === "claude" && `Uses ${PROVIDER_MODELS.claude.find((m) => m.id === claudeModel)?.label ?? claudeModel}.`}
                  {aiProvider === "openai" && `Uses ${PROVIDER_MODELS.openai.find((m) => m.id === openaiModel)?.label ?? openaiModel}.`}
                  {aiProvider === "gemini" && `Uses ${PROVIDER_MODELS.gemini.find((m) => m.id === geminiModel)?.label ?? geminiModel}.`}
                  {aiProvider === "claude_code" && "Uses your Claude subscription through the Claude Code CLI installed on this Mac. No API key required."}
                  {aiProvider === "ollama" && "Connect to a local Ollama or LMStudio server. No API key required."}
                  {aiProvider === "copilot" && `Uses ${PROVIDER_MODELS.copilot.find((m) => m.id === copilotModel)?.label ?? copilotModel}. Requires a GitHub PAT with models:read permission.`}
                </p>
              </Section>

              {aiProvider === "claude_code" ? (
                <Section title="Claude Code">
                  <div className="space-y-3">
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
                        className="w-48"
                      />
                    </SettingRow>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="secondary"
                        size="md"
                        onClick={async () => {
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
                        }}
                        disabled={aiTesting}
                        className={OUTLINE_BUTTON}
                      >
                        {aiTesting ? "Testing..." : "Test Connection"}
                      </Button>
                      {aiTestResult === "success" && (
                        <span className="text-xs text-success">Connected!</span>
                      )}
                      {aiTestResult === "fail" && (
                        <span className="text-xs text-danger">Connection failed. Run `claude` in a terminal and sign in.</span>
                      )}
                    </div>
                  </div>
                </Section>
              ) : aiProvider === "ollama" ? (
                <Section title="Local Server">
                  <div className="space-y-3">
                    <TextField
                      label="Server URL"
                      size="md"
                      value={ollamaServerUrl}
                      onChange={(e) => setOllamaServerUrl(e.target.value)}
                      placeholder="http://localhost:11434"
                    />
                    <TextField
                      label="Model Name"
                      size="md"
                      value={ollamaModel}
                      onChange={(e) => setOllamaModel(e.target.value)}
                      placeholder="llama3.2"
                    />
                    <div className="flex items-center gap-2">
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
                        {aiKeySaved ? "Saved!" : "Save"}
                      </Button>
                      <Button
                        variant="secondary"
                        size="md"
                        onClick={async () => {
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
                        }}
                        disabled={!ollamaServerUrl.trim() || !ollamaModel.trim() || aiTesting}
                        className={OUTLINE_BUTTON}
                      >
                        {aiTesting ? "Testing..." : "Test Connection"}
                      </Button>
                      {aiTestResult === "success" && (
                        <span className="text-xs text-success">Connected!</span>
                      )}
                      {aiTestResult === "fail" && (
                        <span className="text-xs text-danger">Connection failed</span>
                      )}
                    </div>
                  </div>
                </Section>
              ) : (
                <Section title="API Key">
                  <div className="space-y-3">
                    <TextField
                      label={
                        aiProvider === "claude" ? "Anthropic API Key"
                        : aiProvider === "openai" ? "OpenAI API Key"
                        : aiProvider === "copilot" ? "GitHub Personal Access Token"
                        : "Google AI API Key"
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
                        className="w-48"
                      />
                    </SettingRow>
                    <div className="flex items-center gap-2">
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
                        {aiKeySaved ? "Saved!" : "Save Key"}
                      </Button>
                      <Button
                        variant="secondary"
                        size="md"
                        onClick={async () => {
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
                        }}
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
                      {aiTestResult === "success" && (
                        <span className="text-xs text-success">Connected!</span>
                      )}
                      {aiTestResult === "fail" && (
                        <span className="text-xs text-danger">Connection failed</span>
                      )}
                    </div>
                  </div>
                </Section>
              )}

              <Section title="Features">
                <ToggleRow
                  label="Enable AI features"
                  description="Master toggle for all AI functionality"
                  checked={aiEnabled}
                  onToggle={async () => {
                    const newVal = !aiEnabled;
                    setAiEnabled(newVal);
                    await setSetting("ai_enabled", newVal ? "true" : "false");
                  }}
                />
                <ToggleRow
                  label="Auto-categorize inbox"
                  description="Use AI to refine rule-based categorization"
                  checked={aiAutoCategorize}
                  onToggle={async () => {
                    const newVal = !aiAutoCategorize;
                    setAiAutoCategorize(newVal);
                    await setSetting("ai_auto_categorize", newVal ? "true" : "false");
                  }}
                />
                <ToggleRow
                  label="Auto-summarize threads"
                  description="Show AI summaries on multi-message threads"
                  checked={aiAutoSummarize}
                  onToggle={async () => {
                    const newVal = !aiAutoSummarize;
                    setAiAutoSummarize(newVal);
                    await setSetting("ai_auto_summarize", newVal ? "true" : "false");
                  }}
                />
              </Section>

              <Section title="Triage">
                <TriageSettings />
              </Section>

              <Section title="Auto-Draft Replies">
                <ToggleRow
                  label="Suggested replies"
                  description="Show AI-written quick replies under a thread"
                  checked={aiSmartRepliesEnabled}
                  onToggle={async () => {
                    const newVal = !aiSmartRepliesEnabled;
                    setAiSmartRepliesEnabled(newVal);
                    await setSetting("ai_smart_replies_enabled", newVal ? "true" : "false");
                  }}
                />
                <ToggleRow
                  label="Auto-draft replies"
                  description="Pre-populate the reply editor with an AI-generated draft"
                  checked={aiAutoDraftEnabled}
                  onToggle={async () => {
                    const newVal = !aiAutoDraftEnabled;
                    setAiAutoDraftEnabled(newVal);
                    await setSetting("ai_auto_draft_enabled", newVal ? "true" : "false");
                  }}
                />
                <ToggleRow
                  label="Learn writing style"
                  description="Analyze your sent emails to match your tone and voice"
                  checked={aiWritingStyleEnabled}
                  onToggle={async () => {
                    const newVal = !aiWritingStyleEnabled;
                    setAiWritingStyleEnabled(newVal);
                    await setSetting("ai_writing_style_enabled", newVal ? "true" : "false");
                  }}
                />
                {aiWritingStyleEnabled && (
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-[13px] text-text-primary">Writing style profile</span>
                      <p className="text-xs text-text-tertiary mt-0.5">
                        Reanalyze your writing style from recent sent emails
                      </p>
                    </div>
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
                      {styleAnalyzing ? "Analyzing..." : styleAnalyzeDone ? "Done!" : "Reanalyze"}
                    </Button>
                  </div>
                )}
              </Section>

              <Section title="Categories">
                <p className="text-xs text-text-tertiary mb-1">
                  Incoming emails are automatically sorted using rule-based heuristics (Gmail labels, sender domain, headers). When AI is enabled, it refines results for better accuracy.
                </p>
                <p className="text-xs text-text-tertiary mb-3">
                  Enable auto-archive to skip the inbox for specific categories.
                </p>
                {(["Updates", "Promotions", "Social", "Newsletters"] as const).map((cat) => (
                  <ToggleRow
                    key={cat}
                    label={`Auto-archive ${cat}`}
                    description={`Skip inbox for ${cat.toLowerCase()} emails`}
                    checked={autoArchiveCategories.has(cat)}
                    onToggle={async () => {
                      const next = new Set(autoArchiveCategories);
                      if (next.has(cat)) next.delete(cat);
                      else next.add(cat);
                      setAutoArchiveCategories(next);
                      await setSetting("auto_archive_categories", [...next].join(","));
                    }}
                  />
                ))}
              </Section>

              <Section title="Bundling & Delivery Schedules">
                <p className="text-xs text-text-tertiary mb-3">
                  Collapse categories into a single row in the inbox. Optionally set a delivery schedule to batch emails.
                </p>
                <BundleSettings />
              </Section>
            </TabsPanel>

            <TabsPanel value="about" className="space-y-6">
              <DeveloperTab />
              <AboutTab />
            </TabsPanel>

            <TabsPanel value="shortcuts" className="space-y-6">
              <ShortcutsTab />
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
    <Section title="Send-As Aliases">
      <p className="text-xs text-text-tertiary mb-3">
        These aliases are synced from your Gmail settings. You can select which alias to use as the default sender.
      </p>
      {aliases.length === 0 ? (
        <p className="text-[13px] text-text-tertiary">
          No aliases found. Aliases are fetched from Gmail on startup.
        </p>
      ) : (
        <div className="space-y-2">
          {aliases.map((alias) => (
            <div
              key={alias.id}
              className="flex items-center justify-between py-1.5"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Mail size={15} className="text-text-tertiary shrink-0" />
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-text-primary truncate">
                    {alias.displayName ? `${alias.displayName} <${alias.email}>` : alias.email}
                  </div>
                  <div className="flex items-center gap-2 mt-0.5">
                    {alias.isPrimary && (
                      <span className="text-[0.625rem] bg-accent/15 text-accent px-1.5 py-0.5 rounded-full">
                        Primary
                      </span>
                    )}
                    {alias.isDefault && (
                      <span className="text-[0.625rem] bg-success/15 text-success px-1.5 py-0.5 rounded-full">
                        Default
                      </span>
                    )}
                    {alias.verificationStatus !== "accepted" && (
                      <span className="text-[0.625rem] bg-warning/15 text-warning px-1.5 py-0.5 rounded-full">
                        {alias.verificationStatus}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              {!alias.isDefault && (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => handleSetDefault(alias)}
                  className={cx(ACCENT_LINK, "ml-3")}
                >
                  Set as default
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

function SyncOfflineSection() {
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
    <Section title="Sync & Offline">
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <span className="text-[13px] text-text-primary">Pending operations</span>
            <p className="text-xs text-text-tertiary mt-0.5">
              Changes waiting to sync to the server
            </p>
          </div>
          <span className="text-[13px] font-mono text-text-primary">{pendingCount}</span>
        </div>

        <div className="flex items-center justify-between">
          <div>
            <span className="text-[13px] text-text-primary">Failed operations</span>
            <p className="text-xs text-text-tertiary mt-0.5">
              Changes that could not be synced after multiple retries
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-mono text-text-primary">{failedCount}</span>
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
          </div>
        </div>
      </div>
    </Section>
  );
}

function DeveloperTab() {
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
    load();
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
      <Section title="App Info">
        <InfoRow label="App version" value={appVersion || "..."} />
        <InfoRow label="Tauri version" value={tauriVersion || "..."} />
        <InfoRow label="WebView version" value={webviewVersion || "..."} />
        <InfoRow label="Platform" value={platformLabel} />
      </Section>

      <Section title="Updates">
        <div className="flex items-center justify-between">
          <div>
            <span className="text-[13px] text-text-primary">Software updates</span>
            {updateVersion && (
              <p className="text-xs text-accent mt-0.5">
                v{updateVersion} available
              </p>
            )}
            {updateCheckDone && !updateVersion && (
              <p className="text-xs text-success mt-0.5">Up to date</p>
            )}
          </div>
          <div className="flex items-center gap-2">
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
        </div>
      </Section>

      <Section title="Developer Tools">
        <div className="flex items-center justify-between">
          <div>
            <span className="text-[13px] text-text-primary">Open DevTools</span>
            <p className="text-xs text-text-tertiary mt-0.5">
              Open the WebView developer tools inspector
            </p>
          </div>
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
    </>
  );
}

function AboutTab() {
  const [appVersion, setAppVersion] = useState("");

  useEffect(() => {
    import("@tauri-apps/api/app").then(({ getVersion }) =>
      getVersion().then(setAppVersion),
    );
  }, []);

  const openExternal = async (url: string) => {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  };

  return (
    <>
      <Section title="Velo Mail">
        <div className="flex items-center gap-3 mb-2">
          <img src={appIcon} alt="Velo" className="w-12 h-12 rounded-xl" />
          <div>
            <h3 className="text-base font-semibold text-text-primary">Velo</h3>
            <p className="text-[13px] text-text-tertiary">
              {appVersion ? `Version ${appVersion}` : "Loading..."}
            </p>
          </div>
        </div>
        <p className="text-[13px] text-text-primary leading-relaxed">
          A fast, open-source desktop email client built with privacy in mind. Your emails stay on your machine — no cloud, no tracking.
        </p>
      </Section>

      <Section title="Links">
        <div className="space-y-1">
          <Button
            variant="ghost"
            onClick={() => openExternal("https://velomail.app")}
            className={LINK_CARD}
          >
            <Globe className="size-4 text-text-tertiary shrink-0" />
            <div className="min-w-0 flex-1">
              <span className="text-[13px] text-text-primary">Website</span>
              <p className="text-xs text-text-tertiary">velomail.app</p>
            </div>
            <ExternalLink size={14} className="text-text-tertiary shrink-0" />
          </Button>

          <Button
            variant="ghost"
            onClick={() => openExternal("https://github.com/avihaymenahem/velo")}
            className={LINK_CARD}
          >
            <Github className="size-4 text-text-tertiary shrink-0" />
            <div className="min-w-0 flex-1">
              <span className="text-[13px] text-text-primary">GitHub Repository</span>
              <p className="text-xs text-text-tertiary">avihaymenahem/velo</p>
            </div>
            <ExternalLink size={14} className="text-text-tertiary shrink-0" />
          </Button>

          <Button
            variant="ghost"
            onClick={() => openExternal("mailto:info@velomail.app")}
            className={LINK_CARD}
          >
            <Mail className="size-4 text-text-tertiary shrink-0" />
            <div className="min-w-0 flex-1">
              <span className="text-[13px] text-text-primary">Contact</span>
              <p className="text-xs text-text-tertiary">info@velomail.app</p>
            </div>
            <ExternalLink size={14} className="text-text-tertiary shrink-0" />
          </Button>
        </div>
      </Section>

      <Section title="License">
        <div>
          <div className="flex items-center gap-2 mb-2">
            <Scale size={15} className="text-text-tertiary" />
            <span className="text-[13px] font-medium text-text-primary">Apache License 2.0</span>
          </div>
          <p className="text-xs text-text-secondary leading-relaxed mb-3">
            Licensed under the Apache License, Version 2.0. You may obtain a copy of the License at{" "}
            <Button
              variant="ghost"
              size="xs"
              onClick={() => openExternal("https://www.apache.org/licenses/LICENSE-2.0")}
              className={cx(ACCENT_LINK, "font-normal")}
            >
              apache.org/licenses/LICENSE-2.0
            </Button>
          </p>
          <p className="text-xs text-text-tertiary leading-relaxed">
            Copyright 2025 Velo Mail. You may use, distribute, and modify this software under the terms of the Apache 2.0 license. This software is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND.
          </p>
        </div>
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

function ShortcutsTab() {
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
      <Section title="Global Shortcut">
        <div className="flex items-center justify-between">
          <div>
            <span className="text-[13px] text-text-primary">Quick compose</span>
            <p className="text-xs text-text-tertiary mt-0.5">
              Open compose window from any app
            </p>
          </div>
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
      <div className="flex items-center justify-between mb-4">
        <p className="text-[13px] text-text-tertiary">
          Click a shortcut to rebind it, then press the new keys. Escape cancels; Backspace unassigns.
        </p>
        {hasCustom && (
          <Button variant="ghost" size="xs" onClick={resetCustomHotkeys} className={cx(ACCENT_LINK, "ml-4")}>
            Reset all
          </Button>
        )}
      </div>
      {SHORTCUTS_BY_GROUP.map(({ group, ids }) => (
        <Section key={group} title={group}>
          <div className="space-y-1">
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
          </div>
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
    <div className="py-2 px-1">
      <div className="flex items-center justify-between">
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
  children,
}: {
  title: string;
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
    </section>
  );
}

function SettingRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-7 items-center justify-between gap-4">
      <span className="text-[13px] text-text-primary">{label}</span>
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
    <div className="space-y-4">
      {(["Newsletters", "Promotions", "Social", "Updates"] as const).map((cat) => {
        const rule = rules[cat];
        return (
          <div key={cat} className="py-2 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-medium text-text-primary">{cat}</span>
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
    </div>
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
