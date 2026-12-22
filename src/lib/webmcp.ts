/**
 * Chrome WebMCP (Web Model Context Protocol) adapter for onyx.mx.
 *
 * Docs referenced:
 * - https://developer.chrome.com/docs/ai/webmcp/llms.txt
 * - https://developer.chrome.com/docs/ai/webmcp.md.txt
 * - https://developer.chrome.com/docs/ai/webmcp/imperative-api.md.txt
 * - https://developer.chrome.com/docs/ai/webmcp/updates.md.txt
 * - https://developer.chrome.com/docs/web-platform/origin-trials.md.txt
 *
 * Chrome version compatibility: Chrome 146-160+
 * - Chrome 146-147: navigator.modelContext, provideContext/unregisterTool
 * - Chrome 148+: AbortSignal unregistration via registerTool(tool, { signal })
 * - Chrome 149+: WebMCP Origin Trial, annotations.untrustedContentHint
 * - Chrome 150+: document.modelContext (navigator.modelContext removed in 152)
 * - Chrome 151+: registerTool() returns Promise<void>
 * - Chrome 153+: execute(input, { signal })
 * - Chrome 154+/156+: annotations.consequentialHint / annotations.debugging
 * - Chrome 159+: optional outputSchema
 * - Chrome 160+: waitForToolsUntil(promise), Tool interface
 */

export interface WebMcpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  readOnly?: boolean;
  execute(args: Record<string, unknown>): Promise<unknown>;
}

interface McpTextContent {
  type: 'text';
  text: string;
}

interface McpToolResult {
  content: McpTextContent[];
  isError?: boolean;
}

interface ModelContextToolAnnotations {
  readOnlyHint?: boolean;
  untrustedContentHint?: boolean;
  consequentialHint?: boolean;
  debugging?: boolean;
}

interface ModelContextExecuteOptions {
  signal?: AbortSignal;
}

interface ModelContextToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: ModelContextToolAnnotations;
  execute: (
    input: unknown,
    options?: ModelContextExecuteOptions,
  ) => Promise<McpToolResult>;
}

interface ModelContextRegisterToolOptions {
  signal?: AbortSignal;
  exposedTo?: string[];
}

interface ModelContextLike {
  registerTool?: (
    tool: ModelContextToolDefinition,
    options?: ModelContextRegisterToolOptions,
  ) => void | Promise<void>;
  unregisterTool?: (name: string) => void;
  provideContext?: (options: {
    tools: ModelContextToolDefinition[];
  }) => void | Promise<void>;
  waitForToolsUntil?: (promise: Promise<unknown>) => void;
}

type DocumentWithModelContext = Document & {
  modelContext?: ModelContextLike;
};

type NavigatorWithModelContext = Navigator & {
  modelContext?: ModelContextLike;
};

function getModelContext(): ModelContextLike | null {
  if (typeof document !== 'undefined') {
    const docCtx = (document as DocumentWithModelContext).modelContext;
    if (docCtx && typeof docCtx === 'object') {
      return docCtx;
    }
  }
  if (typeof navigator !== 'undefined') {
    const navCtx = (navigator as NavigatorWithModelContext).modelContext;
    if (navCtx && typeof navCtx === 'object') {
      return navCtx;
    }
  }
  return null;
}

function safeStringify(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    return serialized === undefined ? String(value) : serialized;
  } catch {
    return String(value);
  }
}

function isMcpToolResult(value: unknown): value is McpToolResult {
  return (
    typeof value === 'object' &&
    value !== null &&
    'content' in value &&
    Array.isArray((value as { content: unknown }).content)
  );
}

function toErrorResponse(error: unknown): McpToolResult {
  let text: string;
  if (error instanceof Error) {
    text = error.message || error.name || 'Tool execution failed';
  } else if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof (error as { message: unknown }).message === 'string'
  ) {
    text = (error as { message: string }).message;
  } else if (typeof error === 'string') {
    text = error;
  } else {
    text = safeStringify(error);
  }
  return {
    content: [{ type: 'text', text }],
    isError: true,
  };
}

function toToolResponse(value: unknown): McpToolResult {
  if (value instanceof Error) {
    return toErrorResponse(value);
  }
  if (isMcpToolResult(value)) {
    return value;
  }
  if (value === undefined || value === null) {
    return { content: [] };
  }
  if (typeof value === 'string') {
    return { content: [{ type: 'text', text: value }] };
  }
  return {
    content: [{ type: 'text', text: safeStringify(value) }],
  };
}

function normalizeInputArgs(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === 'string' && raw.trim().length > 0) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Ignore malformed JSON string and fall back to empty object.
    }
  }
  return {};
}

