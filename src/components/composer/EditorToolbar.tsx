import { useRef, useState, type ReactNode } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import { Toggle } from "@ui-sdk/react/toggle";
import { Toolbar, ToolbarButton, ToolbarSeparator } from "@ui-sdk/react/toolbar";
import { Sparkles } from "lucide-react";
import { InputDialog } from "@/components/ui/InputDialog";
import { Tooltip } from "@/components/ui/Tooltip";

interface EditorToolbarProps {
  editor: Editor | null;
  onToggleAiAssist?: () => void;
  aiAssistOpen?: boolean;
}

const ITEM =
  "h-auto min-w-0 px-1.5 py-1 gap-1 text-xs font-normal rounded border-0 bg-transparent text-text-secondary hover:bg-bg-hover transition-colors";
const TOGGLE = `${ITEM} data-pressed:bg-bg-hover data-pressed:text-accent data-pressed:font-semibold`;
const SEPARATOR = "w-px h-4 self-center bg-border-primary mx-1 my-0";
const LINK_FIELDS = [{ key: "url", label: "URL", placeholder: "https://..." }];

function selectFormatting({ editor }: { editor: Editor | null }) {
  if (!editor) return null;
  return {
    bold: editor.isActive("bold"),
    italic: editor.isActive("italic"),
    underline: editor.isActive("underline"),
    strike: editor.isActive("strike"),
    h1: editor.isActive("heading", { level: 1 }),
    h2: editor.isActive("heading", { level: 2 }),
    h3: editor.isActive("heading", { level: 3 }),
    bulletList: editor.isActive("bulletList"),
    orderedList: editor.isActive("orderedList"),
    blockquote: editor.isActive("blockquote"),
    codeBlock: editor.isActive("codeBlock"),
    link: editor.isActive("link"),
  };
}

function FormatToggle({
  label,
  pressed,
  onPress,
  tooltip,
  shortcut,
  children,
  className = TOGGLE,
}: {
  label?: string;
  pressed: boolean;
  onPress: () => void;
  tooltip?: string;
  shortcut?: string;
  children: ReactNode;
  className?: string;
}) {
  const toggle = (
    <Toggle aria-label={label} pressed={pressed} onPressedChange={onPress} className={className}>
      {children}
    </Toggle>
  );
  if (!tooltip) return toggle;
  return (
    <Tooltip content={tooltip} shortcut={shortcut} type="label">
      {toggle}
    </Tooltip>
  );
}

export function EditorToolbar({ editor, onToggleAiAssist, aiAssistOpen }: EditorToolbarProps) {
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const [showLinkDialog, setShowLinkDialog] = useState(false);
  const active = useEditorState({ editor, selector: selectFormatting });

  if (!editor || !active) return null;

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      editor.chain().focus().setImage({ src: dataUrl }).run();
    };
    reader.readAsDataURL(file);
    if (imageInputRef.current) imageInputRef.current.value = "";
  };

  const chain = () => editor.chain().focus();

  return (
    <>
      <Toolbar
        aria-label="Formatting"
        className="flex w-full max-w-none items-center gap-0.5 px-3 py-1.5 rounded-none border-0 border-b border-border-secondary bg-bg-secondary flex-wrap"
      >
        <FormatToggle label="Bold" tooltip="Bold" shortcut="Ctrl+B" pressed={active.bold} onPress={() => chain().toggleBold().run()}>B</FormatToggle>
        <FormatToggle label="Italic" tooltip="Italic" shortcut="Ctrl+I" pressed={active.italic} onPress={() => chain().toggleItalic().run()}>I</FormatToggle>
        <FormatToggle label="Underline" tooltip="Underline" shortcut="Ctrl+U" pressed={active.underline} onPress={() => chain().toggleUnderline().run()}>U</FormatToggle>
        <FormatToggle label="Strikethrough" tooltip="Strikethrough" pressed={active.strike} onPress={() => chain().toggleStrike().run()}>S̶</FormatToggle>

        <ToolbarSeparator className={SEPARATOR} />

        <FormatToggle pressed={active.h1} onPress={() => chain().toggleHeading({ level: 1 }).run()}>H1</FormatToggle>
        <FormatToggle pressed={active.h2} onPress={() => chain().toggleHeading({ level: 2 }).run()}>H2</FormatToggle>
        <FormatToggle pressed={active.h3} onPress={() => chain().toggleHeading({ level: 3 }).run()}>H3</FormatToggle>

        <ToolbarSeparator className={SEPARATOR} />

        <FormatToggle pressed={active.bulletList} onPress={() => chain().toggleBulletList().run()}>• List</FormatToggle>
        <FormatToggle pressed={active.orderedList} onPress={() => chain().toggleOrderedList().run()}>1. List</FormatToggle>
        <FormatToggle pressed={active.blockquote} onPress={() => chain().toggleBlockquote().run()}>Quote</FormatToggle>
        <FormatToggle pressed={active.codeBlock} onPress={() => chain().toggleCodeBlock().run()}>{"< > Code"}</FormatToggle>

        <ToolbarSeparator className={SEPARATOR} />

        <ToolbarButton className={ITEM} onClick={() => chain().setHorizontalRule().run()}>
          — Rule
        </ToolbarButton>
        <FormatToggle
          pressed={active.link}
          onPress={() => {
            if (editor.isActive("link")) chain().unsetLink().run();
            else setShowLinkDialog(true);
          }}
        >
          Link
        </FormatToggle>
        <Tooltip content="Insert image" type="description">
          <ToolbarButton className={ITEM} onClick={() => imageInputRef.current?.click()}>
            Image
          </ToolbarButton>
        </Tooltip>

        <div className="flex-1" />

        {onToggleAiAssist && (
          <FormatToggle
            label="AI Assist"
            tooltip="AI Assist"
            pressed={!!aiAssistOpen}
            onPress={onToggleAiAssist}
            className={`${ITEM} data-pressed:bg-accent/10 data-pressed:text-accent data-pressed:font-semibold`}
          >
            <Sparkles className="size-3" aria-hidden="true" />
            AI
          </FormatToggle>
        )}

        <ToolbarButton className={ITEM} onClick={() => chain().undo().run()}>Undo</ToolbarButton>
        <ToolbarButton className={ITEM} onClick={() => chain().redo().run()}>Redo</ToolbarButton>
      </Toolbar>
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleImageSelect}
      />
      <InputDialog
        isOpen={showLinkDialog}
        onClose={() => setShowLinkDialog(false)}
        onSubmit={(values) => {
          if (values.url) {
            editor.chain().focus().setLink({ href: values.url }).run();
          }
        }}
        title="Insert Link"
        fields={LINK_FIELDS}
        submitLabel="Insert"
      />
    </>
  );
}
