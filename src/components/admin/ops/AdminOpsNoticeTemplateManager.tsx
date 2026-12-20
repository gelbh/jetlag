import { Box, Button, Group, NumberInput, Stack, Text, Textarea, TextInput } from "@mantine/core";
import { useState } from "react";
import {
  clampNoticeTtlSeconds,
  SESSION_NOTICE_TEXT_MAX,
  SESSION_NOTICE_TTL_DEFAULT,
  type SessionNoticeTone,
} from "@/domain/session/opsNotice";
import {
  OPS_NOTICE_TEMPLATE_ACTIVE_MAX,
  OPS_NOTICE_TEMPLATE_LABEL_MAX,
  type OpsNoticeTemplateRecord,
} from "@/domain/session/opsNoticeTemplates";
import {
  adminArchiveOpsNoticeTemplate,
  adminListOpsNoticeTemplates,
  adminReorderOpsNoticeTemplates,
  adminUpsertOpsNoticeTemplate,
} from "@/services/admin/adminOpsNoticeTemplates";
import { AdminConfirm } from "../shared/AdminConfirm";
import { AdminSegmented } from "../shared/AdminSegmented";
import { DESK_HAIRLINE, DESK_RAISED_BUTTON } from "../shared/adminSurface";

interface AdminOpsNoticeTemplateManagerProps {
  onTemplatesChanged: () => void;
}

const EMPTY_FORM = {
  label: "",
  text: "",
  tone: "info" as SessionNoticeTone,
  ttlSeconds: SESSION_NOTICE_TTL_DEFAULT,
};

function errorMessage(err: unknown) {
  return err instanceof Error ? err.message : "That did not work. Try again.";
}

