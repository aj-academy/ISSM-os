"use client";

import { useState } from "react";
import { DocumentsWorkspace } from "@/components/academic-documents/documents-workspace";
import { FacultyTeachingMaterialsWorkspace } from "@/components/academic-teaching-materials/faculty-teaching-materials-workspace";
import { Button } from "@/components/ui/button";
import type { DocumentsPageData } from "@/server/services/academic-documents/workspace";
import type { FacultyTeachingMaterialsPageData } from "@/server/services/academic-teaching-materials/workspace";

export function FacultyDocumentsHub({
  teachingMaterials,
  personalDocuments,
  deskAuthKey,
}: {
  teachingMaterials: FacultyTeachingMaterialsPageData;
  personalDocuments: DocumentsPageData;
  deskAuthKey: string;
}) {
  const [tab, setTab] = useState<"teaching" | "personal">("teaching");

  return (
    <div className="space-y-4" data-faculty-documents-hub="true">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--issm-line)] pb-3">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Faculty Documents sections">
          <Button
            type="button"
            size="compact"
            variant={tab === "teaching" ? "default" : "outline"}
            role="tab"
            aria-selected={tab === "teaching"}
            onClick={() => setTab("teaching")}
          >
            Teaching Materials (For Students)
          </Button>
          <Button
            type="button"
            size="compact"
            variant={tab === "personal" ? "default" : "outline"}
            role="tab"
            aria-selected={tab === "personal"}
            onClick={() => setTab("personal")}
          >
            My Personal Files ({personalDocuments.total})
          </Button>
        </div>
        <p className="m-0 text-[12px] text-[var(--issm-muted)]">
          {tab === "teaching"
            ? "Upload and publish lecture notes, slides, and study materials to eligible students."
            : "Private faculty personal files — never shared with students."}
        </p>
      </div>

      {tab === "teaching" ? (
        <FacultyTeachingMaterialsWorkspace {...teachingMaterials} />
      ) : (
        <DocumentsWorkspace {...personalDocuments} deskAuthKey={deskAuthKey} embedded />
      )}
    </div>
  );
}
