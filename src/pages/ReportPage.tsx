import React from 'react';
import DailyReportView from '../components/DailyReportView';
import { Project, ActivityLog, TimesheetEntry, OrgSettings, User, InspectionRequest, ProblemReport } from '../types';

interface ReportPageProps {
  projects: Project[];
  activityLogs: ActivityLog[];
  reportDate: string;
  setReportDate: (date: string) => void;
  clearActivityLogs: () => void;
  openPrintView: () => void;
  timesheets: TimesheetEntry[];
  inspections?: InspectionRequest[];
  problemReports?: ProblemReport[];
  orgSettings?: OrgSettings;
  currentUser?: User | null;
}

export function ReportPage({
  projects,
  activityLogs,
  reportDate,
  setReportDate,
  clearActivityLogs,
  openPrintView,
  timesheets,
  inspections,
  problemReports,
  orgSettings,
  currentUser
}: ReportPageProps) {
  return (
    <DailyReportView
      projects={projects}
      activityLogs={activityLogs}
      reportDate={reportDate}
      setReportDate={setReportDate}
      clearActivityLogs={clearActivityLogs}
      openPrintView={openPrintView}
      timesheets={timesheets}
      inspections={inspections}
      problemReports={problemReports}
      orgSettings={orgSettings}
      currentUser={currentUser}
    />
  );
}

export default ReportPage;
