import React from 'react';
import { useAtomValue } from 'jotai';
import { Download } from 'lucide-react';
import { tr } from '../../lib/i18n';
import { adminViewModeAtom, userAtom } from '../../lib/atoms';
import { useRegisterTools, type ToolDescriptor, islandCommandsEnabledAtom } from '../../lib/toolRegistry';

export interface ControlHandlers {
  handleShopifyExportXLSX: () => void;
  isShopifyExporting: boolean;
  handleMasterExportXLSX: () => void;
  isExporting: boolean;
  handleMasterExportXLSX_V2: () => void;
  handleMasterExportXLSX_V3: () => void;
}

/** Builds the command tool entries for the Admin Control Center section, wired to the given handlers. */
export function useControlTools(handlers: ControlHandlers): ToolDescriptor[] {
  const tools: ToolDescriptor[] = [];

  // Export actions in expanded surface
  tools.push({
    id: 'control-export-shopify',
    moduleId: 'control',
    label: tr('Download Shopify XLSX'),
    icon: Download,
    kind: 'action',
    group: tr('Export'),
    order: 40,
    disabled: handlers.isShopifyExporting,
    run: handlers.handleShopifyExportXLSX
  });

  tools.push({
    id: 'control-export-workbook',
    moduleId: 'control',
    label: tr('Download Full Workbook XLSX'),
    icon: Download,
    kind: 'action',
    group: tr('Export'),
    order: 50,
    disabled: handlers.isExporting,
    run: handlers.handleMasterExportXLSX
  });

  tools.push({
    id: 'control-export-workbook-v2',
    moduleId: 'control',
    label: 'Download Book 326',
    title: 'Download Book 326 (workbooks 825 and 326, Rare Earth Format)',
    icon: Download,
    kind: 'action',
    group: tr('Export'),
    order: 60,
    disabled: handlers.isExporting,
    run: handlers.handleMasterExportXLSX_V2
  });

  tools.push({
    id: 'control-export-workbook-v3',
    moduleId: 'control',
    label: tr('Download Book 826'),
    title: tr('Download Book 826 (workbook 826, ledger from September 2026)'),
    icon: Download,
    kind: 'action',
    group: tr('Export'),
    order: 70,
    disabled: handlers.isExporting,
    run: handlers.handleMasterExportXLSX_V3
  });

  return tools;
}

export const ControlToolsRegistrar: React.FC<{ handlers: ControlHandlers }> = ({ handlers }) => {
  const user = useAtomValue(userAtom);
  const islandEnabled = useAtomValue(islandCommandsEnabledAtom);
  const open = useAtomValue(adminViewModeAtom) === 'control';
  const allowed = open && (user?.role === 'Developer' || user?.role === 'Admin') && islandEnabled;
  const tools = useControlTools(handlers);

  useRegisterTools('control', tools, allowed);

  return null;
};
