import { useEffect, useState } from 'react';
import { AppInfo } from './AppInfo';
import { Integrations } from './Integrations';
import { Automatiseringen } from './Automatiseringen';
import { Settings, Plug, Zap } from 'lucide-react';

type Tab = 'app' | 'integrations' | 'automatiseringen';

type InstellingenTabsProps = {
  initialTab?: Tab;
  onInitialTabConsumed?: () => void;
};

export function InstellingenTabs({ initialTab, onInitialTabConsumed }: InstellingenTabsProps) {
  const [activeTab, setActiveTab] = useState<Tab>(initialTab || 'app');

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
      onInitialTabConsumed?.();
    }
  }, [initialTab]);

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: 'app', label: 'App Gegevens', icon: <Settings size={20} /> },
    { id: 'integrations', label: 'Integraties', icon: <Plug size={20} /> },
    { id: 'automatiseringen', label: 'Automatiseringen', icon: <Zap size={20} /> },
  ];

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="flex-shrink-0 mb-4">
        <div className="bg-dark-900 rounded-lg shadow-lg border border-dark-700 p-2">
          <div className="flex gap-2 flex-wrap">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-4 py-3 rounded-lg font-medium transition-colors ${
                  activeTab === tab.id
                    ? 'bg-gold-500 text-white'
                    : 'text-gray-300 hover:bg-dark-800'
                }`}
              >
                {tab.icon}
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto">
        {activeTab === 'app' && <AppInfo />}
        {activeTab === 'integrations' && <Integrations />}
        {activeTab === 'automatiseringen' && <Automatiseringen />}
      </div>
    </div>
  );
}
