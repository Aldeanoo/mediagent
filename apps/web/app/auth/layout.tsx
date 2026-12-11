import type { Metadata } from "next";
import "@/components/landing/landing.css";
import "@/components/auth/auth.css";

export const metadata: Metadata = { robots: { index: false, follow: true } };

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return children;
}
