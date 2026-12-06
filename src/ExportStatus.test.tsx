import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ExportStatus } from "./ExportStatus";
import { createExportJob, type ExportJob } from "./export-job";

const view = (job: ExportJob, props: Partial<Parameters<typeof ExportStatus>[0]> = {}) =>
  renderToStaticMarkup(<ExportStatus job={job} label="backup" cancellable {...props} />);
const stuck = (now: () => number) => {
  const job = createExportJob({ now });
  void job.run(() => new Promise(() => {}));
  return job;
};
const tick = () => new Promise((r) => setTimeout(r, 120));

describe("ExportStatus", () => {
  it("mounts the live region empty with no buttons when idle", () => {
    const html = view(createExportJob());
    expect(html).toMatch(/<p[^>]*role="status"[^>]*aria-live="polite"[^>]*><\/p>/);
    expect(html).not.toContain("<button");
  });

  it("shows the preparing text but no Cancel for a quick job", async () => {
    const job = stuck(Date.now);
    await tick();
    const html = view(job);
    expect(html).toContain("Preparing backup…");
    expect(html).not.toContain("Cancel backup");
  });

  it("offers Cancel once the job has run past the slow threshold, and only if cancellable", async () => {
    const job = stuck(() => 0);
    await tick();
    expect(view(job)).toContain("Cancel backup");
    expect(view(job, { cancellable: false })).not.toContain("Cancel");
  });

  it("a failure says what failed and offers Try again; Download instead only when it can work", async () => {
    const job = createExportJob();
    await job.run(async () => ({ kind: "failed", message: "The backup could not be saved: Permission denied." }));
    const plain = view(job);
    expect(plain).toContain("The backup could not be saved: Permission denied.");
    expect(plain).toContain("Try again");
    expect(plain).not.toContain("Download instead");
    const withFallback = view(job, { onDownloadInstead: () => {}, canDownloadInstead: () => true });
    expect(withFallback).toContain("Download instead");
    expect(view(job, { onDownloadInstead: () => {}, canDownloadInstead: () => false })).not.toContain("Download instead");
  });

  it("a cancel offers Try again and no Download instead", async () => {
    const job = createExportJob();
    await job.run(async () => ({ kind: "cancelled", message: "Backup cancelled." }));
    const html = view(job, { onDownloadInstead: () => {}, canDownloadInstead: () => true });
    expect(html).toContain("Try again");
    expect(html).not.toContain("Download instead");
  });
});
