import Link from "next/link";

export default function NotFound() {
  return <section className="document-not-found">
    <p>404</p>
    <h1>Page not found</h1>
    <p>Return to BSG to get the browser extension.</p>
    <Link href="/">Back to home</Link>
  </section>;
}
