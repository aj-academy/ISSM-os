"use client";

import { AssessmentRouteError } from "@/components/academic-assessments/assessment-route-error";

export default function CoordinatorAssessmentsError(props: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return <AssessmentRouteError {...props} />;
}
