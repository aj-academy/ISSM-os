"use client";

import {
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { MasterForm } from "@/components/academic/master-forms";
import { SectionFacultyAllocationFields } from "@/components/academic/section-faculty-allocation-fields";
import { SubjectCreateWizard } from "@/components/academic/subject-create-wizard";
import { SubjectSyllabusModal } from "@/components/academic/subject-syllabus-modal";
import { DeletedRecordsPanel } from "@/components/academic/deleted-records-panel";
import { HousesPanel } from "@/components/academic/houses-panel";
import { MentorsPanel } from "@/components/academic/mentors-panel";
import { SectionClassTeacherPanel } from "@/components/academic/section-class-teacher-panel";
import {
  FacultyAssignmentsPanel,
  type FacultyAssignmentFilterState,
  type FacultyAssignmentSelectOptions,
} from "@/components/academic-mapping/faculty-assignments-panel";
import type { TeachingAssignmentRow } from "@/lib/teaching-assignments";
import {
  AcademicsDeskFilterBar,
  AcademicsDeskInlineField,
  academicsDeskSelectClass,
} from "@/components/academics/desk/academics-desk-filter-bar";
import { AcademicsDeskKpiChips } from "@/components/academics/desk/academics-desk-kpi-chips";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { AcademicsOperationProgress } from "@/components/academics/desk/academics-operation-progress";
import type { AcademicsDeskSubnavItem } from "@/components/academics/desk/academics-desk-subnav";
import { SetupDeskDataTable } from "@/components/academics/desk/setup-desk-data-table";
import {
  SoftDeskPageCache,
  buildSoftDeskPageKey,
  parseCampusIdFromSoftDeskAuthKey,
  softReplaceUrl,
  subscribeSoftDeskCacheClear,
  withSoftDeskAuthCampus,
} from "@/lib/academics/soft-desk-page-cache";
import {
  isSoftDeskCacheWithinAuthContract,
  markSoftDeskAuthRevoked,
  markSoftDeskAuthVerified,
  validateSoftDeskAuthScope,
} from "@/lib/academics/soft-desk-auth-revalidator";
import {
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { Button } from "@/components/ui/button";
import { IssmLoader } from "@/components/ux/issm-loader";
import { SelectField } from "@/components/academic/fields";
import type { AcademicSetupDeleteImpact } from "@/server/services/academic-masters/write";
import {
  createAcademicYearAction,
  createBatchAction,
  createProgrammeAction,
  createSectionAction,
  createSemesterAction,
  createSpecializationAction,
  createSubjectAction,
  previewAcademicSetupDeleteImpactAction,
  linkProgrammeAcademicYearAction,
  deleteAcademicSetupMasterAction,
  setAcademicYearStatusAction,
  setBatchStatusAction,
  setProgrammeStatusAction,
  setSectionStatusAction,
  setSemesterStatusAction,
  setSpecializationStatusAction,
  setSubjectStatusAction,
  updateAcademicYearAction,
  updateBatchAction,
  updateProgrammeAction,
  updateSectionAction,
  updateSemesterAction,
  updateSpecializationAction,
  updateSubjectAction,
  type MasterActionResult,
} from "@/server/actions/academic-masters";
import type { AcademicTab, MasterOption } from "@/types/academic-masters";
import { SETUP_NAV_TABS } from "@/types/academic-masters";
import type { AcademicHouseRecord, CampusFacultyOption } from "@/types/academic-campus-setup";
import type { DeletedAcademicSetupRecord } from "@/types/academic-masters";

export type AcademicSetupView =
  | AcademicTab
  | "faculty-assignments"
  | "houses"
  | "mentors"
  | "deleted-records";

const SETUP_EXTRA_TABS = [
  { id: "houses" as const, label: "Houses" },
  { id: "mentors" as const, label: "Mentors" },
  { id: "deleted-records" as const, label: "Deleted Records" },
];

const TAB_LABELS: Record<AcademicTab, string> = {
  programmes: "Academic Programmes",
  "academic-years": "Academic Years",
  batches: "Cohorts",
  semesters: "Semesters",
  sections: "Sections",
  subjects: "Subjects",
  specializations: "Specializations",
};

const EMPTY_MESSAGES: Record<AcademicTab, string> = {
  programmes: "No academic programmes yet. Create MBA or PGPM first — everything else hangs from it.",
  "academic-years":
    "No academic years yet. Create a year first. Programme cohorts (batches) appear under each year.",
  batches: "No cohorts yet. Create a programme and academic year first, then add a cohort.",
  semesters: "No semesters yet. Create a programme first, then add semesters.",
  sections: "No sections yet. Create a programme cohort and semester first, then add a section.",
  subjects: "No subjects yet. Create a programme first, then add subjects.",
  specializations:
    "No specializations yet. Create college-configured specializations for Semester 3 onward.",
};

const SETUP_BLURB = "Configure your programme structure from Academic Year through Subjects.";

const TAB_HELPERS: Partial<Record<AcademicTab, string>> = {
  programmes:
    "Programmes are shared institution-wide masters (e.g., MBA, PGPM). Batches, sections, students, faculty, and assignments are scoped to your active campus.",
  "academic-years":
    "Create each year with a programme (required). Missing links use Link programme — never auto-created on startup.",
  specializations: "Applicable from Semester 3 onward. Not required for Semesters 1–2.",
};

const ADD_LABELS: Record<AcademicTab, string> = {
  programmes: "Add Academic Programme",
  "academic-years": "Add Academic Year",
  batches: "Add Batch",
  semesters: "Add Semester",
  sections: "Add Section",
  subjects: "Add Subject",
  specializations: "Add Specialization",
};

const SUCCESS_CREATE: Record<AcademicTab, string> = {
  programmes: "Academic programme created successfully.",
  "academic-years": "Academic year created successfully.",
  batches: "Cohort created successfully.",
  semesters: "Semester created successfully.",
  sections: "Section created successfully.",
  subjects: "Subject created successfully.",
  specializations: "Specialization created successfully.",
};

const SUCCESS_UPDATE: Record<AcademicTab, string> = {
  programmes: "Academic programme updated successfully.",
  "academic-years": "Academic year updated successfully.",
  batches: "Cohort updated successfully.",
  semesters: "Semester updated successfully.",
  sections: "Section updated successfully.",
  subjects: "Subject updated successfully.",
  specializations: "Specialization updated successfully.",
};

const SUCCESS_DELETE: Record<AcademicTab, string> = {
  programmes: "Programme deleted successfully.",
  "academic-years": "Academic year deleted successfully.",
  batches: "Cohort deleted successfully.",
  semesters: "Semester deleted successfully.",
  sections: "Section deleted successfully.",
  subjects: "Subject deleted successfully.",
  specializations: "Specialization deleted successfully.",
};

const SUCCESS_ACTIVATE: Record<AcademicTab, string> = {
  programmes: "Academic programme activated successfully.",
  "academic-years": "Academic year activated successfully.",
  batches: "Cohort activated successfully.",
  semesters: "Semester activated successfully.",
  sections: "Section activated successfully.",
  subjects: "Subject activated successfully.",
  specializations: "Specialization activated successfully.",
};

const createActions = {
  programmes: createProgrammeAction,
  "academic-years": createAcademicYearAction,
  batches: createBatchAction,
  semesters: createSemesterAction,
  sections: createSectionAction,
  subjects: createSubjectAction,
  specializations: createSpecializationAction,
};

const updateActions = {
  programmes: updateProgrammeAction,
  "academic-years": updateAcademicYearAction,
  batches: updateBatchAction,
  semesters: updateSemesterAction,
  sections: updateSectionAction,
  subjects: updateSubjectAction,
  specializations: updateSpecializationAction,
};

const statusActions = {
  programmes: setProgrammeStatusAction,
  "academic-years": setAcademicYearStatusAction,
  batches: setBatchStatusAction,
  semesters: setSemesterStatusAction,
  sections: setSectionStatusAction,
  subjects: setSubjectStatusAction,
  specializations: setSpecializationStatusAction,
};

const deleteActions = {
  programmes: deleteAcademicSetupMasterAction,
  "academic-years": deleteAcademicSetupMasterAction,
  batches: deleteAcademicSetupMasterAction,
  semesters: deleteAcademicSetupMasterAction,
  sections: deleteAcademicSetupMasterAction,
  subjects: deleteAcademicSetupMasterAction,
  specializations: deleteAcademicSetupMasterAction,
};

type Row = Record<string, string | number | null>;

export function AcademicWorkspace({
  tab,
  rows,
  total,
  page,
  pageSize,
  search,
  status,
  configured,
  loadError,
  options,
  campusName = null,
  campusQueryId = null,
  houses = [],
  faculty = [],
  sectionTeachers = {},
  deletedRecords = [],
  deskAuthKey = "session",
  initialAssignments = [],
  initialAssignmentsTotal = 0,
  assignmentFilters,
  assignmentOptions,
}: {
  tab: AcademicSetupView;
  rows: Row[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  status: string;
  configured: boolean;
  loadError?: string;
  campusName?: string | null;
  campusQueryId?: string | null;
  houses?: AcademicHouseRecord[];
  faculty?: CampusFacultyOption[];
  sectionTeachers?: Record<string, { facultyName: string; effectiveFrom: string }>;
  deletedRecords?: DeletedAcademicSetupRecord[];
  deskAuthKey?: string;
  initialAssignments?: TeachingAssignmentRow[];
  initialAssignmentsTotal?: number;
  assignmentFilters?: FacultyAssignmentFilterState;
  assignmentOptions?: FacultyAssignmentSelectOptions;
  options: {
    programmes: Array<MasterOption & { code?: string }>;
    academicYears: Array<MasterOption & { code?: string; startsOn?: string; endsOn?: string }>;
    batches: Array<MasterOption & { programmeId: string; academicYearId?: string | null; code?: string | null }>;
    semesters: Array<MasterOption & { programmeId: string; sequenceNo?: number }>;
    sections?: Array<MasterOption & { batchId: string; semesterId: string; studentCount: number }>;
    specializations?: Array<MasterOption & { programmeId: string }>;
    syllabusSubjectIds?: string[];
  };
}) {
  const router = useRouter();
  const [navPending, startNav] = useTransition();
  const [mode, setMode] = useState<"list" | "create" | "edit" | "view">("list");
  const [viewing, setViewing] = useState<Row | null>(null);
  const [editing, setEditing] = useState<Row | null>(null);
  const [syllabusSubject, setSyllabusSubject] = useState<Row | null>(null);
  const [teacherSection, setTeacherSection] = useState<Row | null>(null);
  const [linkYear, setLinkYear] = useState<Row | null>(null);
  const [houseCreateSignal, setHouseCreateSignal] = useState(0);
  const [mentorCreateSignal, setMentorCreateSignal] = useState(0);
  const [assignmentCreateSignal, setAssignmentCreateSignal] = useState(0);
  const [activeTab, setActiveTab] = useState<AcademicSetupView>(tab);
  const [rowsState, setRowsState] = useState(rows);
  const [totalState, setTotalState] = useState(total);
  const [pageState, setPageState] = useState(page);
  const [pageSizeState, setPageSizeState] = useState(pageSize);
  const [searchState, setSearchState] = useState(search);
  const [statusState, setStatusState] = useState(status);
  const [sectionTeachersState, setSectionTeachersState] = useState(sectionTeachers);
  const [optionsState, setOptionsState] = useState(options);
  const [jsonPending, setJsonPending] = useState(false);
  const routerRef = useRef(router);
  const [effectiveAuthKey, setEffectiveAuthKey] = useState(deskAuthKey);
  const [syncedDeskAuthKey, setSyncedDeskAuthKey] = useState(deskAuthKey);
  if (deskAuthKey !== syncedDeskAuthKey) {
    setSyncedDeskAuthKey(deskAuthKey);
    setEffectiveAuthKey(deskAuthKey);
    setJsonPending(false);
  }
  const propAuthKeyRef = useRef(deskAuthKey);
  const activeAuthRef = useRef(effectiveAuthKey);
  const unauthorizedHandlerRef = useRef<() => void>(() => {});
  const campusSwitchHandlerRef = useRef<(campusId?: string) => void>(() => {});
  const fetchGenRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const tabPrefetchAbortRef = useRef<AbortController | null>(null);
  const pageCacheRef = useRef(
    new SoftDeskPageCache<Row>({ ttlMs: 120_000, maxEntries: 32 }),
  );
  const hydratedSnapRef = useRef<unknown>(null);
  const teachersByKeyRef = useRef(
    new Map<string, Record<string, { facultyName: string; effectiveFrom: string }>>(),
  );
  const loadedOptionTabsRef = useRef(new Set<AcademicSetupView>());
  useEffect(() => {
    routerRef.current = router;
    propAuthKeyRef.current = deskAuthKey;
    activeAuthRef.current = effectiveAuthKey;
    unauthorizedHandlerRef.current = () => {
      fetchGenRef.current += 1;
      abortRef.current?.abort();
      tabPrefetchAbortRef.current?.abort();
      teachersByKeyRef.current.clear();
      loadedOptionTabsRef.current.clear();
      markSoftDeskAuthRevoked(effectiveAuthKey);
      setRowsState([]);
      setTotalState(0);
      setJsonPending(false);
      routerRef.current.refresh();
    };
  }, [router, effectiveAuthKey, deskAuthKey]);
  useEffect(() => {
    const onCampusChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ campusId?: string }>).detail;
      campusSwitchHandlerRef.current(detail?.campusId);
    };
    window.addEventListener("issm:campus-changed", onCampusChanged);
    const unsub = subscribeSoftDeskCacheClear(() => {
      fetchGenRef.current += 1;
      abortRef.current?.abort();
      tabPrefetchAbortRef.current?.abort();
      teachersByKeyRef.current.clear();
      loadedOptionTabsRef.current.clear();
      setJsonPending(false);
    });
    return () => {
      window.removeEventListener("issm:campus-changed", onCampusChanged);
      unsub();
    };
  }, []);
  useEffect(() => {
    if (!configured || !deskAuthKey || deskAuthKey === "session") return;
    const triggerCheck = () => {
      if (document.visibilityState === "hidden") return;
      void validateSoftDeskAuthScope(deskAuthKey, { minIntervalMs: 15_000 }).then((check) => {
        if (!check.ok && activeAuthRef.current === deskAuthKey) {
          unauthorizedHandlerRef.current();
        }
      });
    };
    window.addEventListener("focus", triggerCheck);
    document.addEventListener("visibilitychange", triggerCheck);
    return () => {
      window.removeEventListener("focus", triggerCheck);
      document.removeEventListener("visibilitychange", triggerCheck);
    };
  }, [configured, deskAuthKey]);
  useEffect(() => {
    const cache = pageCacheRef.current;
    return () => {
      cache.dispose();
    };
  }, []);
  const [serverSnap, setServerSnap] = useState({
    tab,
    rows,
    total,
    page,
    pageSize,
    search,
    status,
    sectionTeachers,
    options,
  });
  // Sync from RSC props during render when the server snapshot changes (hard navigation).
  if (
    tab !== serverSnap.tab ||
    rows !== serverSnap.rows ||
    total !== serverSnap.total ||
    page !== serverSnap.page ||
    pageSize !== serverSnap.pageSize ||
    search !== serverSnap.search ||
    status !== serverSnap.status ||
    sectionTeachers !== serverSnap.sectionTeachers ||
    options !== serverSnap.options
  ) {
    setServerSnap({
      tab,
      rows,
      total,
      page,
      pageSize,
      search,
      status,
      sectionTeachers,
      options,
    });
    setActiveTab(tab);
    setRowsState(rows);
    setTotalState(total);
    setPageState(page);
    setPageSizeState(pageSize);
    setSearchState(search);
    setStatusState(status);
    setSectionTeachersState(sectionTeachers);
    setOptionsState(options);
    setJsonPending(false);
  }
  useEffect(() => {
    const cache = pageCacheRef.current;
    cache.bindAuthKey(activeAuthRef.current);
    if (hydratedSnapRef.current !== null && hydratedSnapRef.current !== serverSnap) {
      fetchGenRef.current += 1;
      abortRef.current?.abort();
      tabPrefetchAbortRef.current?.abort();
      loadedOptionTabsRef.current.clear();
    }
    hydratedSnapRef.current = serverSnap;
    if (!configured || loadError || activeAuthRef.current !== deskAuthKey) return;
    markSoftDeskAuthVerified(deskAuthKey);
    if (
      serverSnap.tab === "faculty-assignments" ||
      serverSnap.tab === "houses" ||
      serverSnap.tab === "mentors" ||
      serverSnap.tab === "deleted-records"
    ) {
      return;
    }

    loadedOptionTabsRef.current.add(serverSnap.tab);
    const normSearch = serverSnap.search.trim();
    const auth = { authKey: deskAuthKey, resource: `academics-setup-${serverSnap.tab}` };
    const initialKey = buildSoftDeskPageKey(auth, {
      page: serverSnap.page,
      pageSize: serverSnap.pageSize,
      search: normSearch,
      status: serverSnap.status,
    });
    cache.set(initialKey, {
      rows: serverSnap.rows,
      total: serverSnap.total,
      totalExact: true,
    });
    if (serverSnap.tab === "sections") {
      teachersByKeyRef.current.set(initialKey, serverSnap.sectionTeachers);
    }

    if (serverSnap.total <= serverSnap.page * serverSnap.pageSize) return;
    const nextPage = serverSnap.page + 1;
    const nextKey = buildSoftDeskPageKey(auth, {
      page: nextPage,
      pageSize: serverSnap.pageSize,
      search: normSearch,
      status: serverSnap.status,
    });
    if (cache.get(nextKey) || cache.isInflight(nextKey)) return;

    const expectedCampusId = parseCampusIdFromSoftDeskAuthKey(deskAuthKey);
    const timer = window.setTimeout(() => {
      if (cache.get(nextKey) || cache.isInflight(nextKey)) return;
      void cache.load(nextKey, async () => {
        const res = await fetch("/api/academics/admin/academic/page", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tab: serverSnap.tab,
            page: nextPage,
            pageSize: serverSnap.pageSize,
            search: normSearch,
            status: serverSnap.status,
            includeDisplayOptions: false,
            expectedCampusId,
          }),
          cache: "no-store",
        });
        const json = (await res.json()) as {
          ok?: boolean;
          rows?: Row[];
          total?: number;
          teachers?: Record<string, { facultyName: string; effectiveFrom: string }>;
        };
        if (res.status === 401 || res.status === 403) {
          if (activeAuthRef.current === deskAuthKey) unauthorizedHandlerRef.current();
          return null;
        }
        if (!res.ok || json.ok === false) return null;
        markSoftDeskAuthVerified(deskAuthKey);
        if (json.teachers) teachersByKeyRef.current.set(nextKey, json.teachers);
        return { rows: json.rows ?? [], total: Number(json.total ?? 0), totalExact: true };
      });
    }, 150);

    return () => {
      window.clearTimeout(timer);
    };
  }, [configured, deskAuthKey, loadError, serverSnap]);

  // Deferred single warm-prefetch for Semesters -> Sections transition (no stampede).
  useEffect(() => {
    if (!configured || loadError || serverSnap.tab !== "semesters") return;
    if (loadedOptionTabsRef.current.has("sections")) return;
    const cache = pageCacheRef.current;
    const auth = { authKey: deskAuthKey, resource: "academics-setup-sections" };
    const secKey = buildSoftDeskPageKey(auth, {
      page: 1,
      pageSize: serverSnap.pageSize,
      search: "",
      status: serverSnap.status,
    });
    if (cache.get(secKey) || cache.isInflight(secKey)) return;
    const expectedCampusId = parseCampusIdFromSoftDeskAuthKey(deskAuthKey);
    const timer = window.setTimeout(() => {
      if (cache.get(secKey) || cache.isInflight(secKey)) return;
      tabPrefetchAbortRef.current?.abort();
      const abort = new AbortController();
      tabPrefetchAbortRef.current = abort;
      void cache.load(secKey, async () => {
        const res = await fetch("/api/academics/admin/academic/page", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tab: "sections",
            page: 1,
            pageSize: serverSnap.pageSize,
            search: "",
            status: serverSnap.status,
            includeDisplayOptions: true,
            expectedCampusId,
          }),
          signal: abort.signal,
          cache: "no-store",
        });
        const json = (await res.json()) as {
          ok?: boolean;
          rows?: Row[];
          total?: number;
          teachers?: Record<string, { facultyName: string; effectiveFrom: string }>;
          options?: typeof options;
        };
        if (res.status === 401 || res.status === 403) {
          if (activeAuthRef.current === deskAuthKey) unauthorizedHandlerRef.current();
          return null;
        }
        if (!res.ok || json.ok === false) return null;
        markSoftDeskAuthVerified(deskAuthKey);
        if (json.teachers) teachersByKeyRef.current.set(secKey, json.teachers);
        if (json.options) {
          loadedOptionTabsRef.current.add("sections");
          const incoming = json.options;
          setOptionsState((prev) => ({
            programmes: incoming.programmes?.length ? incoming.programmes : prev.programmes,
            academicYears: incoming.academicYears?.length ? incoming.academicYears : prev.academicYears,
            batches: incoming.batches?.length ? incoming.batches : prev.batches,
            semesters: incoming.semesters?.length ? incoming.semesters : prev.semesters,
            sections: incoming.sections?.length ? incoming.sections : prev.sections,
            specializations: incoming.specializations?.length
              ? incoming.specializations
              : prev.specializations,
            syllabusSubjectIds: incoming.syllabusSubjectIds?.length
              ? incoming.syllabusSubjectIds
              : prev.syllabusSubjectIds,
          }));
        }
        return { rows: json.rows ?? [], total: Number(json.total ?? 0), totalExact: true };
      });
    }, 300);
    return () => {
      window.clearTimeout(timer);
    };
  }, [configured, deskAuthKey, loadError, serverSnap]);

  function mergeOptionsPayload(incoming: Partial<typeof options> | null | undefined) {
    if (!incoming) return;
    setOptionsState((prev) => ({
      programmes: incoming.programmes?.length ? incoming.programmes : prev.programmes,
      academicYears: incoming.academicYears?.length ? incoming.academicYears : prev.academicYears,
      batches: incoming.batches?.length ? incoming.batches : prev.batches,
      semesters: incoming.semesters?.length ? incoming.semesters : prev.semesters,
      sections: incoming.sections?.length ? incoming.sections : prev.sections,
      specializations: incoming.specializations?.length
        ? incoming.specializations
        : prev.specializations,
      syllabusSubjectIds: incoming.syllabusSubjectIds?.length
        ? incoming.syllabusSubjectIds
        : prev.syllabusSubjectIds,
    }));
  }

  function needsDisplayOptionsForTab(nextTab: AcademicTab): boolean {
    if (nextTab === "programmes") return false;
    if (loadedOptionTabsRef.current.has(nextTab)) return false;
    if (nextTab === "sections") {
      return (
        optionsState.programmes.length === 0 ||
        optionsState.academicYears.length === 0 ||
        optionsState.batches.length === 0 ||
        optionsState.semesters.length === 0
      );
    }
    if (nextTab === "academic-years" || nextTab === "semesters") {
      return (
        optionsState.programmes.length === 0 ||
        optionsState.academicYears.length === 0 ||
        optionsState.batches.length === 0
      );
    }
    return true;
  }

  function prefetchMasterTab(targetTab: AcademicTab) {
    if (!configured || targetTab === activeTab) return;
    const auth = { authKey: deskAuthKey, resource: `academics-setup-${targetTab}` };
    const key = buildSoftDeskPageKey(auth, {
      page: 1,
      pageSize: pageSizeState,
      search: "",
      status: statusState,
    });
    if (pageCacheRef.current.get(key) || pageCacheRef.current.isInflight(key)) return;
    tabPrefetchAbortRef.current?.abort();
    const abort = new AbortController();
    tabPrefetchAbortRef.current = abort;
    const wantOptions = needsDisplayOptionsForTab(targetTab);
    const expectedCampusId = parseCampusIdFromSoftDeskAuthKey(deskAuthKey);
    void pageCacheRef.current.load(key, async () => {
      const res = await fetch("/api/academics/admin/academic/page", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tab: targetTab,
          page: 1,
          pageSize: pageSizeState,
          search: "",
          status: statusState,
          includeDisplayOptions: wantOptions,
          expectedCampusId,
        }),
        signal: abort.signal,
        cache: "no-store",
      });
      const json = (await res.json()) as {
        ok?: boolean;
        rows?: Row[];
        total?: number;
        teachers?: Record<string, { facultyName: string; effectiveFrom: string }>;
        options?: typeof options;
      };
      if (res.status === 401 || res.status === 403) {
        if (activeAuthRef.current === deskAuthKey) unauthorizedHandlerRef.current();
        return null;
      }
      if (!res.ok || json.ok === false) return null;
      markSoftDeskAuthVerified(deskAuthKey);
      if (json.teachers) teachersByKeyRef.current.set(key, json.teachers);
      if (json.options) {
        loadedOptionTabsRef.current.add(targetTab);
        mergeOptionsPayload(json.options);
      }
      return { rows: json.rows ?? [], total: Number(json.total ?? 0), totalExact: true };
    });
  }
  const masterTab =
    activeTab === "faculty-assignments" ||
    activeTab === "houses" ||
    activeTab === "mentors" ||
    activeTab === "deleted-records"
      ? null
      : activeTab;
  const busy = navPending || jsonPending;

  function hrefFor(next: {
    page?: number;
    pageSize?: number;
    tab?: AcademicSetupView;
    search?: string;
    status?: string;
  }) {
    const params = new URLSearchParams();
    params.set("tab", next.tab ?? activeTab);
    params.set("page", String(next.page ?? pageState));
    params.set("pageSize", String(next.pageSize ?? pageSizeState));
    const nextSearch = (next.search ?? searchState).trim();
    if (nextSearch) params.set("search", nextSearch);
    const nextStatus = next.status ?? statusState;
    if (nextStatus !== "ACTIVE") params.set("status", nextStatus);
    if (campusQueryId) params.set("campus", campusQueryId);
    return `/academics/admin/academic?${params.toString()}`;
  }

  async function loadMasterJson(next: {
    tab?: AcademicTab;
    page?: number;
    pageSize?: number;
    search?: string;
    status?: string;
    authOverride?: string;
    campusSwitch?: boolean;
  }) {
    const useAuthKey = next.authOverride ?? effectiveAuthKey;
    const nextTab = next.tab ?? (masterTab as AcademicTab);
    if (!nextTab) return;
    const nextPage = next.page ?? pageState;
    const nextSize = next.pageSize ?? pageSizeState;
    const nextSearch = (next.search ?? searchState).trim();
    const nextStatus = next.status ?? statusState;
    softReplaceUrl(
      hrefFor({
        tab: nextTab,
        page: nextPage,
        pageSize: nextSize,
        search: nextSearch,
        status: nextStatus,
      }),
    );

    const auth = {
      authKey: useAuthKey,
      resource: `academics-setup-${nextTab}`,
    };
    const cacheKey = buildSoftDeskPageKey(auth, {
      page: nextPage,
      pageSize: nextSize,
      search: nextSearch,
      status: nextStatus,
    });
    const cached =
      next.campusSwitch || isSoftDeskCacheWithinAuthContract(useAuthKey)
        ? pageCacheRef.current.get(cacheKey)
        : null;
    const expectedCampusId = parseCampusIdFromSoftDeskAuthKey(useAuthKey);
    if (cached) {
      setJsonPending(false);
      setActiveTab(nextTab);
      setRowsState(cached.rows);
      setTotalState(cached.total);
      setPageState(nextPage);
      setPageSizeState(nextSize);
      setSearchState(nextSearch);
      setStatusState(nextStatus);
      setMode("list");
      setEditing(null);
      if (nextTab === "sections") {
        const cachedTeachers = teachersByKeyRef.current.get(cacheKey);
        if (cachedTeachers) setSectionTeachersState(cachedTeachers);
      }
      const nextKey = buildSoftDeskPageKey(auth, {
        page: nextPage + 1,
        pageSize: nextSize,
        search: nextSearch,
        status: nextStatus,
      });
      if (
        nextPage * nextSize < cached.total &&
        !pageCacheRef.current.get(nextKey) &&
        !pageCacheRef.current.isInflight(nextKey)
      ) {
        void pageCacheRef.current.load(nextKey, async () => {
          const res = await fetch("/api/academics/admin/academic/page", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              tab: nextTab,
              page: nextPage + 1,
              pageSize: nextSize,
              search: nextSearch,
              status: nextStatus,
              includeDisplayOptions: false,
              expectedCampusId,
            }),
            cache: "no-store",
          });
          const json = (await res.json()) as {
            ok?: boolean;
            rows?: Row[];
            total?: number;
            teachers?: Record<string, { facultyName: string; effectiveFrom: string }>;
          };
          if (res.status === 401 || res.status === 403) {
            if (activeAuthRef.current === useAuthKey) unauthorizedHandlerRef.current();
            return null;
          }
          if (!res.ok || json.ok === false) return null;
          if (json.teachers) {
            teachersByKeyRef.current.set(nextKey, json.teachers);
            setSectionTeachersState((prev) => ({ ...prev, ...json.teachers }));
          }
          return { rows: json.rows ?? [], total: Number(json.total ?? 0), totalExact: true };
        });
      }
      void validateSoftDeskAuthScope(useAuthKey, {
        force: Boolean(next.campusSwitch),
        minIntervalMs: 30_000,
      }).then((check) => {
        if (!check.ok && activeAuthRef.current === useAuthKey) {
          unauthorizedHandlerRef.current();
        }
      });
      return;
    }

    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    const gen = ++fetchGenRef.current;
    setJsonPending(true);
    const wantDisplayOptions = Boolean(next.campusSwitch) || needsDisplayOptionsForTab(nextTab);
    try {
      const entry = await pageCacheRef.current.load(cacheKey, async () => {
        const res = await fetch("/api/academics/admin/academic/page", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tab: nextTab,
            page: nextPage,
            pageSize: nextSize,
            search: nextSearch,
            status: nextStatus,
            // Reuse in-memory label options on same-tab Next/Previous and when already loaded.
            includeDisplayOptions: wantDisplayOptions,
            expectedCampusId,
          }),
          signal: abort.signal,
          cache: "no-store",
        });
        const json = (await res.json()) as {
          ok: boolean;
          message?: string;
          rows?: Row[];
          total?: number;
          teachers?: Record<string, { facultyName: string; effectiveFrom: string }>;
          options?: typeof options;
        };
        if (res.status === 401 || res.status === 403) {
          if (activeAuthRef.current === useAuthKey) unauthorizedHandlerRef.current();
          return null;
        }
        if (!res.ok || !json.ok) {
          throw new Error(json.message || "Setup list failed");
        }
        markSoftDeskAuthVerified(useAuthKey);
        if (json.teachers) {
          teachersByKeyRef.current.set(cacheKey, json.teachers);
          setSectionTeachersState(json.teachers);
        }
        if (json.options) {
          loadedOptionTabsRef.current.add(nextTab);
          mergeOptionsPayload(json.options);
        }
        return {
          rows: json.rows ?? [],
          total: Number(json.total ?? 0),
          totalExact: true,
        };
      });
      if (gen !== fetchGenRef.current || abort.signal.aborted || !entry) return;
      setActiveTab(nextTab);
      setRowsState(entry.rows);
      setTotalState(entry.total);
      setPageState(nextPage);
      setPageSizeState(nextSize);
      setSearchState(nextSearch);
      setStatusState(nextStatus);
      setMode("list");
      setEditing(null);
      const nextKey = buildSoftDeskPageKey(auth, {
        page: nextPage + 1,
        pageSize: nextSize,
        search: nextSearch,
        status: nextStatus,
      });
      if (
        nextPage * nextSize < entry.total &&
        !pageCacheRef.current.get(nextKey) &&
        !pageCacheRef.current.isInflight(nextKey)
      ) {
        void pageCacheRef.current.load(nextKey, async () => {
          const res = await fetch("/api/academics/admin/academic/page", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              tab: nextTab,
              page: nextPage + 1,
              pageSize: nextSize,
              search: nextSearch,
              status: nextStatus,
              includeDisplayOptions: false,
              expectedCampusId,
            }),
            cache: "no-store",
          });
          const json = (await res.json()) as {
            ok?: boolean;
            rows?: Row[];
            total?: number;
            teachers?: Record<string, { facultyName: string; effectiveFrom: string }>;
          };
          if (res.status === 401 || res.status === 403) {
            if (activeAuthRef.current === deskAuthKey) unauthorizedHandlerRef.current();
            return null;
          }
          if (!res.ok || json.ok === false) return null;
          if (json.teachers) {
            teachersByKeyRef.current.set(nextKey, json.teachers);
            setSectionTeachersState((prev) => ({ ...prev, ...json.teachers }));
          }
          return { rows: json.rows ?? [], total: Number(json.total ?? 0), totalExact: true };
        });
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (gen !== fetchGenRef.current) return;
      startNav(() =>
        router.push(
          hrefFor({
            tab: nextTab,
            page: nextPage,
            pageSize: nextSize,
            search: nextSearch,
            status: nextStatus,
          }),
        ),
      );
    } finally {
      if (gen === fetchGenRef.current) setJsonPending(false);
    }
  }

  useEffect(() => {
    campusSwitchHandlerRef.current = (campusId?: string) => {
      fetchGenRef.current += 1;
      abortRef.current?.abort();
      tabPrefetchAbortRef.current?.abort();
      loadedOptionTabsRef.current.clear();
      const baseAuth = propAuthKeyRef.current;
      const nextAuthKey = withSoftDeskAuthCampus(baseAuth, campusId ?? "ALL");
      pageCacheRef.current.bindAuthKey(nextAuthKey);
      activeAuthRef.current = nextAuthKey;
      setEffectiveAuthKey(nextAuthKey);
      if (masterTab) {
        void loadMasterJson({ tab: masterTab, page: 1, authOverride: nextAuthKey, campusSwitch: true });
      } else {
        setJsonPending(true);
        router.refresh();
      }
    };
  });

  function navigateSetup(next: {
    tab?: AcademicSetupView;
    page?: number;
    pageSize?: number;
    search?: string;
    status?: string;
  }) {
    const nextTab = next.tab ?? activeTab;
    if (nextTab === "faculty-assignments") {
      startNav(() => router.push(hrefFor({ ...next, tab: nextTab, page: next.page ?? 1 })));
      return;
    }
    if (nextTab === "houses" || nextTab === "mentors") {
      // Soft when houses already in shell (visited houses/mentors this session).
      // First visit still uses RSC so house/faculty payloads load.
      if (houses.length > 0) {
        softReplaceUrl(hrefFor({ ...next, tab: nextTab, page: next.page ?? 1 }));
        setActiveTab(nextTab);
        setMode("list");
        setEditing(null);
        return;
      }
      startNav(() => router.push(hrefFor({ ...next, tab: nextTab, page: next.page ?? 1 })));
      return;
    }
    if (nextTab === "deleted-records") {
      startNav(() => router.push(hrefFor({ ...next, tab: nextTab, page: next.page ?? 1 })));
      return;
    }
    void loadMasterJson({
      tab: nextTab,
      page: next.page,
      pageSize: next.pageSize,
      search: next.search,
      status: next.status,
    });
  }

  const setupSubnavItems = useMemo<AcademicsDeskSubnavItem[]>(() => {
    const shortLabels: Record<(typeof SETUP_NAV_TABS)[number], string> = {
      programmes: "Programmes",
      "academic-years": "Academic Years",
      semesters: "Semesters",
      sections: "Sections",
      subjects: "Subjects",
      specializations: "Specializations",
    };
    const masterLinks: AcademicsDeskSubnavItem[] = SETUP_NAV_TABS.flatMap((item): AcademicsDeskSubnavItem[] => {
      const entry: AcademicsDeskSubnavItem = {
        kind: "action",
        label: shortLabels[item],
        active: item === activeTab,
        onClick: () => navigateSetup({ tab: item, page: 1, search: "" }),
        onIntent: () => prefetchMasterTab(item),
      };
      if (item === "subjects") {
        return [
          entry,
          {
            kind: "link",
            href: hrefFor({ tab: "faculty-assignments", page: 1 }),
            label: "Faculty Assignments",
            exact: true,
            active: activeTab === "faculty-assignments",
          },
        ];
      }
      return [entry];
    });
    const extras: AcademicsDeskSubnavItem[] = SETUP_EXTRA_TABS.map((item) => ({
      kind: "link" as const,
      href: hrefFor({ tab: item.id, page: 1 }),
      label: item.label,
      exact: true,
      active: item.id === activeTab,
    }));
    const addAction: AcademicsDeskSubnavItem | null = !configured
      ? null
      : masterTab
        ? {
            kind: "action" as const,
            label: ADD_LABELS[masterTab],
            onClick: () => {
              setEditing(null);
              setMode("create");
            },
          }
        : activeTab === "houses"
          ? {
              kind: "action" as const,
              label: "Add House",
              onClick: () => setHouseCreateSignal((n) => n + 1),
            }
          : activeTab === "mentors"
            ? {
                kind: "action" as const,
                label: "Assign Mentor",
                onClick: () => setMentorCreateSignal((n) => n + 1),
              }
            : activeTab === "faculty-assignments"
              ? {
                  kind: "action" as const,
                  label: "Add Faculty Assignment",
                  onClick: () => setAssignmentCreateSignal((n) => n + 1),
                }
              : null;
    return [...(addAction ? [addAction] : []), ...masterLinks, ...extras];
    // hrefFor/navigateSetup close over latest query state; remount items when URL inputs change.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional desk query deps
  }, [configured, masterTab, activeTab, pageState, pageSizeState, searchState, statusState, campusQueryId]);

  function closeForm() {
    setMode("list");
    setEditing(null);
    setViewing(null);
  }

  const dataHeaders = masterTab
    ? tabHeaders(masterTab).filter((header) => header !== "Actions")
    : [];

  return (
    <AcademicsDeskPageChrome
      title="Academic Setup"
      showBack
      backFallbackHref="/academics/admin"
      subnavItems={setupSubnavItems}
      subnavAriaLabel="Academic masters"
    >
      <AcademicsOperationProgress active={busy} label="Loading setup…" />
      <p className="m-0 text-[13px] text-[var(--issm-muted)]">{SETUP_BLURB}</p>
      {campusName ? (
        <p className="m-0 text-[12px] font-semibold text-[var(--issm-navy)]">Campus: {campusName}</p>
      ) : null}
      {masterTab && TAB_HELPERS[masterTab] ? (
        <p className="m-0 text-[13px] text-[var(--issm-muted)]">{TAB_HELPERS[masterTab]}</p>
      ) : null}

      {!configured ? (
        <div className="rounded-md border border-[var(--issm-line)] p-4">
          <p className="font-medium text-[var(--issm-ink)]">Database is not configured</p>
          <p className="mt-1 text-muted-foreground">
            Connect a development Supabase project before entering academic masters.
          </p>
        </div>
      ) : null}

      {configured && loadError && activeTab !== "faculty-assignments" ? (
        <div className="rounded-md border border-destructive/30 p-4">
          <p className="font-medium text-destructive">Unable to load records</p>
          <p className="mt-1 text-muted-foreground">{loadError}</p>
        </div>
      ) : null}

      {activeTab === "faculty-assignments" && assignmentFilters && assignmentOptions ? (
        <FacultyAssignmentsPanel
          configured={configured}
          loadError={loadError}
          campusName={campusName}
          deskAuthKey={deskAuthKey}
          initialRows={initialAssignments}
          initialTotal={initialAssignmentsTotal}
          initialFilters={assignmentFilters}
          initialOptions={assignmentOptions}
          openCreateSignal={assignmentCreateSignal}
        />
      ) : null}
      {activeTab === "houses" ? (
        <HousesPanel
          houses={houses}
          campusName={campusName ?? "this campus"}
          openCreateSignal={houseCreateSignal}
        />
      ) : null}
      {activeTab === "mentors" ? (
        <MentorsPanel
          houses={houses}
          faculty={faculty}
          campusName={campusName ?? "this campus"}
          openCreateSignal={mentorCreateSignal}
        />
      ) : null}
      {activeTab === "deleted-records" ? (
        <DeletedRecordsPanel
          records={deletedRecords}
          campusName={campusName ?? "this campus"}
        />
      ) : null}

      {masterTab ? (
        <>
          <AcademicsDeskFilterBar
            busy={busy}
            onGo={() => navigateSetup({ page: 1 })}
            fields={
              <AcademicsDeskInlineField label="Status" className="sm:max-w-[16rem]">
                <select
                  className={academicsDeskSelectClass}
                  value={statusState}
                  disabled={busy}
                  onChange={(event) => navigateSetup({ page: 1, status: event.target.value })}
                  aria-label="Status filter"
                >
                  <option value="ACTIVE">Active</option>
                  <option value="ARCHIVED">Archived</option>
                  <option value="ALL">All</option>
                </select>
              </AcademicsDeskInlineField>
            }
          />

          <AdmissionsSectionCard
            title={TAB_LABELS[masterTab]}
            className={busy ? "opacity-60" : undefined}
          >
            <div className="space-y-3">
              <AcademicsDeskKpiChips
                items={[
                  {
                    key: "TOTAL",
                    label: "Total",
                    value: totalState,
                    active: statusState === "ALL",
                  },
                  {
                    key: "ACTIVE",
                    label: "Active",
                    value: statusState === "ACTIVE" ? totalState : null,
                    active: statusState === "ACTIVE",
                  },
                  {
                    key: "ARCHIVED",
                    label: "Archived",
                    value: statusState === "ARCHIVED" ? totalState : null,
                    active: statusState === "ARCHIVED",
                  },
                ]}
                ariaLabel="Setup summary counts"
              />

              <SetupDeskDataTable
                tableId={`academics-setup-${masterTab}`}
                rows={rowsState}
                total={totalState}
                page={pageState}
                pageSize={pageSizeState}
                search={searchState}
                pending={busy}
                headers={dataHeaders}
                emptyMessage={EMPTY_MESSAGES[masterTab]}
                onQueryChange={(query) => {
                  navigateSetup({
                    page: query.page,
                    pageSize: query.pageSize,
                    search: query.search,
                  });
                }}
                renderCells={(row) => {
                  const cells = tabCells(masterTab, row, optionsState, sectionTeachersState);
                  return cells.map((cell, index) => {
                    if (dataHeaders[index] === "Status" && typeof cell === "string") {
                      return (
                        <AdmissionsStatusBadge
                          key={`status-${String(row.id)}`}
                          label={cell === "ACTIVE" ? "Active" : cell === "ARCHIVED" ? "Archived" : cell}
                          tone={cell === "ACTIVE" ? "success" : "neutral"}
                        />
                      );
                    }
                    return cell;
                  });
                }}
                renderActions={(row) => (
                  <AcademicIconActions>
                    <AcademicIconAction
                      label={`View ${String(row.name ?? "record")}`}
                      icon="view"
                      data-action="VIEW"
                      data-record-id={String(row.id)}
                      onClick={() => {
                        setViewing(row);
                        setMode("view");
                      }}
                    />
                    <AcademicIconAction
                      label={`Edit ${String(row.name ?? "record")}`}
                      icon="edit"
                      data-action="EDIT"
                      data-record-id={String(row.id)}
                      onClick={() => {
                        setEditing(row);
                        setMode("edit");
                      }}
                    />
                    {masterTab === "subjects" ? (
                      <AcademicIconAction
                        label={`Syllabus ${String(row.name ?? "subject")}`}
                        icon="academic"
                        data-action="SYLLABUS"
                        data-record-id={String(row.id)}
                        onClick={() => setSyllabusSubject(row)}
                      />
                    ) : null}
                    {masterTab === "sections" ? (
                      <AcademicIconAction
                        label={`Class teacher ${String(row.name ?? "section")}`}
                        icon="academic"
                        data-action="CLASS_TEACHER"
                        data-record-id={String(row.id)}
                        onClick={() => setTeacherSection(row)}
                      />
                    ) : null}
                    {masterTab === "academic-years" ? (
                      <AcademicIconAction
                        label={`Link programme ${String(row.name ?? "year")}`}
                        icon="academic"
                        data-action="LINK_PROGRAMME"
                        data-record-id={String(row.id)}
                        onClick={() => setLinkYear(row)}
                      />
                    ) : null}
                    <StatusButton
                      tab={masterTab}
                      id={String(row.id)}
                      recordName={String(row.name ?? row.code ?? "this record")}
                      campusId={
                        parseCampusIdFromSoftDeskAuthKey(effectiveAuthKey) ?? campusQueryId
                      }
                      currentStatus={String(row.status ?? "ACTIVE")}
                      onDone={() => {
                        loadedOptionTabsRef.current.clear();
                        pageCacheRef.current.clear();
                        void loadMasterJson({ tab: masterTab, page });
                      }}
                    />
                  </AcademicIconActions>
                )}
              />
            </div>
          </AdmissionsSectionCard>
        </>
      ) : null}

      {masterTab && mode === "create" && masterTab === "subjects" ? (
        <SubjectCreateWizard
          options={optionsState}
          onClose={closeForm}
          onSuccess={() => {
            closeForm();
            // academic-masters actions already revalidatePath("/academics/admin/academic").
          }}
        />
      ) : null}

      {masterTab && mode === "view" && viewing ? (
        <AcademicDialog
          title={`View ${TAB_LABELS[masterTab]}`}
          onClose={closeForm}
          footer={
            <Button type="button" variant="outline" size="compact" onClick={closeForm}>
              Close
            </Button>
          }
        >
          <dl className="grid gap-3 sm:grid-cols-2">
            {dataHeaders.map((header, index) => {
              const cells = tabCells(masterTab, viewing, optionsState, sectionTeachersState);
              const value = cells[index];
              return (
                <div key={header} className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                    {header}
                  </dt>
                  <dd className="mt-1 text-[13px] text-[var(--issm-ink)]">
                    {typeof value === "string" || typeof value === "number" ? value : "—"}
                  </dd>
                </div>
              );
            })}
          </dl>
        </AcademicDialog>
      ) : null}

      {masterTab &&
      (mode === "create" || mode === "edit") &&
      !(mode === "create" && masterTab === "subjects") ? (
        <MasterFormDialog
          key={`${mode}-${editing?.id ?? "new"}-${masterTab}`}
          tab={masterTab}
          editing={editing}
          options={optionsState}
          campusName={campusName}
          onClose={closeForm}
          onSuccess={() => {
            closeForm();
            loadedOptionTabsRef.current.clear();
            pageCacheRef.current.clear();
            void loadMasterJson({ tab: masterTab, page });
          }}
        />
      ) : null}

      {teacherSection ? (
        <SectionClassTeacherPanel
          sectionId={String(teacherSection.id)}
          sectionName={String(teacherSection.name ?? "Section")}
          campusName={campusName ?? "this campus"}
          faculty={faculty}
          onClose={() => setTeacherSection(null)}
        />
      ) : null}

      {linkYear ? (
        <LinkProgrammeYearDialog
          year={linkYear}
          programmes={optionsState.programmes}
          linkedProgrammeIds={optionsState.batches
            .filter((batch) => batch.academicYearId === String(linkYear.id))
            .map((batch) => batch.programmeId)}
          campusName={campusName}
          onClose={() => setLinkYear(null)}
          onSuccess={() => {
            setLinkYear(null);
            loadedOptionTabsRef.current.clear();
            pageCacheRef.current.clear();
            if (masterTab) {
              void loadMasterJson({ tab: masterTab, page: 1 });
            } else {
              router.refresh();
            }
          }}
        />
      ) : null}

      {syllabusSubject ? (
        <SubjectSyllabusModal
          key={String(syllabusSubject.id)}
          subjectId={String(syllabusSubject.id)}
          subjectName={String(syllabusSubject.name ?? "Subject")}
          subjectCode={String(syllabusSubject.code ?? "—")}
          programmeLabel={
            optionsState.programmes.find((row) => row.id === String(syllabusSubject.programme_id ?? ""))
              ?.label
          }
          semesterLabel={
            optionsState.semesters.find((row) => row.id === String(syllabusSubject.semester_id ?? ""))
              ?.label
          }
          onClose={() => setSyllabusSubject(null)}
          onSaved={() => {
            setSyllabusSubject(null);
          }}
        />
      ) : null}
    </AcademicsDeskPageChrome>
  );
}

