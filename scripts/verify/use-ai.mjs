/** Turns on "Use AI" in Settings the way a learner does, accepting the notice when it is shown. */
export async function useAI(page) {
  const useAISwitch = page.getByRole("switch", { name: "Use AI", exact: true });
  if (await useAISwitch.isChecked()) return;
  await useAISwitch.click();
  const accept = page.getByRole("button", { name: "Accept and use AI", exact: true });
  if (await accept.count()) await accept.click();
}
