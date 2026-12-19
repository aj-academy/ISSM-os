/**
 * Academics form field = Admissions field primitive (exact label/control chrome).
 * Re-export keeps Academics call sites off Admissions business imports elsewhere.
 */
export {
  AdmissionsField as AcademicsFormField,
  admissionsControlClassName as academicsControlClassName,
  admissionsTextareaClassName as academicsTextareaClassName,
} from "@/components/admissions/ui";
