import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type BoardEconomyState,
  createInitialBoardEconomyState,
} from "../../../domain/boardEconomy";
import { useSessionStore } from "../../../state/sessionStore";
import { createTestRemoteSession } from "../../../test/fixtures/sessions";
import { resetAllStores } from "../../../test/helpers/storeReset";
import { useBoardEconomy } from "./useBoardEconomy";

const ensureBoardEconomyState = vi.hoisted(() =>
  vi.fn(
    async (): Promise<BoardEconomyState> => ({
      hand: [],
      handLimit: 5,
      deck: [],
      discard: [],
      activeCurses: [],
      pendingPick: null,
    }),
  ),
);
const subscribeBoardEconomyState = vi.hoisted(() =>
  vi.fn((_sessionId: string, onChange: (state: unknown) => void) => {
    onChange({
      hand: [],
      handLimit: 5,
      deck: [],
      discard: [],
      pendingPick: null,
    });
    return vi.fn();
  }),
);
const writeBoardEconomyState = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock("../../../services/firestore/boardEconomy", () => ({
  ensureBoardEconomyState,
  subscribeBoardEconomyState,
  writeBoardEconomyState,
}));

describe("useBoardEconomy", () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
    useSessionStore.getState().setSession(createTestRemoteSession({ roundNumber: 2 }));
  });

  it("reseeds board economy with seed:roundNumber", async () => {
    renderHook(() =>
      useBoardEconomy({
        sessionId: "remote-session-1",
        enabled: true,
        seed: "board-seed",
      }),
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(ensureBoardEconomyState).toHaveBeenCalledWith("remote-session-1", "board-seed:2");
  });

  it("reports granted false and does not write when a pick is already pending", async () => {
    ensureBoardEconomyState.mockResolvedValue({
      ...createInitialBoardEconomyState("blocked"),
      pendingPick: { drawn: [], keep: 1, cyclesRemaining: [] },
    });
    const { result } = renderHook(() =>
      useBoardEconomy({
        sessionId: "remote-session-1",
        enabled: true,
        seed: "board-seed",
      }),
    );

    let reward: { granted: boolean; needsPick: boolean } | null = null;
    await act(async () => {
      reward = await result.current.applyAnswerReward("radar", 2, 1);
    });

    expect(reward).toMatchObject({ granted: false, needsPick: true });
    expect(writeBoardEconomyState).not.toHaveBeenCalled();
  });

  it("reports granted true when the reward draw is applied", async () => {
    ensureBoardEconomyState.mockResolvedValue(createInitialBoardEconomyState("reward"));
    const { result } = renderHook(() =>
      useBoardEconomy({
        sessionId: "remote-session-1",
        enabled: true,
        seed: "board-seed",
      }),
    );

    let reward: { granted: boolean; needsPick: boolean } | null = null;
    await act(async () => {
      reward = await result.current.applyAnswerReward("radar", 2, 1);
    });

    expect(reward).toMatchObject({ granted: true });
    expect(writeBoardEconomyState).toHaveBeenCalled();
  });
});