function tabHeaders(tab: AcademicTab): string[] {
  switch (tab) {
    case "programmes":
      return ["Programme", "Code", "Status", "Actions"];
    case "academic-years":
      return ["Academic Year", "Programme(s)", "Cohort", "Start", "End", "Status", "Actions"];
    case "semesters":
      return ["Semester", "Programme", "Academic Year", "Status", "Actions"];
    case "sections":
      return ["Section", "Programme", "Academic Year", "Semester", "Students", "Class teacher", "Status", "Actions"];
    case "subjects":
      return ["Subject", "Code", "Programme", "Semester", "Syllabus", "Status", "Actions"];
    case "specializations":
      return ["Specialization", "Code", "Programme", "Status", "Actions"];
    default:
      return ["Name", "Code", "Status", "Actions"];
  }
}

function chip(text: string) {
  return (
    <span className="mr-1 inline-flex rounded-md bg-[#eef1f7] px-1.5 py-0.5 text-[11px] font-medium text-[var(--issm-ink)]">
      {text}
    </span>
  );
}

function tabCells(
  tab: AcademicTab,
  row: Row,
  options: {
    programmes: Array<MasterOption & { code?: string }>;
    academicYears: Array<MasterOption & { code?: string; startsOn?: string; endsOn?: string }>;
    batches: Array<MasterOption & { programmeId: string; academicYearId?: string | null }>;
    semesters: Array<MasterOption & { programmeId: string; sequenceNo?: number }>;
    sections?: Array<MasterOption & { batchId: string; semesterId: string; studentCount: number }>;
    syllabusSubjectIds?: string[];
  },
  sectionTeachers: Record<string, { facultyName: string; effectiveFrom: string }> = {},
): Array<string | ReactNode> {
  const programmeLabel = (id: string | null | undefined) =>
    options.programmes.find((item) => item.id === String(id ?? ""))?.label ?? "—";
  const semesterLabel = (id: string | null | undefined) =>
    options.semesters.find((item) => item.id === String(id ?? ""))?.label ?? "—";
  const yearLabel = (id: string | null | undefined) =>
    options.academicYears.find((item) => item.id === String(id ?? ""))?.label ?? "—";

  if (tab === "programmes") {
    return [String(row.name ?? "—"), String(row.code ?? "—"), String(row.status)];
  }

  if (tab === "academic-years") {
    const linkedBatches = options.batches.filter((batch) => batch.academicYearId === String(row.id));
    const programmes = [
      ...new Set(
        linkedBatches.map((batch) => programmeLabel(batch.programmeId)).filter((label) => label !== "—"),
      ),
    ];
    return [
      String(row.name ?? "—"),
      programmes.length > 0 ? programmes.map((label) => chip(label.split(" — ")[0] ?? label)) : "—",
      linkedBatches.length > 0 ? linkedBatches.map((batch) => batch.label).join(", ") : "—",
      String(row.starts_on ?? "—"),
      String(row.ends_on ?? "—"),
      String(row.status),
    ];
  }

  if (tab === "semesters") {
    const programmeId = String(row.programme_id ?? "");
    const years = [
      ...new Set(
        options.batches
          .filter((batch) => batch.programmeId === programmeId && batch.academicYearId)
          .map((batch) => yearLabel(batch.academicYearId)),
      ),
    ].filter((label) => label !== "—");
    return [
      String(row.name ?? "—"),
      programmeLabel(programmeId),
      years.length > 0 ? years.join(", ") : "—",
      String(row.status),
    ];
  }

  if (tab === "sections") {
    const batch = options.batches.find((item) => item.id === String(row.batch_id ?? ""));
    const students =
      row.student_count ??
      row.studentCount ??
      options.sections?.find((item) => item.id === String(row.id))?.studentCount ??
      "—";
    return [
      String(row.name ?? "—"),
      programmeLabel(batch?.programmeId),
      yearLabel(batch?.academicYearId),
      semesterLabel(String(row.semester_id ?? "")),
      String(students),
      sectionTeachers[String(row.id)]?.facultyName ?? "—",
      String(row.status),
    ];
  }

  if (tab === "subjects") {
    const hasSyllabus = (options.syllabusSubjectIds ?? []).includes(String(row.id));
    return [
      String(row.name ?? "—"),
      String(row.code ?? "—"),
      programmeLabel(String(row.programme_id ?? "")),
      semesterLabel(String(row.semester_id ?? "")),
      hasSyllabus ? "Configured" : "Not Set",
      String(row.status),
    ];
  }

  if (tab === "specializations") {
    return [
      String(row.name ?? "—"),
      String(row.code ?? "—"),
      programmeLabel(String(row.programme_id ?? "")),
      String(row.status),
    ];
  }

  return [String(row.name ?? "—"), String(row.code ?? "—"), String(row.status)];
}

