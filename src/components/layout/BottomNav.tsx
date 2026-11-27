import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Home, Upload, Sliders, Printer, Settings } from 'lucide-react';
import { useSettings } from '../../contexts/SettingsContext';
import { cn } from '../../utils/helpers';

export default function BottomNav() {
  const navigate = useNavigate();
  const location = useLocation();
  const { settings } = useSettings();
  const { showLabels } = settings.appearance;
  const { homeScreen } = settings;

  // Hide on print preview page (fullscreen)
  if (location.pathname === '/print-preview') return null;

  const navItems = [
    { path: '/', icon: Home, label: 'Home', show: true },
    { path: '/upload', icon: Upload, label: 'Upload', show: true },
    { path: '/enhance', icon: Sliders, label: 'Enhance', show: homeScreen.showCropEnhanceButton },
    { path: '/printer', icon: Printer, label: 'Printer', show: homeScreen.showPrinterConnection },
    { path: '/settings', icon: Settings, label: 'Settings', show: true },
  ].filter(item => item.show);

  return (
    <nav className="no-print fixed bottom-0 left-0 right-0 z-50 safe-bottom">
      <div className="bottom-nav-bar bg-navy-800/90 backdrop-blur-md border-t border-white/5 px-2 py-1">
        <div className="flex items-center justify-around max-w-2xl mx-auto">
          {navItems.map(({ path, icon: Icon, label }) => {
            const isActive = location.pathname === path;
            return (
              <button
                key={path}
                onClick={() => navigate(path)}
                className={cn(
                  'flex flex-col items-center gap-0.5 px-3 py-2 rounded-xl min-w-[56px] transition-all duration-200',
                  isActive
                    ? 'text-cyan-400'
                    : 'text-slate-500 hover:text-slate-300 active:scale-90'
                )}
              >
                <div className={cn(
                  'p-1.5 rounded-lg transition-all',
                  isActive && 'bg-cyan-500/15'
                )}>
                  <Icon size={20} strokeWidth={isActive ? 2.5 : 1.8} />
                </div>
                {showLabels && (
                  <span className={cn(
                    'text-[10px] font-medium',
                    isActive ? 'text-cyan-400' : 'text-slate-500'
                  )}>
                    {label}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