export function AdminOpsNoticeTemplateManager({
  onTemplatesChanged,
}: AdminOpsNoticeTemplateManagerProps) {
  const [open, setOpen] = useState(false);
  const [templates, setTemplates] = useState<OpsNoticeTemplateRecord[] | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<OpsNoticeTemplateRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = async () => {
    try {
      setTemplates(await adminListOpsNoticeTemplates({ includeArchived: false }));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const mutate = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
      return false;
    }
    await reload();
    onTemplatesChanged();
    setBusy(false);
    return true;
  };

  const toggle = () => {
    if (!open && templates == null) void reload();
    setOpen(!open);
  };

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setEditingId(null);
  };

  const save = async () => {
    const ok = await mutate(() =>
      adminUpsertOpsNoticeTemplate({
        id: editingId ?? crypto.randomUUID(),
        label: form.label,
        text: form.text,
        tone: form.tone,
        ttlSeconds: clampNoticeTtlSeconds(form.ttlSeconds),
      }),
    );
    if (ok) resetForm();
  };

  const startEdit = (template: OpsNoticeTemplateRecord) => {
    setEditingId(template.id);
    setForm({
      label: template.label,
      text: template.text,
      tone: template.tone,
      ttlSeconds: template.ttlSeconds,
    });
  };

  const move = (index: number, delta: -1 | 1) => {
    if (!templates) return;
    const ids = templates.map((template) => template.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(index + delta, 0, moved);
    void mutate(() => adminReorderOpsNoticeTemplates(ids));
  };

  const atCap = (templates?.length ?? 0) >= OPS_NOTICE_TEMPLATE_ACTIVE_MAX;
  const formIncomplete = form.label.trim() === "" || form.text.trim() === "";

  return (
    <Stack gap="xs" data-testid="admin-notice-template-manager">
      <Group>
        <Button
          size="xs"
          variant="default"
          aria-expanded={open}
          onClick={toggle}
          styles={{ root: DESK_RAISED_BUTTON }}
        >
          {open ? "Hide" : "Manage templates"}
        </Button>
      </Group>
      {open ? (
        <Box style={{ padding: "10px 12px", borderRadius: 12, border: DESK_HAIRLINE }}>
          <Stack gap="sm">
            {templates == null ? (
              error ? null : (
                <Text size="sm" c="dimmed" role="status">
                  Loading templates…
                </Text>
              )
            ) : (
              <Stack component="ul" gap={6} aria-label="Managed templates" m={0} p={0}>
                {templates.map((template, index) => (
                  <Group
                    component="li"
                    key={template.id}
                    gap={6}
                    wrap="nowrap"
                    style={{ listStyle: "none" }}
                  >
                    <Text size="sm" fw={600} style={{ flex: 1, minWidth: 0 }} truncate>
                      {template.label}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {template.tone} · {template.ttlSeconds}s
                    </Text>
                    <Button
                      size="compact-xs"
                      variant="default"
                      aria-label={`Move ${template.label} up`}
                      disabled={busy || index === 0}
                      onClick={() => move(index, -1)}
                    >
                      ↑
                    </Button>
                    <Button
                      size="compact-xs"
                      variant="default"
                      aria-label={`Move ${template.label} down`}
                      disabled={busy || index === templates.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      ↓
                    </Button>
                    <Button
                      size="compact-xs"
                      variant="default"
                      aria-label={`Edit ${template.label}`}
                      disabled={busy}
                      onClick={() => startEdit(template)}
                    >
                      Edit
                    </Button>
                    <Button
                      size="compact-xs"
                      variant="default"
                      aria-label={`Archive ${template.label}`}
                      disabled={busy}
                      onClick={() => setArchiveTarget(template)}
                    >
                      Archive
                    </Button>
                  </Group>
                ))}
              </Stack>
            )}
            <TextInput
              label="Template label"
              value={form.label}
              maxLength={OPS_NOTICE_TEMPLATE_LABEL_MAX}
              onChange={(event) => setForm({ ...form, label: event.currentTarget.value })}
            />
            <Textarea
              label="Template message"
              value={form.text}
              maxLength={SESSION_NOTICE_TEXT_MAX}
              minRows={2}
              onChange={(event) => setForm({ ...form, text: event.currentTarget.value })}
            />
            <Group align="flex-end" gap="sm" wrap="wrap">
              <Box style={{ flex: "1 1 160px", minWidth: 140 }}>
                <AdminSegmented
                  aria-label="Template tone"
                  value={form.tone}
                  onChange={(value) => setForm({ ...form, tone: value as SessionNoticeTone })}
                  data={[
                    { label: "Info", value: "info" },
                    { label: "Warn", value: "warn" },
                  ]}
                  fullWidth
                />
              </Box>
              <NumberInput
                label="Template TTL seconds"
                value={form.ttlSeconds}
                onChange={(value) =>
                  setForm({
                    ...form,
                    ttlSeconds: typeof value === "number" ? value : SESSION_NOTICE_TTL_DEFAULT,
                  })
                }
                min={10}
                max={120}
                style={{ flex: "0 0 120px" }}
              />
            </Group>
            {error ? (
              <Text size="sm" c="halt" role="alert">
                {error}
              </Text>
            ) : null}
            <Group gap="xs">
              {editingId ? (
                <>
                  <Button size="sm" disabled={busy || formIncomplete} onClick={() => void save()}>
                    Save template
                  </Button>
                  <Button
                    size="sm"
                    variant="default"
                    onClick={resetForm}
                    styles={{ root: DESK_RAISED_BUTTON }}
                  >
                    Cancel edit
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  disabled={busy || atCap || templates == null || formIncomplete}
                  onClick={() => void save()}
                >
                  Add template
                </Button>
              )}
              {atCap && !editingId ? (
                <Text size="xs" c="dimmed">
                  {OPS_NOTICE_TEMPLATE_ACTIVE_MAX} active max. Archive one to add.
                </Text>
              ) : null}
            </Group>
          </Stack>
        </Box>
      ) : null}
      <AdminConfirm
        opened={archiveTarget != null}
        title="Archive template?"
        consequence={`“${archiveTarget?.label ?? ""}” leaves the chip row. Notices already sent stay as they are.`}
        confirmLabel="Archive template"
        destructive
        onClose={() => setArchiveTarget(null)}
        onConfirm={async () => {
          if (!archiveTarget) return;
          const { id } = archiveTarget;
          if (editingId === id) resetForm();
          await adminArchiveOpsNoticeTemplate(id);
          await reload();
          onTemplatesChanged();
        }}
      />
    </Stack>
  );
}
