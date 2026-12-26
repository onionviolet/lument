import { aiActionTitles } from "./ai-config";
import { validateEndpoint } from "./ai-endpoint";
import {
  capabilities,
  type AIArtifact,
  type AIConfiguration,
  type AIProvider,
  type ContextItem,
} from "./model";
const obj = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const str = (x: unknown) => typeof x === "string";
const finite = (x: unknown) => typeof x === "number" && Number.isFinite(x);
const list = (x: unknown, fn: (v: any) => boolean) =>
  Array.isArray(x) && x.every(fn);
const fields = (x: Record<string, unknown>, keys: string[]) =>
  Object.keys(x).every((k) => keys.includes(k));
const unique = (x: { id: string }[]) =>
  new Set(x.map((v) => v.id)).size === x.length;
export function validProvider(p: unknown): p is AIProvider {
  if (
    !obj(p) ||
    !fields(p, [
      "id",
      "name",
      "endpoint",
      "adapter",
      "locality",
      "model",
      "capabilities",
      "enabled",
      "permitted",
      "contextChars",
      "cost",
      "quality",
      "latency",
      "reasoning",
      "timeoutSeconds",
    ]) ||
    !["id", "name", "endpoint", "model"].every((k) => str(p[k])) ||
    !["ollama", "openai", "gateway"].includes(String(p.adapter)) ||
    !["device", "network", "external"].includes(String(p.locality)) ||
    !list(p.capabilities, (c) => capabilities.includes(c)) ||
    typeof p.enabled !== "boolean" ||
    typeof p.permitted !== "boolean" ||
    !finite(p.contextChars) ||
    (p.contextChars as number) < 1000 ||
    (p.contextChars as number) > 1000000 ||
    (p.timeoutSeconds !== undefined &&
      (!finite(p.timeoutSeconds) ||
        (p.timeoutSeconds as number) < 10 ||
        (p.timeoutSeconds as number) > (p.adapter === "gateway" ? 60 : 600))) ||
    (p.reasoning !== undefined && typeof p.reasoning !== "boolean") ||
    !["cost", "quality", "latency"].every(
      (k) => finite(p[k]) && (p[k] as number) >= 0 && (p[k] as number) <= 10,
    )
  )
    return false;
  try {
    // Old backups may contain a mislabeled gateway. Keep the library readable.
    // Runtime routing rejects that provider until the learner fixes it.
    const provider = p as unknown as AIProvider;
    validateEndpoint(provider.adapter === "gateway" ? { ...provider, locality: "external" } : provider);
    return true;
  } catch {
    return false;
  }
}
export function validConfiguration(x: unknown): x is AIConfiguration {
  return (
    obj(x) &&
    fields(x, [
      "policy",
      "style",
      "providers",
      "routes",
      "memory",
      "dismissedRecommendations",
    ]) &&
    [
      "local-only",
      "prefer-local",
      "balanced",
      "best-available",
      "ask-external",
    ].includes(String(x.policy)) &&
    ["guided", "socratic", "concise", "worked", "challenge", "exam"].includes(
      String(x.style),
    ) &&
    list(x.providers, validProvider) &&
    unique(x.providers as AIProvider[]) &&
    obj(x.routes) &&
    Object.entries(x.routes).every(
      ([k, v]) =>
        Object.hasOwn(aiActionTitles, k) &&
        str(v) &&
        (x.providers as AIProvider[]).some((p) => p.id === v),
    ) &&
    list(
      x.memory,
      (m) => obj(m) && fields(m, ["id", "text"]) && str(m.id) && str(m.text),
    ) &&
    unique(x.memory as { id: string }[]) &&
    (x.dismissedRecommendations === undefined ||
      list(x.dismissedRecommendations, str))
  );
}
export function validContext(c: unknown): c is ContextItem {
  return (
    obj(c) &&
    (c.sourcePage === undefined ||
      (Number.isInteger(c.sourcePage) && Number(c.sourcePage) > 0)) &&
    fields(c, [
      "kind",
      "id",
      "title",
      "text",
      "revision",
      "sourceId",
      "sourcePage",
    ]) &&
    [
      "source",
      "note",
      "card",
      "objective",
      "attempt",
      "preference",
      "course",
    ].includes(String(c.kind)) &&
    ["id", "title", "text"].every((k) => str(c[k])) &&
    ["revision", "sourceId"].every((k) => c[k] === undefined || str(c[k]))
  );
}
export function validArtifact(a: unknown): a is AIArtifact {
  return (
    obj(a) &&
    fields(a, [
      "id",
      "title",
      "body",
      "action",
      "status",
      "created",
      "updated",
      "provider",
      "context",
      "request",
      "original",
      "versions",
      "targetIds",
      "outboundRequest",
    ]) &&
    ["id", "title", "body", "request", "original"].every((k) => str(a[k])) &&
    str(a.action) &&
    Object.hasOwn(aiActionTitles, a.action as string) &&
    [
      "generated",
      "reviewed",
      "accepted",
      "learner-edited",
      "superseded",
      "rejected",
    ].includes(String(a.status)) &&
    finite(a.created) &&
    finite(a.updated) &&
    (a.outboundRequest === undefined || str(a.outboundRequest)) &&
    obj(a.provider) &&
    fields(a.provider, ["id", "name", "model", "adapter", "locality"]) &&
    ["id", "name", "model"].every((k) =>
      str((a.provider as Record<string, unknown>)[k]),
    ) &&
    ["ollama", "openai", "gateway"].includes(String(a.provider.adapter)) &&
    ["device", "network", "external"].includes(String(a.provider.locality)) &&
    list(a.context, validContext) &&
    list(
      a.versions,
      (v) =>
        obj(v) && fields(v, ["body", "time"]) && str(v.body) && finite(v.time),
    ) &&
    list(a.targetIds, str)
  );
}
