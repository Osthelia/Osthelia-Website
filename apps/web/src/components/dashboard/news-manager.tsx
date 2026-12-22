"use client";

import { Eye, Loader2, Plus, Save } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { removeNews, saveNews } from "@/actions/dashboard";
import type { NewsRow } from "@osthelia/db";
import { NEWS_STATUSES, NEWS_VISIBILITIES } from "@osthelia/db/options";
import { EMPTY_NEWS, validateNews, type NewsInput } from "@/lib/dashboard/validation";
import { Badge } from "@osthelia/dashboard-ui/components/badge";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@osthelia/dashboard-ui/components/card";
import { DataTable, SortHeader, type ColumnDef } from "@osthelia/dashboard-ui/components/data-table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@osthelia/dashboard-ui/components/dialog";
import { FieldGroup } from "@osthelia/dashboard-ui/components/field";
import { Input } from "@osthelia/dashboard-ui/components/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@osthelia/dashboard-ui/components/select";
import { Switch } from "@osthelia/dashboard-ui/components/switch";
import { Textarea } from "@osthelia/dashboard-ui/components/textarea";
import { DateTime } from "./date-time";
import { DeleteDialog } from "./delete-dialog";
import { SearchFilter, SelectFilter } from "./filters";
import { FormAlert } from "./form-alert";
import { FormField } from "./form-field";
import { RichTextEditor } from "./rich-text-editor";
import { RowActions } from "./row-actions";
import { useServerForm } from "./use-server-form";
import { useDeleteFailed } from "./sign-in-again";

const check = (values: NewsInput) => {
  const result = validateNews(values);
  return result.ok ? {} : result.errors;
};

function toInput(row: NewsRow): NewsInput {
  return { status: row.status, visibility: row.visibility, showOnHome: row.showOnHome, title: row.title, excerpt: row.excerpt, content: row.content };
}

/** Opens the public page of a saved article in a new tab, where unpublished articles are shown to the dashboard only. */
function PreviewLink({ slug, label }: { slug: string; label: string }) {
  return (
    <Button asChild variant="outline">
      <Link href={`/news/${slug}`} target="_blank" rel="noopener noreferrer">
        <Eye aria-hidden="true" />
        {label}
      </Link>
    </Button>
  );
}

