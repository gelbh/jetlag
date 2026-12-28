import {
  Box,
  Button,
  Group,
  NumberInput,
  Stack,
  Text,
  Textarea,
  UnstyledButton,
} from "@mantine/core";
import { useEffect, useState } from "react";
import {
  clampNoticeTtlSeconds,
  normalizeNoticeText,
  SESSION_NOTICE_TEXT_MAX,
  SESSION_NOTICE_TTL_DEFAULT,
  type SessionNoticeDraft,
  type SessionNoticeTone,
} from "@/domain/session/opsNotice";
import {
  OPS_NOTICE_TEMPLATES,
  type OpsNoticeTemplate,
  type OpsNoticeTemplateRecord,
} from "@/domain/session/opsNoticeTemplates";
import { adminListOpsNoticeTemplates } from "@/services/admin/adminOpsNoticeTemplates";
import { adminPublishSessionNotice } from "@/services/admin/adminSessionNotices";
import { AdminConfirm } from "../shared/AdminConfirm";
import { AdminSegmented } from "../shared/AdminSegmented";
import { DESK_HAIRLINE, DESK_RAISED_BUTTON, DESK_SELECTED_BG } from "../shared/adminSurface";
import { AdminOpsNoticeTemplateManager } from "./AdminOpsNoticeTemplateManager";

interface AdminNoticeComposerProps {
  sessionId: string;
  draft: SessionNoticeDraft | null;
  onDraftChange: (draft: SessionNoticeDraft | null) => void;
  onSent?: (summary: string) => void;
  embedded?: boolean;
}

export function AdminNoticeComposer({
  sessionId,
  draft,
  onDraftChange,
  onSent,
  embedded = false,
}: AdminNoticeComposerProps) {
  const [text, setText] = useState("");
  const [tone, setTone] = useState<SessionNoticeTone>("info");
  const [ttlSeconds, setTtlSeconds] = useState(SESSION_NOTICE_TTL_DEFAULT);
  const [sendOpen, setSendOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [templateLoadFailed, setTemplateLoadFailed] = useState(false);
  const [records, setRecords] = useState<OpsNoticeTemplateRecord[] | null>(null);
  const [templatesVersion, setTemplatesVersion] = useState(0);
  const [templatesRefreshing, setTemplatesRefreshing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    adminListOpsNoticeTemplates()
      .then((next) => {
        if (cancelled) return;
        setTemplateLoadFailed(false);
        setRecords(next);
        setTemplatesRefreshing(false);
      })
      .catch(() => {
        if (cancelled) return;
        setTemplateLoadFailed(true);
        setTemplatesRefreshing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [templatesVersion]);

  const preview = () => {
    const normalized = normalizeNoticeText(text);
    if (!normalized) {
      setFormError(`Enter 1–${SESSION_NOTICE_TEXT_MAX} characters.`);
      return;
    }
    setFormError(null);
    onDraftChange({
      text: normalized,
      tone,
      ttlSeconds: clampNoticeTtlSeconds(ttlSeconds),
    });
  };

  const cancel = () => {
    onDraftChange(null);
    setFormError(null);
  };

  const applyTemplate = (template: OpsNoticeTemplate) => {
    setText(template.text);
    setTone(template.tone);
    setTtlSeconds(clampNoticeTtlSeconds(template.ttlSeconds));
    setFormError(null);
    if (draft) onDraftChange(null);
  };

  return (
    <Stack gap="sm" data-testid="admin-notice-composer">
      {embedded ? null : (
        <Text size="sm" fw={600}>
          Session notice
        </Text>
      )}
      <Group gap={6} role="group" aria-label="Notice templates">
        {(records ?? OPS_NOTICE_TEMPLATES).map((template) => (
          <UnstyledButton
            key={template.id}
            type="button"
            onClick={() => applyTemplate(template)}
            style={{
              ...DESK_RAISED_BUTTON,
              height: 28,
              padding: "0 10px",
              borderRadius: 999,
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            {template.label}
          </UnstyledButton>
        ))}
      </Group>
      {templateLoadFailed ? (
        <Text size="sm" c="halt" role="status">
          {records == null
            ? "Could not load templates. Showing defaults."
            : "Could not refresh templates."}
        </Text>
      ) : null}
      <AdminOpsNoticeTemplateManager
        templates={records}
        loadFailed={templateLoadFailed}
        refreshing={templatesRefreshing}
        onTemplatesChanged={() => {
          setTemplatesRefreshing(true);
          setTemplatesVersion((version) => version + 1);
        }}
      />

      <Textarea
        label="Message"
        description={`Max ${SESSION_NOTICE_TEXT_MAX} characters`}
        value={text}
        onChange={(event) => {
          setText(event.currentTarget.value);
          if (draft) onDraftChange(null);
        }}
        minRows={2}
        maxLength={SESSION_NOTICE_TEXT_MAX}
      />
      <Group align="flex-end" gap="sm" wrap="wrap">
        <Box style={{ flex: "1 1 160px", minWidth: 140 }}>
          <AdminSegmented
            aria-label="Notice tone"
            value={tone}
            onChange={(value) => {
              setTone(value as SessionNoticeTone);
              if (draft) onDraftChange(null);
            }}
            data={[
              { label: "Info", value: "info" },
              { label: "Warn", value: "warn" },
            ]}
            fullWidth
          />
        </Box>
        <NumberInput
          label="TTL seconds"
          value={ttlSeconds}
          onChange={(value) => {
            setTtlSeconds(typeof value === "number" ? value : SESSION_NOTICE_TTL_DEFAULT);
            if (draft) onDraftChange(null);
          }}
          min={10}
          max={120}
          style={{ flex: "0 0 120px" }}
        />
      </Group>
      {formError ? (
        <Text size="sm" c="halt" role="alert">
          {formError}
        </Text>
      ) : null}
      {draft ? (
        <Box
          style={{
            padding: "12px 14px",
            borderRadius: 12,
            border: DESK_HAIRLINE,
            background: DESK_SELECTED_BG,
          }}
        >
          <Stack gap="xs">
            <Text size="sm" fw={600} style={{ color: "var(--color-flag)" }} role="status">
              Preview - not sent ({draft.ttlSeconds}s, {draft.tone})
            </Text>
            <Text size="sm" style={{ color: "var(--color-ink)" }}>
              {draft.text}
            </Text>
            <Group gap="xs">
              <Button size="sm" onClick={() => setSendOpen(true)} data-testid="admin-notice-send">
                Send
              </Button>
              <Button
                size="sm"
                variant="default"
                onClick={cancel}
                styles={{ root: DESK_RAISED_BUTTON }}
              >
                Cancel
              </Button>
            </Group>
          </Stack>
        </Box>
      ) : (
        <Group gap="xs">
          <Button
            size="sm"
            variant="default"
            onClick={preview}
            data-testid="admin-notice-preview"
            styles={{ root: DESK_RAISED_BUTTON }}
          >
            Preview
          </Button>
        </Group>
      )}

      <AdminConfirm
        opened={sendOpen && draft != null}
        title="Send session notice?"
        consequence={`Players see “${draft?.text ?? ""}” for about ${draft?.ttlSeconds ?? 0} seconds.`}
        confirmLabel="Send notice"
        onClose={() => setSendOpen(false)}
        onConfirm={async () => {
          if (!draft) return;
          await adminPublishSessionNotice(sessionId, draft);
          onSent?.(`notice · ${draft.tone} · ${draft.ttlSeconds}s`);
          onDraftChange(null);
          setText("");
        }}
      />
    </Stack>
  );
}
