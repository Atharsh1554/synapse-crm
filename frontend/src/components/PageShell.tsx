import type { ReactNode } from 'react';

interface PageShellProps {
  title: string;
  subtitle: string;
  actions?: ReactNode;
  children?: ReactNode;
}

export function PageShell({ title, subtitle, actions, children }: PageShellProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">{title}</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
      <div className="rounded-2xl border border-slate-200/80 bg-white/95 p-5 sm:p-6 shadow-sm dark:border-slate-800/80 dark:bg-slate-900/55 dark:shadow-none backdrop-blur-sm">
        {children}
      </div>
    </div>
  );
}
