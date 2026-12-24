'use client';

import { create } from 'zustand';

/** One short message at a time, announced politely ("Added", "most you can order is 10"). */
export interface Notice {
  id: number;
  key: string;
  values?: Record<string, string | number>;
  tone: 'good' | 'warn' | 'bad';
  /** One thing the buyer can do about it ("Undo"). */
  action?: { key: string; run: () => void };
}

interface NoticeState {
  notice: Notice | null;
  show: (key: string, tone?: Notice['tone'], values?: Notice['values'], action?: Notice['action']) => void;
  dismiss: () => void;
}

let seq = 0;
export const useNotice = create<NoticeState>()((set) => ({
  notice: null,
  show: (key, tone = 'good', values, action) => set({ notice: { id: ++seq, key, tone, values, action } }),
  dismiss: () => set({ notice: null }),
}));
