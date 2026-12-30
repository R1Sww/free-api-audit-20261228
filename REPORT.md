# Аудит бесплатных API — 28–30 декабря 2026

Проверка шла 28 декабря 2026 года, повторные запросы — 30 декабря 2026 года. Все ссылки и сырые ответы лежат в папке `verify/` этого репозитория. Секреты в отчёт и логи не попали: ключи брались из переменных окружения или из локального файла и маскировались.

## Коротко

Пересечение K1–K5 снова **пустое**: ни один сервис не прошёл все пять условий одновременно. Ближе всех подошёл локальный шлюз **OFM (Our Free Model standalone 3.2.8)**: он выполнил K1–K4, включая настоящую иглу почти на 1 млн токенов, но 30 декабря упёрся в бесплатную квоту OpenCode и получил 429 с предложением купить OpenCode Go. Это нарушает K5.

Топ-3 по близости к идеалу:

1. **OFM standalone + OpenCode anonymous free lane** — лучший технический вариант: $0, без карты и аккаунта, модель Nemotron 3.5 Super VL Free (выпуск 15.10.2026), реальный предел 1 000 000 токенов, OpenAI-совместимые tools и streaming. Ломается на K5: скрытая квота по IP/сессии, 429 и кулдаун.
2. **Zro / MoonMath** — работает по ключу бесплатного аккаунта, tools и streaming есть, но на Free plan реальный контекст 256 000 токенов, а не заявленный 1 млн. Нарушен K4.
3. **Vyce AI** — по документации стороннего плагина даёт 1 000 000 токенов в день, 20 запросов в минуту, модели `gpt-6-luna` (1,05 млн) и `deepseek-v4.1-flash-1214` (1 млн), но это дневной лимит, аккаунт и непроверенные нами лично tools. Нарушен K5, K4 живым тестом не подтверждён.

## Что означают K1–K5

- **K1** — сейчас $0, без банковской карты, депозита и платной подписки.
- **K2** — свежая флагманская модель: выпущена не раньше 28 июня 2026 года (не старше 6 месяцев).
- **K3** — OpenAI-совместимый `/v1/chat/completions`, работают `tools` и streaming, пригодно для OpenCode и DSH.
- **K4** — реально подтверждённый контекст не меньше 1 000 000 токенов, а не только цифра в каталоге.
- **K5** — нет дневных и недельных лимитов, это не триал и позже не потребуют оплату; мягкий лимит от 10 запросов в минуту допустим.

Статусы: **PASS** — условие выполнено и подтверждено живым запросом; **NEAR** — почти подходит, но одно условие нарушено или не доказано; **FAIL** — не подходит.

## 1. OFM (Our Free Model) standalone — NEAR, лучший практический вариант

Что проверялось: свежий клон `our-free-model` версии 3.2.8, коммит `b7f7c7b0bf23d725ce834fbdf7e5835cd17bec16`, запуск в изолированной папке `work/ofm-src` с отдельным `OFM_HOME=work/ofm-data`, порт 18900. Источник: https://github.com/our-free-model/our-free-model (локальный клон от 28.12.2026).

Живые результаты 28 декабря:

