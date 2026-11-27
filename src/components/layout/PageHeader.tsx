import React, { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Settings } from 'lucide-react';
import { cn } from '../../utils/helpers';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  showSettings?: boolean;
  actions?: ReactNode;
  className?: string;
}

export default function PageHeader({
  title,
  subtitle,
  showBack = false,
  showSettings = false,
  actions,
  className,
}: PageHeaderProps) {
  const navigate = useNavigate();

  return (
    <header className={cn(
      'flex items-center justify-between px-4 py-4 safe-top max-w-4xl mx-auto w-full',
      className
    )}>
      <div className="flex items-center gap-3 min-w-0">
        {showBack && (
          <button
            onClick={() => navigate(-1)}
            className="btn-icon mr-1 flex-shrink-0"
            aria-label="Go back"
          >
            <ArrowLeft size={20} />
          </button>
        )}
        <div className="min-w-0">
          <h1 className="text-lg font-bold text-white leading-tight truncate">{title}</h1>
          {subtitle && <p className="text-xs text-slate-400 truncate">{subtitle}</p>}
        </div>
      </div>

      <div className="flex items-center gap-2 flex-shrink-0">
        {actions}
        {showSettings && (
          <button
            onClick={() => navigate('/settings')}
            className="btn-icon"
            aria-label="Open settings"
          >
            <Settings size={20} />
          </button>
        )}
      </div>
    </header>
  );
}
