import { redirect } from 'next/navigation';

/** Never reached while `src/middleware.ts` runs; the same answer if it does not. */
export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  redirect(`/${locale}/dashboard`);
}
