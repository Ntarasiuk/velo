import { useState, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  XCircle,
  Loader2,
  Server,
  Mail,
  Send,
  ShieldCheck,
  KeyRound,
} from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { Select } from "@/components/ui/Select";
import { Checkbox } from "@/components/ui/Checkbox";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { insertImapAccount, insertOAuthImapAccount } from "@/services/db/accounts";
import { useAccountStore } from "@/stores/accountStore";
import {
  discoverSettings,
  getDefaultImapPort,
  getDefaultSmtpPort,
  type SecurityType,
} from "@/services/imap/autoDiscovery";
import { getOAuthProvider } from "@/services/oauth/providers";
import { startProviderOAuthFlow } from "@/services/oauth/oauthFlow";

interface AddImapAccountProps {
  onClose: () => void;
  onSuccess: () => void;
  onBack: () => void;
}

type Step = "basic" | "imap" | "smtp" | "test";
type AuthMode = "password" | "oauth2";

interface FormState {
  email: string;
  displayName: string;
  imapUsername: string;
  imapHost: string;
  imapPort: number;
  imapSecurity: SecurityType;
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: SecurityType;
  password: string;
  smtpPassword: string;
  samePassword: boolean;
  acceptInvalidCerts: boolean;
  // OAuth2 fields
  authMode: AuthMode;
  oauthProvider: string | null;
  oauthClientId: string;
  oauthClientSecret: string;
  oauthAccessToken: string | null;
  oauthRefreshToken: string | null;
  oauthExpiresAt: number | null;
  oauthEmail: string | null;
}

const initialFormState: FormState = {
  email: "",
  displayName: "",
  imapUsername: "",
  imapHost: "",
  imapPort: 993,
  imapSecurity: "ssl",
  smtpHost: "",
  smtpPort: 465,
  smtpSecurity: "ssl",
  password: "",
  smtpPassword: "",
  samePassword: true,
  acceptInvalidCerts: false,
  authMode: "password",
  oauthProvider: null,
  oauthClientId: "",
  oauthClientSecret: "",
  oauthAccessToken: null,
  oauthRefreshToken: null,
  oauthExpiresAt: null,
  oauthEmail: null,
};

const steps: Step[] = ["basic", "imap", "smtp", "test"];

const stepLabels: Record<Step, string> = {
  basic: "Account",
  imap: "Incoming",
  smtp: "Outgoing",
  test: "Verify",
};

const stepIcons: Record<Step, React.ReactNode> = {
  basic: <Mail className="w-4 h-4" />,
  imap: <Server className="w-4 h-4" />,
  smtp: <Send className="w-4 h-4" />,
  test: <ShieldCheck className="w-4 h-4" />,
};

interface TestStatus {
  state: "idle" | "testing" | "success" | "error";
  message?: string;
}

const labelClass = "block text-xs font-medium text-text-secondary mb-1";

const SECURITY_OPTIONS: { value: SecurityType; label: string }[] = [
  { value: "ssl", label: "SSL/TLS" },
  { value: "starttls", label: "STARTTLS" },
  { value: "none", label: "None" },
];

const PASSWORD_OPTION = {
  value: "password" as const,
  label: (
    <>
      <KeyRound />
      Password
    </>
  ),
};

const OAUTH_OPTION = {
  value: "oauth2" as const,
  label: (
    <>
      <ShieldCheck />
      OAuth2
    </>
  ),
};

const AUTH_OPTIONS_ALL = [PASSWORD_OPTION, OAUTH_OPTION];
const AUTH_OPTIONS_OAUTH_ONLY = [OAUTH_OPTION];

/** Map UI security value ("ssl") to Rust config value ("tls") */
function mapSecurity(security: string): string {
  if (security === "ssl") return "tls";
  return security;
}