function LinkProgrammeYearDialog({
  year,
  programmes,
  linkedProgrammeIds,
  campusName,
  onClose,
  onSuccess,
}: {
  year: Row;
  programmes: Array<MasterOption & { code?: string }>;
  linkedProgrammeIds: string[];
  campusName?: string | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const toast = useAcademicToast();
  const linked = new Set(linkedProgrammeIds);
  const [result, formAction, pending] = useActionState(
    async (_prev: MasterActionResult | null, formData: FormData) => {
      formData.set("confirm", "link-programme-cohort");
      const next = await linkProgrammeAcademicYearAction(formData);
      if (next.ok) {
        toast.success(next.message);
        onSuccess();
      } else {
        toast.error(
          academicFeedbackMessage(
            next.message,
            "Unable to link this programme to the academic year.",
          ),
        );
      }
      return next;
    },
    null,
  );

  return (
    <AcademicDialog
      title="Link programme cohort"
      size="workspace"
      onClose={onClose}
      footer={
        <>
          <Button type="button" size="compact" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" size="compact" form="link-programme-year-form" disabled={pending}>
            {pending ? "Linking..." : "Link programme"}
          </Button>
        </>
      }
    >
      <form
        id="link-programme-year-form"
        data-issm-confirm="save"
        action={formAction}
        className="space-y-4"
      >
        <input type="hidden" name="academicYearId" value={String(year.id)} />
        <p className="text-[13px] text-[var(--issm-muted)]">
          Links <strong>{String(year.code ?? "")} — {String(year.name ?? "")}</strong> to one programme
          on campus {campusName ?? "the active campus"}. This creates or reactivates the internal
          cohort used for enrolment. Existing section <code>batch_id</code> values are not rewritten.
        </p>
        <SelectField
          name="programmeId"
          label="Programme"
          options={programmes.map((row) => ({
            id: row.id,
            label: linked.has(row.id) ? `${row.label} (already linked)` : row.label,
          }))}
          allowEmpty={false}
          required
          error={result && !result.ok ? result.fieldErrors?.programmeId : undefined}
        />
        <p className="text-[12px] text-[var(--issm-muted)]">
          Confirm deliberately. This write runs only when you submit Link programme — never during app
          startup.
        </p>
        {result && !result.ok ? (
          <p className="text-sm text-destructive">{result.message}</p>
        ) : null}
      </form>
    </AcademicDialog>
  );
}

function MasterFormDialog({
  tab,
  editing,
  options,
  campusName,
  onClose,
  onSuccess,
}: {
  tab: AcademicTab;
  editing: Row | null;
  campusName?: string | null;
  options: {
    programmes: Array<MasterOption & { code?: string }>;
    academicYears: Array<MasterOption & { code?: string; startsOn?: string; endsOn?: string }>;
    batches: Array<MasterOption & { programmeId: string; academicYearId?: string | null }>;
    semesters: Array<MasterOption & { programmeId: string; sequenceNo?: number }>;
    specializations?: Array<MasterOption & { programmeId: string }>;
  };
  onClose: () => void;
  onSuccess: () => void;
}) {
  const toast = useAcademicToast();
  const mode = editing ? "edit" : "create";
  const action = mode === "edit" ? updateActions[tab] : createActions[tab];
  const [result, formAction, pending] = useActionState(
    async (_prev: MasterActionResult | null, formData: FormData) => {
      const next = await action(formData);
      if (next.ok) {
        toast.success(mode === "edit" ? SUCCESS_UPDATE[tab] : SUCCESS_CREATE[tab]);
        onSuccess();
      } else {
        toast.error(
          academicFeedbackMessage(
            next.message,
            mode === "edit"
              ? "Unable to update this record. Please try again."
              : "Unable to create this record. Please try again.",
          ),
        );
      }
      return next;
    },
    null,
  );

  return (
    <AcademicDialog
      title={mode === "edit" ? "Edit record" : ADD_LABELS[tab]}
      size="workspace"
      onClose={onClose}
      footer={
        <>
          <Button type="button" size="compact" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" size="compact" form="master-form" disabled={pending}>
            {pending ? "Saving..." : mode === "edit" ? "Save changes" : "Create"}
          </Button>
        </>
      }
    >
      <form data-issm-confirm="save" id="master-form" action={formAction} className="space-y-4">
        {editing?.id ? <input type="hidden" name="id" value={String(editing.id)} /> : null}
        {tab === "sections" ? (
          <p className="text-[13px] text-[var(--issm-muted)]">
            Campus {campusName ?? "follows the programme cohort"}. Section campus matches that cohort.
            There is no separate campus control.
          </p>
        ) : null}
        <MasterForm
          tab={tab}
          options={options}
          defaults={toDefaults(tab, editing, options)}
          result={result}
          pending={pending}
          hideSubmit
          facultyAllocationSlot={
            tab === "sections" && editing?.id
              ? (() => {
                  const defaults = toDefaults(tab, editing, options);
                  if (!defaults?.batchId || !defaults.semesterId || !defaults.programmeId) {
                    return (
                      <p className="sm:col-span-2 text-[12px] text-[var(--issm-muted)]">
                        Programme cohort context is required before faculty can be allocated.
                      </p>
                    );
                  }
                  return (
                    <SectionFacultyAllocationFields
                      sectionId={String(editing.id)}
                      programmeId={defaults.programmeId}
                      batchId={defaults.batchId}
                      semesterId={defaults.semesterId}
                      disabled={pending}
                    />
                  );
                })()
              : null
          }
        />
      </form>
    </AcademicDialog>
  );
}

function StatusButton({
  tab,
  id,
  recordName,
  campusId,
  currentStatus,
  onDone,
}: {
  tab: AcademicTab;
  id: string;
  recordName: string;
  campusId?: string | null;
  currentStatus: string;
  onDone?: () => void;
}) {
  const toast = useAcademicToast();
  const { ask } = useGuardedMutation();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [finalConfirmOpen, setFinalConfirmOpen] = useState(false);
  const [impact, setImpact] = useState<AcademicSetupDeleteImpact | null>(null);
  const [impactLoading, setImpactLoading] = useState(false);
  const [impactError, setImpactError] = useState<string | null>(null);
  const [transitionPending, startActionTransition] = useTransition();
  const [result, formAction, actionPending] = useActionState(
    async (_prev: MasterActionResult | null, formData: FormData) => {
      const mode = String(formData.get("mode") ?? "DELETE");
      const next =
        mode === "RESTORE"
          ? await statusActions[tab](formData)
          : await deleteActions[tab](formData);
      if (next.ok) {
        toast.success(mode === "RESTORE" ? SUCCESS_ACTIVATE[tab] : SUCCESS_DELETE[tab]);
        setConfirmOpen(false);
        setFinalConfirmOpen(false);
        onDone?.();
      } else {
        toast.error(
          academicFeedbackMessage(
            next.message,
            mode === "RESTORE"
              ? "Unable to activate this record. Please try again."
              : "Unable to delete this record. Please try again.",
          ),
        );
      }
      return next;
    },
    null,
  );
  const pending = actionPending || transitionPending;
  const isArchived = currentStatus === "ARCHIVED";

  function buildDeleteFormData() {
    const formData = new FormData();
    formData.set("mode", "DELETE");
    formData.set("tab", tab);
    formData.set("id", id);
    if (!campusId) {
      toast.error("Select a campus before deleting this Academic Setup record.");
      return null;
    }
    formData.set("campusId", campusId);
    return formData;
  }

  function buildRestoreFormData() {
    const formData = new FormData();
    formData.set("mode", "RESTORE");
    formData.set("id", id);
    formData.set("nextStatus", "ACTIVE");
    if (campusId) formData.set("campusId", campusId);
    return formData;
  }

  return (
    <>
      {isArchived ? (
        <AcademicIconAction
          label="Restore"
          icon="restore"
          data-action="REACTIVATE"
          data-record-id={id}
          disabled={pending}
          onClick={() => {
            void (async () => {
              if (pending) return;
              const accepted = await ask("UPDATE", {
                title: "Restore this record?",
                message: "Are you sure you want to reactivate this record?",
                confirmLabel: "Restore",
              });
              if (!accepted) return;
              startActionTransition(() => {
                formAction(buildRestoreFormData());
              });
            })();
          }}
        />
      ) : null}
      <AcademicIconAction
        label="Delete"
        icon="delete"
        data-action="DELETE"
        data-record-id={id}
        disabled={pending}
        onClick={() => {
          if (pending) return;
          if (!campusId) {
            toast.error("Select a campus before deleting this Academic Setup record.");
            return;
          }
          setImpact(null);
          setImpactError(null);
          setImpactLoading(true);
          setConfirmOpen(true);
          const fd = new FormData();
          fd.set("tab", tab);
          fd.set("id", id);
          fd.set("campusId", campusId);
          void previewAcademicSetupDeleteImpactAction(fd)
            .then((res) => {
              if (res.ok) {
                setImpact(res.impact);
              } else {
                setImpactError(res.message);
              }
            })
            .catch(() => {
              setImpactError("Delete impact preview could not be loaded.");
            })
            .finally(() => {
              setImpactLoading(false);
            });
        }}
      />
      {confirmOpen ? (
        <AcademicConfirmDialog
          title={`Review removal of ${recordName}`}
          message={
            impact
              ? `Review the campus-scoped impact in ${impact.campusName} before continuing. Other campuses will not be affected, and this removal can be reversed from Deleted Records.`
              : `Checking campus-scoped impact for ${recordName}. Other campuses will not be affected, and recoverable archival never deletes protected academic history.`
          }
          confirmLabel="Review final confirmation"
          pending={pending}
          confirmDisabled={impactLoading || !impact || !impact.canDelete}
          onClose={() => { if (!pending) setConfirmOpen(false); }}
          onConfirm={() => { if (!pending && impact?.canDelete) { setConfirmOpen(false); setFinalConfirmOpen(true); } }}
        >
          <div className="mt-3 space-y-2.5 text-[12px]">
            {impactLoading ? (
              <IssmLoader variant="inline" label="Loading campus impact counts…" />
            ) : impactError ? (
              <p className="rounded-md border border-[var(--issm-danger)]/30 bg-[var(--issm-danger-soft)] px-2.5 py-2 text-[var(--issm-danger)]">
                {impactError}
              </p>
            ) : impact ? (
              <>
                <div className="rounded-md border border-[var(--issm-line)] bg-[#f8fafc] p-2.5">
                  <p className="font-semibold text-[var(--issm-ink)]">
                    Will be hidden / archived in {impact.campusName} only:
                  </p>
                  <ul className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[var(--issm-muted)]">
                    <li>Programmes: <strong className="text-[var(--issm-ink)]">{impact.willArchive.programmes}</strong></li>
                    <li>Batches: <strong className="text-[var(--issm-ink)]">{impact.willArchive.batches}</strong></li>
                    <li>Sections: <strong className="text-[var(--issm-ink)]">{impact.willArchive.sections}</strong></li>
                    <li>Semesters: <strong className="text-[var(--issm-ink)]">{impact.willArchive.semesters}</strong></li>
                    <li>Subjects: <strong className="text-[var(--issm-ink)]">{impact.willArchive.subjects}</strong></li>
                    <li>Specializations: <strong className="text-[var(--issm-ink)]">{impact.willArchive.specializations}</strong></li>
                    {impact.willArchive.academicYears > 0 ? (
                      <li>Academic years: <strong className="text-[var(--issm-ink)]">{impact.willArchive.academicYears}</strong></li>
                    ) : null}
                  </ul>
                </div>

                <div className="rounded-md border border-emerald-200 bg-emerald-50/70 p-2.5 text-emerald-950">
                  <p className="font-semibold">Preserved historical records (never deleted):</p>
                  <p className="mt-0.5">
                    Historical attendance sessions preserved:{" "}
                    <strong>{impact.preserved.attendanceSessions}</strong>. Historical reports
                    remain accessible to authorized staff, and no records in any other campus are
                    modified.
                  </p>
                </div>

                {!impact.canDelete ? (
                  <div className="rounded-md border border-[var(--issm-danger)]/30 bg-[var(--issm-danger-soft)] p-2.5 text-[var(--issm-danger)]">
                    <p className="font-semibold">
                      Deletion is blocked until these active dependencies are cleared:
                    </p>
                    <ul className="mt-1 space-y-0.5">
                      {impact.blockers.studentEnrolments > 0 ? (
                        <li>• Student enrolments: <strong>{impact.blockers.studentEnrolments}</strong></li>
                      ) : null}
                      {impact.blockers.facultyAssignments > 0 ? (
                        <li>• Active faculty assignments: <strong>{impact.blockers.facultyAssignments}</strong></li>
                      ) : null}
                      {impact.blockers.classTeacherAssignments > 0 ? (
                        <li>• Active class teacher assignments: <strong>{impact.blockers.classTeacherAssignments}</strong></li>
                      ) : null}
                      {impact.blockers.assessments > 0 ? (
                        <li>
                          • Assessments: <strong>{impact.blockers.assessments}</strong>
                          {impact.blockers.assessmentMarks > 0
                            ? ` (with ${impact.blockers.assessmentMarks} recorded marks)`
                            : ""}
                        </li>
                      ) : null}
                      {impact.blockers.teachingMaterials > 0 ? (
                        <li>• Teaching materials: <strong>{impact.blockers.teachingMaterials}</strong></li>
                      ) : null}
                      {impact.blockers.timetableEntries > 0 ? (
                        <li>• Active timetable entries: <strong>{impact.blockers.timetableEntries}</strong></li>
                      ) : null}
                      {impact.blockers.admissionHandovers > 0 ? (
                        <li>• Admissions handovers: <strong>{impact.blockers.admissionHandovers}</strong></li>
                      ) : null}
                    </ul>
                  </div>
                ) : (
                  <p className="text-[var(--issm-muted)]">
                    No blocking enrolments, faculty assignments, assessments, marks, teaching
                    materials, timetable entries, or admissions handovers were found in{" "}
                    {impact.campusName}.
                  </p>
                )}
              </>
            ) : null}
          </div>
        </AcademicConfirmDialog>
      ) : null}
      {finalConfirmOpen ? (
        <AcademicConfirmDialog
          title={`Final confirmation: remove ${recordName}?`}
          message={`This will archive ${recordName} and its related setup records from active use in ${impact?.campusName ?? "the selected campus"} only. ${impact?.preserved.attendanceSessions ? `${impact.preserved.attendanceSessions} historical attendance session(s) will remain preserved and viewable in reports. ` : ""}The other campus remains unchanged, and you can restore these records later from Deleted Records. Do you want to proceed?`}
          confirmLabel="Confirm Delete"
          destructive
          pending={pending}
          onClose={() => { if (!pending) setFinalConfirmOpen(false); }}
          onConfirm={() => {
            if (pending) return;
            const formData = buildDeleteFormData();
            if (!formData) return;
            startActionTransition(() => { formAction(formData); });
          }}
        />
      ) : null}
      {result && !result.ok ? (
        <p className="mt-1 text-xs text-destructive">
          {academicFeedbackMessage(result.message, "Unable to delete this record.")}
        </p>
      ) : null}
    </>
  );
}

function toDefaults(
  tab: AcademicTab,
  row: Row | null,
  options?: {
    batches: Array<MasterOption & { programmeId: string; academicYearId?: string | null }>;
  },
) {
  if (!row) return undefined;
  const batchId = String(row.batch_id ?? "");
  const batch = options?.batches.find((item) => item.id === batchId);
  // Section list rows expose batch_id only — derive programme/year from the cohort.
  const programmeId =
    String(row.programme_id ?? "") ||
    (tab === "sections" ? String(batch?.programmeId ?? "") : "");
  const academicYearId =
    String(row.academic_year_id ?? "") ||
    (tab === "sections" ? String(batch?.academicYearId ?? "") : "");
  return {
    id: String(row.id ?? ""),
    code: String(row.code ?? ""),
    name: String(row.name ?? ""),
    description: String(row.description ?? ""),
    startsOn: String(row.starts_on ?? ""),
    endsOn: String(row.ends_on ?? ""),
    programmeId,
    academicYearId,
    sequenceNo: String(row.sequence_no ?? ""),
    batchId,
    semesterId: String(row.semester_id ?? ""),
    tab,
  };
}
