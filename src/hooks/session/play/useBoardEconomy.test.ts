import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type BoardCardInstance,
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
      spentQuestionIds: [],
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
const writeBoardEconomyState = vi.hoisted(() =>
  vi.fn(async (_sessionId: string, _state: BoardEconomyState) => undefined),
);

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

  function veto(instanceId: string): BoardCardInstance {
    return { instanceId, def: { kind: "powerUp", id: "veto" } };
  }

  function publishEconomy(state: BoardEconomyState) {
    subscribeBoardEconomyState.mockImplementation(
      (_sessionId: string, onChange: (next: unknown) => void) => {
        onChange(state);
        return vi.fn();
      },
    );
  }

  async function renderReady(state: BoardEconomyState) {
    ensureBoardEconomyState.mockResolvedValue(state);
    publishEconomy(state);
    const hook = renderHook(() =>
      useBoardEconomy({
        sessionId: "remote-session-1",
        enabled: true,
        seed: "board-seed",
      }),
    );
    await act(async () => {
      await Promise.resolve();
    });
    return hook;
  }

  it("spends one matching card without waiting for the economy write to ack", async () => {
    writeBoardEconomyState.mockImplementation(() => new Promise(() => {}));
    const state = {
      ...createInitialBoardEconomyState("spend"),
      hand: [veto("v1"), veto("v2")],
      spentQuestionIds: [] as string[],
    };
    ensureBoardEconomyState.mockResolvedValue(state);
    const { result } = await renderReady(state);

    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.spendQuestionCard("veto", "pq-1");
    });

    expect(outcome).toBe("spent");
    expect(writeBoardEconomyState).toHaveBeenCalledTimes(1);
    const written = writeBoardEconomyState.mock.calls[0]?.[1];
    expect(written?.hand.map((card) => card.instanceId)).toEqual(["v2"]);
    expect(written.spentQuestionIds).toEqual(["pq-1"]);

    let again: string | undefined;
    await act(async () => {
      again = await result.current.spendQuestionCard("veto", "pq-1");
    });
    expect(again).toBe("absent");
    expect(writeBoardEconomyState).toHaveBeenCalledTimes(1);
    expect(result.current.state?.hand.map((card) => card.instanceId)).toEqual(["v2"]);
  });

  it("returns absent when the question was already spent and does not remove the other card", async () => {
    const state = {
      ...createInitialBoardEconomyState("idem"),
      hand: [veto("v1"), veto("v2")],
      spentQuestionIds: ["pq-1"],
    };
    const { result } = await renderReady(state);

    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.spendQuestionCard("veto", "pq-1");
    });

    expect(outcome).toBe("absent");
    expect(writeBoardEconomyState).not.toHaveBeenCalled();
    expect(result.current.state?.hand).toHaveLength(2);
  });

  it("returns transient blocked while a pick is pending and does not write", async () => {
    const state = {
      ...createInitialBoardEconomyState("pick"),
      hand: [veto("v1")],
      pendingPick: { drawn: [], keep: 0, cyclesRemaining: [] },
      spentQuestionIds: [] as string[],
    };
    const { result } = await renderReady(state);

    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.spendQuestionCard("veto", "pq-1");
    });

    expect(outcome).toBe("blocked");
    expect(result.current.readSpendBlockReason()).toBe("transient");
    expect(writeBoardEconomyState).not.toHaveBeenCalled();
  });

  it("returns transient blocked before the economy subscription is ready", async () => {
    subscribeBoardEconomyState.mockImplementation(() => vi.fn());
    ensureBoardEconomyState.mockImplementation(() => new Promise(() => {}));
    const { result } = renderHook(() =>
      useBoardEconomy({
        sessionId: "remote-session-1",
        enabled: true,
        seed: "board-seed",
      }),
    );

    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.spendQuestionCard("veto", "pq-1");
    });

    expect(outcome).toBe("blocked");
    expect(result.current.readSpendBlockReason()).toBe("transient");
  });

  it("trims the oldest spent question id when the cap is full", async () => {
    const ids = Array.from({ length: 64 }, (_, index) => `old-${index}`);
    const state = {
      ...createInitialBoardEconomyState("cap"),
      hand: [veto("v1")],
      spentQuestionIds: ids,
    };
    const { result } = await renderReady(state);

    await act(async () => {
      await result.current.spendQuestionCard("veto", "pq-new");
    });

    const written = writeBoardEconomyState.mock.calls[0]?.[1];
    expect(written?.spentQuestionIds).toEqual([...ids.slice(1), "pq-new"]);
  });
});
