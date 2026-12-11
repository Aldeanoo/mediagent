import { parseAnalyticsFiles } from "@mos/analytics/import-files";
import { AnalyticsFileImportBody, BusinessId } from "@mos/schemas";
import { isMockMode } from "@/lib/env";

export async function POST(request: Request) {
  if (!isMockMode()) return new Response(null, { status: 404 });
  const businessId = BusinessId.safeParse(new URL(request.url).searchParams.get("businessId"));
  if (!businessId.success) return new Response(null, { status: 400 });
  try {
    const body = AnalyticsFileImportBody.parse(await request.json());
    return Response.json(await parseAnalyticsFiles(businessId.data, body), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ message: "Comprueba los archivos y el límite de 8 MB." }, { status: 400 });
  }
}
