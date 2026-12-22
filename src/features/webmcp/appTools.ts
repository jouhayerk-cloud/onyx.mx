import type { getDefaultStore } from 'jotai';
import {
  activeViewAtom,
  inventoryArtifactConfigAtom,
  inventorySearchTermAtom,
  isUploadWizardOpenAtom,
} from '../../lib/atoms';
import type { WebMcpTool } from '../../lib/webmcp';

export type AppStore = ReturnType<typeof getDefaultStore>;

export const ALLOWED_VIEWS = [
  'inventory',
  'finance',
  'logistics',
  'create',
  'control',
  'pico-bridge',
  'viewer',
] as const;

export type AllowedView = (typeof ALLOWED_VIEWS)[number];

const ALLOWED_VIEW_SET: ReadonlySet<string> = new Set<string>(ALLOWED_VIEWS);

function assertArgsObject(args: unknown): Record<string, unknown> {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) {
    throw new Error('Invalid arguments: expected a JSON object.');
  }
  return args as Record<string, unknown>;
}

function assertAllowedView(value: unknown): AllowedView {
  if (typeof value !== 'string' || !ALLOWED_VIEW_SET.has(value)) {
    throw new Error(
      `Invalid "view": expected one of ${ALLOWED_VIEWS.join(', ')}.`,
    );
  }
  return value as AllowedView;
}

function assertString(value: unknown, fieldName: string): string {
  if (typeof value !== 'string') {
    throw new Error(`Invalid "${fieldName}": expected a string.`);
  }
  return value;
}

function assertStringArray(value: unknown, fieldName: string): string[] {
  if (!Array.isArray(value)) {
    throw new Error(`Invalid "${fieldName}": expected an array of strings.`);
  }
  for (let i = 0; i < value.length; i += 1) {
    if (typeof value[i] !== 'string') {
      throw new Error(
        `Invalid "${fieldName}[${i}]": expected a string.`,
      );
    }
  }
  return value as string[];
}

export function createAppTools(store: AppStore): WebMcpTool[] {
  return [
    {
      name: 'app_change_view',
      description:
        'Switch the active view in the open Onyx.mx web app (inventory, finance, logistics, create, control, pico-bridge, viewer).',
      inputSchema: {
        type: 'object',
        properties: {
          view: {
            type: 'string',
            enum: [...ALLOWED_VIEWS],
            description: 'The view to switch to.',
          },
        },
        required: ['view'],
      },
      readOnly: false,
      async execute(args: Record<string, unknown>) {
        const input = assertArgsObject(args);
        const view = assertAllowedView(input.view);
        store.set(activeViewAtom, view);
        return { ok: true, view };
      },
    },
    {
      name: 'app_search_inventory',
      description:
        'Switch the open Onyx.mx web app to the inventory view and filter items in real time using the given search term.',
      inputSchema: {
        type: 'object',
        properties: {
          search_term: {
            type: 'string',
            description: 'Search query to filter inventory items.',
          },
        },
        required: ['search_term'],
      },
      readOnly: false,
      async execute(args: Record<string, unknown>) {
        const input = assertArgsObject(args);
        const searchTerm = assertString(input.search_term, 'search_term');
        store.set(activeViewAtom, 'inventory');
        store.set(inventorySearchTermAtom, searchTerm);
        return { ok: true, view: 'inventory', search_term: searchTerm };
      },
    },
    {
      name: 'app_open_inventory_artifact',
      description:
        'Open the Inventory Artifact modal in the open Onyx.mx web app showing the requested item IDs.',
      inputSchema: {
        type: 'object',
        properties: {
          item_ids: {
            type: 'array',
            items: { type: 'string' },
            description: 'Array of item IDs to display.',
          },
          title: {
            type: 'string',
            description: 'Optional modal title.',
          },
        },
        required: ['item_ids'],
      },
      readOnly: false,
      async execute(args: Record<string, unknown>) {
        const input = assertArgsObject(args);
        const itemIds = assertStringArray(input.item_ids, 'item_ids');
        let title = 'Inventory Artifact';
        if (input.title !== undefined) {
          const parsedTitle = assertString(input.title, 'title');
          if (parsedTitle.length > 0) {
            title = parsedTitle;
          }
        }
        store.set(inventoryArtifactConfigAtom, {
          isOpen: true,
          itemIds,
          title,
          viewMode: 'modal',
          displayMode: 'list',
        });
        return { ok: true, item_ids: itemIds, title };
      },
    },
    {
      name: 'app_open_add_item',
      description:
        'Open the Add Item / Upload Wizard dialog in the open Onyx.mx web app.',
      inputSchema: {
        type: 'object',
        properties: {},
      },
      readOnly: false,
      async execute(args: Record<string, unknown>) {
        if (args !== undefined) {
          assertArgsObject(args);
        }
        store.set(isUploadWizardOpenAtom, true);
        return { ok: true, isUploadWizardOpen: true };
      },
    },
  ];
}
