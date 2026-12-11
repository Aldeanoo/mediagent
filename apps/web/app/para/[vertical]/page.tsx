import { notFound } from "next/navigation";
import { VerticalPage } from "@/components/landing/vertical-page";
import { publicMetadata } from "@/components/landing/public-metadata";
import { verticals } from "@/components/landing/verticals";
import "@/components/landing/landing.css";

type Props = { params: Promise<{ vertical: string }> };

export function generateStaticParams() {
  return verticals.map(({ slug }) => ({ vertical: slug }));
}

export const dynamicParams = false;

async function getVertical(params: Props["params"]) {
  const { vertical } = await params;
  const entry = verticals.find(({ slug }) => slug === vertical);
  if (!entry) notFound();
  return entry;
}

export async function generateMetadata({ params }: Props) {
  const entry = await getVertical(params);
  const path = `/para/${entry.slug}`;
  return publicMetadata(path, `Reels para ${entry.plural.toLowerCase()} | Marketing OS`, entry.intro, `${path}/opengraph-image`);
}

export default async function Page({ params }: Props) {
  return <VerticalPage vertical={await getVertical(params)} />;
}
