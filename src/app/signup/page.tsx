import { AuthForm } from "../ui/auth-form.tsx";

export const metadata = { title: "Sign up - FancyQR" };

export default function SignupPage() {
  return (
    <main>
      <h1>Create your FancyQR account</h1>
      <AuthForm mode="signup" />
    </main>
  );
}
