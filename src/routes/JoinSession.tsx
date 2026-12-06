import { Box, Stack, Text, TextInput } from "@mantine/core";
import { useForm } from "@mantine/form";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { RolePicker } from "@/components/session/identity/RolePicker";
import { EntryAsyncButton } from "@/components/ui/entry/EntryAsyncButton";
import { EntryRouteShell } from "@/components/ui/entry/EntryRouteShell";
import {
  ErrorCallout,
  FieldError,
  InsetGroup,
  SectionLabel,
} from "@/components/ui/entry/entryChrome";
import { filledStyles, grayStyles } from "@/components/ui/entry/entryStyles";
import {
  type JoinSessionFormValues,
  joinSessionFormSchema,
} from "@/domain/session/join/joinSessionForm";
import type { PlayerRole } from "@/domain/session/players/playerRole";
import { normalizeRolePasscode } from "@/domain/session/players/rolePasscode";
import { useHydrated } from "@/hooks/app/useHydrated";
import { ANALYTICS_EVENTS, track } from "@/services/core/analytics/analytics";
import {
  isValidSessionCode,
  normalizeSessionCode,
  SESSION_CODE_INPUT_PLACEHOLDER,
} from "@/services/session/chrome/sessionCodes";
import { parseSessionInviteCode } from "@/services/session/chrome/sessionInviteUrl";
import { CastleSiegeSeatPicker } from "./join-session/CastleSiegeSeatPicker";
import { JoinSessionDetails } from "./join-session/JoinSessionDetails";
import { useJoinSession } from "./join-session/useJoinSession";

function validateJoinForm(values: JoinSessionFormValues) {
  const parsed = joinSessionFormSchema.safeParse(values);
  if (parsed.success) {
    return {};
  }
  const errors: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && errors[key] == null) {
      errors[key] = issue.message;
    }
  }
  return errors;
}

