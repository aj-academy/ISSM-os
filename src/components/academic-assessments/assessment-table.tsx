import Link from "next/link";
import { AssessmentStatusBadge } from "@/components/academic-assessments/assessment-status-badge";
import {
  AcademicIconActions,
  AcademicIconLink,
  type AcademicActionIcon,
} from "@/components/academic/academic-icon-action";
import {
  ASSESSMENT_ACTION_LABELS,
  assessmentActionHref,
  assessmentRowActions,
  assessmentTypeLabel,
  formatAssessmentMaximumMarks,
  type AssessmentListItem,
  type AssessmentRowAction,
  type AssessmentWorkspaceRole,
} from "@/lib/academic/assessment-ui";
import { formatInstantInTimeZone } from "@/lib/placement/institution-datetime";

type TableProps = {
  items: AssessmentListItem[];
  basePath: string;
  role: AssessmentWorkspaceRole;
  timeZone: string | null;
};

const ASSESSMENT_ACTION_ICONS: Record<AssessmentRowAction, AcademicActionIcon> = {
  VIEW: "view",
  UPDATE_DRAFT: "edit",
  SCHEDULE: "publish",
  RESCHEDULE: "edit",
  COMPLETE: "submit",
  CANCEL: "archive",
};

function AssessmentRowActions({
  item,
  basePath,
  role,
}: {
  item: AssessmentListItem;
  basePath: string;
  role: AssessmentWorkspaceRole;
}) {
  return (
    <AcademicIconActions className="flex-wrap">
      {assessmentRowActions(item.status, role).map((action) => (
        <AcademicIconLink
          key={action}
          label={`${ASSESSMENT_ACTION_LABELS[action]} ${item.title}`}
          icon={ASSESSMENT_ACTION_ICONS[action]}
          href={assessmentActionHref(basePath, item.id, action)}
          data-action={action}
          variant={action === "VIEW" ? "outline" : "ghost"}
          className={action === "CANCEL" ? "text-destructive hover:text-destructive" : undefined}
        />
      ))}
    </AcademicIconActions>
  );
}

function classLabel(item: AssessmentListItem) {
  return `${item.programmeLabel} · ${item.batchLabel} · ${item.semesterLabel} · Section ${item.sectionLabel}`;
}

function TitleLink({ item, basePath }: { item: AssessmentListItem; basePath: string }) {
  return (
    <Link
      href={assessmentActionHref(basePath, item.id, "VIEW")}
      className="font-semibold text-[var(--issm-ink)] hover:underline"
    >
      {item.title}
    </Link>
  );
}