function adaptTool(tool: WebMcpTool): ModelContextToolDefinition {
  const definition: ModelContextToolDefinition = {
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    execute: async (input: unknown): Promise<McpToolResult> => {
      try {
        const result = await tool.execute(normalizeInputArgs(input));
        return toToolResponse(result);
      } catch (error: unknown) {
        return toErrorResponse(error);
      }
    },
  };

  if (tool.readOnly !== undefined) {
    definition.annotations = { readOnlyHint: Boolean(tool.readOnly) };
  }

  return definition;
}

function isPromiseLike(value: unknown): value is Promise<unknown> {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    'then' in value &&
    typeof (value as { then: unknown }).then === 'function'
  );
}

export function isWebMcpSupported(): boolean {
  const ctx = getModelContext();
  if (!ctx) {
    return false;
  }
  return (
    typeof ctx.registerTool === 'function' ||
    typeof ctx.provideContext === 'function'
  );
}

export function registerWebMcpTools(tools: WebMcpTool[]): () => void {
  const ctx = getModelContext();
  if (!ctx || tools.length === 0) {
    return () => {};
  }

  const adaptedTools = tools.map(adaptTool);

  if (typeof ctx.registerTool === 'function') {
    const controller = new AbortController();
    const { signal } = controller;
    const registeredNames: string[] = [];
    const pendingRegistrations: Promise<unknown>[] = [];

    for (const adapted of adaptedTools) {
      try {
        const result = ctx.registerTool(adapted, { signal });
        if (isPromiseLike(result)) {
          const settled = result.then(
            () => {
              if (!signal.aborted) {
                registeredNames.push(adapted.name);
              }
            },
            (error: unknown) => {
              if (!signal.aborted) {
                console.warn(
                  `[webmcp] Failed to register tool "${adapted.name}":`,
                  error,
                );
              }
            },
          );
          pendingRegistrations.push(settled);
        } else {
          registeredNames.push(adapted.name);
        }
      } catch (error: unknown) {
        console.warn(
          `[webmcp] Failed to register tool "${adapted.name}":`,
          error,
        );
      }
    }

    if (
      pendingRegistrations.length > 0 &&
      typeof ctx.waitForToolsUntil === 'function'
    ) {
      try {
        ctx.waitForToolsUntil(Promise.allSettled(pendingRegistrations));
      } catch {
        // Readiness hint is optional; never break tool registration.
      }
    }

    let cleanedUp = false;
    return () => {
      if (cleanedUp) {
        return;
      }
      cleanedUp = true;

      // Chrome 146-147 fallback before AbortSignal unregistration in Chrome 148+.
      if (typeof ctx.unregisterTool === 'function') {
        for (const name of registeredNames) {
          try {
            ctx.unregisterTool(name);
          } catch {
            // Ignore cleanup errors for already-unregistered tools.
          }
        }
      }

      controller.abort();
    };
  }

  if (typeof ctx.provideContext === 'function') {
    const providedNames: string[] = [];
    try {
      const result = ctx.provideContext({ tools: adaptedTools });
      if (isPromiseLike(result)) {
        result.then(
          () => {
            for (const adapted of adaptedTools) {
              providedNames.push(adapted.name);
            }
          },
          (error: unknown) => {
            console.warn('[webmcp] provideContext failed:', error);
          },
        );
      } else {
        for (const adapted of adaptedTools) {
          providedNames.push(adapted.name);
        }
      }
    } catch (error: unknown) {
      console.warn('[webmcp] provideContext failed:', error);
      return () => {};
    }

    let cleanedUp = false;
    return () => {
      if (cleanedUp) {
        return;
      }
      cleanedUp = true;
      if (typeof ctx.unregisterTool === 'function') {
        for (const name of providedNames) {
          try {
            ctx.unregisterTool(name);
          } catch {
            // Ignore cleanup errors.
          }
        }
      }
    };
  }

  return () => {};
}

export function enableWebMcpOriginTrial(token: string | undefined): void {
  const trimmed = token?.trim();
  if (!trimmed) {
    return;
  }
  if (typeof document === 'undefined' || !document.head) {
    return;
  }

  const existing = document.head.querySelectorAll(
    'meta[http-equiv="origin-trial"]',
  );
  for (let i = 0; i < existing.length; i += 1) {
    if (existing[i].getAttribute('content') === trimmed) {
      return;
    }
  }

  const meta = document.createElement('meta');
  meta.httpEquiv = 'origin-trial';
  meta.content = trimmed;
  document.head.appendChild(meta);
}
