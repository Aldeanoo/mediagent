import { ImageResponse } from "next/og";
import { notFound } from "next/navigation";
import { getVertical } from "@/components/landing/verticals";
import { getDictionary, resolveVerticalIdBySlug } from "@/lib/i18n";

export const alt = "Marketing OS for local businesses";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ vertical: string }> }) {
  const { vertical } = await params;
  const id = resolveVerticalIdBySlug(vertical, "en");
  if (!id) notFound();
  const item = getVertical(id, "en");
  const dict = getDictionary("en");

  return new ImageResponse(
    <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: "100%", height: "100%", background: "#faf8f3", color: "#211d19", padding: 72 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 20, fontSize: 28 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 54, height: 54, background: "#963827", color: "#fff9f0", borderRadius: 12 }}>M</div>
        Marketing OS
      </div>
      <div style={{ display: "flex", flexDirection: "column", lineHeight: 1.12, fontWeight: 700, fontSize: 67 }}>
        <span>{item.title}</span><span style={{ color: "#963827" }}>{item.accent}</span>
      </div>
      <div style={{ display: "flex", borderTop: "2px solid #dcd3c6", paddingTop: 24, fontSize: 27 }}>{item.plural} · {dict.verticalPage.ogTagline}</div>
    </div>,
    size,
  );
}
