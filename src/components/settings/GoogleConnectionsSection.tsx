import { useCallback, useEffect, useRef, useState } from "react";
import { Trash2, Upload } from "lucide-react";
import {
  addGoogleConnection,
  getGoogleConnections,
  parseGoogleCredentialJson,
  removeGoogleConnection,
  type GoogleConnection,
} from "@/services/google/connections";

/**
 * Extra Google OAuth clients and service-account keys. Each account picks one
 * of these (or the default client above) when it is added.
 */
export function GoogleConnectionsSection() {
  const [connections, setConnections] = useState<GoogleConnection[]>([]);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    setConnections(await getGoogleConnections());
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const handleFiles = async (files: FileList | null) => {
    setError(null);
    if (!files) return;
    try {
      for (const file of Array.from(files)) {
        const conn = parseGoogleCredentialJson(await file.text());
        await addGoogleConnection(conn);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    if (fileInput.current) fileInput.current.value = "";
    await reload();
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-text-tertiary">
        Import OAuth client or service-account JSON files from Google Cloud Console. Choose which one
        an account uses when you add it. Service accounts open Workspace mailboxes through
        domain-wide delegation, with no browser sign-in.
      </p>
      {connections.length === 0 ? (
        <p className="text-sm text-text-tertiary">No extra connections saved.</p>
      ) : (
        <ul className="space-y-1">
          {connections.map((c) => (
            <li
              key={c.id}
              className="flex items-center justify-between gap-3 px-3 py-2 rounded-md bg-bg-tertiary"
            >
              <div className="min-w-0">
                <div className="text-sm text-text-primary truncate">{c.name}</div>
                <div className="text-xs text-text-tertiary truncate">
                  {c.kind === "service_account"
                    ? `Service account · ${c.clientEmail}`
                    : `OAuth client · ${c.clientId}`}
                </div>
              </div>
              <button
                onClick={async () => {
                  await removeGoogleConnection(c.id);
                  await reload();
                }}
                title="Remove connection"
                className="text-text-tertiary hover:text-danger transition-colors"
              >
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="text-xs text-danger">{error}</p>}
      <input
        ref={fileInput}
        type="file"
        accept="application/json,.json"
        multiple
        className="hidden"
        onChange={(e) => void handleFiles(e.target.files)}
      />
      <button
        onClick={() => fileInput.current?.click()}
        className="inline-flex items-center gap-2 px-3 py-1.5 text-sm rounded-md bg-bg-tertiary text-text-primary border border-border-primary hover:bg-bg-hover transition-colors"
      >
        <Upload size={14} />
        Import JSON
      </button>
    </div>
  );
}
