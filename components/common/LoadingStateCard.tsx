import React from 'react';
import { RotateCw } from 'lucide-react';

interface LoadingStateCardProps {
  message: string;
  className?: string;
  embedded?: boolean;
}

export const LoadingStateCard: React.FC<LoadingStateCardProps> = ({
  message,
  className = '',
  embedded = false,
}) => {
  if (embedded) {
    return (
      <div
        className={`py-16 text-center text-slate-400 font-medium text-sm ${className}`}
        role="status"
        aria-live="polite"
      >
        <RotateCw className="w-6 h-6 animate-spin mx-auto mb-2 text-slate-400" />
        <span>{message}</span>
      </div>
    );
  }

  return (
    <div
      className={`bg-white rounded-2xl border border-slate-200/80 shadow-sm p-16 text-center text-slate-400 font-medium text-sm ${className}`}
      role="status"
      aria-live="polite"
    >
      <RotateCw className="w-6 h-6 animate-spin mx-auto mb-2 text-slate-400" />
      <span>{message}</span>
    </div>
  );
};
