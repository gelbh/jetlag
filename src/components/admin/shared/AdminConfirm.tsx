import { Button, Group, Modal, Stack, Text, TextInput } from "@mantine/core";
import { useEffect, useState } from "react";

export interface AdminConfirmProps {
  opened: boolean;
  title: string;
  consequence: string;
  confirmLabel: string;
  busyLabel?: string;
  destructive?: boolean;
  confirmPhrase?: string;
  confirmInputLabel?: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}

export function AdminConfirm({
  opened,
  title,
  consequence,
  confirmLabel,
  busyLabel = "Working…",
  destructive = false,
  confirmPhrase,
  confirmInputLabel = "Type to confirm",
  onConfirm,
  onClose,
}: AdminConfirmProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [phraseInput, setPhraseInput] = useState("");

  useEffect(() => {
    if (!opened) {
      setPhraseInput("");
      setError(null);
      setBusy(false);
    }
  }, [opened]);

  const phraseOk = confirmPhrase == null || phraseInput.trim() === confirmPhrase;
  const confirmDisabled = busy || !phraseOk;

  const close = () => {
    if (busy) return;
    setError(null);
    onClose();
  };

  const confirm = async () => {
    if (!phraseOk) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      setBusy(false);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That did not work. Try again.");
      setBusy(false);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={close}
      title={title}
      centered
      closeOnClickOutside={!busy}
      closeOnEscape={!busy}
    >
      <Stack gap="md">
        <Text size="sm">{consequence}</Text>
        {confirmPhrase != null ? (
          <TextInput
            label={confirmInputLabel}
            value={phraseInput}
            onChange={(event) => setPhraseInput(event.currentTarget.value)}
            autoComplete="off"
            data-autofocus
          />
        ) : null}
        {error ? (
          <Text size="sm" c="halt" role="alert">
            {error}
          </Text>
        ) : null}
        <Group justify="flex-end" gap="xs">
          <Button
            variant="default"
            onClick={close}
            disabled={busy}
            data-autofocus={confirmPhrase == null ? true : undefined}
          >
            Cancel
          </Button>
          <Button
            color={destructive ? "halt" : undefined}
            disabled={confirmDisabled}
            onClick={() => void confirm()}
          >
            {busy ? busyLabel : confirmLabel}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
