import { AuthForm } from "../ui/auth-form.tsx";

export const metadata = { title: "Sign up - FancyQR" };

export default function SignupPage() {
  return (
    <main id="main" className="fq-page fq-page-narrow">
      <h1>Create your FancyQR account</h1>
      <p className="fq-muted">Free to use. Make a surprise, draw its QR, hand it over.</p>
      <AuthForm mode="signup" />
    </main>
  );
}
