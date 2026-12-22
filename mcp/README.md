# Timline MCP Server

Локальный stdio JSON-RPC сервер для управления видеоредактором **Timline** из MCP-клиентов.

## Режимы работы

1. **Live (по умолчанию):** если запущено десктопное приложение Timline, сервер читает discovery-файл (`TIMLINE_BRIDGE_FILE` или `~/.cache/timline/mcp-bridge.json`) и проксирует запросы в живое окно через loopback HTTP + Bearer-токен.
2. **Headless (`--headless` или `TIMLINE_MCP_HEADLESS=1`):** pure-Node режим без `jsdom` и DOM. Работает напрямую с `src/mcp/bridgeDispatch.ts`.

## Сборка и запуск

```bash
npm run mcp:build
npm run mcp:start -- --headless
```

## Инструменты

- Системные: `timline_status`, `timline_get_document`, `timline_new_document`, `timline_open_file`, `timline_save_file`, `timline_undo`, `timline_redo`, `timline_batch`
- Доменные (из `src/ai/registry.ts`): `timline_get_project_info`, `timline_add_track`, `timline_add_clip`, `timline_update_clip`, `timline_split_clip`, `timline_remove_clips`, `timline_add_marker`, `timline_set_sequence_settings`, `timline_set_export_settings`

## Ресурсы

- `timline://document`
- `timline://tools`
