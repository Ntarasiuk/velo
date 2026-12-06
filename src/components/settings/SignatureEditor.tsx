import { useState, useEffect, useCallback } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Image from "@tiptap/extension-image";
import { Trash2, Pencil, Code } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { IconButton } from "@/components/ui/IconButton";
import { Textarea } from "@/components/ui/Textarea";
import { TextField } from "@/components/ui/TextField";
import { EditorToolbar } from "@/components/composer/EditorToolbar";
import { useAccountStore } from "@/stores/accountStore";
import {
  getSignaturesForAccount,
  insertSignature,
  updateSignature,
  deleteSignature,
  type DbSignature,
} from "@/services/db/signatures";

export function SignatureEditor() {
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const [signatures, setSignatures] = useState<DbSignature[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [isHtmlMode, setIsHtmlMode] = useState(false);
  const [rawHtml, setRawHtml] = useState("");

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false } }),
      Image.configure({ inline: true, allowBase64: true }),
      Placeholder.configure({ placeholder: "Write your signature..." }),
    ],
    content: "",
    editorProps: {
      attributes: {
        class: "prose prose-sm max-w-none px-3 py-2 min-h-[80px] focus:outline-none text-text-primary text-xs",
      },
    },
  });

  const loadSignatures = useCallback(async () => {
    if (!activeAccountId) return;
    const sigs = await getSignaturesForAccount(activeAccountId);
    setSignatures(sigs);
  }, [activeAccountId]);

  useEffect(() => {
    loadSignatures();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadSignatures is stable, only re-run on activeAccountId change
  }, [activeAccountId]);

  const resetForm = useCallback(() => {
    setName("");
    setIsDefault(false);
    setEditingId(null);
    setShowForm(false);
    setIsHtmlMode(false);
    setRawHtml("");
    editor?.commands.setContent("");
  }, [editor]);

  const toggleHtmlMode = useCallback(() => {
    if (!editor) return;
    if (isHtmlMode) {
      // HTML → WYSIWYG: push rawHtml into editor
      editor.commands.setContent(rawHtml);
    } else {
      // WYSIWYG → HTML: capture editor content
      setRawHtml(editor.getHTML());
    }
    setIsHtmlMode(!isHtmlMode);
  }, [editor, isHtmlMode, rawHtml]);

  const handleSave = useCallback(async () => {
    if (!activeAccountId || !editor || !name.trim()) return;

    const bodyHtml = isHtmlMode ? rawHtml : editor.getHTML();

    if (editingId) {
      await updateSignature(editingId, { name: name.trim(), bodyHtml, isDefault });
    } else {
      await insertSignature({
        accountId: activeAccountId,
        name: name.trim(),
        bodyHtml,
        isDefault,
      });
    }

    resetForm();
    await loadSignatures();
  }, [activeAccountId, editor, name, isDefault, editingId, isHtmlMode, rawHtml, resetForm, loadSignatures]);

  const handleEdit = useCallback((sig: DbSignature) => {
    setEditingId(sig.id);
    setName(sig.name);
    setIsDefault(sig.is_default === 1);
    setShowForm(true);
    editor?.commands.setContent(sig.body_html);
  }, [editor]);

  const handleDelete = useCallback(async (id: string) => {
    await deleteSignature(id);
    if (editingId === id) resetForm();
    await loadSignatures();
  }, [editingId, resetForm, loadSignatures]);

  return (
    <div className="space-y-3">
      {signatures.map((sig) => (
        <div
          key={sig.id}
          className="flex items-center justify-between -mx-2 px-2 py-1.5 rounded-md transition-colors hover:bg-bg-hover"
        >
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-medium text-text-primary flex items-center gap-2">
              {sig.name}
              {sig.is_default === 1 && (
                <span className="text-[0.625rem] bg-accent/10 text-accent px-1.5 py-0.5 rounded">
                  Default
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1">
            <IconButton
              label="Edit signature"
              size="xs"
              icon={<Pencil className="size-3.5" />}
              onClick={() => handleEdit(sig)}
            />
            <IconButton
              label="Delete signature"
              size="xs"
              icon={<Trash2 className="size-3.5" />}
              onClick={() => handleDelete(sig.id)}
            />
          </div>
        </div>
      ))}

      {showForm ? (
        <div className="rounded-lg p-3 space-y-2 shadow-[0_0_0_0.5px_var(--color-border-primary)]">
          <TextField
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Signature name"
            aria-label="Signature name"
          />
          <div className="rounded-md overflow-hidden bg-bg-tertiary">
            <div className="flex items-center justify-between">
              {isHtmlMode ? (
                <span className="px-2 py-1 text-xs text-text-secondary">HTML source</span>
              ) : (
                <EditorToolbar editor={editor} />
              )}
              <IconButton
                label={isHtmlMode ? "Switch to visual editor" : "Edit HTML source"}
                variant={isHtmlMode ? "secondary" : "ghost"}
                icon={<Code className={isHtmlMode ? "text-accent" : undefined} />}
                onClick={toggleHtmlMode}
                className="mr-1"
              />
            </div>
            {isHtmlMode ? (
              <Textarea
                value={rawHtml}
                onChange={(e) => setRawHtml(e.target.value)}
                aria-label="Signature HTML source"
                mono
                spellCheck={false}
                textareaClassName="min-h-[80px] border-0! rounded-none!"
              />
            ) : (
              <EditorContent editor={editor} />
            )}
          </div>
          <div className="flex items-center gap-2">
            <Checkbox checked={isDefault} onCheckedChange={setIsDefault} label="Set as default" />
          </div>
          <div className="flex items-center gap-2">
            <Button variant="primary" onClick={handleSave} disabled={!name.trim()}>
              {editingId ? "Update" : "Save"}
            </Button>
            <Button variant="secondary" onClick={resetForm}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="ghost" size="xs" onClick={() => setShowForm(true)} className="-ml-2">
          + Add signature
        </Button>
      )}
    </div>
  );
}
