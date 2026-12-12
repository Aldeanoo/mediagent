import { handle } from "hono/vercel";
// dist/vercel.mjs is produced by scripts/bundle-vercel.mjs (Vercel buildCommand):
// it inlines the @mos/* workspace packages, which only ship TypeScript sources.
// @ts-ignore -- generated at build time
import { getVercelApp } from "../dist/vercel.mjs";

const handler = handle(getVercelApp());

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
export const OPTIONS = handler;
export const HEAD = handler;
