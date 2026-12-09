import { AuthForm } from "../ui/auth-form.tsx";

export const metadata = { title: "Log in - FancyQR" };

export default function LoginPage() {
  return (
    <main>
      <h1>Log in to FancyQR</h1>
      <AuthForm mode="login" />
    </main>
  );
}