- `/v1/models` с ключом шлюза вернул 7 моделей, без ключа — 401. Среди моделей `nemotron-3.5-super-vl-free` (в каталоге OpenCode Zen заявлено 1 048 576 токенов контекста и 131 072 на выход, дата выпуска 2026-10-15), `deepseek-v4.1-flash-free` (200 000, дата выпуска 2026-12-14), `mimo-v2.6-flash-free` (1 048 576), `glm-5.3-flash-free` (200 000), `nemotron-3.5-lightning-free` (262 144), `flint-40b-free` (262 144), `combo:recommended-free`.
- `deepseek-v4.1-flash-free`: SSE-ответ 200, текст `PONG`, usage: prompt 4016, completion 48, reasoning 44. `tools` без потока и в потоке: 200, вызов `get_weather` с аргументами `{"city": "Paris"}`.
- `nemotron-3.5-super-vl-free` с `reasoning_effort=disabled`: SSE 200, `PONG`, prompt 4533, completion 3. `tools` без потока и в потоке: 200, `get_weather` с `{"city":"Paris"}`, streaming-tools за 1262 мс.
- Игла на 150 тыс. токенов: 659 997 символов, prompt_tokens 192 303, ответ `CHERRY-QUARTZ-4291`, 11,6 с.
- Игла на 1 млн: 3 399 997 символов, prompt_tokens 999 251, ответ `CHERRY-QUARTZ-4291`, 92,55 с. Это `verify/ofm-nemotron35-1m/long_1000000.meta.json`.
- Запрос на 1 015 000 токенов (3 449 997 символов) вернул 400: `This model's maximum context length is 1000000 tokens. However, your messages resulted in 1013995 tokens.` Это `verify/ofm-nemotron35-1m-plus/long_1015000.meta.json`. Вывод: заявленные 1 048 576 завышены, фактический жёсткий предел — ровно 1 000 000 токенов. Это всё равно выполняет K4 (не меньше 1 млн).
- Стресс 28 декабря: 40 запросов за 120 секунд с задержкой, 4 параллельно, по 24 токена. Итог: 38 ответов 200, 2 ответа 502 `Bun worker failed before completing the response. (code=1, reason=connect)`. Окно фактически заняло 469 секунд из-за двух зависших запросов. 429 на этом этапе не было. Логи: `verify/ofm-nemotron35-stress/results.json`.
- 30 декабря 2026 года около 12:44 UTC бесплатный канал перестал отвечать. Локальный OFM вернул `HTTP 429`: `our free model is holding this lane shut locally: a quota 429 recorded at 2026-12-30T12:44:17.507Z opened a cooldown on this exit (Free usage limit reached. Free models work in OpenCode (https://opencode.ai); subscribe to OpenCode Go to keep going: https://opencode.ai/go?utm_source=gateway&utm_medium=refusal&utm_campaign=free-limit) ... it lifts at 2026-12-30T13:14:17.507Z`, заголовок `retry-after: 1792`. Сырой ответ: `verify/ofm-quota-20261230/body.txt`.
- Прямой запрос в OpenCode Zen без OFM 28 декабря тоже получил 429 `FreeUsageLimitError` с `Retry-After: 4473` (`verify/opencode-zen/`). То есть бесплатный анонимный пул OpenCode периодически закрыт для нашего IP.

Проверка через OpenCode: глобальный конфиг был дополнен провайдером `ofm-local` с ключом из `{env:OFM_FORWARD_KEY}` (бэкап `opencode.json.bak-ofm-audit-20261228`). Запуск `opencode run --standalone --auto -m ofm-local/nemotron-3.5-super-vl-free ...` дошёл до OFM, то есть подстановка `{env:...}` работает, но OFM вернул ту самую ошибку 429 про лимит OpenCode (`verify/opencode-live-test-standalone.log`). Практическая задача «создай hello.py, запусти, покажи вывод» на OFM 30 декабря не выполнима из-за квоты.

Аудит кода и сети OFM: `xmrig|stratum|miner|monero|wallet` в исходниках не найдены. В бесплатном канале запросы идут на `https://ai-gateway.kilo.ai/api/v1` (Kilo) и `https://opencode.ai` (OpenCode anonymous free lane), сторонних прокси в настройках нет. В репозитории лежит 97-мегабайтный `vendor/magpie/bin/magpie-win32-x64.exe` (Go-бинарник Magpie), для бесплатного канала он не нужен; бинарник не декомпилировался, поэтому его поведение не проверено. Подозрительные хосты `64.178.100.105` и `202.189.51.40` относятся к добровольному лидерборду/фидбеку, а `vpn2.asigo.top:8443` — к провайдеру FleetRelay, у которого нужен свой ключ. Важно: оператор канала и OpenCode/Kilo технически видят полный текст запроса; для секретов и приватных данных этот канал не подходит. OFM также пишет `forwardKey` в `settings.json` открытым текстом — не коммитить `work/`.