function ManagerAssessmentTable({ items, basePath, role, timeZone }: TableProps) {
  return (
    <table className="academic-table min-w-[760px]">
      <caption className="sr-only">Assessments</caption>
      <thead>
        <tr>
          <th scope="col">Assessment</th>
          <th scope="col">Type</th>
          <th scope="col">Subject</th>
          <th scope="col" className="hidden xl:table-cell">
            Programme
          </th>
          <th scope="col" className="hidden xl:table-cell">
            Batch
          </th>
          <th scope="col" className="hidden xl:table-cell">
            Semester
          </th>
          <th scope="col">Section</th>
          <th scope="col">Start</th>
          <th scope="col">Maximum Marks</th>
          <th scope="col">Status</th>
          <th scope="col" className="academic-col-actions">
            Actions
          </th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.id} data-assessment-status={item.status}>
            <td className="max-w-[240px]">
              <TitleLink item={item} basePath={basePath} />
              <p className="text-[12px] text-[var(--issm-muted)] xl:hidden">
                {item.programmeLabel} · {item.batchLabel} · {item.semesterLabel}
              </p>
            </td>
            <td className="whitespace-nowrap">{assessmentTypeLabel(item.assessmentType)}</td>
            <td>{item.subjectLabel}</td>
            <td className="hidden xl:table-cell">{item.programmeLabel}</td>
            <td className="hidden xl:table-cell">{item.batchLabel}</td>
            <td className="hidden xl:table-cell">{item.semesterLabel}</td>
            <td>{item.sectionLabel}</td>
            <td className="whitespace-nowrap">{formatInstantInTimeZone(item.startsAt, timeZone)}</td>
            <td>{formatAssessmentMaximumMarks(item.maximumMarks)}</td>
            <td>
              <AssessmentStatusBadge status={item.status} />
            </td>
            <td className="academic-col-actions">
              <AssessmentRowActions item={item} basePath={basePath} role={role} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** One Class / Section column; below lg only Assessment, Subject, Start, Status and Actions remain. */
function FacultyAssessmentTable({ items, basePath, role, timeZone }: TableProps) {
  return (
    <table className="academic-table min-w-[640px]" data-table-layout="faculty">
      <caption className="sr-only">My assessments</caption>
      <thead>
        <tr>
          <th scope="col">Assessment</th>
          <th scope="col" className="hidden lg:table-cell">
            Type
          </th>
          <th scope="col">Subject</th>
          <th scope="col" className="hidden lg:table-cell">
            Class / Section
          </th>
          <th scope="col">Start</th>
          <th scope="col" className="hidden lg:table-cell">
            Maximum Marks
          </th>
          <th scope="col">Status</th>
          <th scope="col" className="academic-col-actions">
            Actions
          </th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.id} data-assessment-status={item.status}>
            <td className="max-w-[240px]">
              <TitleLink item={item} basePath={basePath} />
              <p className="text-[12px] text-[var(--issm-muted)] lg:hidden">
                {assessmentTypeLabel(item.assessmentType)} · {classLabel(item)} · Maximum Marks{" "}
                {formatAssessmentMaximumMarks(item.maximumMarks)}
              </p>
            </td>
            <td className="hidden whitespace-nowrap lg:table-cell">
              {assessmentTypeLabel(item.assessmentType)}
            </td>
            <td>{item.subjectLabel}</td>
            <td className="hidden lg:table-cell">{classLabel(item)}</td>
            <td className="whitespace-nowrap">{formatInstantInTimeZone(item.startsAt, timeZone)}</td>
            <td className="hidden lg:table-cell">{formatAssessmentMaximumMarks(item.maximumMarks)}</td>
            <td>
              <AssessmentStatusBadge status={item.status} />
            </td>
            <td className="academic-col-actions">
              <AssessmentRowActions item={item} basePath={basePath} role={role} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function AcademicAssessmentTable(props: TableProps) {
  const { items, basePath, role, timeZone } = props;
  return (
    <>
      <div className="academic-table-wrap scrollbar-hidden hidden md:block">
        {role === "FACULTY" ? <FacultyAssessmentTable {...props} /> : <ManagerAssessmentTable {...props} />}
      </div>

      <ul className="space-y-2 md:hidden" aria-label="Assessments">
        {items.map((item) => (
          <li
            key={item.id}
            data-assessment-status={item.status}
            className="space-y-2 rounded-md border border-[var(--issm-line)] bg-white p-3"
          >
            <div className="flex items-start justify-between gap-2">
              <Link
                href={assessmentActionHref(basePath, item.id, "VIEW")}
                className="min-w-0 text-[14px] font-semibold text-[var(--issm-ink)] hover:underline"
              >
                {item.title}
              </Link>
              <AssessmentStatusBadge status={item.status} />
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12px]">
              <dt className="text-[var(--issm-muted)]">Type</dt>
              <dd>{assessmentTypeLabel(item.assessmentType)}</dd>
              <dt className="text-[var(--issm-muted)]">Subject</dt>
              <dd>{item.subjectLabel}</dd>
              <dt className="text-[var(--issm-muted)]">Class</dt>
              <dd>{classLabel(item)}</dd>
              <dt className="text-[var(--issm-muted)]">Start</dt>
              <dd>{formatInstantInTimeZone(item.startsAt, timeZone)}</dd>
              <dt className="text-[var(--issm-muted)]">Maximum Marks</dt>
              <dd>{formatAssessmentMaximumMarks(item.maximumMarks)}</dd>
            </dl>
            <div className="flex justify-end">
              <AssessmentRowActions item={item} basePath={basePath} role={role} />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
