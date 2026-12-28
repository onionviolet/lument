import { Component, type ReactNode } from "react";

/** Shown in place of an empty window when a page can't be drawn. Saving happens as you work, so nothing saved is lost. */
export class Broken extends Component<{ children: ReactNode }, { why?: string }> {
  state: { why?: string } = {};
  static getDerivedStateFromError(e: unknown) { return { why: e instanceof Error ? e.message : String(e) }; }
  render() {
    if (this.state.why === undefined) return this.props.children;
    const open = (hash: string) => { location.hash = hash; location.reload(); };
    return (
      <main className="broken" role="alert">
        <h1>This page couldn't be shown</h1>
        <p>What Lumen had already saved is still here.</p>
        <div className="row wrap">
          <button className="primary" onClick={() => open("#page=home")}>Go to Today</button>
          <button onClick={() => location.reload()}>Try this page again</button>
          <button onClick={() => open("#page=settings")}>Open backups</button>
        </div>
        <p className="muted small">{this.state.why}</p>
      </main>
    );
  }
}
