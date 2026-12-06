import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionRecord } from "@/domain/map/annotations";
import { JOIN_PREVIEW_PLACEHOLDER_AREA } from "@/domain/session/join/joinPreviewGameArea";
import { buildJoinPreviewSession } from "@/domain/session/join/joinPreviewSession";
import type { PlayerRole } from "@/domain/session/players/playerRole";
import { createTestRemoteSession } from "@/test/fixtures/sessions";
import { jetlagTheme } from "@/theme/theme";
import { JoinSession } from "./JoinSession";

const previewState = vi.hoisted(() => ({
  value: {
    previewSession: null as SessionRecord | null,
    previewPremium: false,
    lookupLoading: false,
    existingRole: null as PlayerRole | null,
    existingCastleSiegeRole: null,
  },
}));

const joinMocks = vi.hoisted(() => ({
  firebaseConfigured: false,
  joinRemoteSessionByCode: vi.fn(),
  ensureFreshAnonymousUser: vi.fn(async () => ({ uid: "u1" })),
}));

vi.mock("@/hooks/navigation/useAppNavigate", () => ({
  useAppNavigate: () => vi.fn(),
}));

vi.mock("@/hooks/session/lifecycle/useJoinSessionPreview", () => ({
  useJoinSessionPreview: () => previewState.value,
}));

vi.mock("@/services/core/firebase/firebase", () => ({
  isFirebaseConfigured: () => joinMocks.firebaseConfigured,
  ensureFreshAnonymousUser: (...args: unknown[]) =>
    joinMocks.ensureFreshAnonymousUser(...(args as [])),
}));

vi.mock("@/services/firestore/firestoreAnnotations", () => ({
  joinRemoteSessionByCode: (...args: unknown[]) =>
    joinMocks.joinRemoteSessionByCode(...(args as [])),
  waitForServerHiderRole: vi.fn(),
  getRemoteSessionByIdFromServer: vi.fn(),
  lookupRemoteSessionByCode: vi.fn(),
}));

function renderJoin() {
  return render(
    <MantineProvider theme={jetlagTheme} forceColorScheme="dark">
      <MemoryRouter>
        <JoinSession />
      </MemoryRouter>
    </MantineProvider>,
  );
}

