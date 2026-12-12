import { handle } from "hono/vercel";
import { getVercelApp } from "../src/vercel.ts";

const handler = handle(getVercelApp());

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
export const OPTIONS = handler;
export const HEAD = handler;
