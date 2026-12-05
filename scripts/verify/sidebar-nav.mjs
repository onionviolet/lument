// Opens a page by its old sidebar name through the current shell: a verb in
// the sidebar, then (for hub pages) the matching tab above the page. Keeps the
// proofs readable as page names while the sidebar groups pages under verbs.
const routes = {
  Study: ["Today"],
  "Study sets": ["Practice", "Cards"],
  Cards: ["Practice", "Cards"],
  "Grouped decks": ["Practice", "Cards", "Grouped decks"],
  "Practice quizzes": ["Practice", "Questions"],
  Questions: ["Practice", "Questions"],
  "Question collections": ["Library", "Make questions"],
  "Make questions": ["Library", "Make questions"],
  "Study guides": ["Library", "Study guides"],
  "Sources & notes": ["Library", "Sources & notes"],
  // Learning studio is reached from actions on material, not a tab; open it by link.
  "Learning studio": ["#page=ai"],
  Progress: ["Progress"],
  Courses: ["All courses"],
  "Settings & backup": ["Settings & backup"],
};

export async function openSidebarPage(page, label) {
  const route = routes[label];
  if (!route) throw new Error(`No sidebar route for "${label}"`);
  const [item, tab, view] = route;
  if (item.startsWith("#")) {
    await page.locator("#workspace-sidebar").waitFor({ state: "attached" });
    await page.evaluate((hash) => { location.hash = hash; }, item);
    return;
  }
  const toggle = page.getByRole("button", { name: "Toggle navigation" });
  await page.locator("#workspace-sidebar").waitFor({ state: "attached" });
  if (await toggle.isVisible() && await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
  await page.locator(".sidebar").getByRole("button", { name: item, exact: true }).click();
  if (tab) await page.locator(".hub-tabs").getByRole("button", { name: tab, exact: true }).click();
  if (view) await page.getByRole("group", { name: "Group cards by" }).getByRole("button", { name: view, exact: true }).click();
}