Статус по K: K1 PASS ($0, карта и аккаунт не нужны, но нужен локальный запуск Node/OFM), K2 PASS (Nemotron 3.5 Super VL, 15.10.2026, свежая), K3 PASS (OpenAI-совместимость, tools и streaming подтверждены), K4 PASS (999 251 токен прошёл, предел ровно 1 000 000), K5 FAIL (скрытая квота, 429, кулдаун 30 минут локально и часы на upstream, прямая реклама подписки OpenCode Go). Итог: **NEAR**, 4 из 5.

## 2. Zro / MoonMath — NEAR, нарушен K4

Адрес `https://zro.moonmath.ai/v1`, ключ бесплатного аккаунта от 31.10.2026 (в репозиторий не переносился).

- `/v1/models` без ключа — 401, с ключом — 200, 6 моделей: `auto`, `deepseek-v4-flash-0731`, `deepseek-v4.1-flash` и их варианты с префиксом `zro/`. В списке `context_window` равен `null`, заявленный 1 млн подтвердить каталогом нельзя.
- `deepseek-v4.1-flash`: SSE 200, `PONG`, стоимость 0; tools без потока и в потоке — 200, вызов `get_weather` с `{"city": "Paris"}` (`verify/zro-deepseek41/`).
- Игла на 1 млн (3 399 997 символов): 400 за 638 мс, дословно: `prompt is too long: the maximum context length is 256000 tokens on the Free plan. Compact the conversation or start a new one, or add a usage pack or plan for the model's full context.` Код `context_length_exceeded`.
- Игла на 150 тыс. (509 997 символов): 200 за 4,9 с, prompt_tokens 125 150, найден `CHERRY-QUARTZ-4291`.

Проверка через OpenCode: глобальный конфиг уже содержит провайдера `zro`. Запуск `opencode run --standalone --auto -m zro/deepseek-v4.1-flash "Создай ... hello.py ... запусти ..."` создал `work/live-test/hello.py` с корректным UTF-8 содержимым `print("Привет из Zro!")`; файл запущен через Python и печатает `Привет из Zro!`. В логе видны повторные `ECONNRESET` и обрыв сессии из-за перезапуска окружения (`verify/opencode-live-test-zro.log`), поэтому это частично успешный практический тест, а не чистое завершение.

Статус: K1 PASS (бесплатный аккаунт, без карты), K2 PASS (модель свежая), K3 PASS, K4 FAIL (реальный предел 256K на Free plan), K5 спорный (название провайдера в старом конфиге говорит о «free daily allowance», отдельного лимита мы не измеряли). Итог: **NEAR**.

## 3. Vyce AI — NEAR по документации, живой ключа нет

Сайт `https://vyceai.com` открывается (200). `GET https://vyceai.com/v1/models` и `POST https://vyceai.com/v1/chat/completions` без ключа вернули 401: `{"error":{"message":"Missing or invalid API key.","type":"invalid_api_key","code":"invalid_api_key"}}` (`verify/extra_probe/vyceai.out`, `vyce_v1_chat.out`).

