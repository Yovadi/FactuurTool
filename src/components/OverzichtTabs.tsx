import { useState } from 'react';
import { LayoutDashboard, TrendingUp } from 'lucide-react';
import { Dashboard } from './Dashboard';
import { Analytics } from './Analytics';

type OverzichtTabsProps = {
  onNavigateToDebtors?: (subTab: 'te-factureren' | 'outstanding') => void;
  onNavigateToInvoicing?: (month: string) => void;
  onNavigateToAutomations?: () => void;
  isActive?: boolean;
};

export function OverzichtTabs({ onNavigateToDebtors, onNavigateToInvoicing, onNavigateToAutomations, isActive = true }: OverzichtTabsProps) {
  const [activeTab, setActiveTab] = useState<'dashboard' | 'analytics'>('dashboard');

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="flex-shrink-0 mb-4">
        <div className="bg-dark-900 rounded-lg shadow-lg border border-dark-700 p-2">
          <div className="flex gap-2">
            <button
              onClick={() => setActiveTab('dashboard')}
              className={`flex items-center gap-2 px-4 py-3 rounded-lg font-medium transition-colors ${
                activeTab === 'dashboard'
                  ? 'bg-gold-500 text-white'
                  : 'text-gray-300 hover:bg-dark-800'
              }`}
            >
              <LayoutDashboard size={20} />
              Dashboard
            </button>
            <button
              onClick={() => setActiveTab('analytics')}
              className={`flex items-center gap-2 px-4 py-3 rounded-lg font-medium transition-colors ${
                activeTab === 'analytics'
                  ? 'bg-gold-500 text-white'
                  : 'text-gray-300 hover:bg-dark-800'
              }`}
            >
              <TrendingUp size={20} />
              Analyses
            </button>
          </div>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-hidden">
        {activeTab === 'dashboard' && (
          <Dashboard
            onNavigateToDebtors={onNavigateToDebtors}
            onNavigateToInvoicing={onNavigateToInvoicing}
            onNavigateToAutomations={onNavigateToAutomations}
            isActive={isActive}
          />
        )}
        {activeTab === 'analytics' && <Analytics />}
      </div>
    </div>
  );
}
