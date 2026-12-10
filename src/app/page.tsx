import Link from "next/link";

export default function Home() {
  return (
    <main>
      <h1>FancyQR</h1>
      <p>Surprises you can only open with a one-of-a-kind picture QR.</p>
      <p>
        <Link href="/scan">Scan QR</Link>
      </p>
      <p>
        <Link href="/dashboard">Create a surprise</Link> | <Link href="/login">Log in</Link> |{" "}
        <Link href="/signup">Sign up</Link>
      </p>
    </main>
  );
}
