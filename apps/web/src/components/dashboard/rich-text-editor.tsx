"use client";

import { EditorContent, useEditor } from "@tiptap/react";
import ImageExtension from "@tiptap/extension-image";
import LinkExtension from "@tiptap/extension-link";
import Underline from "@tiptap/extension-underline";
import StarterKit from "@tiptap/starter-kit";
import { Bold, Code, ImageIcon, Italic, Link2, List, ListOrdered, Loader2, Minus, Quote, Strikethrough, UnderlineIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSignInAgainToast } from "./sign-in-again";
import { useRef, useState, type ReactNode } from "react";
import { uploadNewsImage } from "@/actions/dashboard";
import { IMAGE_MIMES } from "@/lib/cdn/catalog";
import { cn } from "@/lib/utils";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@osthelia/dashboard-ui/components/dialog";
import { Input } from "@osthelia/dashboard-ui/components/input";

const LINK = /^(https?:\/\/|mailto:)/i;

function ToolbarButton({
  title,
  active,
  disabled,
  onClick,
  children,
}: {
  title: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      variant={active ? "secondary" : "ghost"}
      size="icon-sm"
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className="text-xs font-semibold"
    >
      {children}
    </Button>
  );
}

const Separator = () => <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />;

type Props = { id: string; content: string; onChange: (html: string) => void; invalid?: boolean };

/** Rich text editor (Tiptap) producing HTML. The server cleans that HTML again on every save. */
export function RichTextEditor({ id, content, onChange, invalid }: Props) {
  const t = useTranslations("dashboard.news.editor");
  const errors = useTranslations("dashboard.errors");
  const signInAgain = useSignInAgainToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkValue, setLinkValue] = useState("");
  const [linkInvalid, setLinkInvalid] = useState(false);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({ link: false, underline: false, heading: { levels: [2, 3] } }),
      Underline,
      LinkExtension.configure({ openOnClick: false, autolink: true }),
      ImageExtension.configure({ inline: false }),
    ],
    content,
    editorProps: { attributes: { id, class: "news-content min-h-[280px] px-3 py-2 focus:outline-none" } },
    onUpdate: ({ editor: current }) => onChange(current.getHTML()),
  });

  if (!editor) return <div className="h-[330px] animate-pulse rounded-md border border-input bg-muted/40" aria-busy="true" />;

  async function pickImage(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setImageError(null);
    const body = new FormData();
    body.set("image", file);
    const result = await uploadNewsImage(body).catch(() => null);
    setUploading(false);
    if (result?.ok) editor?.chain().focus().setImage({ src: result.url }).run();
    else if (result && !result.ok && result.stale) signInAgain();
    else setImageError(errors(result && !result.ok ? result.error : "imageUploadFailed"));
  }

  function openLink() {
    setLinkValue((editor?.getAttributes("link").href as string | undefined) ?? "");
    setLinkInvalid(false);
    setLinkOpen(true);
  }

  function applyLink() {
    const url = linkValue.trim();
    if (url && !LINK.test(url)) return setLinkInvalid(true);
    const chain = editor?.chain().focus().extendMarkRange("link");
    (url ? chain?.setLink({ href: url }) : chain?.unsetLink())?.run();
    setLinkOpen(false);
  }

  // A new chain per click, since a chain keeps the state it was built from.
  const chain = () => editor.chain().focus();
  return (
    <div className={cn("rounded-md border border-input", invalid && "border-destructive")}>
      <div className="flex flex-wrap items-center gap-0.5 border-b border-input p-1">
        <ToolbarButton title={t("bold")} active={editor.isActive("bold")} onClick={() => chain().toggleBold().run()}>
          <Bold />
        </ToolbarButton>
        <ToolbarButton title={t("italic")} active={editor.isActive("italic")} onClick={() => chain().toggleItalic().run()}>
          <Italic />
        </ToolbarButton>
        <ToolbarButton title={t("underline")} active={editor.isActive("underline")} onClick={() => chain().toggleUnderline().run()}>
          <UnderlineIcon />
        </ToolbarButton>
        <ToolbarButton title={t("strike")} active={editor.isActive("strike")} onClick={() => chain().toggleStrike().run()}>
          <Strikethrough />
        </ToolbarButton>
        <Separator />
        <ToolbarButton title={t("h2")} active={editor.isActive("heading", { level: 2 })} onClick={() => chain().toggleHeading({ level: 2 }).run()}>
          H2
        </ToolbarButton>
        <ToolbarButton title={t("h3")} active={editor.isActive("heading", { level: 3 })} onClick={() => chain().toggleHeading({ level: 3 }).run()}>
          H3
        </ToolbarButton>
        <Separator />
        <ToolbarButton title={t("bulletList")} active={editor.isActive("bulletList")} onClick={() => chain().toggleBulletList().run()}>
          <List />
        </ToolbarButton>
        <ToolbarButton title={t("orderedList")} active={editor.isActive("orderedList")} onClick={() => chain().toggleOrderedList().run()}>
          <ListOrdered />
        </ToolbarButton>
        <ToolbarButton title={t("blockquote")} active={editor.isActive("blockquote")} onClick={() => chain().toggleBlockquote().run()}>
          <Quote />
        </ToolbarButton>
        <ToolbarButton title={t("divider")} onClick={() => chain().setHorizontalRule().run()}>
          <Minus />
        </ToolbarButton>
        <Separator />
        <ToolbarButton title={t("link")} active={editor.isActive("link")} onClick={openLink}>
          <Link2 />
        </ToolbarButton>
        <ToolbarButton title={t("image")} disabled={uploading} onClick={() => fileInput.current?.click()}>
          {uploading ? <Loader2 className="animate-spin" /> : <ImageIcon />}
        </ToolbarButton>
        <ToolbarButton title={t("code")} active={editor.isActive("codeBlock")} onClick={() => chain().toggleCodeBlock().run()}>
          <Code />
        </ToolbarButton>
        <input
          ref={fileInput}
          type="file"
          accept={IMAGE_MIMES.join(",")}
          className="hidden"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            void pickImage(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
      </div>
      {imageError ? (
        <p role="alert" className="border-b border-input px-3 py-1.5 text-xs text-destructive">
          {imageError}
        </p>
      ) : null}
      <EditorContent editor={editor} />

      <Dialog open={linkOpen} onOpenChange={setLinkOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("link")}</DialogTitle>
            <DialogDescription>{t("linkHint")}</DialogDescription>
          </DialogHeader>
          <Input
            value={linkValue}
            onChange={(event) => {
              setLinkValue(event.target.value);
              setLinkInvalid(false);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                applyLink();
              }
            }}
            placeholder="https://"
            aria-label={t("link")}
            aria-invalid={linkInvalid}
            autoFocus
          />
          {linkInvalid ? (
            <p role="alert" className="text-sm text-destructive">
              {errors("invalidUrl")}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setLinkOpen(false)}>
              {t("cancel")}
            </Button>
            <Button type="button" onClick={applyLink}>
              {t("apply")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
