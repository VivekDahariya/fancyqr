import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "../../lib/auth/current-user.ts";
import { logoutAction } from "../actions/auth.ts";

export const metadata = { title: "Dashboard - FancyQR" };

export default function DashboardPage() {
  return (
    <main>
      <h1>Dashboard</h1>
      {/* The cookie read happens inside this boundary so the shell can still prerender. */}
      <Suspense fallback={<p>Loading...</p>}>
        <DashboardContent />
      </Suspense>
    </main>
  );
}

async function DashboardContent() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return (
    <>
      <p>Signed in as {user.email}</p>
      <form action={logoutAction}>
        <button type="submit">Log out</button>
      </form>
    </>
  );
}
