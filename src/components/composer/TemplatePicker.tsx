import { useState, useEffect, useCallback } from "react";
import { FileText, ChevronDown } from "lucide-react";
import { useAccountStore } from "@/stores/accountStore";
import { useComposerStore } from "@/stores/composerStore";
import { getTemplatesForAccount, type DbTemplate } from "@/services/db/templates";
import type { Editor } from "@tiptap/react";
import { Button } from "@/components/ui/Button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/Menu";

interface TemplatePickerProps {
  editor: Editor | null;
}

export function TemplatePicker({ editor }: TemplatePickerProps) {
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const mode = useComposerStore((s) => s.mode);
  const subject = useComposerStore((s) => s.subject);
  const setSubject = useComposerStore((s) => s.setSubject);
  const [templates, setTemplates] = useState<DbTemplate[]>([]);

  useEffect(() => {
    if (!activeAccountId) return;
    getTemplatesForAccount(activeAccountId).then(setTemplates);
  }, [activeAccountId]);

  const handleSelect = useCallback((id: unknown) => {
    const tmpl = templates.find((t) => t.id === id);
    if (!editor || !tmpl) return;

    // If new message and subject is empty, use template subject
    if (mode === "new" && !subject && tmpl.subject) {
      setSubject(tmpl.subject);
    }

    // Insert template body at cursor
    editor.commands.insertContent(tmpl.body_html);
  }, [editor, templates, mode, subject, setSubject]);

  if (templates.length === 0) return null;

  return (
    <Menu onAction={handleSelect}>
      <MenuTrigger
        render={
          <Button variant="ghost" size="xs" icon={<FileText className="size-3" />}>
            Templates
            <ChevronDown className="size-2.5" aria-hidden="true" />
          </Button>
        }
      />
      <MenuContent side="top" className="w-56 max-h-48">
        {templates.map((tmpl) => (
          <MenuItem key={tmpl.id} value={tmpl.id} label={tmpl.name} className="py-1! leading-tight!">
            <span className="flex flex-col min-w-0">
              <span className="text-[13px] truncate">{tmpl.name}</span>
              {tmpl.subject && (
                <span className="text-text-tertiary text-[11px] truncate group-data-highlighted/item:text-white/70">{tmpl.subject}</span>
              )}
            </span>
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}
