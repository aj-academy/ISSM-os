"use client";

/**
 * Global ISSM toast system — reuses the Academics toast implementation
 * (SUCCESS / ERROR / WARNING / INFORMATION tones, a11y, dedupe).
 */
export {
  AcademicToastProvider as IssmToastProvider,
  useAcademicToast as useIssmToast,
  academicFeedbackMessage as issmFeedbackMessage,
  type AcademicToastTone as IssmToastTone,
  type AcademicToastInput as IssmToastInput,
} from "@/components/academic/academic-toast";
