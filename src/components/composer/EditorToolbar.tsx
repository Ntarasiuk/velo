import { useRef, useState, type ReactNode } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import { Toggle } from "@ui-sdk/react/toggle";
import { Toolbar, ToolbarButton, ToolbarSeparator } from "@ui-sdk/react/toolbar";
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Sparkles,
  Strikethrough,
  Underline,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { InputDialog } from "@/components/ui/InputDialog";
import { Tooltip } from "@/components/ui/Tooltip";

interface EditorToolbarProps {
  editor: Editor | null;
  onToggleAiAssist?: () => void;
  aiAssistOpen?: boolean;
}

// Quiet controls: tertiary until hovered or on, so the message stays the focus.
const ITEM =
  "size-7 min-w-0 shrink-0 p-0 justify-center rounded-md border-0 bg-transparent text-text-tertiary hover:bg-bg-hover hover:text-text-primary transition-colors duration-150 [&>svg]:size-[15px]";
const TOGGLE = `${ITEM} data-pressed:bg-bg-hover data-pressed:text-text-primary`;
const SEPARATOR = "w-px h-3.5 shrink-0 self-center bg-border-secondary mx-1.5 my-0";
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

  const tool = (label: string, Icon: LucideIcon, onClick: () => void) => (
    <Tooltip content={label} type="label">
      <ToolbarButton aria-label={label} className={ITEM} onClick={onClick}>
        <Icon className="size-4" aria-hidden="true" />
      </ToolbarButton>
    </Tooltip>
  );
  const format = (label: string, Icon: LucideIcon, pressed: boolean, onPress: () => void, shortcut?: string) => (
    <FormatToggle label={label} tooltip={label} shortcut={shortcut} pressed={pressed} onPress={onPress}>
      <Icon className="size-4" aria-hidden="true" />
    </FormatToggle>
  );

  return (
    <>
      <Toolbar
        aria-label="Formatting"
        className="flex w-full max-w-none items-center gap-0 px-3 py-1 rounded-none border-0 bg-transparent overflow-x-auto hide-scrollbar"
      >
        {format("Bold", Bold, active.bold, () => chain().toggleBold().run(), "Ctrl+B")}
        {format("Italic", Italic, active.italic, () => chain().toggleItalic().run(), "Ctrl+I")}
        {format("Underline", Underline, active.underline, () => chain().toggleUnderline().run(), "Ctrl+U")}
        {format("Strikethrough", Strikethrough, active.strike, () => chain().toggleStrike().run())}

        <ToolbarSeparator className={SEPARATOR} />

        {format("Heading 1", Heading1, active.h1, () => chain().toggleHeading({ level: 1 }).run())}
        {format("Heading 2", Heading2, active.h2, () => chain().toggleHeading({ level: 2 }).run())}
        {format("Heading 3", Heading3, active.h3, () => chain().toggleHeading({ level: 3 }).run())}

        <ToolbarSeparator className={SEPARATOR} />

        {format("Bulleted list", List, active.bulletList, () => chain().toggleBulletList().run())}
        {format("Numbered list", ListOrdered, active.orderedList, () => chain().toggleOrderedList().run())}
        {format("Quote", Quote, active.blockquote, () => chain().toggleBlockquote().run())}
        {format("Code block", Code, active.codeBlock, () => chain().toggleCodeBlock().run())}

        <ToolbarSeparator className={SEPARATOR} />

        {format("Link", LinkIcon, active.link, () => {
          if (editor.isActive("link")) chain().unsetLink().run();
          else setShowLinkDialog(true);
        })}
        {tool("Insert image", ImageIcon, () => imageInputRef.current?.click())}
        {tool("Divider", Minus, () => chain().setHorizontalRule().run())}

        <div className="flex-1 min-w-2" />

        {onToggleAiAssist && (
          <FormatToggle label="AI Assist" tooltip="AI Assist" pressed={!!aiAssistOpen} onPress={onToggleAiAssist}>
            <Sparkles className="size-4" aria-hidden="true" />
          </FormatToggle>
        )}
        {tool("Undo", Undo2, () => chain().undo().run())}
        {tool("Redo", Redo2, () => chain().redo().run())}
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
