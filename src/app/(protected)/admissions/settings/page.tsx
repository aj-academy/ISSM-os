import { Suspense } from "react";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsRoutePending } from "@/components/admissions/ui";
import { AdmissionsSetupHub } from "@/components/admissions/setup-hub";
import { AdmissionsSetupWorkspace } from "@/components/admissions/setup-workspace";
import { DocumentsSetupPanel } from "@/components/admissions/documents-setup-panel";
import { EligibilityAssessmentSetupPanel } from "@/components/admissions/eligibility-assessment-setup-panel";
import { InterviewSetupPanel } from "@/components/admissions/interview-setup-panel";
import { AcademicHandoverMappingPanel } from "@/components/admissions/academic-handover-mapping-panel";
import { AwardingUniversitiesSetupPanel } from "@/components/admissions/awarding-universities-setup-panel";
import { OfferingUniversitiesSetupPanel } from "@/components/admissions/offering-universities-setup-panel";
import { AdmissionsLeadAssignmentSetupPanel } from "@/components/admissions/lead-assignment-setup-panel";
import { AdmissionsLeadSourcesSetupPanel } from "@/components/admissions/lead-sources-setup-panel";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsSetupRoute } from "@/server/authz/admissions";
import {
  getOfferingAcademicMapping,
  listBatchesForProgramme,
  listSectionsForBatchSemester,
  listSemestersForProgramme,
} from "@/server/services/admissions/academic-handover-mapping";
import {
  listAwardingUniversities,
  listOfferingUniversities,
} from "@/server/services/admissions/awarding-universities";
import {
  listAssessmentDefinitions,
  listProgramAssessmentsForOffering,
} from "@/server/services/admissions/assessments";
import { listDocumentRequirementsForOffering } from "@/server/services/admissions/document-requirements";
import { listDocumentTypes } from "@/server/services/admissions/document-types";
import { listEligibilityRulesForOffering } from "@/server/services/admissions/eligibility-rules";
import {
  listInterviewCriteriaForRound,
  listInterviewRoundsForOffering,
} from "@/server/services/admissions/interview-config";
import {
  listAdmissionCycles,
  listAdmissionIntakes,
  listAdmissionProgramOfferings,
  listCanonicalProgrammeOptions,
} from "@/server/services/admissions/masters";
import {
  getAssignmentSettings,
  listEligibleCounsellors,
  listProgrammeAssignmentRules,
} from "@/server/services/admissions/lead-assignment";
import { listLeadSources } from "@/server/services/admissions/lead-sources";

export const dynamic = "force-dynamic";

