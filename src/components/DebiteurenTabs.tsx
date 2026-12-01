import { useState, useEffect, useCallback } from 'react';
import { InvoiceManagement } from './InvoiceManagement';
import { InvoiceOverview } from './InvoiceOverview';
import { DebtorsOverview } from './DebtorsOverview';
import { DepositOverview } from './DepositOverview';
import { AlertTriangle, ChevronDown, ChevronRight, FileCheck, ListChecks, Shield } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatConceptStripLabel, summarizeDraftStats, type DraftStats } from '../utils/teFacturerenWorkspace';

export type DebiteurenTab = 'te-factureren' | 'borg' | 'outstanding' | 'log';

type DebiteurenTabsProps = {
  initialTab?: DebiteurenTab;
  focusMonth?: string;
  onInitialTabConsumed?: () => void;
  onFocusMonthConsumed?: () => void;
  onCreateCreditNote?: (invoice: any, tenant: any, spaces: any[]) => void;
  isActive?: boolean;
};

export function DebiteurenTabs({
  initialTab,
  focusMonth,
  onInitialTabConsumed,
  onFocusMonthConsumed,
  onCreateCreditNote,
  isActive = true,
}: DebiteurenTabsProps) {
  const [activeTab, setActiveTab] = useState<DebiteurenTab>(initialTab || 'te-factureren');
  const [conceptsExpanded, setConceptsExpanded] = useState(false);
  const [draftStats, setDraftStats] = useState<DraftStats>({ count: 0, amount: 0 });
  /** Remount expanded drafts list after invoice create so new rows appear immediately. */
  const [conceptsListKey, setConceptsListKey] = useState(0);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
      onInitialTabConsumed?.();
    }
  }, [initialTab]);

  /** Lightweight strip stats — keeps Concepten count warm without mounting InvoiceManagement. */
  const refreshDraftStats = useCallback(async () => {
    const { data, error } = await supabase.from('invoices').select('status, amount');
    if (error || !data) return;
    setDraftStats(summarizeDraftStats(data));
  }, []);

  useEffect(() => {
    if (!(isActive && activeTab === 'te-factureren')) return;
    void refreshDraftStats();
  }, [isActive, activeTab, refreshDraftStats]);

  const tabs: { id: DebiteurenTab; label: string; icon: any }[] = [
    { id: 'te-factureren', label: 'Te factureren', icon: ListChecks },
    { id: 'borg', label: 'Borg', icon: Shield },
    { id: 'outstanding', label: 'Openstaand', icon: AlertTriangle },
    { id: 'log', label: 'Logboek', icon: FileCheck },
  ];

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="flex-shrink-0 mb-4">
        <div className="bg-dark-900 rounded-lg shadow-lg border border-dark-700 p-2">
          <div className="flex gap-2 items-center justify-between">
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
                  <tab.icon size={20} />
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-hidden">
        {activeTab === 'te-factureren' && (
          <div className="h-full flex flex-col overflow-hidden gap-3">
            <div className={`min-h-0 overflow-y-auto ${conceptsExpanded ? 'flex-shrink-0 max-h-[48%]' : 'flex-1'}`}>
              <InvoiceOverview
                isActive={isActive && activeTab === 'te-factureren'}
                focusMonth={focusMonth}
                onFocusMonthConsumed={onFocusMonthConsumed}
                onInvoicesCreated={() => {
                  setConceptsExpanded(true);
                  setConceptsListKey((key) => key + 1);
                  void refreshDraftStats();
                }}
              />
            </div>

            <div className={`flex flex-col min-h-0 ${conceptsExpanded ? 'flex-1' : 'flex-shrink-0'}`}>
              <button
                type="button"
                onClick={() => setConceptsExpanded((open) => !open)}
                className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-lg border border-dark-700 bg-dark-900 hover:bg-dark-800/80 transition-colors text-left"
                aria-expanded={conceptsExpanded}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {conceptsExpanded
                    ? <ChevronDown size={16} className="text-gold-500 flex-shrink-0" />
                    : <ChevronRight size={16} className="text-gold-500 flex-shrink-0" />}
                  <span className="text-sm font-medium text-gray-100 truncate">
                    {formatConceptStripLabel(draftStats)}
                  </span>
                  <span className="text-xs text-gray-500 hidden sm:inline truncate">
                    · controleren en versturen
                  </span>
                </div>
                <span className="text-xs font-medium text-gold-500 flex-shrink-0">
                  {conceptsExpanded ? 'Inklappen' : 'Uitklappen'}
                </span>
              </button>

              {/* Mount only when expanded: avoids fixed overlays + keyboard reach while collapsed. */}
              {conceptsExpanded && (
                <div className="flex-1 min-h-0 overflow-hidden mt-2">
                  <InvoiceManagement
                    key={conceptsListKey}
                    onCreateCreditNote={onCreateCreditNote}
                    invoiceTypeFilter="all"
                    hideOpenInvoices
                    embeddedDrafts
                    isActive={isActive && activeTab === 'te-factureren'}
                    onDraftStatsChange={setDraftStats}
                  />
                </div>
              )}
            </div>
          </div>
        )}
        {activeTab === 'borg' && (
          <div className="h-full overflow-y-auto">
            <DepositOverview
              isActive={isActive && activeTab === 'borg'}
              onOpenConcepts={() => setActiveTab('outstanding')}
            />
          </div>
        )}
        {activeTab === 'outstanding' && (
          <div className="h-full overflow-hidden">
            <InvoiceManagement
              onCreateCreditNote={onCreateCreditNote}
              invoiceTypeFilter="all"
              onlyOpenInvoices
              isActive={isActive && activeTab === 'outstanding'}
            />
          </div>
        )}
        {activeTab === 'log' && <DebtorsOverview initialTab="log" />}
      </div>
    </div>
  );
}