export function AddImapAccount({
  onClose,
  onSuccess,
  onBack,
}: AddImapAccountProps) {
  const [currentStep, setCurrentStep] = useState<Step>("basic");
  const [form, setForm] = useState<FormState>(initialFormState);
  const [imapTest, setImapTest] = useState<TestStatus>({ state: "idle" });
  const [smtpTest, setSmtpTest] = useState<TestStatus>({ state: "idle" });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [discoveryApplied, setDiscoveryApplied] = useState(false);
  const [oauthConnecting, setOauthConnecting] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [detectedAuthMethods, setDetectedAuthMethods] = useState<AuthMode[]>(["password"]);
  const [detectedOAuthProviderId, setDetectedOAuthProviderId] = useState<string | null>(null);

  const addAccount = useAccountStore((s) => s.addAccount);

  const currentStepIndex = steps.indexOf(currentStep);

  const updateForm = useCallback(
    <K extends keyof FormState>(key: K, value: FormState[K]) => {
      setForm((prev) => ({ ...prev, [key]: value }));
    },
    [],
  );

  const handleEmailBlur = useCallback(() => {
    if (discoveryApplied) return;
    const result = discoverSettings(form.email);
    if (result && !form.imapHost && !form.smtpHost) {
      setForm((prev) => ({
        ...prev,
        imapHost: result.settings.imapHost,
        imapPort: result.settings.imapPort,
        imapSecurity: result.settings.imapSecurity,
        smtpHost: result.settings.smtpHost,
        smtpPort: result.settings.smtpPort,
        smtpSecurity: result.settings.smtpSecurity,
        acceptInvalidCerts: result.acceptInvalidCerts ?? false,
        // Auto-select OAuth2 if it's the only option (e.g. Outlook)
        authMode: result.authMethods[0] === "oauth2" ? "oauth2" : prev.authMode,
        oauthProvider: result.oauthProviderId ?? null,
      }));
      setDetectedAuthMethods(result.authMethods);
      setDetectedOAuthProviderId(result.oauthProviderId ?? null);
      setDiscoveryApplied(true);
    }
  }, [form.email, form.imapHost, form.smtpHost, discoveryApplied]);

  const handleImapSecurityChange = useCallback(
    (security: SecurityType) => {
      setForm((prev) => ({
        ...prev,
        imapSecurity: security,
        imapPort: getDefaultImapPort(security),
      }));
    },
    [],
  );

  const handleSmtpSecurityChange = useCallback(
    (security: SecurityType) => {
      setForm((prev) => ({
        ...prev,
        smtpSecurity: security,
        smtpPort: getDefaultSmtpPort(security),
      }));
    },
    [],
  );

  const isOAuth = form.authMode === "oauth2";
  const hasOAuthTokens = !!(form.oauthAccessToken && form.oauthRefreshToken);

  const canAdvanceFromBasic =
    form.email.trim().includes("@") &&
    (isOAuth ? hasOAuthTokens : form.password.trim().length > 0);
  const canAdvanceFromImap = form.imapHost.trim().length > 0 && form.imapPort > 0;
  const canAdvanceFromSmtp = form.smtpHost.trim().length > 0 && form.smtpPort > 0;
  const bothTestsPassed = imapTest.state === "success" && smtpTest.state === "success";

  const goNext = useCallback(() => {
    const idx = steps.indexOf(currentStep);
    if (idx < steps.length - 1) {
      setCurrentStep(steps[idx + 1]!);
    }
  }, [currentStep]);

  const goPrev = useCallback(() => {
    const idx = steps.indexOf(currentStep);
    if (idx > 0) {
      setCurrentStep(steps[idx - 1]!);
    } else {
      onBack();
    }
  }, [currentStep, onBack]);

  const canGoNext = (): boolean => {
    switch (currentStep) {
      case "basic":
        return canAdvanceFromBasic;
      case "imap":
        return canAdvanceFromImap;
      case "smtp":
        return canAdvanceFromSmtp;
      case "test":
        return false;
      default:
        return false;
    }
  };

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && currentStep !== "test" && canGoNext()) {
        e.preventDefault();
        goNext();
      }
    },
    [currentStep, goNext, canGoNext],
  );

  const handleOAuthConnect = async (providerId: string) => {
    const provider = getOAuthProvider(providerId);
    if (!provider) {
      setOauthError(`Unknown provider: ${providerId}`);
      return;
    }

    if (!form.oauthClientId.trim()) {
      setOauthError("Please enter a Client ID first.");
      return;
    }

    setOauthConnecting(true);
    setOauthError(null);

    try {
      const { tokens, userInfo } = await startProviderOAuthFlow(
        provider,
        form.oauthClientId.trim(),
        form.oauthClientSecret.trim() || undefined,
      );

      const expiresAt = Math.floor(Date.now() / 1000) + tokens.expires_in;

      setForm((prev) => ({
        ...prev,
        oauthAccessToken: tokens.access_token,
        oauthRefreshToken: tokens.refresh_token ?? null,
        oauthExpiresAt: expiresAt,
        oauthEmail: userInfo.email,
        email: userInfo.email || prev.email,
        displayName: userInfo.name || prev.displayName,
        oauthProvider: providerId,
      }));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setOauthError(message);
    } finally {
      setOauthConnecting(false);
    }
  };

  const testImapConnection = async () => {
    setImapTest({ state: "testing" });
    try {
      const result = await invoke<string>(
        "imap_test_connection",
        {
          config: {
            host: form.imapHost,
            port: form.imapPort,
            security: mapSecurity(form.imapSecurity),
            username: form.imapUsername || (isOAuth ? (form.oauthEmail ?? form.email) : form.email),
            password: isOAuth ? (form.oauthAccessToken ?? "") : form.password,
            auth_method: isOAuth ? "oauth2" : "password",
            accept_invalid_certs: form.acceptInvalidCerts,
          },
        },
      );
      setImapTest({ state: "success", message: result });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setImapTest({ state: "error", message });
    }
  };

  const testSmtpConnection = async () => {
    setSmtpTest({ state: "testing" });
    try {
      const smtpPassword = isOAuth
        ? (form.oauthAccessToken ?? "")
        : form.samePassword
          ? form.password
          : form.smtpPassword;
      const result = await invoke<{ success: boolean; message: string }>(
        "smtp_test_connection",
        {
          config: {
            host: form.smtpHost,
            port: form.smtpPort,
            security: mapSecurity(form.smtpSecurity),
            username: form.imapUsername || (isOAuth ? (form.oauthEmail ?? form.email) : form.email),
            password: smtpPassword,
            auth_method: isOAuth ? "oauth2" : "password",
            accept_invalid_certs: form.acceptInvalidCerts,
          },
        },
      );
      setSmtpTest({
        state: result.success ? "success" : "error",
        message: result.message,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setSmtpTest({ state: "error", message });
    }
  };

  const testBothConnections = async () => {
    await Promise.all([testImapConnection(), testSmtpConnection()]);
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const accountId = crypto.randomUUID();
      const email = (isOAuth ? form.oauthEmail : null) ?? form.email.trim();

      const imapUsername = form.imapUsername.trim() || null;

      if (isOAuth) {
        await insertOAuthImapAccount({
          id: accountId,
          email,
          displayName: form.displayName.trim() || null,
          avatarUrl: null,
          imapHost: form.imapHost.trim(),
          imapPort: form.imapPort,
          imapSecurity: form.imapSecurity,
          smtpHost: form.smtpHost.trim(),
          smtpPort: form.smtpPort,
          smtpSecurity: form.smtpSecurity,
          accessToken: form.oauthAccessToken!,
          refreshToken: form.oauthRefreshToken!,
          tokenExpiresAt: form.oauthExpiresAt!,
          oauthProvider: form.oauthProvider!,
          oauthClientId: form.oauthClientId.trim(),
          oauthClientSecret: form.oauthClientSecret.trim() || null,
          imapUsername,
          acceptInvalidCerts: form.acceptInvalidCerts,
        });
      } else {
        await insertImapAccount({
          id: accountId,
          email,
          displayName: form.displayName.trim() || null,
          avatarUrl: null,
          imapHost: form.imapHost.trim(),
          imapPort: form.imapPort,
          imapSecurity: form.imapSecurity,
          smtpHost: form.smtpHost.trim(),
          smtpPort: form.smtpPort,
          smtpSecurity: form.smtpSecurity,
          authMethod: "password",
          password: form.samePassword ? form.password : form.password,
          imapUsername,
          acceptInvalidCerts: form.acceptInvalidCerts,
        });
      }

      addAccount({
        id: accountId,
        email,
        displayName: form.displayName.trim() || null,
        avatarUrl: null,
        isActive: true,
      });

      onSuccess();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setSaveError(message);
      setSaving(false);
    }
  };

  const renderStepIndicator = () => (
    <div className="flex items-center justify-center gap-1 mb-6">
      {steps.map((step, i) => {
        const isActive = i === currentStepIndex;
        const isCompleted = i < currentStepIndex;
        return (
          <div key={step} className="flex items-center gap-1">
            {i > 0 && (
              <div
                className={`w-6 h-px ${isCompleted ? "bg-accent" : "bg-border-primary"}`}
              />
            )}
            <div
              className={`flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium transition-colors ${
                isActive
                  ? "bg-accent/10 text-accent"
                  : isCompleted
                    ? "text-accent"
                    : "text-text-tertiary"
              }`}
            >
              {stepIcons[step]}
              <span className="hidden sm:inline">{stepLabels[step]}</span>
            </div>
          </div>
        );
      })}
    </div>
  );

  const renderAuthModeSelector = () => {
    const showOAuth = detectedAuthMethods.includes("oauth2") || form.authMode === "oauth2";
    if (!showOAuth) return null;

    return (
      <div className="mb-4">
        <div className={labelClass} aria-hidden="true">Authentication Method</div>
        <SegmentedControl<AuthMode>
          aria-label="Authentication Method"
          options={detectedAuthMethods.includes("password") ? AUTH_OPTIONS_ALL : AUTH_OPTIONS_OAUTH_ONLY}
          value={form.authMode}
          onValueChange={(mode) => {
            updateForm("authMode", mode);
            if (mode === "oauth2" && detectedOAuthProviderId) {
              updateForm("oauthProvider", detectedOAuthProviderId);
            }
          }}
          className="w-full"
        />
      </div>
    );
  };

  const renderOAuthSection = () => {
    const providerId = form.oauthProvider ?? detectedOAuthProviderId;
    const providerName = providerId === "microsoft" ? "Microsoft" : providerId === "yahoo" ? "Yahoo" : "Provider";

    return (
      <div className="space-y-3">
        <div>
          <TextField
            id="oauth-client-id"
            label="Client ID"
            type="text"
            value={form.oauthClientId}
            onChange={(e) => updateForm("oauthClientId", e.target.value)}
            placeholder={`${providerName} app Client ID`}
            disabled={hasOAuthTokens}
          />
        </div>
        <div>
          <TextField
            id="oauth-client-secret"
            label="Client Secret (optional)"
            type="password"
            value={form.oauthClientSecret}
            onChange={(e) => updateForm("oauthClientSecret", e.target.value)}
            placeholder="Leave blank for public clients"
            disabled={hasOAuthTokens}
          />
        </div>

        {hasOAuthTokens ? (
          <div className="flex items-center gap-2 p-3 rounded-lg bg-success/10 border border-success/20">
            <CheckCircle2 className="w-4 h-4 text-success flex-shrink-0" />
            <div className="text-sm text-success">
              Connected as <span className="font-medium">{form.oauthEmail}</span>
            </div>
          </div>
        ) : (
          <Button
            variant="primary"
            size="md"
            className="w-full"
            onClick={() => {
              if (providerId) void handleOAuthConnect(providerId);
            }}
            disabled={oauthConnecting || !form.oauthClientId.trim()}
          >
            {oauthConnecting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Connecting...
              </>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4" />
                Sign in with {providerName}
              </>
            )}
          </Button>
        )}

        {oauthError && (
          <div className="bg-danger/10 border border-danger/20 rounded-lg p-3 text-sm text-danger">
            {oauthError}
          </div>
        )}

        <p className="text-xs text-text-tertiary">
          You need to register an app with {providerName} to get a Client ID.{" "}
          {providerId === "microsoft" && (
            <>Register at the Azure Portal (App Registrations) with redirect URI <code className="text-accent">http://127.0.0.1:17248</code>.</>
          )}
          {providerId === "yahoo" && (
            <>Register at the Yahoo Developer Network with redirect URI <code className="text-accent">http://127.0.0.1:17248</code>.</>
          )}
        </p>
      </div>
    );
  };

  const renderBasicStep = () => (
    <div className="space-y-4">
      <div>
        <TextField
          id="imap-email"
          label="Email Address"
          type="email"
          value={form.email}
          onChange={(e) => updateForm("email", e.target.value)}
          onBlur={handleEmailBlur}
          placeholder="you@example.com"
          autoFocus
          disabled={isOAuth && hasOAuthTokens}
        />
      </div>

      {renderAuthModeSelector()}

      {isOAuth ? (
        renderOAuthSection()
      ) : (
        <>
          <div>
            <TextField
              id="imap-display-name"
              label="Display Name (optional)"
              type="text"
              value={form.displayName}
              onChange={(e) => updateForm("displayName", e.target.value)}
              placeholder="Your Name"
            />
          </div>
          <div>
            <TextField
              id="imap-username"
              label="Username (optional)"
              type="text"
              value={form.imapUsername}
              onChange={(e) => updateForm("imapUsername", e.target.value)}
              placeholder="Leave blank to use your email address"
            />
            <p className="text-xs text-text-tertiary mt-1">
              Only needed if your login username differs from your email address.
            </p>
          </div>
          <div>
            <TextField
              id="imap-password"
              label="Password"
              type="password"
              value={form.password}
              onChange={(e) => updateForm("password", e.target.value)}
              placeholder="Enter your email password or app password"
            />
            <p className="text-xs text-text-tertiary mt-1">
              If your provider requires it, use an app-specific password.
            </p>
          </div>
        </>
      )}

      {isOAuth && hasOAuthTokens && (
        <div>
          <TextField
            id="imap-display-name"
            label="Display Name (optional)"
            type="text"
            value={form.displayName}
            onChange={(e) => updateForm("displayName", e.target.value)}
            placeholder="Your Name"
          />
        </div>
      )}
    </div>
  );

  const renderImapStep = () => (
    <div className="space-y-4">
      {isOAuth && (
        <p className="text-xs text-text-tertiary">
          Server settings have been auto-configured for your provider. You can adjust them if needed.
        </p>
      )}
      <div>
        <TextField
          id="imap-host"
          label="IMAP Server"
          type="text"
          value={form.imapHost}
          onChange={(e) => updateForm("imapHost", e.target.value)}
          placeholder="imap.example.com"
          autoFocus
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <TextField
            id="imap-port"
            label="Port"
            type="number"
            value={form.imapPort}
            onChange={(e) =>
              updateForm("imapPort", parseInt(e.target.value, 10) || 0)
            }
          />
        </div>
        <div>
          <Select<SecurityType>
            label="Security"
            options={SECURITY_OPTIONS}
            value={form.imapSecurity}
            onValueChange={handleImapSecurityChange}
            size="md"
            className="w-full"
          />
        </div>
      </div>
      <Checkbox
        label="Accept self-signed certificates"
        checked={form.acceptInvalidCerts}
        onCheckedChange={(checked) => updateForm("acceptInvalidCerts", checked)}
      />
      <p className="text-xs text-text-tertiary -mt-2 ml-5">
        Enable for local mail bridges like ProtonMail Bridge
      </p>
    </div>
  );

  const renderSmtpStep = () => (
    <div className="space-y-4">
      {isOAuth && (
        <p className="text-xs text-text-tertiary">
          Server settings have been auto-configured for your provider. You can adjust them if needed.
        </p>
      )}
      <div>
        <TextField
          id="smtp-host"
          label="SMTP Server"
          type="text"
          value={form.smtpHost}
          onChange={(e) => updateForm("smtpHost", e.target.value)}
          placeholder="smtp.example.com"
          autoFocus
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <TextField
            id="smtp-port"
            label="Port"
            type="number"
            value={form.smtpPort}
            onChange={(e) =>
              updateForm("smtpPort", parseInt(e.target.value, 10) || 0)
            }
          />
        </div>
        <div>
          <Select<SecurityType>
            label="Security"
            options={SECURITY_OPTIONS}
            value={form.smtpSecurity}
            onValueChange={handleSmtpSecurityChange}
            size="md"
            className="w-full"
          />
        </div>
      </div>
      {!isOAuth && (
        <>
          <Checkbox
            label="Use same password as IMAP"
            checked={form.samePassword}
            onCheckedChange={(checked) => updateForm("samePassword", checked)}
          />
          {!form.samePassword && (
            <div>
              <TextField
                id="smtp-password"
                label="SMTP Password"
                type="password"
                value={form.smtpPassword}
                onChange={(e) => updateForm("smtpPassword", e.target.value)}
                placeholder="SMTP password"
              />
            </div>
          )}
        </>
      )}
    </div>
  );

  const renderTestResult = (label: string, status: TestStatus) => {
    const icon =
      status.state === "testing" ? (
        <Loader2 className="w-4 h-4 animate-spin text-accent" />
      ) : status.state === "success" ? (
        <CheckCircle2 className="w-4 h-4 text-success" />
      ) : status.state === "error" ? (
        <XCircle className="w-4 h-4 text-danger" />
      ) : (
        <div className="w-4 h-4 rounded-full border-2 border-border-primary" />
      );

    return (
      <div className="flex items-start gap-3 p-3 rounded-lg bg-bg-secondary border border-border-primary">
        <div className="mt-0.5">{icon}</div>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-medium text-text-primary">{label}</div>
          {status.message && (
            <div
              className={`text-xs mt-0.5 ${
                status.state === "error"
                  ? "text-danger"
                  : status.state === "success"
                    ? "text-success"
                    : "text-text-tertiary"
              }`}
            >
              {status.message}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderTestStep = () => (
    <div className="space-y-4">
      <div className="text-sm text-text-secondary mb-2">
        Test your connection settings before adding the account.
      </div>

      <div className="space-y-3">
        {renderTestResult("IMAP Connection", imapTest)}
        {renderTestResult("SMTP Connection", smtpTest)}
      </div>

      <Button
        variant="secondary"
        size="md"
        className="w-full border border-border-primary"
        onClick={() => {
          void testBothConnections();
        }}
        disabled={imapTest.state === "testing" || smtpTest.state === "testing"}
      >
        {imapTest.state === "testing" || smtpTest.state === "testing"
          ? "Testing..."
          : imapTest.state === "idle" && smtpTest.state === "idle"
            ? "Test Connection"
            : "Re-test Connection"}
      </Button>

      {saveError && (
        <div className="bg-danger/10 border border-danger/20 rounded-lg p-3 text-sm text-danger">
          {saveError}
        </div>
      )}
    </div>
  );

  const renderStepContent = () => {
    switch (currentStep) {
      case "basic":
        return renderBasicStep();
      case "imap":
        return renderImapStep();
      case "smtp":
        return renderSmtpStep();
      case "test":
        return renderTestStep();
    }
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title="Add IMAP/SMTP Account"
      width="w-full max-w-lg"
    >
      <div className="p-4" onKeyDown={handleKeyDown}>
        {renderStepIndicator()}
        {renderStepContent()}

        <div className="flex items-center justify-between mt-6">
          <Button variant="secondary" icon={<ArrowLeft className="size-3.5" />} onClick={goPrev}>
            Back
          </Button>

          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>

            {currentStep === "test" ? (
              <Button
                variant="primary"
                onClick={() => {
                  void handleSave();
                }}
                disabled={!bothTestsPassed || saving}
              >
                {saving ? "Adding..." : "Add Account"}
              </Button>
            ) : (
              <Button variant="primary" onClick={goNext} disabled={!canGoNext()}>
                Next
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