async function AdmissionsSettingsStream({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await guardAdmissionsSetupRoute();
  const params = await searchParams;
  const cycleId = typeof params.cycleId === "string" ? params.cycleId : "";
  const intakeId = typeof params.intakeId === "string" ? params.intakeId : "";
  const offeringId = typeof params.offeringId === "string" ? params.offeringId : "";
  const awardingUniversityId =
    typeof params.awardingUniversityId === "string" ? params.awardingUniversityId : "";
  const batchIdParam = typeof params.batchId === "string" ? params.batchId : "";
  const semesterIdParam = typeof params.semesterId === "string" ? params.semesterId : "";
  const configured = isPublicSupabaseConfigured();

  let loadError: string | undefined;
  let cycles: Awaited<ReturnType<typeof listAdmissionCycles>>["rows"] = [];
  let intakes: Awaited<ReturnType<typeof listAdmissionIntakes>>["rows"] = [];
  let offerings: Awaited<ReturnType<typeof listAdmissionProgramOfferings>>["rows"] = [];
  let programmes: Awaited<ReturnType<typeof listCanonicalProgrammeOptions>> = [];
  let documentTypes: Awaited<ReturnType<typeof listDocumentTypes>>["rows"] = [];
  let requirements: Awaited<ReturnType<typeof listDocumentRequirementsForOffering>> = [];
  let eligibilityRules: Awaited<ReturnType<typeof listEligibilityRulesForOffering>> = [];
  let assessmentDefinitions: Awaited<ReturnType<typeof listAssessmentDefinitions>>["rows"] = [];
  let programAssessments: Awaited<ReturnType<typeof listProgramAssessmentsForOffering>> = [];
  let interviewRounds: Awaited<ReturnType<typeof listInterviewRoundsForOffering>> = [];
  let interviewCriteria: Awaited<ReturnType<typeof listInterviewCriteriaForRound>> = [];
  let academicMapping: Awaited<ReturnType<typeof getOfferingAcademicMapping>> = null;
  let batches: Awaited<ReturnType<typeof listBatchesForProgramme>> = [];
  let semesters: Awaited<ReturnType<typeof listSemestersForProgramme>> = [];
  let sections: Awaited<ReturnType<typeof listSectionsForBatchSemester>> = [];
  let assignmentSettings: Awaited<ReturnType<typeof getAssignmentSettings>> | null = null;
  let assignmentRules: Awaited<ReturnType<typeof listProgrammeAssignmentRules>> = [];
  let eligibleCounsellors: Awaited<ReturnType<typeof listEligibleCounsellors>> = [];
  let leadSources: Awaited<ReturnType<typeof listLeadSources>> = [];
  let awardingUniversities: Awaited<ReturnType<typeof listAwardingUniversities>> = [];
  let offeringUniversityMappings: Awaited<ReturnType<typeof listOfferingUniversities>> = [];

  if (configured) {
    try {
      awardingUniversities = await listAwardingUniversities({ status: "ALL" });
      const cycleResult = await listAdmissionCycles({ page: 1, pageSize: 50, status: "ALL" });
      cycles = cycleResult.rows;
      const effectiveCycleId =
        cycleId && cycles.some((cycle) => cycle.id === cycleId)
          ? cycleId
          : (cycles[0]?.id ?? "");
      if (effectiveCycleId) {
        intakes = (
          await listAdmissionIntakes({
            page: 1,
            pageSize: 50,
            status: "ALL",
            cycleId: effectiveCycleId,
          })
        ).rows;
      }
      const effectiveIntakeId =
        intakeId && intakes.some((intake) => intake.id === intakeId)
          ? intakeId
          : (intakes[0]?.id ?? "");
      if (effectiveIntakeId) {
        offerings = (
          await listAdmissionProgramOfferings({
            page: 1,
            pageSize: 50,
            status: "ALL",
            intakeId: effectiveIntakeId,
          })
        ).rows;
      }
      programmes = await listCanonicalProgrammeOptions();
      documentTypes = (
        await listDocumentTypes({ page: 1, pageSize: 100, status: "ALL" })
      ).rows;
      assessmentDefinitions = (
        await listAssessmentDefinitions({ page: 1, pageSize: 100, status: "ALL" })
      ).rows;
      [assignmentSettings, assignmentRules, eligibleCounsellors, leadSources] = await Promise.all([
        getAssignmentSettings(),
        listProgrammeAssignmentRules(),
        listEligibleCounsellors(),
        listLeadSources().catch(() => [] as Awaited<ReturnType<typeof listLeadSources>>),
      ]);
      const effectiveOfferingId =
        offeringId && offerings.some((offering) => offering.id === offeringId)
          ? offeringId
          : (offerings[0]?.id ?? "");
      if (effectiveOfferingId) {
        offeringUniversityMappings = await listOfferingUniversities(effectiveOfferingId, {
          status: "ALL",
        });
        const activeMappedUniversities = offeringUniversityMappings.filter(
          (row) => row.status === "ACTIVE",
        );
        const effectiveAwardingUniversityId =
          awardingUniversityId &&
          activeMappedUniversities.some(
            (row) => row.awarding_university_id === awardingUniversityId,
          )
            ? awardingUniversityId
            : (activeMappedUniversities[0]?.awarding_university_id ?? null);
        [requirements, eligibilityRules, programAssessments, interviewRounds, academicMapping] =
          await Promise.all([
            listDocumentRequirementsForOffering(effectiveOfferingId),
            listEligibilityRulesForOffering(effectiveOfferingId),
            listProgramAssessmentsForOffering(effectiveOfferingId),
            listInterviewRoundsForOffering(effectiveOfferingId),
            getOfferingAcademicMapping(effectiveOfferingId, effectiveAwardingUniversityId),
          ]);
        if (interviewRounds.length > 0) {
          const criteriaLists = await Promise.all(
            interviewRounds.map((round) => listInterviewCriteriaForRound(round.id)),
          );
          interviewCriteria = criteriaLists.flat();
        }
        const offeringRow = offerings.find((row) => row.id === effectiveOfferingId);
        if (offeringRow?.programme_id) {
          [batches, semesters] = await Promise.all([
            listBatchesForProgramme(offeringRow.programme_id),
            listSemestersForProgramme(offeringRow.programme_id),
          ]);
          const effectiveBatchId =
            batchIdParam || academicMapping?.batch_id || batches[0]?.id || "";
          const effectiveSemesterId =
            semesterIdParam || academicMapping?.semester_id || semesters[0]?.id || "";
          if (effectiveBatchId && effectiveSemesterId) {
            sections = await listSectionsForBatchSemester(
              effectiveBatchId,
              effectiveSemesterId,
            );
          }
        }
      }
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Admissions Setup could not be loaded.";
    }
  }

  const selectedCycleId =
    cycleId && cycles.some((cycle) => cycle.id === cycleId) ? cycleId : (cycles[0]?.id ?? "");
  const selectedIntakeId =
    intakeId && intakes.some((intake) => intake.id === intakeId)
      ? intakeId
      : (intakes[0]?.id ?? "");
  const selectedOfferingId =
    offeringId && offerings.some((offering) => offering.id === offeringId)
      ? offeringId
      : (offerings[0]?.id ?? "");
  const selectedAwardingUniversityId =
    awardingUniversityId &&
    offeringUniversityMappings.some(
      (row) => row.awarding_university_id === awardingUniversityId && row.status === "ACTIVE",
    )
      ? awardingUniversityId
      : (offeringUniversityMappings.find((row) => row.status === "ACTIVE")
          ?.awarding_university_id ?? "");
  const filteredOfferings = selectedIntakeId
    ? offerings.filter((offering) => offering.admission_intake_id === selectedIntakeId)
    : offerings;
  const cycleScopedIntakes = selectedCycleId
    ? intakes.filter((intake) => intake.admission_cycle_id === selectedCycleId)
    : [];

  const selectedCycle = cycles.find((cycle) => cycle.id === selectedCycleId) ?? null;
  const selectedIntake = cycleScopedIntakes.find((intake) => intake.id === selectedIntakeId) ?? null;
  const contextParts = [
    selectedCycle
      ? `${selectedCycle.name} (${selectedCycle.academic_year_label})`
      : null,
    selectedIntake ? selectedIntake.name : null,
  ].filter(Boolean);
  const contextLabel = contextParts.length > 0 ? contextParts.join(" · ") : undefined;

  const mastersProps = {
    cycles,
    intakes: cycleScopedIntakes,
    offerings: filteredOfferings,
    programmes,
    selectedCycleId,
    selectedIntakeId,
    institutionId: ctx.session.user.institution_id,
    configured,
    loadError,
    roleLabel: "Setup",
    embedded: true as const,
  };

  return (
    <AdmissionsSetupHub
        configured={configured}
        loadError={loadError}
        contextLabel={contextLabel}
        canManageCommunicationPermissions={
          ctx.studentCommunication.canManageCommunicationPermissions
        }
        counts={{
          cycles: cycles.length,
          intakes: cycleScopedIntakes.length,
          offerings: filteredOfferings.length,
          documentTypes: documentTypes.length,
          eligibilityRules: selectedOfferingId
            ? eligibilityRules.filter(
                (row) => row.admission_program_offering_id === selectedOfferingId,
              ).length
            : 0,
          interviewRounds: selectedOfferingId
            ? interviewRounds.filter(
                (row) => row.admission_program_offering_id === selectedOfferingId,
              ).length
            : 0,
          leadSources: leadSources.length,
          awardingUniversities: awardingUniversities.length,
        }}
        panels={{
          cycles: (
            <AdmissionsSetupWorkspace {...mastersProps} section="cycles" />
          ),
          intakes: (
            <AdmissionsSetupWorkspace {...mastersProps} section="intakes" />
          ),
          offerings: (
            <AdmissionsSetupWorkspace {...mastersProps} section="offerings" />
          ),
          "lead-sources": configured && !loadError ? (
            <AdmissionsLeadSourcesSetupPanel
              sources={leadSources}
              canManageLeadSources={ctx.canManageLeadSources}
              institutionId={ctx.session.user.institution_id}
            />
          ) : null,
          "lead-assignment":
            configured && !loadError && assignmentSettings ? (
              <AdmissionsLeadAssignmentSetupPanel
                settings={assignmentSettings}
                rules={assignmentRules}
                counsellors={eligibleCounsellors}
                programmes={programmes}
                offerings={filteredOfferings.map((offering) => ({
                  id: offering.id,
                  label: `${offering.programme_code} — ${offering.programme_name}`,
                }))}
                canManageLeadOps={ctx.canManageLeadOps}
              />
            ) : null,
          "awarding-universities": configured && !loadError ? (
            <AwardingUniversitiesSetupPanel
              universities={awardingUniversities}
              institutionId={ctx.session.user.institution_id}
            />
          ) : null,
          "offering-universities": configured && !loadError ? (
            <OfferingUniversitiesSetupPanel
              offerings={filteredOfferings}
              selectedOfferingId={selectedOfferingId}
              universities={awardingUniversities}
              mappings={offeringUniversityMappings}
              institutionId={ctx.session.user.institution_id}
            />
          ) : null,
          documents: configured && !loadError ? (
            <DocumentsSetupPanel
              documentTypes={documentTypes}
              requirements={
                selectedOfferingId
                  ? requirements.filter(
                      (row) => row.admission_program_offering_id === selectedOfferingId,
                    )
                  : []
              }
              offerings={filteredOfferings}
              selectedOfferingId={selectedOfferingId}
              institutionId={ctx.session.user.institution_id}
            />
          ) : null,
          eligibility: configured && !loadError ? (
            <EligibilityAssessmentSetupPanel
              eligibilityRules={
                selectedOfferingId
                  ? eligibilityRules.filter(
                      (row) => row.admission_program_offering_id === selectedOfferingId,
                    )
                  : []
              }
              assessmentDefinitions={assessmentDefinitions}
              programAssessments={
                selectedOfferingId
                  ? programAssessments.filter(
                      (row) => row.admission_program_offering_id === selectedOfferingId,
                    )
                  : []
              }
              offerings={filteredOfferings}
              selectedOfferingId={selectedOfferingId}
              institutionId={ctx.session.user.institution_id}
            />
          ) : null,
          interviews: configured && !loadError ? (
            <InterviewSetupPanel
              rounds={
                selectedOfferingId
                  ? interviewRounds.filter(
                      (row) => row.admission_program_offering_id === selectedOfferingId,
                    )
                  : []
              }
              criteria={interviewCriteria}
              offerings={filteredOfferings}
              selectedOfferingId={selectedOfferingId}
              institutionId={ctx.session.user.institution_id}
            />
          ) : null,
          "academic-handover": configured && !loadError ? (
            <AcademicHandoverMappingPanel
              offerings={filteredOfferings}
              selectedOfferingId={selectedOfferingId}
              selectedAwardingUniversityId={selectedAwardingUniversityId}
              offeringUniversities={offeringUniversityMappings
                .filter((row) => row.status === "ACTIVE")
                .map((row) => ({
                  id: row.awarding_university_id,
                  label: row.university_name ?? row.university_code ?? "University",
                }))}
              mapping={academicMapping}
              batches={batches}
              semesters={semesters}
              sections={sections}
              institutionId={ctx.session.user.institution_id}
            />
          ) : null,
        }}
      />
  );
}

export default async function AdmissionsSettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <>
      <ShellPageChrome pageTitle="Admissions Setup" />
      <Suspense fallback={<AdmissionsRoutePending label="Opening setup…" />}>
        <AdmissionsSettingsStream searchParams={searchParams} />
      </Suspense>
    </>
  );
}