function NewsForm({ article, onDone }: { article?: NewsRow; onDone: () => void }) {
  const t = useTranslations("dashboard.news");
  const common = useTranslations("dashboard.common");
  const id = article?.id ?? "new";
  // The editor keeps its own document, so a new key empties it after an article is added.
  const [editorKey, setEditorKey] = useState(0);
  const form = useServerForm<NewsInput>({
    initial: article ? toInput(article) : EMPTY_NEWS,
    validate: check,
    submit: (values) => saveNews(article?.id ?? null, values),
    onSuccess: () => {
      toast.success(article ? common("saved") : common("added"));
      form.reset(article ? undefined : EMPTY_NEWS);
      if (!article) setEditorKey((key) => key + 1);
      onDone();
    },
  });
  const { values, set, errors } = form;
  const isListed = values.visibility === "public";

  return (
    <form onSubmit={form.handleSubmit} noValidate className="flex flex-col gap-5">
      <FormAlert failure={form.failure} hasFieldErrors={Object.keys(errors).length > 0} />
      <FieldGroup className="grid gap-5 sm:grid-cols-3">
        <FormField id={`${id}-status`} label={t("fields.status")} required error={errors.status}>
          <Select value={values.status} onValueChange={(value) => set("status", value)}>
            <SelectTrigger id={`${id}-status`} className="w-full" aria-invalid={!!errors.status}>
              <SelectValue placeholder={common("choose")} />
            </SelectTrigger>
            <SelectContent>
              {NEWS_STATUSES.map((status) => (
                <SelectItem key={status} value={status}>
                  {t(`statuses.${status}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField id={`${id}-visibility`} label={t("fields.visibility")} hint={t("hints.visibility")} required error={errors.visibility}>
          <Select value={values.visibility} onValueChange={(value) => set("visibility", value)}>
            <SelectTrigger id={`${id}-visibility`} className="w-full" aria-invalid={!!errors.visibility}>
              <SelectValue placeholder={common("choose")} />
            </SelectTrigger>
            <SelectContent>
              {NEWS_VISIBILITIES.map((visibility) => (
                <SelectItem key={visibility} value={visibility}>
                  {t(`visibilities.${visibility}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField id={`${id}-home`} label={t("fields.showOnHome")} hint={t("hints.showOnHome")}>
          <div className="flex h-9 items-center gap-3">
            <Switch id={`${id}-home`} checked={isListed && values.showOnHome} disabled={!isListed} onCheckedChange={(checked) => set("showOnHome", checked)} />
            <span className="text-sm text-muted-foreground">{t(isListed && values.showOnHome ? "home.yes" : "home.no")}</span>
          </div>
        </FormField>
      </FieldGroup>

      <FieldGroup className="gap-5">
        <FormField id={`${id}-title`} label={t("fields.title")} required error={errors.title}>
          <Input id={`${id}-title`} value={values.title} onChange={(e) => set("title", e.target.value)} aria-invalid={!!errors.title} />
        </FormField>
        <FormField id={`${id}-excerpt`} label={t("fields.excerpt")} hint={t("hints.excerpt")} required error={errors.excerpt}>
          <Textarea id={`${id}-excerpt`} rows={2} value={values.excerpt} onChange={(e) => set("excerpt", e.target.value)} aria-invalid={!!errors.excerpt} />
        </FormField>
        <FormField id={`${id}-content`} label={t("fields.content")} hint={t("hints.content")} required error={errors.content}>
          <RichTextEditor key={editorKey} id={`${id}-content`} content={values.content} onChange={(html) => set("content", html)} invalid={!!errors.content} />
        </FormField>
      </FieldGroup>

      <div className="flex justify-end gap-2">
        {article ? <PreviewLink slug={article.slug} label={t("preview")} /> : null}
        <Button type="submit" disabled={form.pending}>
          {form.pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : article ? <Save aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {form.pending ? common("saving") : article ? common("save") : common("add")}
        </Button>
      </div>
    </form>
  );
}

export function NewsManager({ news }: { news: NewsRow[] }) {
  const t = useTranslations("dashboard.news");
  const common = useTranslations("dashboard.common");
  const deleteFailed = useDeleteFailed();
  const [editing, setEditing] = useState<NewsRow | null>(null);
  const [deleting, setDeleting] = useState<NewsRow | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  const titleOf = (row: NewsRow) => row.title;

  const columns = useMemo<ColumnDef<NewsRow>[]>(
    () => [
      {
        id: "title",
        accessorFn: titleOf,
        header: ({ column }) => <SortHeader column={column}>{t("columns.title")}</SortHeader>,
        cell: ({ row }) => <span className="font-medium">{titleOf(row.original)}</span>,
      },
      {
        accessorKey: "status",
        header: ({ column }) => <SortHeader column={column}>{t("columns.status")}</SortHeader>,
        cell: ({ row }) => <Badge variant={row.original.status === "published" ? "success" : "secondary"}>{t(`statuses.${row.original.status}`)}</Badge>,
        filterFn: "equalsString",
        enableGlobalFilter: false,
      },
      {
        accessorKey: "visibility",
        header: ({ column }) => <SortHeader column={column}>{t("columns.visibility")}</SortHeader>,
        cell: ({ row }) => t(`visibilities.${row.original.visibility}`),
        filterFn: "equalsString",
        enableGlobalFilter: false,
      },
      {
        accessorKey: "showOnHome",
        header: ({ column }) => <SortHeader column={column}>{t("columns.home")}</SortHeader>,
        cell: ({ row }) => (row.original.showOnHome ? t("home.yes") : "-"),
        enableGlobalFilter: false,
      },
      {
        id: "publishedAt",
        accessorFn: (row) => row.publishedAt?.getTime() ?? 0,
        header: ({ column }) => <SortHeader column={column}>{t("columns.publishedAt")}</SortHeader>,
        cell: ({ row }) => (row.original.publishedAt ? <DateTime date={row.original.publishedAt} /> : "-"),
        enableGlobalFilter: false,
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{common("actions")}</span>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex items-center justify-end">
            <Button asChild variant="ghost" size="icon-sm">
              <Link
                href={`/news/${row.original.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("previewItem", { name: titleOf(row.original) })}
                title={t("preview")}
              >
                <Eye aria-hidden="true" />
              </Link>
            </Button>
            <RowActions name={titleOf(row.original)} onEdit={() => setEditing(row.original)} onDelete={() => setDeleting(row.original)} />
          </div>
        ),
      },
    ],
    [t, common],
  );

  async function confirmDelete() {
    if (!deleting) return;
    setDeletePending(true);
    const result = await removeNews(deleting.id).catch(() => null);
    setDeletePending(false);
    if (result?.ok) toast.success(common("deleted"));
    else deleteFailed(result);
    setDeleting(null);
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{t("addTitle")}</CardTitle>
          <CardDescription>{common("requiredNote")}</CardDescription>
        </CardHeader>
        <CardContent>
          <NewsForm onDone={() => {}} />
        </CardContent>
      </Card>

      <DataTable
        columns={columns}
        data={news}
        getRowId={(row) => row.id}
        empty={t("empty")}
        initialSorting={[{ id: "publishedAt", desc: true }]}
        toolbar={(table) => (
          <div className="flex flex-col gap-2 sm:flex-row">
            <SearchFilter table={table} placeholder={t("searchPlaceholder")} />
            <SelectFilter
              table={table}
              columnId="status"
              label={t("columns.status")}
              allLabel={t("allStatuses")}
              options={NEWS_STATUSES.map((value) => ({ value, label: t(`statuses.${value}`) }))}
            />
            <SelectFilter
              table={table}
              columnId="visibility"
              label={t("columns.visibility")}
              allLabel={t("allVisibilities")}
              options={NEWS_VISIBILITIES.map((value) => ({ value, label: t(`visibilities.${value}`) }))}
            />
          </div>
        )}
      />

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t("editTitle")}</DialogTitle>
            <DialogDescription>{common("requiredNote")}</DialogDescription>
          </DialogHeader>
          {editing ? <NewsForm key={editing.id} article={editing} onDone={() => setEditing(null)} /> : null}
        </DialogContent>
      </Dialog>

      <DeleteDialog
        open={!!deleting}
        name={deleting ? titleOf(deleting) : ""}
        pending={deletePending}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
