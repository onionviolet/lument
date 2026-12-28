import { getBlob } from "./db";
import { dataUrlBytes, isDataUrl, isRef, refHash } from "./media";

/** The kept file behind a saved source. */
export async function originalBytes(original: string) {
  if (isRef(original)) {
    const stored = await getBlob(refHash(original));
    if (stored) return new Uint8Array(await stored.blob.arrayBuffer());
  } else if (isDataUrl(original)) {
    return dataUrlBytes(original).bytes;
  }
  throw new Error("The saved PDF could not be found.");
}
