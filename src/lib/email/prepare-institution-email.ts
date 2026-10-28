import {
  cidInstitutionEmailLogoSrc,
  loadInstitutionEmailLogoAttachment,
  type InstitutionEmailLogoAttachment,
} from "@/lib/email/institution-email-assets";
import {
  wrapInstitutionEmailHtml,
  type InstitutionEmailLayoutInput,
} from "@/lib/email/institution-email-layout";

export type PreparedInstitutionEmail = {
  html: string;
  logoAttachment: InstitutionEmailLogoAttachment | null;
};

/**
 * Wraps content with institutional chrome and prefers CID logo embedding
 * when the PNG asset is available on disk.
 */
export function prepareInstitutionEmail(
  input: Omit<InstitutionEmailLayoutInput, "logoSrc">,
): PreparedInstitutionEmail {
  const logoAttachment = loadInstitutionEmailLogoAttachment();
  const html = wrapInstitutionEmailHtml({
    ...input,
    logoSrc: logoAttachment ? cidInstitutionEmailLogoSrc() : undefined,
  });
  return { html, logoAttachment };
}
