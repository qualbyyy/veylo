import { TOOL_DEFINITIONS } from '../../src/ai/registry';
import { APP_CONFIG } from '../../src/core/appConfig';

export interface McpToolSchema {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export const MCP_PREFIX = `${APP_CONFIG.id}_`;

const SYSTEM_TOOLS: McpToolSchema[] = [
  {
    name: `${MCP_PREFIX}status`,
    description: `Статус ${APP_CONFIG.name}: имя документа, кол-во элементов, выделение, Undo/Redo.`,
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: `${MCP_PREFIX}get_document`,
    description: `Получить полный текущий документ (${APP_CONFIG.fileExtension} JSON).`,
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: `${MCP_PREFIX}new_document`,
    description: 'Создать новый пустой документ (сбрасывает историю Undo).',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Название нового документа.' },
      },
    },
  },
  {
    name: `${MCP_PREFIX}open_file`,
    description: `Открыть файл проекта (.${APP_CONFIG.fileExtension}) с диска.`,
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Абсолютный или относительный путь к файлу.' },
      },
      required: ['path'],
    },
  },
  {
    name: `${MCP_PREFIX}save_file`,
    description: `Сохранить текущий документ в файл (.${APP_CONFIG.fileExtension}).`,
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Путь для сохранения файла.' },
      },
      required: ['path'],
    },
  },
  {
    name: `${MCP_PREFIX}undo`,
    description: 'Отменить последние шаги изменений.',
    inputSchema: {
      type: 'object',
      properties: {
        steps: { type: 'integer', description: 'Количество шагов (1..50, по умолчанию 1).' },
      },
    },
  },
  {
    name: `${MCP_PREFIX}redo`,
    description: 'Повторить отменённые шаги изменений.',
    inputSchema: {
      type: 'object',
      properties: {
        steps: { type: 'integer', description: 'Количество шагов (1..50, по умолчанию 1).' },
      },
    },
  },
  {
    name: `${MCP_PREFIX}batch`,
    description:
      'Выполнить пачку доменных тулов за 1 шаг Undo с поддержкой ссылок $prev.field и $0.field.',
    inputSchema: {
      type: 'object',
      properties: {
        steps: {
          type: 'array',
          description: 'Массив шагов { tool, args } (1..100).',
        },
      },
      required: ['steps'],
    },
  },
];

export const DOMAIN_TOOL_NAMES = new Set(
  TOOL_DEFINITIONS.filter((t) => t.name !== 'report_plan').map((t) => t.name)
);

export function listMcpTools(): McpToolSchema[] {
  const domainTools: McpToolSchema[] = TOOL_DEFINITIONS.filter(
    (t) => t.name !== 'report_plan'
  ).map((tool) => ({
    name: `${MCP_PREFIX}${tool.name}`,
    description: tool.description,
    inputSchema: {
      type: 'object',
      properties: tool.parameters.properties as Record<string, unknown>,
      ...(tool.parameters.required ? { required: tool.parameters.required } : {}),
    },
  }));
  return [...SYSTEM_TOOLS, ...domainTools];
}
