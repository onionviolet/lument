import { Modal } from "./ui-core";
import { configuration } from "./ai-config";
import type { Workspace } from "./model";

// "Use AI" is preferences.aiEnabled. Whether this device has shown the notice is a small
// per-device convenience, like the backup reminder: losing it only shows the notice again.
const noticeKey = "lumen.ai-notice.v1";
export function aiNoticeSeen(): boolean {
  try { return localStorage.getItem(noticeKey) === "seen"; }
  catch { return false; }
}
export function markAINoticeSeen() {
  try { localStorage.setItem(noticeKey, "seen"); }
  catch { /* shown again next time */ }
}

const place = { device: "on this device", network: "on your local network", external: "over the internet" };

/** What using AI involves, in the learner's own setup. */
export function AINotice({ w }: { w: Workspace }) {
  const config = configuration(w);
  const models = config.providers.filter((p) => p.enabled && p.permitted &&
    (p.adapter !== "gateway" || p.locality === "external") &&
    (config.policy !== "local-only" || p.locality === "device"));
  return (
    <ul className="ai-notice">
      <li><b>What gets sent:</b> the text you pick, and what you ask. You see it all before you send it.</li>
      <li>
        <b>Where it goes:</b>{" "}
        {models.length
          ? `${models.map((p) => `${p.name} (${place[p.locality]})`).join(", ")}. You choose this in Settings.`
          : "the model you set up in Settings. None is ready yet."}
      </li>
      <li><b>It can be wrong.</b> Check what it says against your source.</li>
      <li><b>Some courses have their own rules about AI.</b> Check yours.</li>
      <li><b>It may cost money</b> if your provider charges.</li>
    </ul>
  );
}

export function AINoticeDialog({ w, accept, close }: { w: Workspace; accept: () => void; close: () => void }) {
  return (
    <Modal title="Before you use AI" close={close}>
      <AINotice w={w} />
      <div className="row wrap">
        <button className="primary" onClick={accept}>Accept and use AI</button>
        <button onClick={close}>Not now</button>
      </div>
    </Modal>
  );
}