beforeEach(() => {
  previewState.value = {
    previewSession: null,
    previewPremium: false,
    lookupLoading: false,
    existingRole: null,
    existingCastleSiegeRole: null,
  };
  joinMocks.firebaseConfigured = false;
  joinMocks.joinRemoteSessionByCode.mockReset();
  joinMocks.ensureFreshAnonymousUser.mockClear();
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

describe("JoinSession", () => {
  it("renders session code without Continue or Join before a preview", () => {
    renderJoin();

    expect(screen.getByLabelText(/session code/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^continue$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^join session$/i })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^join$/i })).toBeInTheDocument();
  });

  it("shows session details and RolePicker when preview resolves", () => {
    previewState.value = {
      ...previewState.value,
      previewSession: createTestRemoteSession({
        gameAreaLabel: "Sydney, Australia",
        gameSize: "medium",
        memberRoles: {},
      }),
    };

    renderJoin();
    fireEvent.change(screen.getByLabelText(/session code/i), { target: { value: "ABCD" } });

    expect(screen.getByText("Classic Jet Lag")).toBeInTheDocument();
    expect(screen.getByText(/Location: Sydney, Australia/)).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: /Player side/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^join session$/i })).toBeDisabled();
  });

  it("enables Join after a role is chosen", () => {
    previewState.value = {
      ...previewState.value,
      previewSession: createTestRemoteSession({ memberRoles: {} }),
    };

    renderJoin();
    fireEvent.change(screen.getByLabelText(/session code/i), { target: { value: "ABCD" } });
    fireEvent.click(screen.getByRole("radio", { name: /^Seeker\./i }));

    expect(screen.getByRole("button", { name: /^join session$/i })).not.toBeDisabled();
    expect(screen.queryByLabelText(/role code/i)).not.toBeInTheDocument();
  });

  it("hides role code until a side is chosen even when seeker is occupied", () => {
    previewState.value = {
      ...previewState.value,
      previewSession: createTestRemoteSession({ memberRoles: { host: "seeker" } }),
    };

    renderJoin();
    fireEvent.change(screen.getByLabelText(/session code/i), { target: { value: "ABCD" } });

    expect(screen.queryByLabelText(/role code/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /request access/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: /^Seeker\./i }));

    expect(screen.getByLabelText(/role code/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /request access/i })).toBeInTheDocument();
  });

  it("asks for a teammate's code when the chosen side is occupied", () => {
    previewState.value = {
      ...previewState.value,
      previewSession: createTestRemoteSession({ memberRoles: { leader: "hider" } }),
    };

    renderJoin();
    fireEvent.change(screen.getByLabelText(/session code/i), { target: { value: "ABCD" } });
    fireEvent.click(screen.getByRole("radio", { name: /^Hider\./i }));

    expect(screen.getByText("Ask a teammate on that side for the role code.")).toBeInTheDocument();
    expect(screen.queryByText(/Leave it blank only if/)).not.toBeInTheDocument();
  });

  it("keeps Observer in the same row as Seeker and Hider", () => {
    previewState.value = {
      ...previewState.value,
      previewSession: createTestRemoteSession({ memberRoles: {} }),
    };

    renderJoin();
    fireEvent.change(screen.getByLabelText(/session code/i), { target: { value: "ABCD" } });

    const group = screen.getByRole("radiogroup", { name: /Player side/i });
    expect(screen.getByRole("radio", { name: /^Seeker\./i })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^Hider\./i })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^Observer\./i })).toBeInTheDocument();
    expect(group.className).toContain("grid-cols-3");
  });

  it("does not show role code when occupancy is unknown", () => {
    previewState.value = {
      ...previewState.value,
      previewSession: createTestRemoteSession({
        gameArea: JOIN_PREVIEW_PLACEHOLDER_AREA,
        memberRoles: {},
      }),
    };

    renderJoin();
    fireEvent.change(screen.getByLabelText(/session code/i), { target: { value: "ABCD" } });
    fireEvent.click(screen.getByRole("radio", { name: /^Seeker\./i }));

    expect(screen.queryByLabelText(/role code/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Leave it blank only if/)).not.toBeInTheDocument();
  });

  it("shows role code after server requires it when occupancy is unknown", async () => {
    joinMocks.firebaseConfigured = true;
    joinMocks.joinRemoteSessionByCode.mockRejectedValue(
      new Error("Enter the role code for that side.", {
        cause: Object.assign(new Error("Role code is required."), {
          code: "functions/invalid-argument",
        }),
      }),
    );
    previewState.value = {
      ...previewState.value,
      previewSession: createTestRemoteSession({
        gameArea: JOIN_PREVIEW_PLACEHOLDER_AREA,
        memberRoles: {},
      }),
    };

    renderJoin();
    fireEvent.change(screen.getByLabelText(/session code/i), { target: { value: "ABCD" } });
    fireEvent.click(screen.getByRole("radio", { name: /^Seeker\./i }));
    expect(screen.queryByLabelText(/role code/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^join session$/i }));

    await waitFor(() => {
      expect(screen.getByText("Enter the role code for that side.")).toBeInTheDocument();
    });
    expect(screen.getByLabelText(/role code/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /request access/i })).toBeInTheDocument();
  });

  it("focuses and scrolls to the role code field after a role-code gate", async () => {
    const scrollIntoView = vi.fn();
    const originalScrollIntoView = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "scrollIntoView",
    );
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      writable: true,
      value: scrollIntoView,
    });
    try {
      joinMocks.firebaseConfigured = true;
      joinMocks.joinRemoteSessionByCode.mockRejectedValue(
        new Error("Enter the role code for that side.", {
          cause: Object.assign(new Error("Role code is required."), {
            code: "functions/invalid-argument",
          }),
        }),
      );
      previewState.value = {
        ...previewState.value,
        previewSession: createTestRemoteSession({
          gameArea: JOIN_PREVIEW_PLACEHOLDER_AREA,
          memberRoles: {},
        }),
      };

      renderJoin();
      fireEvent.change(screen.getByLabelText(/session code/i), { target: { value: "ABCD" } });
      fireEvent.click(screen.getByRole("radio", { name: /^Seeker\./i }));
      fireEvent.click(screen.getByRole("button", { name: /^join session$/i }));

      await waitFor(() => {
        expect(screen.getByLabelText(/role code/i)).toHaveFocus();
      });
      const roleCodeInput = screen.getByLabelText(/role code/i);
      expect(scrollIntoView).toHaveBeenCalled();
      expect(screen.getByText("Enter the role code for that side.")).toBeInTheDocument();
      expect(roleCodeInput).toHaveAttribute("aria-invalid", "true");
      expect(roleCodeInput).toHaveAttribute("aria-describedby", "join-session-role-code-error");
      const gateError = screen.getByText("Enter the role code for that side.");
      expect(
        roleCodeInput.compareDocumentPosition(gateError) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        screen.getByRole("button", { name: /^join session$/i }).compareDocumentPosition(gateError) &
          Node.DOCUMENT_POSITION_PRECEDING,
      ).toBeTruthy();
    } finally {
      if (originalScrollIntoView) {
        Object.defineProperty(HTMLElement.prototype, "scrollIntoView", originalScrollIntoView);
      } else {
        Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
      }
    }
  });

  it("shows Castle Siege details and seat picker without Continue", () => {
    previewState.value = {
      ...previewState.value,
      previewSession: createTestRemoteSession({
        mode: "castleSiege",
        seriesLength: 3,
      }),
    };

    renderJoin();
    fireEvent.change(screen.getByLabelText(/session code/i), { target: { value: "ABCD" } });

    expect(screen.getByText("Castle Siege")).toBeInTheDocument();
    expect(screen.getByText("Best of 3")).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: /Castle Siege seat/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^continue$/i })).not.toBeInTheDocument();
  });

  it("shows Castle Siege seat picker for code-record-shaped preview", () => {
    previewState.value = {
      ...previewState.value,
      previewSession: buildJoinPreviewSession("sess-1", "ABCD", {
        hostUid: "host",
        mode: "castleSiege",
        seriesLength: 3,
      }),
    };

    renderJoin();
    fireEvent.change(screen.getByLabelText(/session code/i), { target: { value: "ABCD" } });

    expect(screen.getByText("Castle Siege")).toBeInTheDocument();
    expect(screen.getByText("Best of 3")).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: /Castle Siege seat/i })).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: /Player side/i })).not.toBeInTheDocument();
  });
});
