// Made-up PDFs for the proofs, printed by the test browser: two columns with a figure, a Chinese text, and a scan with no text.
import { chromium } from "playwright";
const columns = `<!doctype html><title>about:blank</title><style>
  @page { size: 612pt 792pt; margin: 54pt } body { font: 10pt/1.35 Georgia, serif; margin: 0 }
  h1 { font: bold 18pt Helvetica; margin: 0 0 4pt } .by { margin: 0 0 14pt } main { columns: 2; column-gap: 22pt; hyphens: none; text-align: justify }
  p { margin: 0; text-indent: 12pt } h2 + p { text-indent: 0 } h2 { font: bold 11pt Helvetica; margin: 10pt 0 4pt } figure { margin: 10pt 0; break-inside: avoid } figcaption { font-size: 8pt } svg { width: 100%; height: 110pt }
</style><h1>Two Ledgers at Ossel Harbor</h1><p class="by" style="text-indent:0">Jane Reed</p><main>
<h2>A quiet winter</h2><p>The harbor board kept two ledgers all winter, and nobody asked why the totals disagreed. The clerk who kept the second book was never asked to explain the missing barrels, although every member of the board had seen the empty shed.</p>
<p>In March the first storm took the north steps. The board paid for new stone out of the second book, which is how the town first heard that there was one.</p>
<figure><svg viewBox="0 0 200 110"><rect width="200" height="110" fill="#dfe8f2"/><rect x="20" y="50" width="30" height="50" fill="#2f6fb5"/><rect x="70" y="25" width="30" height="75" fill="#c4572e"/><rect x="120" y="65" width="30" height="35" fill="#3d8a57"/></svg><figcaption>Figure 1. Barrels counted at each quay.</figcaption></figure>
${Array.from({ length: 9 }, (_, i) => `<p>Paragraph ${i + 1} follows the money through the spring. The price of stone rose by a third, the carters asked for more, and the board put the difference in the book that no visitor was shown, as it had done with the rope and the lamp oil before.</p>`).join("")}
<h2>What the town knew</h2><p>People knew more than the board thought. The baker had counted the carts, the teacher had copied the sums from the notice on the church door, and both had arrived at the same missing figure of forty barrels.</p></main>`;
const chinese = `<!doctype html><title>两本账本</title><style>@page { size: 612pt 792pt; margin: 72pt } body { font: 14pt/1.8 "PingFang SC", sans-serif; margin: 0 } p { text-indent: 2em; margin: 0 }</style>
<h1>两本账本</h1><p>整个冬天，港口的办公室里都放着两本账本。没有人问过为什么两本的数字不一样，虽然大家都看见仓库是空的。</p><p>三月的时候，第一场大风把北边的台阶吹坏了。他们用第二本账本里的钱买了新的石头，这样大家才知道有第二本。</p>`;
/** A review sheet as a teacher prints one: numbered by the word processor, with the answers on the last page. */
const review = `<!doctype html><title>review.docx</title><style>@page { size: 612pt 792pt; margin: 72pt } body { font: 11pt/1.4 "Times New Roman", serif; margin: 0 } h1 { font-size: 16pt } h2 { font-size: 13pt; margin: 14pt 0 4pt } li { margin: 0 0 8pt }</style>
<h1>Harbor Math Review</h1><p>Bring a calculator. Work through these before Friday.</p>
<h2>Part A: Remainders</h2><ol><li>What is the remainder when 100 is divided by 7? Show how you know, and say what the remainder would be for 101 without dividing again from the start.</li><li>Find the last digit of 3 to the 100th power.</li></ol>
<h2>Part B: Words</h2><ol start="3"><li>What do we call a whole number with exactly two divisors?</li><li>(to be turned in) Prove that the sum of two odd numbers is even.</li></ol>
<h2 style="break-before: page">Answer Key</h2><ol><li>2</li><li>1</li><li>prime</li></ol>`;
/** A PDF holding one JPEG a page and nothing to read but the stamp a library prints on each, as a scanner writes it. */
function pictureOnly(jpegs, stamp) {
  const parts = [Buffer.from("%PDF-1.4\n")], at = [];
  const put = (body) => { at.push(parts.reduce((n, p) => n + p.length, 0)); parts.push(Buffer.concat([Buffer.from(`${at.length} 0 obj\n`), ...body.map((b) => Buffer.from(b)), Buffer.from("\nendobj\n")])); };
  put(["<< /Type /Catalog /Pages 2 0 R >>"]);
  put([`<< /Type /Pages /Kids [${jpegs.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] /Count ${jpegs.length} >>`]);
  jpegs.forEach(({ bytes, width, height }, i) => {
    const n = 3 + i * 3, draw = `q 612 0 0 792 0 0 cm /P Do Q BT /F1 8 Tf 50 20 Td (${stamp} ${i + 1}) Tj ET`;
    put([`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /P ${n + 2} 0 R >> /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> /Contents ${n + 1} 0 R >>`]);
    put([`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`]);
    put([`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`, bytes, "\nendstream"]);
  });
  const start = parts.reduce((n, p) => n + p.length, 0);
  parts.push(Buffer.from(`xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${at.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`));
  return Buffer.concat(parts);
}
export async function madePdfs() {
  // Only Chrome prints to PDF, so these come from it also when the proof itself runs in another engine.
  const browser = await chromium.launch({ headless: true, channel: "chrome" });
  try {
    const page = await browser.newPage(), print = async (html) => { await page.setContent(html); return page.pdf({ preferCSSPageSize: true, printBackground: true }); };
    const made = { columns: await print(columns), chinese: await print(chinese), review: await print(review) };
    await page.setViewportSize({ width: 850, height: 1100 }); await page.setContent(`<body style="font:28px Georgia;padding:60px"><h1>A scanned page</h1><p>These words are only a picture.</p>`);
    const bytes = await page.screenshot({ type: "jpeg", quality: 80 });
    return { ...made, scan: pictureOnly([{ bytes, width: 850, height: 1100 }, { bytes, width: 850, height: 1100 }], "Scanned by the Ossel Library, page") };
  } finally { await browser.close(); }
}
