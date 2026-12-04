// Opens a page by its old sidebar name through the current shell: a verb in
// the sidebar, then (for hub pages) the matching tab above the page. Keeps the
// proofs readable as page names while the sidebar groups pages under verbs.
const routes = {
  Study: ["Today"],
  "Study sets": ["Practice", "Study sets"],
  "Practice quizzes": ["Practice", "Practice quizzes"],
  "Question collections": ["Practice", "Question collections"],
  "Study guides": ["Practice", "Study guides"],
  "Sources & notes": ["Library", "Sources & notes"],
  "Learning studio": ["Library", "Learning studio"],
  Progress: ["Progress"],
  Courses: ["All courses"],
  "Settings & backup": ["Settings & backup"],
};

export async function openSidebarPage(page, label) {
  const route = routes[label];
  if (!route) throw new Error(`No sidebar route for "${label}"`);
  const [item, tab] = route;
  const toggle = page.getByRole("button", { name: "Toggle navigation" });
  await page.locator("#workspace-sidebar").waitFor({ state: "attached" });
  if (await toggle.isVisible() && await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
  await page.locator(".sidebar").getByRole("button", { name: item, exact: true }).click();
  if (tab) await page.locator(".hub-tabs").getByRole("button", { name: tab, exact: true }).click();
}
