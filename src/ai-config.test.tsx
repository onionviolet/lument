import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { actions, configuration as runtimeConfiguration, makeArtifact } from "./ai";
import { aiActionTitles, configuration } from "./ai-config";
import { validArtifact, validConfiguration } from "./ai-validation";
import AISettings from "./AISettings";
import { blank, type AIAction, type AIProvider } from "./model";

const provider: AIProvider = { id: "local", name: "Synthetic", adapter: "openai", locality: "device",
  endpoint: "http://127.0.0.1:8080/v1/chat/completions", model: "fixture", capabilities: ["text"],
  enabled: false, permitted: false, contextChars: 1000, cost: 0, quality: 1, latency: 1 };

describe("lightweight AI configuration", () => {
  it("preserves existing action order, labels, routes and artifact validation", () => {
    expect(Object.keys(aiActionTitles)).toEqual(Object.keys(actions));
    for (const action of Object.keys(actions) as AIAction[]) {
      expect(aiActionTitles[action]).toBe(actions[action].title);
      expect(validConfiguration({ ...configuration(blank()), providers: [provider], routes: { [action]: provider.id } })).toBe(true);
      expect(validArtifact(makeArtifact(provider, action, [], "Synthetic request", "Synthetic draft"))).toBe(true);
    }
  });

  it.each(["unknown", "constructor", "__proto__", "toString"])("refuses unsupported or inherited action name %s", (action) => {
    expect(validConfiguration({ ...configuration(blank()), providers: [provider], routes: { [action]: provider.id } })).toBe(false);
    expect(validArtifact({ ...makeArtifact(provider, "explain", [], "", ""), action })).toBe(false);
  });

  it("preserves the public configuration API, legacy defaults and saved configuration", () => {
    const w = blank();
    expect(runtimeConfiguration).toBe(configuration);
    expect(configuration(w).providers[0]).toMatchObject({ id: "legacy-local", endpoint: w.preferences.aiEndpoint, model: w.preferences.aiModel });
    const configured = { ...w, ai: { ...configuration(w), providers: [provider] } };
    expect(configuration(configured)).toBe(configured.ai);
  });

  it("keeps Settings server rendering and all action labels available without generation code", () => {
    const html = renderToStaticMarkup(<AISettings w={blank()} change={() => {}} notify={() => {}} />);
    expect(html).toContain("Optional AI capabilities");
    expect(html).toContain("Local model");
    for (const title of Object.values(aiActionTitles)) expect(html).toContain(title);
  });
});
