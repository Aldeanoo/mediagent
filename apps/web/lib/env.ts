import { ANALYTICS_EXTENSION_ID } from "@mos/schemas";

export function isMockMode(): boolean {
  return process.env.NEXT_PUBLIC_API_MOCK === "1";
}

export function getApiBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8787";
  return raw.replace(/\/+$/, "");
}

export function getSupabaseConfig(): { url: string; anonKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) return null;
  return { url, anonKey };
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseConfig() !== null;
}

export function getExtensionId(): string {
  return process.env.NEXT_PUBLIC_EXTENSION_ID?.trim() || ANALYTICS_EXTENSION_ID;
}
