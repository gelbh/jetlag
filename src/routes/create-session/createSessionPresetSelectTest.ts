import { fireEvent, screen, waitFor } from "@testing-library/react";

export async function pickCreateSessionPreset(presetName: RegExp | string) {
  const combobox = screen.getByRole("combobox", { name: /game preset/i });
  fireEvent.click(combobox);
  if (typeof presetName === "string") {
    fireEvent.input(combobox, { target: { value: presetName } });
  }
  const option = await waitFor(() => {
    const match = screen.getAllByRole("option", { hidden: true }).find((node) => {
      const label = (node.textContent ?? "").trim();
      return typeof presetName === "string" ? label === presetName : presetName.test(label);
    });
    if (!match) {
      throw new Error(`Missing preset option ${String(presetName)}`);
    }
    return match;
  });
  fireEvent.click(option);
}
