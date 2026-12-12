import { AuthForm } from "../ui/auth-form.tsx";

export const metadata = { title: "Log in - FancyQR" };

export default function LoginPage() {
  return (
    <main id="main" className="fq-page fq-page-narrow">
      <h1>Log in to FancyQR</h1>
      <p className="fq-muted">Welcome back. Your surprises are right where you left them.</p>
      <AuthForm mode="login" />
    </main>
  );
}
