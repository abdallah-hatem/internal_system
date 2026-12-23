'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';

export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000,
            retry: 1,
            // Ask the server whatever the phone says about its signal: an
            // iPhone can miss "you are back online", and the default then
            // holds every request until the app is reopened (2026-12-23).
            networkMode: 'always',
            // Off by default with 'always'.
            refetchOnReconnect: true,
          },
          // A save fails now, where it is seen, and is never kept to be sent later.
          mutations: { networkMode: 'always' },
        },
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      {children}
    </QueryClientProvider>
  );
}
