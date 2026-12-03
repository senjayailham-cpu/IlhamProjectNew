import React from 'react';
import { Employee, OrgSettings, Project, User } from '../types';
import { OrgSettingsPage } from './OrgSettingsPage';
import { MasterDataPage } from './MasterDataPage';
import UsersAccessView from '../components/UsersAccessView';
import { Settings, Database, ShieldCheck } from 'lucide-react';

export type SystemSettingsSubTab = 'organization' | 'masterdata' | 'users';

interface SystemSettingsHubProps {
  subTab: SystemSettingsSubTab;
  onSubTabChange: (tab: SystemSettingsSubTab) => void;
  orgSettings: OrgSettings;
  currentUser: User | null;
  onSaveSettings: (settings: Partial<OrgSettings>) => Promise<void>;
  onApplyTemplate: (templateKey: string) => Promise<void>;
  users: User[];
  projects?: Project[];
  employees?: Employee[];
  onUpdateUsers: (updated: User[]) => void;
  activeTabsList: { id: string; label: string; icon: string; access: any }[];
  defaultPermissions: Record<string, Record<string, boolean>>;
  sha256: (str: string) => Promise<string>;
  sectionGroups: { title: string; items: string[] }[];
  canManageOrg: boolean;
  canManageMasterData: boolean;
  canManageUsers: boolean;
}

export default function SystemSettingsHub({
  subTab,
  onSubTabChange,
  orgSettings,
  currentUser,
  onSaveSettings,
  onApplyTemplate,
  users,
  projects = [],
  employees = [],
  onUpdateUsers,
  activeTabsList,
  defaultPermissions,
  sha256,
  sectionGroups,
  canManageOrg,
  canManageMasterData,
  canManageUsers,
}: SystemSettingsHubProps) {
  const tabs: Array<{
    id: SystemSettingsSubTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    allowed: boolean;
  }> = [
    { id: 'organization', label: 'Organization', icon: Settings, allowed: canManageOrg },
    { id: 'masterdata', label: 'Master Data', icon: Database, allowed: canManageMasterData },
    { id: 'users', label: 'Users & Access', icon: ShieldCheck, allowed: canManageUsers },
  ];

  const allowedTabs = tabs.filter((t) => t.allowed);
  const activeSubTab: SystemSettingsSubTab =
    allowedTabs.some((t) => t.id === subTab)
      ? subTab
      : allowedTabs[0]?.id || 'organization';

  return (
    <div className="space-y-4">
      {/* Unified System Settings Switcher */}
      <div className="bg-base-surface border border-base-border rounded-xl p-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 bg-base-surface2 border border-base-border p-1 rounded-xl">
          {allowedTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSubTabChange(tab.id)}
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-base-accent text-white shadow-xs'
                    : 'text-base-muted hover:text-base-text hover:bg-base-surface/60'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <span className="text-xs text-base-muted px-2 hidden sm:inline">
          Organization configuration, master data catalogs, and user access control.
        </span>
      </div>

      {activeSubTab === 'organization' && (
        <OrgSettingsPage
          orgSettings={orgSettings}
          currentUser={currentUser}
          projects={projects}
          employees={employees}
          onSave={onSaveSettings}
          onApplyTemplate={onApplyTemplate}
        />
      )}

      {activeSubTab === 'masterdata' && (
        <MasterDataPage currentUser={currentUser} />
      )}

      {activeSubTab === 'users' && (
        <UsersAccessView
          users={users}
          currentUser={currentUser}
          onUpdateUsers={onUpdateUsers}
          activeTabsList={activeTabsList}
          defaultPermissions={defaultPermissions}
          sha256={sha256}
          sectionGroups={sectionGroups}
        />
      )}
    </div>
  );
}