Данные взяты из README стороннего плагина `nircikt/magpie-vyceai` (проверено 28.12.2026, https://github.com/nircikt/magpie-vyceai): бесплатный лимит `daily = 1,000,000` токенов в сутки с обнулением в 00:00 UTC; однократный бонус `extra = 1,000,000` (итого 2 млн в первый день); 20 запросов в минуту, 4 параллельных, ответ до 32 000 токенов; доступны `gpt-6-luna` (1,05 млн) и `deepseek-v4.1-flash-1214` (1 млн); `gpt-6.2-sol` и `qwen4-35b` на паузе; реферальная программа (+1 млн в день за друга) сейчас закрыта; для входа нужен API key или cookie `vyce_session` из Chrome.

Статус: K1 не проверен живым аккаунтом (регистрация нам не делалась), K2 вероятен (свежие модели), K3 заявлен OpenAI-совместимый `/v1/chat/completions`, но tools нами не проверялись, K4 заявлен 1 млн, живым тестом не подтверждён, K5 FAIL (жёсткий дневной лимит 1 млн токенов, лимит 20 запросов в минуту, модели могут ставиться на паузу). Итог: **NEAR** с оговорками, без личного теста.

## 4. Puter — NEAR, но бесплатный OpenAI-эндпоинт закрыт

По документации `https://docs.puter.com` (сверено 28.12.2026):

- Бесплатный аккаунт получает ежемесячный бесплатный allowance (обновляется каждый месяц, не триал), лимиты AI для бесплатных аккаунтов: 30 запросов за 10 секунд, 3 одновременных; анонимно — 20 за 10 секунд, 2 одновременно.
- OpenAI/Anthropic-совместимые маршруты `/puterai/openai/v1/*` на бесплатном плане отвечают `402 subscription_required`, то есть нативно K3 не выполняется. Нужен локальный мост, который вызывает `puter.ai.*` или `https://api.puter.com/drivers/call` и сам отдаёт SSE.
- В каталоге есть модели с 1 млн контекста (GPT-6.2 Astra/Sol, GPT-6.1 Terra 1 050 000, Gemini 4 Carbon/Hydrogen/Neon 1 048 576, MiniMax M4 1 000 000, GLM-5.4 1 000 000), но мы их живьём не проверяли.
- Сторонний мост `icemellow-me/puter-gateway` (`gateway.py`, FastAPI, токен `PUTER_AUTH_TOKEN`) найден, но полностью не аудирован и нами не запускался; в репозиторий его код не включён.

Статус: K1 вероятен (нужен бесплатный аккаунт), K2 вероятен, K3 FAIL нативно (нужен мост), K4 не проверен, K5 FAIL (месячный кредитный лимит). Итог: **NEAR**, но для бесплатного использования не готов без моста и проверки.

## 5. Остальные проверенные кандидаты

**LLM7** (`https://api.llm7.io/v1`): `/v1/models` без ключа — 200, 80 моделей, много 1M-контекста (`deepseek-v4.1-flash` 1 048 576, `gpt-6.3-astra` 1 050 000, `claude-opus-5` 1 000 000, `glm-5.4` 1 000 000 и др.). Но `/v1/chat/completions` без ключа — 401 `Your API key is invalid, expired, or revoked. Generate a new key at https://dash.llm7.io/#/api-keys`; с фиктивным ключом — тот же 401. В ToS от 18.12.2026 сказано, что оплата идёт по балансу pay-as-you-go, Pro за $12/мес закрыт для новых пользователей, старый keyless-режим отменён. Итог: **FAIL по K1** (бесплатного доступа без ключа и оплаты нет), несмотря на привлекательный каталог. Логи: `verify/llm7/`, `verify/llm7-deepseek41-nokey/`.

**Pollinations** (`https://gen.pollinations.ai`): `/v1/models` — 200, 537 моделей, заявлены контексты до 4 194 304; есть бесплатные с виду 1M-модели (`openai/gpt-6.3-astra` 1 050 000, `moonshotai/kimi-k3.1-pro` 1 048 576 и др.). Но по APIDOCS.md v0.3.0 все generation-эндпоинты требуют секретный ключ `sk_` (выдаётся в `enter.pollinations.ai/keys`), без ключа — 401; оплата идёт pollen с баланса. Бесплатный анонимный доступ не подтверждён. Итог: **FAIL по K1** (без ключа/баланса не работает); `verify/pollinations_models.json`, `work/pollinations_APIDOCS.md`.

**AI Horde** (`https://oai.aihorde.net/v1/models`): 200 без ключа, 21 модель. Максимальный контекст 262 144 токена (`koboldcpp/Gemma-4-E4B-...`), у большинства 4K–65K; очереди от 96 до 4932 запросов, воркеров 1–6; `tools` в `supported_parameters` есть. Итог: **FAIL по K4 и K5** (контекст меньше 1 млн, огромные очереди). Лог: `verify/aihorde_models.json`.

**Dahl Inference** (`https://inference.dahl.global/v1`): `/v1/models` без ключа — 200, три модели (`MiniMaxAI/MiniMax-M2.7`, `deepseek-ai/DeepSeek-V4-Flash-0731`, `zai-org/GLM-5.3-Flash`). Чат без ключа — 401 `Missing API token`. По README `RarogCmex/pi-dahl` (26–27.11.2026) цена $0.02 за 1 млн токенов, предоплатный пул токенов, контекст до 400K. Итог: **FAIL по K1, K4**.

**Refuseless** (`https://api.refuseless.com/v1/models`): 403 Cloudflare `Just a moment...`; README `luthfisolahudin/refuseless-ai-integrations` говорит, что ключи начинаются с `abl_`, цены в долларах за 1 млн токенов, бесплатный keyless не предусмотрен. Итог: **FAIL по K1**, живой каталог закрыт Cloudflare.

**ModelRouter.id** (`https://modelrouter.id/v1`): из нашего окружения запрос `/v1/models` не дошёл (HTTP 000, таймаут). По README `saji025/modelrouter-quickstart` есть разовая программа «Bansos AI Free Tier 100 Request» — 100 запросов, далее пополнение баланса через QRIS. Итог: **FAIL по K5** (разовый лимит и платное пополнение), живьём не проверен.

**Experiential Labs** (`https://api.experientiallabs.ai/v1/models`): без ключа 401 `A valid gateway Bearer key is required`. В реестре моделей `union-alpha` с `contextWindow: null`; данных о бесплатном доступе без карты нет. Итог: **FAIL/не подтверждён**.

**AMD Radeon Token Factory** (`https://developer.amd.com.cn/radeon/api/v1/models`): без входа 401 `{"detail":"Login required"}`. По статус-плагину `liuliuliu0127/DSH_AMD_TokenFactory_Status` расход считается в кредитах (`pts / 1M tokens`, например вход 0.28, выход 0.56), есть дневной лимит и уровни кредитов, для доступа нужен аккаунт AMD и API-ключ; бесплатность и отсутствие карты не подтверждены. Итог: **FAIL по K5** (дневная кредитная квота), живьём не тестировался.

**Kilo Gateway напрямую** (`https://ai-gateway.kilo.ai/api/v1/models`): без авторизации 403 `Forbidden`; внутри OFM как отдельный канал не проверялся, чтобы не путать с anonymous-каналом. Итог: **не подтверждён**.

**OpenCode Zen напрямую** (`https://opencode.ai/zen/v1`): `/v1/models` — 200, 145 моделей, 10 бесплатных (включая `nemotron-3.5-super-vl-free`, `deepseek-v4.1-flash-free`, `mimo-v2.6-flash-free`), но чат без ключа и даже с `Bearer public` — 429 `FreeUsageLimitError`: `Free usage limit reached. Free models work in OpenCode (https://opencode.ai); subscribe to OpenCode Go to keep going`. Итог: **FAIL по K1/K5** как самостоятельный API; как upstream OFM работает нестабильно.

**CodeRouter, Antigravity Auth, CLIProxyAPI**: это обёртки/маршрутизаторы поверх чужих аккаунтов и ключей, а не собственные бесплатные API. `NoeFabris/opencode-antigravity-auth` использует OAuth Google/Antigravity с риском блокировки аккаунта (форк `JoshRob297` заархивирован с пометкой о блокировках Google); `router-for-me/CLIProxyAPI` и `zephel01/CodeRouter` требуют ваши ключи или локальные модели. Для K1–K5 как независимый бесплатный источник не подходят.

## 6. Что не перепроверялось (уже мертво)

По условию эти сервисы не тестировались заново, только зафиксированы как закрытые ранее: Qwen Code OAuth free (закрыт 15.04.2026), Gemini CLI personal free (18.06.2026), iFlow CLI (17.04.2026), Ollama Cloud free, Cerebras permanent free, Nebius free tier, SeedRouter free, Flaq free API, Z.ai GLM-5.3/5.4 free.

## 7. Безопасность и секреты

- В `configs/opencode.json` ключи только в виде `{env:OFM_FORWARD_KEY}` и `{env:ZRO_API_KEY}`; в `configs/dsh-ofm-snippet.yml` — только имена переменных окружения.
- В логах `verify/` ключи не пишутся: harness `scripts/probe-openai.mjs` маскирует ключ и токены, а `work/` целиком исключён из Git.
- `work/ofm-data/settings.json` содержит локальный `forwardKey` открытым текстом; не публиковать и не коммитить.
- Сырые ответы с ошибками 401/429 сохранены без заголовков авторизации.
- OFM и сторонние мосты запускались только в изолированной папке проекта; исходники OFM проверены на майнеры и подозрительные хосты, но 97-мегабайтный бинарник Magpie не декомпилировался. Доверять этому каналу приватные промпты нельзя.

## 8. Что подключить сейчас

1. **OFM standalone как основной бесплатный канал, пока свежая квота.** Запуск: `work/ofm-src`, `OFM_HOME=work/ofm-data`, `npm run start:standalone -- --port 18900 --no-refresh`. Ключ берётся из `work/ofm-data/settings.json` (`forwardKey`) в переменную `OFM_FORWARD_KEY`. Готовый конфиг — `configs/opencode.json`; для DSH — фрагмент `configs/dsh-ofm-snippet.yml` и инструкция `configs/DSH.md`. Модель по умолчанию `ofm-local/nemotron-3.5-super-vl-free` (контекст 1 000 000).
2. **Zro как fallback на 256K.** Провайдер уже есть в глобальном конфиге OpenCode (`zro/deepseek-v4.1-flash`); в `configs/opencode.json` он описан с ключом из `{env:ZRO_API_KEY}` и честным лимитом 256 000.
3. **Vyce AI** — подключать только после того, как заведёте обычный бесплатный аккаунт и проверите `tools` и 1M-иглу самостоятельно; дневной лимит 1 млн токенов учитывать в ротации.
4. **Puter** — не подключать без локального моста и проверки: бесплатный OpenAI-совместимый эндпоинт закрыт (`402 subscription_required`).

## 9. Что умирает или уже умерло

- **OFM / OpenCode anonymous free lane** — уже 30.12.2026 получил 429 и предложение купить OpenCode Go; кулдаун 30 минут локально и часы на upstream. Как «безлимитный» источник не жилец.
- **Zro** — «1M контекст» только на платном плане/пакете; на Free plan жёстко 256K, при этом модель свежая и API удобный, но K4 не выполняет.
- **LLM7** — keyless-режим отменён, переход на pay-as-you-go, Pro закрыт для новых.
- **Pollinations** — без `sk_`-ключа генерация не работает, оплата через pollen-баланс.
- **AI Horde** — максимум 262K контекста и очереди в тысячи запросов.
- **Vyce AI** — дневной лимит 1 млн токенов, модели периодически ставятся на паузу, реферальная программа закрыта.
- **Puter** — бесплатный OpenAI-совместимый эндпоинт только на платном плане, на Free — ежемесячный кредитный allowance и мост.
- **Dahl** — предоплатный пул токенов, максимум 400K контекста.
- **Refuseless, ModelRouter.id, AMD Token Factory** — платные ключи/пополнение или дневные кредитные квоты, бесплатный безлимит не подтверждён.

## 10. Перепроверка

Повторную проверку назначить через 7 дней после 30.12.2026 — на **06.01.2027**. Чек-лист и задача созданы в GitHub Issue «Перепроверка через 7 дней» в этом репозитории. Проверить: не появился ли у OFM/OpenCode новый бесплатный лимит, не поднял ли Zro контекст на Free, не открыл ли LLM7/Pollinations снова бесплатный доступ, не дал ли Puter бесплатный OpenAI-совместимый эндпоинт, и не изменились ли лимиты Vyce AI.
