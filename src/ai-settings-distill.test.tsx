import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import AISettings from "./AISettings";
import { blank } from "./model";

const noop = () => {};
describe("AI settings fold away while AI is off", () => {
  it("keeps routing, models and memory in a closed section until AI is enabled", () => {
    const off = blank();
    const html = renderToStaticMarkup(<AISettings w={off} change={noop} notify={noop} useAI={noop} />);
    expect(html).toMatch(/<details class="ai-setup"><summary>Routing, models and learning memory<\/summary>/);
    expect(html).toContain("Routing policy");
    expect(html).toMatch(/<input type="checkbox" role="switch"\/>Use AI/);
    expect(html).toContain("What using AI involves");
    const on = { ...off, preferences: { ...off.preferences, aiEnabled: true } };
    const open = renderToStaticMarkup(<AISettings w={on} change={noop} notify={noop} useAI={noop} />);
    expect(open).toMatch(/<input type="checkbox" role="switch" checked=""\/>Use AI/);
    expect(open).not.toContain('class="ai-setup"');
    expect(open).toContain("Routing policy");
    expect(open).toContain("Add learning preference");
  });
});
