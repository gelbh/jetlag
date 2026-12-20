import { Box, Button, Group, NumberInput, Stack, Text, Textarea, TextInput } from "@mantine/core";
import { useRef, useState } from "react";
import {
  clampNoticeTtlSeconds,
  SESSION_NOTICE_TEXT_MAX,
  SESSION_NOTICE_TTL_DEFAULT,
  SESSION_NOTICE_TTL_MAX,
  SESSION_NOTICE_TTL_MIN,
  type SessionNoticeTone,
} from "@/domain/session/opsNotice";
import {
  OPS_NOTICE_TEMPLATE_ACTIVE_MAX,
  OPS_NOTICE_TEMPLATE_LABEL_MAX,
  type OpsNoticeTemplateRecord,
} from "@/domain/session/opsNoticeTemplates";
import {
  adminArchiveOpsNoticeTemplate,
  adminReorderOpsNoticeTemplates,
  adminUpsertOpsNoticeTemplate,
} from "@/services/admin/adminOpsNoticeTemplates";
import { AdminConfirm } from "../shared/AdminConfirm";
import { AdminSegmented } from "../shared/AdminSegmented";
import { DESK_HAIRLINE, DESK_RAISED_BUTTON } from "../shared/adminSurface";

interface AdminOpsNoticeTemplateManagerProps {
  templates: OpsNoticeTemplateRecord[] | null;
  loadFailed: boolean;
  refreshing: boolean;
  onTemplatesChanged: () => void;
}

interface TemplateForm {
  label: string;
  text: string;
  tone: SessionNoticeTone;
  ttlSeconds: number;
}

const EMPTY_FORM: TemplateForm = {
  label: "",
  text: "",
  tone: "info",
  ttlSeconds: SESSION_NOTICE_TTL_DEFAULT,
};

function errorMessage(err: unknown) {
  return err instanceof Error ? err.message : "That did not work. Try again.";
}

export function AdminOpsNoticeTemplateManager({
  templates,
  loadFailed,
  refreshing,
  onTemplatesChanged,
}: AdminOpsNoticeTemplateManagerProps) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<TemplateForm>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const pendingNewId = useRef<string | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<OpsNoticeTemplateRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mutate = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    let ok = true;
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
      ok = false;
    }
    onTemplatesChanged();
    setBusy(false);
    return ok;
  };

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setEditingId(null);
    pendingNewId.current = null;
  };

  const save = async () => {
    if (!editingId && pendingNewId.current == null) pendingNewId.current = crypto.randomUUID();
    const id = editingId ?? pendingNewId.current ?? crypto.randomUUID();
    const ok = await mutate(() =>
      adminUpsertOpsNoticeTemplate({
        id,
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

  const locked = busy || refreshing;
  const rowLocked = locked || loadFailed;
  const atCap = (templates?.length ?? 0) >= OPS_NOTICE_TEMPLATE_ACTIVE_MAX;
  const formIncomplete = form.label.trim() === "" || form.text.trim() === "";

  return (
    <Stack gap="xs" data-testid="admin-notice-template-manager">
      <Group>
        <Button
          size="xs"
          variant="default"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          styles={{ root: DESK_RAISED_BUTTON }}
        >
          {open ? "Hide" : "Manage templates"}
        </Button>
      </Group>
      {open ? (
        <Box style={{ padding: "10px 12px", borderRadius: 12, border: DESK_HAIRLINE }}>
          <Stack gap="sm">
            {loadFailed ? (
              <Group gap="xs">
                <Text size="sm" c="dimmed">
                  {templates == null ? "Templates unavailable." : "List may be out of date."}
                </Text>
                <Button
                  size="compact-xs"
                  variant="default"
                  disabled={refreshing}
                  onClick={onTemplatesChanged}
                  styles={{ root: DESK_RAISED_BUTTON }}
                >
                  Retry
                </Button>
              </Group>
            ) : null}
            {templates == null ? (
              loadFailed ? null : (
                <Text size="sm" c="dimmed" role="status">
                  Loading templates…
                </Text>
              )
            ) : templates.length === 0 ? (
              <Text size="sm" c="dimmed">
                No active templates. Add one below.
              </Text>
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
                      disabled={rowLocked || index === 0}
                      onClick={() => move(index, -1)}
                    >
                      ↑
                    </Button>
                    <Button
                      size="compact-xs"
                      variant="default"
                      aria-label={`Move ${template.label} down`}
                      disabled={rowLocked || index === templates.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      ↓
                    </Button>
                    <Button
                      size="compact-xs"
                      variant="default"
                      aria-label={`Edit ${template.label}`}
                      disabled={rowLocked}
                      onClick={() => startEdit(template)}
                    >
                      Edit
                    </Button>
                    <Button
                      size="compact-xs"
                      variant="default"
                      aria-label={`Archive ${template.label}`}
                      disabled={rowLocked}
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
              disabled={locked}
              onChange={(event) => setForm({ ...form, label: event.currentTarget.value })}
            />
            <Textarea
              label="Template message"
              value={form.text}
              maxLength={SESSION_NOTICE_TEXT_MAX}
              minRows={2}
              disabled={locked}
              onChange={(event) => setForm({ ...form, text: event.currentTarget.value })}
            />
            <Group align="flex-end" gap="sm" wrap="wrap">
              <Box
                component="fieldset"
                disabled={locked}
                style={{ flex: "1 1 160px", minWidth: 140, border: 0, margin: 0, padding: 0 }}
              >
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
                min={SESSION_NOTICE_TTL_MIN}
                max={SESSION_NOTICE_TTL_MAX}
                disabled={locked}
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
                  <Button size="sm" disabled={locked || formIncomplete} onClick={() => void save()}>
                    Save template
                  </Button>
                  <Button
                    size="sm"
                    variant="default"
                    disabled={locked}
                    onClick={resetForm}
                    styles={{ root: DESK_RAISED_BUTTON }}
                  >
                    Cancel edit
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    size="sm"
                    disabled={locked || atCap || templates == null || formIncomplete}
                    onClick={() => void save()}
                  >
                    Add template
                  </Button>
                  {atCap ? (
                    <Text size="xs" c="dimmed">
                      {OPS_NOTICE_TEMPLATE_ACTIVE_MAX} active max. Archive one to add.
                    </Text>
                  ) : null}
                </>
              )}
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
          const ok = await mutate(() => adminArchiveOpsNoticeTemplate(id));
          if (ok && editingId === id) resetForm();
        }}
      />
    </Stack>
  );
}
