/**
 * A script that runs where it stands, while the page is being read.
 *
 * A <script> React creates in the browser never runs, and React reports it as an error ("Encountered a script tag while
 * rendering React component"), so there it is an inert data block (type="text/plain"). Hydration keeps the server's element
 * as it is.
 */
export function InlineScript({ code }: { code: string }) {
  return <script suppressHydrationWarning type={typeof window === 'undefined' ? undefined : 'text/plain'} dangerouslySetInnerHTML={{ __html: code }} />;
}
