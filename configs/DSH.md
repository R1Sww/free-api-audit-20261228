# Как подключить OFM к DeepSeek Harness (DSH)

Проверено на DSH `0.4.0-rc.1` и профиле `desktop` 28–30.12.2026. Ключ в конфиг не вписывается: DSH берёт его из переменной окружения `OFM_FORWARD_KEY`.

1. Запустите локальный OFM standalone (из папки проекта):

   ```powershell
   $env:OFM_HOME='C:\Users\ris\Desktop\Projects\free-api-audit-20261228\work\ofm-data'
   cd C:\Users\ris\Desktop\Projects\free-api-audit-20261228\work\ofm-src
   npm run start:standalone -- --port 18900 --no-refresh
   ```

   Проверка: `curl.exe http://127.0.0.1:18900/health` должен вернуть `"ok":true`.

2. Возьмите локальный ключ шлюза из `work/ofm-data/settings.json` (поле `forwardKey`) и задайте его в переменной окружения для процесса DSH:

   ```powershell
   $env:OFM_FORWARD_KEY = (Get-Content -Raw 'C:\Users\ris\Desktop\Projects\free-api-audit-20261228\work\ofm-data\settings.json' | ConvertFrom-Json).forwardKey
   ```

   В PowerShell-профиле или системных переменных храните значение так же — не копируйте его в `cordis.patch.yml`.

3. Сделайте бэкап `C:\Users\ris\.dsh\profiles\desktop\cordis.patch.yml` и добавьте провайдера `ofm-local` в блок `llm-pi-ai` → `config` → `providers` (рядом с `tokenrouter` и `opencode`). Готовый фрагмент с правильными отступами лежит в `configs/dsh-ofm-snippet.yml`:

   ```yaml
     ofm-local:
       displayName: OFM local (Our Free Model standalone, $0)
       apiKeyEnv: OFM_FORWARD_KEY
       api: openai-completions
       baseURL: http://127.0.0.1:18900/v1
       timeoutMs: 300000
       streamIdleTimeoutMs: 300000
       models:
         - id: nemotron-3.5-super-vl-free
           name: Nemotron 3.5 Super VL Free (1M real context)
           contextWindow: 1000000
           maxTokens: 32000
         - id: deepseek-v4.1-flash-free
           name: DeepSeek V4.1 Flash 1214 Free (200K)
           contextWindow: 200000
           maxTokens: 32000
   ```

4. Если хотите сделать OFM моделью по умолчанию, в начале `cordis.patch.yml` поменяйте блок `agent-default-model`:

   ```yaml
   - id: agent-default-model
     name: '@deepseek-ai/dsh-agent-default-model'
     config:
       provider: ofm-local
       model: nemotron-3.5-super-vl-free
   ```

5. Перезапустите DSH и проверьте профиль:

   ```powershell
   & 'C:\Users\ris\AppData\Local\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd' --profile desktop --dump-config
   & 'C:\Users\ris\AppData\Local\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd' --profile desktop
   ```

Важно: 30.12.2026 бесплатный канал OFM упёрся в квоту OpenCode (`429 Free usage limit reached ... subscribe to OpenCode Go`) и открыл 30-минутный локальный кулдаун. Если DSH показывает 429, подождите или используйте fallback `zro/deepseek-v4.1-flash` (лимит 256K). В интерфейсе DSH уже установлен плагин `our-free-model`; отдельный профиль `C:\Users\ris\.dsh\our-free-model` (v3.2.7) не перезаписывался. Для DSH-плагинов соблюдайте правило русской локализации из `C:\Users\ris\.dsh\AGENTS.md`.
