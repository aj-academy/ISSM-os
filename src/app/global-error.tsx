"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const reference = error.digest?.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
  return (
    <html lang="en">
      <body style={{ fontFamily: "Inter, Segoe UI, sans-serif", margin: 0, background: "#f6f8fb" }}>
        <main
          role="alert"
          style={{
            minHeight: "100vh",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <section
            style={{
              width: "100%",
              maxWidth: 480,
              background: "#fff",
              border: "1px solid #e7eaf0",
              borderRadius: 16,
              padding: 32,
            }}
          >
            <h1 style={{ margin: 0, fontSize: 24 }}>Unable to load page</h1>
            <p style={{ marginTop: 12, color: "#687386", lineHeight: 1.5 }}>
              The application encountered a loading error. Please retry. Your account access was not affected.
            </p>
            {reference ? (
              <p style={{ marginTop: 8, color: "#687386", fontSize: 12 }}>Reference {reference}</p>
            ) : null}
            <button
              type="button"
              onClick={() => reset()}
              style={{
                marginTop: 24,
                background: "#283068",
                color: "#fff",
                border: 0,
                borderRadius: 10,
                padding: "10px 16px",
                fontWeight: 700,
              }}
            >
              Retry
            </button>
          </section>
        </main>
      </body>
    </html>
  );
}
