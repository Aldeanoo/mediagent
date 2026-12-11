import { AuthForm } from "@/components/auth/auth-form";
export const metadata = { title: "Iniciar sesión | Marketing OS" };

export default function LoginPage() {
  return <AuthForm mode="login" />;
}
