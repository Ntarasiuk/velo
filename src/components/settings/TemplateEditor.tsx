import { useState, useEffect, useCallback } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Image from "@tiptap/extension-image";
import { Trash2, Pencil, ChevronDown } from "lucide-react";
import { EditorToolbar } from "@/components/composer/EditorToolbar";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/Menu";
import { TextField } from "@/components/ui/TextField";
import { useAccountStore } from "@/stores/accountStore";
import {
  getTemplatesForAccount,
  insertTemplate,
  updateTemplate,
  deleteTemplate,
  type DbTemplate,
} from "@/services/db/templates";
import { TEMPLATE_VARIABLES } from "@/utils/templateVariables";

export function TemplateEditor() {
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const [templates, setTemplates] = useState<DbTemplate[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const [shortcut, setShortcut] = useState("");
  const [showForm, setShowForm] = useState(false);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false } }),
      Image.configure({ inline: true, allowBase64: true }),
      Placeholder.configure({ placeholder: "Write your template..." }),
    ],
    content: "",
    editorProps: {
      attributes: {
        class: "prose prose-sm max-w-none px-3 py-2 min-h-[80px] focus:outline-none text-text-primary text-xs",
      },
    },
  });

  const loadTemplates = useCallback(async () => {
    if (!activeAccountId) return;
    const tmpls = await getTemplatesForAccount(activeAccountId);
    setTemplates(tmpls);
  }, [activeAccountId]);

  useEffect(() => {
    loadTemplates();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadTemplates is stable, only re-run on activeAccountId change
  }, [activeAccountId]);

  const resetForm = useCallback(() => {
    setName("");
    setSubject("");
    setShortcut("");
    setEditingId(null);
    setShowForm(false);
    editor?.commands.setContent("");
  }, [editor]);

  const handleSave = useCallback(async () => {
    if (!activeAccountId || !editor || !name.trim()) return;

    const bodyHtml = editor.getHTML();

    if (editingId) {
      await updateTemplate(editingId, {
        name: name.trim(),
        subject: subject.trim() || null,
        bodyHtml,
        shortcut: shortcut.trim() || null,
      });
    } else {
      await insertTemplate({
        accountId: activeAccountId,
        name: name.trim(),
        subject: subject.trim() || null,
        bodyHtml,
        shortcut: shortcut.trim() || null,
      });
    }

    resetForm();
    await loadTemplates();
  }, [activeAccountId, editor, name, subject, shortcut, editingId, resetForm, loadTemplates]);

  const handleEdit = useCallback((tmpl: DbTemplate) => {
    setEditingId(tmpl.id);
    setName(tmpl.name);
    setSubject(tmpl.subject ?? "");
    setShortcut(tmpl.shortcut ?? "");
    setShowForm(true);
    editor?.commands.setContent(tmpl.body_html);
  }, [editor]);

  const handleDelete = useCallback(async (id: string) => {
    await deleteTemplate(id);
    if (editingId === id) resetForm();
    await loadTemplates();
  }, [editingId, resetForm, loadTemplates]);

  return (
    <div className="space-y-3">
      {templates.map((tmpl) => (
        <div
          key={tmpl.id}
          className="flex items-center justify-between -mx-2 px-2 py-1.5 rounded-md transition-colors hover:bg-bg-hover"
        >
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-medium text-text-primary flex items-center gap-2">
              {tmpl.name}
              {tmpl.shortcut && (
                <kbd className="text-[0.625rem] bg-bg-tertiary text-text-tertiary px-1.5 py-0.5 rounded">
                  {tmpl.shortcut}
                </kbd>
              )}
            </div>
            {tmpl.subject && (
              <div className="text-xs text-text-tertiary truncate">{tmpl.subject}</div>
            )}
          </div>
          <div className="flex items-center gap-1">
            <IconButton
              label="Edit template"
              size="xs"
              icon={<Pencil className="size-3.5" />}
              onClick={() => handleEdit(tmpl)}
            />
            <IconButton
              label="Delete template"
              size="xs"
              icon={<Trash2 className="size-3.5" />}
              onClick={() => handleDelete(tmpl.id)}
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
            placeholder="Template name"
            aria-label="Template name"
          />
          <TextField
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject (optional)"
            aria-label="Subject"
          />
          <div className="rounded-md overflow-hidden bg-bg-tertiary">
            <EditorToolbar editor={editor} />
            <EditorContent editor={editor} />
          </div>
          <InsertVariableDropdown
            onInsert={(variable) => {
              editor?.chain().focus().insertContent(variable).run();
            }}
            getEditorElement={() => editor?.view.dom}
          />
          <TextField
            type="text"
            value={shortcut}
            onChange={(e) => setShortcut(e.target.value)}
            placeholder="Shortcut (optional, e.g. /thanks)"
            aria-label="Shortcut"
          />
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
          + Add template
        </Button>
      )}
    </div>
  );
}

function InsertVariableDropdown({
  onInsert,
  getEditorElement,
}: {
  onInsert: (variable: string) => void;
  getEditorElement: () => HTMLElement | null | undefined;
}) {
  return (
    <Menu onAction={onInsert}>
      <MenuTrigger
        render={
          <Button variant="ghost" size="xs" className="-ml-2">
            Insert variable
            <ChevronDown className="size-3 transition-transform [[data-open]>&]:rotate-180" aria-hidden="true" />
          </Button>
        }
      />
      <MenuContent className="min-w-[220px]" finalFocus={getEditorElement}>
        {TEMPLATE_VARIABLES.map((v) => (
          <MenuItem key={v.key} value={v.key} label={v.key}>
            <span className="flex items-center justify-between gap-3">
              <code className="text-accent">{v.key}</code>
              <span className="text-text-tertiary">{v.desc}</span>
            </span>
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}
