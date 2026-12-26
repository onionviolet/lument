import type { Refusable } from "./useWorkspace";
import { useState } from "react";
import { aiActionTitles, configuration } from "./ai-config";
import { validateEndpoint } from "./ai-endpoint";
import { AINotice } from "./ai-notice";
import {
  capabilities,
  id,
  type AIAction,
  type AIConfiguration,
  type AIProvider,
  type Workspace,
} from "./model";

export default function AISettings({
  w,
  change,
  notify,
  useAI,
}: {
  w: Workspace;
  change: (w: Workspace) => Refusable;
  notify: (s: string) => void;
  /** Flips "Use AI". The first time on, the notice comes first. */
  useAI: (on: boolean) => void;
}) {
  const config = configuration(w);
  const [editing, setEditing] = useState<AIProvider | null>(null);
  const update = (patch: Partial<AIConfiguration>) =>
    change({ ...w, ai: { ...config, ...patch } });
  // With AI off the setup folds away, so Settings reads as the short list it is; turning AI on opens it.
  const setup = (
    <>
      <label>
        Routing policy
        <select
          value={config.policy}
          onChange={(e) =>
            update({ policy: e.target.value as AIConfiguration["policy"] })
          }
        >
          <option value="local-only">Local only (this device)</option>
          <option value="prefer-local">Prefer local, approve escalation</option>
          <option value="balanced">Balanced</option>
          <option value="best-available">Best available permitted model</option>
          <option value="ask-external">Ask before external</option>
        </select>
      </label>
      <label>
        Teaching style
        <select
          value={config.style}
          onChange={(e) =>
            update({ style: e.target.value as AIConfiguration["style"] })
          }
        >
          {["guided", "socratic", "concise", "worked", "challenge", "exam"].map(
            (s) => (
              <option key={s}>{s}</option>
            ),
          )}
        </select>
      </label>
      <p className="muted small">
        All requests require a preview and explicit send, including balanced and
        best available. Local only excludes local-network servers. Prefer local
        and Ask before external choose an on-device model when one fits, and
        otherwise require an extra approval checkbox before anything leaves this
        device. No automatic escalation or background generation.
      </p>
      {config.providers.map((p) => (
        <div className="panel" key={p.id}>
          <b>{p.name}</b>
          <p>
            {p.model} · {p.adapter === "gateway" && p.locality !== "external" ? "External, correct the location to enable" : p.locality} · {p.adapter}
            <br />
            {p.capabilities.join(", ")}
          </p>
          <p>
            {p.enabled && p.permitted ? "Permitted" : "Unavailable for routing"}
          </p>
          <button onClick={() => setEditing(structuredClone(p))}>
            Configure {p.name}
          </button>
        </div>
      ))}
      <button
        onClick={() =>
          setEditing({
            id: id(),
            name: "New model",
            model: "",
            endpoint: "http://127.0.0.1:11434/api/chat",
            adapter: "ollama",
            locality: "device",
            capabilities: ["text"],
            enabled: false,
            permitted: false,
            contextChars: 24000,
            cost: 0,
            quality: 3,
            latency: 3,
          })
        }
      >
        Add a model
      </button>
      {editing && (
        <div className="panel">
          <h3>Model declaration</h3>
          <label>
            Name
            <input
              value={editing.name}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
            />
          </label>
          <label>
            Model identifier
            <input
              value={editing.model}
              onChange={(e) =>
                setEditing({ ...editing, model: e.target.value })
              }
            />
          </label>
          <label>
            Protocol
            <select
              value={editing.adapter}
              onChange={(e) =>
                setEditing({
                  ...editing,
                  adapter: e.target.value as AIProvider["adapter"],
                  locality: e.target.value === "gateway" ? "external" : editing.locality === "external" ? "device" : editing.locality,
                })
              }
            >
              <option value="ollama">Ollama-compatible chat</option>
              <option value="openai">OpenAI-compatible chat</option>
              <option value="gateway">
                Local credential gateway (remote model)
              </option>
            </select>
          </label>
          {editing.adapter === "ollama" && (
            <label>
              Reasoning
              <select
                aria-label="Reasoning"
                value={
                  editing.reasoning === undefined
                    ? "default"
                    : String(editing.reasoning)
                }
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    reasoning:
                      e.target.value === "default"
                        ? undefined
                        : e.target.value === "true",
                  })
                }
              >
                <option value="default">Server default</option>
                <option value="false">Off, when supported</option>
                <option value="true">On, when supported</option>
              </select>
            </label>
          )}
          <label>
            Processing location
            <select
              disabled={editing.adapter === "gateway" && editing.locality === "external"}
              value={editing.locality}
              onChange={(e) =>
                setEditing({
                  ...editing,
                  locality: e.target.value as AIProvider["locality"],
                })
              }
            >
              <option value="device">This device</option>
              <option value="network">Local network</option>
              <option value="external">External via gateway</option>
            </select>
          </label>
          <label>
            Endpoint
            <input
              value={editing.endpoint}
              onChange={(e) =>
                setEditing({ ...editing, endpoint: e.target.value })
              }
            />
          </label>
          <label>
            Request timeout (seconds)
            <input
              type="number"
              min={10}
              max={editing.adapter === "gateway" ? 60 : 600}
              value={editing.timeoutSeconds || 60}
              onChange={(e) =>
                setEditing({
                  ...editing,
                  timeoutSeconds: Number(e.target.value),
                })
              }
            />
          </label>
          <p className="muted small">
            Compatible chat servers need browser CORS access. For remote models
            run the documented local gateway; credentials stay in its
            environment. External providers may charge for requests.
          </p>
          <fieldset>
            <legend>Capabilities declared by you</legend>
            <div className="row wrap">
              {capabilities.map((c) => (
                <label className="check" key={c}>
                  <input
                    type="checkbox"
                    checked={editing.capabilities.includes(c)}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        capabilities: e.target.checked
                          ? [...editing.capabilities, c]
                          : editing.capabilities.filter((x) => x !== c),
                      })
                    }
                  />
                  {c}
                </label>
              ))}
            </div>
          </fieldset>
          <p className="muted small">
            Current actions execute text and structured chat. Other declarations
            preserve extension metadata; they do not add image, speech or
            embedding workflows. Declaration is not a benchmark or provider
            probe.
          </p>
          {(["contextChars", "quality", "latency", "cost"] as const).map(
            (k) => (
              <label key={k}>
                {
                  {
                    contextChars: "Context limit in characters",
                    quality: "Quality estimate (0–10)",
                    latency: "Latency estimate (0–10)",
                    cost: "Relative cost estimate (0–10)",
                  }[k]
                }
                <input
                  type="number"
                  min={k === "contextChars" ? 1000 : 0}
                  max={k === "contextChars" ? 1000000 : 10}
                  value={editing[k]}
                  onChange={(e) =>
                    setEditing({ ...editing, [k]: Number(e.target.value) })
                  }
                />
              </label>
            ),
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={editing.enabled}
              onChange={(e) =>
                setEditing({ ...editing, enabled: e.target.checked })
              }
            />
            Enable this model
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={editing.permitted}
              onChange={(e) =>
                setEditing({ ...editing, permitted: e.target.checked })
              }
            />
            I permit selected context to be processed at this location
          </label>
          <div className="row wrap">
            <button
              className="primary"
              onClick={() => {
                try {
                  validateEndpoint(editing);
                  if (
                    (editing.timeoutSeconds !== undefined &&
                      (!Number.isFinite(editing.timeoutSeconds) ||
                        editing.timeoutSeconds < 10 ||
                        editing.timeoutSeconds >
                          (editing.adapter === "gateway" ? 60 : 600))) ||
                    !editing.name.trim() ||
                    !editing.model.trim() ||
                    !Number.isFinite(editing.contextChars) ||
                    editing.contextChars < 1000 ||
                    editing.contextChars > 1000000 ||
                    [editing.cost, editing.latency, editing.quality].some(
                      (v) => !Number.isFinite(v) || v < 0 || v > 10,
                    )
                  )
                    throw new Error(
                      "Supply a name, model and valid estimates.",
                    );
                  update({
                    providers: config.providers.some((p) => p.id === editing.id)
                      ? config.providers.map((p) =>
                          p.id === editing.id ? editing : p,
                        )
                      : [...config.providers, editing],
                  });
                  setEditing(null);
                } catch (e) {
                  notify((e as Error).message);
                }
              }}
            >
              Save model configuration
            </button>
            <button onClick={() => setEditing(null)}>Cancel</button>
            <button
              onClick={() => {
                const routes = { ...config.routes };
                for (const key of Object.keys(routes) as AIAction[])
                  if (routes[key] === editing.id) delete routes[key];
                update({
                  providers: config.providers.filter(
                    (p) => p.id !== editing.id,
                  ),
                  routes,
                });
                setEditing(null);
              }}
            >
              Remove configuration
            </button>
          </div>
        </div>
      )}
      <details>
        <summary>Route actions independently</summary>
        {Object.entries(aiActionTitles).map(([action, title]) => (
          <label key={action}>
            {title}
            <select
              value={config.routes[action as AIAction] || ""}
              onChange={(e) => {
                const routes = { ...config.routes };
                if (e.target.value) routes[action as AIAction] = e.target.value;
                else delete routes[action as AIAction];
                update({ routes });
              }}
            >
              <option value="">Use routing policy</option>
              {config.providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        ))}
      </details>
      <h3>Inspectable learning memory</h3>
      <p>
        Only your explicit terminology, notation and teaching preferences.
        Select entries in context to use them. No inferred profile.
      </p>
      {config.memory.map((m) => (
        <label key={m.id}>
          Preference
          <input
            value={m.text}
            onChange={(e) =>
              update({
                memory: config.memory.map((x) =>
                  x.id === m.id ? { ...x, text: e.target.value } : x,
                ),
              })
            }
          />
          <button
            onClick={() =>
              update({ memory: config.memory.filter((x) => x.id !== m.id) })
            }
          >
            Remove preference
          </button>
        </label>
      ))}
      <button
        onClick={() =>
          update({ memory: [...config.memory, { id: id(), text: "" }] })
        }
      >
        Add learning preference
      </button>
    </>
  );
  return (
    <section className="panel ai-settings">
      <h2>AI help</h2>
      <label className="check">
        <input
          type="checkbox"
          role="switch"
          checked={w.preferences.aiEnabled}
          onChange={(e) => useAI(e.target.checked)}
        />
        Use AI
      </label>
      <p>
        Lumen sends a request only when you preview it and press Send. Reading,
        practice, search and backups work without AI.
      </p>
      <details>
        <summary>What using AI involves</summary>
        <AINotice w={w} />
      </details>
      {w.preferences.aiEnabled ? setup : (
        <details className="ai-setup">
          <summary>Routing, models and learning memory</summary>
          {setup}
        </details>
      )}
    </section>
  );
}