export function JoinSession() {
  const [searchParams] = useSearchParams();
  const hydrated = useHydrated();
  const codeFromQuery = hydrated ? searchParams.get("code") : null;

  const form = useForm<JoinSessionFormValues>({
    mode: "controlled",
    initialValues: {
      code: parseSessionInviteCode(codeFromQuery) ?? "",
      playerRole: null,
      castleSiegeRole: null,
      rolePasscode: "",
    },
    validate: validateJoinForm,
  });

  const code = form.values.code;
  const playerRole = form.values.playerRole;
  const castleSiegeRole = form.values.castleSiegeRole;
  const rolePasscode = form.values.rolePasscode;
  const [previewEnabledByTyping, setPreviewEnabledByTyping] = useState(false);
  const inviteFromQuery = parseSessionInviteCode(codeFromQuery);
  const suppressPreview = codeFromQuery == null ? !previewEnabledByTyping : false;

  const [prevCodeFromQuery, setPrevCodeFromQuery] = useState(codeFromQuery);
  if (codeFromQuery !== prevCodeFromQuery) {
    setPrevCodeFromQuery(codeFromQuery);
    setPreviewEnabledByTyping(false);
    if (inviteFromQuery) {
      form.setFieldValue("code", inviteFromQuery);
    } else if (codeFromQuery) {
      form.setFieldValue("code", "");
    }
  }

  const {
    previewSession,
    previewPremium,
    lookupLoading,
    castleSiegeJoin,
    needsRolePasscode,
    canRequestAccess,
    error,
    roleCodeFocusToken,
    roleCodeGateError,
    loading,
    joinBusy,
    requestBusy,
    formBusy,
    pendingRequest,
    runJoin,
    joinTask,
    onJoinValidationError,
    clearRoleCodeGateFeedback,
    handleRequestAccess,
    handleCancelRequest,
    waitingLeaderCopy,
  } = useJoinSession({
    code: suppressPreview ? "" : code,
    playerRole,
    castleSiegeRole,
    rolePasscode,
    onExistingRole: (role) => form.setFieldValue("playerRole", role),
    onExistingCastleSiegeRole: (seat) => form.setFieldValue("castleSiegeRole", seat),
  });

  const handleJoin = form.onSubmit(
    (values) => {
      if (values.playerRole == null && !castleSiegeJoin) {
        onJoinValidationError("Choose your side.");
        return;
      }
      if (castleSiegeJoin && values.castleSiegeRole == null) {
        onJoinValidationError("Choose your seat.");
        return;
      }
      runJoin(values);
    },
    (fieldErrors) => {
      let message = "Check the join form and try again.";
      if (typeof fieldErrors.code === "string" && fieldErrors.code) {
        message = fieldErrors.code;
      } else if (typeof fieldErrors.rolePasscode === "string" && fieldErrors.rolePasscode) {
        message = fieldErrors.rolePasscode;
      }
      onJoinValidationError(message);
    },
  );

  const { error: codeErrorRaw, ...codeFieldProps } = form.getInputProps("code");
  const { error: rolePasscodeErrorRaw, ...rolePasscodeFieldProps } =
    form.getInputProps("rolePasscode");
  const codeError = typeof codeErrorRaw === "string" ? codeErrorRaw : null;
  const rolePasscodeError = typeof rolePasscodeErrorRaw === "string" ? rolePasscodeErrorRaw : null;

  const previewReady = Boolean(previewSession) && !lookupLoading;
  const roleChosen = castleSiegeJoin ? castleSiegeRole != null : playerRole != null;
  const joinEnabled = previewReady && roleChosen && !joinBusy && !requestBusy && !lookupLoading;

  const passcodeHint = castleSiegeJoin
    ? castleSiegeRole === "observer" || castleSiegeRole === "referee"
      ? "Ask the host for the seat code."
      : "Ask a teammate on that team for the seat code."
    : playerRole === "observer"
      ? "Ask the host for the observer code."
      : "Ask a teammate on that side for the role code.";

  useEffect(() => {
    if (!needsRolePasscode || roleCodeFocusToken === 0) {
      return;
    }
    const input = document.getElementById("join-session-role-code");
    if (!(input instanceof HTMLInputElement)) {
      return;
    }
    input.scrollIntoView?.({ block: "center", behavior: "smooth" });
    input.focus();
  }, [needsRolePasscode, roleCodeFocusToken]);

  useEffect(() => {
    const input = document.getElementById("join-session-role-code");
    if (!(input instanceof HTMLInputElement)) {
      return;
    }
    if (roleCodeGateError) {
      input.setAttribute("aria-describedby", "join-session-role-code-error");
      return;
    }
    input.removeAttribute("aria-describedby");
  }, [roleCodeGateError, needsRolePasscode]);

  return (
    <EntryRouteShell title="Join" centerBody>
      <Stack gap={28}>
        <Text
          c="var(--color-field-ink-muted)"
          size="sm"
          style={{ lineHeight: 1.35, textWrap: "pretty", maxWidth: "22rem" }}
        >
          Enter the four-letter code from your host.
        </Text>

        {pendingRequest ? (
          <Stack gap="sm">
            <InsetGroup>
              <Box px="md" py="md">
                <Text fw={590} c="var(--color-field-ink)">
                  {waitingLeaderCopy(pendingRequest.role)}
                </Text>
                <Text size="sm" c="var(--color-field-ink-muted)" mt={6}>
                  Stay on this screen. You&apos;ll join automatically when the leader accepts.
                </Text>
              </Box>
            </InsetGroup>
            <EntryAsyncButton
              type="button"
              styles={grayStyles}
              onClick={() => void handleCancelRequest()}
              busy={requestBusy}
              unavailable={loading}
              idleLabel="Cancel request"
              busyLabel="Cancelling…"
              fullWidth
            />
            {error ? <ErrorCallout>{error}</ErrorCallout> : null}
          </Stack>
        ) : (
          <form onSubmit={handleJoin}>
            <Stack gap={22}>
              <Stack gap={8}>
                <SectionLabel>Session code</SectionLabel>
                <InsetGroup error={Boolean(codeError)}>
                  <TextInput
                    id="join-session-code"
                    aria-label="Session code"
                    aria-invalid={Boolean(codeError)}
                    {...codeFieldProps}
                    onChange={(event) => {
                      setPreviewEnabledByTyping(true);
                      form.setFieldValue("code", normalizeSessionCode(event.currentTarget.value));
                      form.setFieldValue("playerRole", null);
                      form.setFieldValue("castleSiegeRole", null);
                      form.setFieldValue("rolePasscode", "");
                    }}
                    maxLength={4}
                    placeholder={SESSION_CODE_INPUT_PLACEHOLDER}
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                    error={undefined}
                    styles={{
                      input: {
                        border: "none",
                        background: "transparent",
                        textAlign: "center",
                        fontFamily: "var(--font-mono)",
                        fontSize: "1.75rem",
                        fontWeight: 700,
                        letterSpacing: "0.28em",
                        minHeight: "3.5rem",
                        color: "var(--color-field-ink)",
                        paddingInline: "1rem",
                      },
                    }}
                  />
                </InsetGroup>
                <FieldError>{codeError}</FieldError>
                {lookupLoading ? (
                  <Text size="sm" c="var(--color-field-ink-muted)" px={4}>
                    Checking session…
                  </Text>
                ) : null}
                {!lookupLoading && isValidSessionCode(code) && !previewSession ? (
                  <Text size="sm" c="var(--color-field-ink-muted)" px={4}>
                    No session found for that code.
                  </Text>
                ) : null}
              </Stack>

              {previewSession ? (
                <>
                  <JoinSessionDetails session={previewSession} premium={previewPremium} />

                  {castleSiegeJoin ? (
                    <CastleSiegeSeatPicker
                      value={castleSiegeRole ?? null}
                      disabled={formBusy}
                      onChange={(seat) => {
                        track(ANALYTICS_EVENTS.role_selected, {
                          role: seat,
                          surface: "join",
                        });
                        form.setFieldValue("castleSiegeRole", seat);
                        form.setFieldValue("rolePasscode", "");
                      }}
                    />
                  ) : (
                    <RolePicker
                      value={playerRole}
                      includeObserver
                      disabled={formBusy}
                      onChange={(role: PlayerRole) => {
                        track(ANALYTICS_EVENTS.role_selected, {
                          role,
                          surface: "join",
                        });
                        form.setFieldValue("playerRole", role);
                        form.setFieldValue("rolePasscode", "");
                      }}
                    />
                  )}

                  {needsRolePasscode ? (
                    <Stack gap={8}>
                      <SectionLabel>{castleSiegeJoin ? "Seat code" : "Role code"}</SectionLabel>
                      <InsetGroup error={Boolean(rolePasscodeError || roleCodeGateError)}>
                        <TextInput
                          id="join-session-role-code"
                          aria-label={castleSiegeJoin ? "Seat code" : "Role code"}
                          {...rolePasscodeFieldProps}
                          onChange={(event) => {
                            form.setFieldValue(
                              "rolePasscode",
                              normalizeRolePasscode(event.currentTarget.value),
                            );
                            if (roleCodeGateError != null) {
                              clearRoleCodeGateFeedback();
                            }
                          }}
                          maxLength={4}
                          placeholder="Team code"
                          autoCapitalize="characters"
                          autoCorrect="off"
                          spellCheck={false}
                          error={rolePasscodeError || roleCodeGateError ? true : undefined}
                          withErrorStyles={false}
                          styles={{
                            input: {
                              border: "none",
                              background: "transparent",
                              textAlign: "center",
                              fontFamily: "var(--font-mono)",
                              fontSize: "1.25rem",
                              fontWeight: 700,
                              letterSpacing: "0.24em",
                              minHeight: "3.25rem",
                              color: "var(--color-field-ink)",
                              paddingInline: "1rem",
                            },
                          }}
                        />
                      </InsetGroup>
                      <FieldError>{rolePasscodeError}</FieldError>
                      {roleCodeGateError ? (
                        <ErrorCallout id="join-session-role-code-error">
                          {roleCodeGateError}
                        </ErrorCallout>
                      ) : null}
                      <Text size="xs" c="var(--color-field-ink-muted)" px={4}>
                        {passcodeHint}
                      </Text>
                    </Stack>
                  ) : null}

                  <Stack gap="sm">
                    <EntryAsyncButton
                      type="submit"
                      fullWidth
                      busy={joinBusy}
                      unavailable={!joinEnabled || requestBusy}
                      idleLabel="Join session"
                      busyLabel="Joining…"
                      styles={filledStyles}
                      task={joinTask}
                    />

                    {canRequestAccess ? (
                      <EntryAsyncButton
                        type="button"
                        fullWidth
                        styles={grayStyles}
                        onClick={() => void handleRequestAccess()}
                        busy={requestBusy}
                        unavailable={joinBusy || !roleChosen}
                        idleLabel="Request access"
                        busyLabel="Requesting…"
                      />
                    ) : null}

                    {error && error !== roleCodeGateError ? (
                      <ErrorCallout>{error}</ErrorCallout>
                    ) : null}
                  </Stack>
                </>
              ) : null}

              {!previewSession && error ? <ErrorCallout>{error}</ErrorCallout> : null}
            </Stack>
          </form>
        )}
      </Stack>
    </EntryRouteShell>
  );
}
