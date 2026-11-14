import Image from "next/image";
import Link from "next/link";

export const dynamic = "force-static";

const navy = "#18265B";
const white = "#ffffff";
const ink = "#172033";
const muted = "#687386";
const line = "#e7eaf0";
const page = "#f6f8fb";

export default function OfflinePage() {
  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: page,
        padding: 16,
        fontFamily: "Inter, Segoe UI, sans-serif",
      }}
    >
      <section
        style={{
          width: "100%",
          maxWidth: 480,
          background: white,
          border: `1px solid ${line}`,
          borderRadius: 16,
          padding: 32,
        }}
      >
        <Image
          src="/issm-logo.png"
          alt="ISSM"
          width={160}
          height={100}
          unoptimized
          style={{ display: "block", height: 48, width: "auto" }}
        />
        <h1 style={{ marginTop: 24, marginBottom: 0, fontSize: 24, color: ink }}>You are offline</h1>
        <p style={{ marginTop: 12, marginBottom: 0, color: muted, lineHeight: 1.5 }}>
          ISSM College OS cannot reach the network. This page is a generic notice. It does not
          contain student records, attendance, marks, documents, application decisions, or
          placement records.
        </p>
        <p style={{ marginTop: 12, marginBottom: 0, color: muted, lineHeight: 1.5 }}>
          Attendance, marks, assessments, applications, and placements can only be submitted while
          you are online.
        </p>
        <Link
          href="/"
          style={{
            display: "inline-block",
            marginTop: 24,
            background: navy,
            color: white,
            textDecoration: "none",
            borderRadius: 10,
            padding: "10px 16px",
            fontWeight: 700,
          }}
        >
          Try again
        </Link>
      </section>
    </main>
  );
}
