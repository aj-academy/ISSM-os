import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Content-ID used by institutional email HTML (`cid:…`). */
export const ISSM_EMAIL_LOGO_CID = "issm-institution-logo";

export type InstitutionEmailLogoAttachment = {
  cid: string;
  filename: string;
  contentType: string;
  content: Buffer;
};

/**
 * Loads the optimized email logo for CID inline embedding.
 * Keeps payloads small (~30KB) and works when remote images are blocked
 * or APP_URL is not yet publicly reachable.
 */
export function loadInstitutionEmailLogoAttachment(): InstitutionEmailLogoAttachment | null {
  try {
    const absolutePath = join(process.cwd(), "public", "email", "issm-logo.png");
    const content = readFileSync(absolutePath);
    return {
      cid: ISSM_EMAIL_LOGO_CID,
      filename: "issm-logo.png",
      contentType: "image/png",
      content,
    };
  } catch {
    return null;
  }
}

export function cidInstitutionEmailLogoSrc() {
  return `cid:${ISSM_EMAIL_LOGO_CID}`;
}
